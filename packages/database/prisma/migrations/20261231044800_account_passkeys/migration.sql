-- Preserve account security history and add owner-only passkey events.
BEGIN IMMEDIATE;
DROP TRIGGER arr_account_security_mfa_confirmed;
ALTER TABLE arr_account_security_notifications RENAME TO arr_account_security_notifications_before_passkeys;
-- Personal security evidence is deliberately distinct from source and global
-- notification tables. It cannot be selected by an existing delivery route.
CREATE TABLE arr_account_security_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  code TEXT NOT NULL CHECK(code IN ('mfa-enrolled','arr-read-grant-activated','arr-write-grant-activated','arr-write-grant-revoked','arr-source-grant-revoked','oauth-refresh-replay','password-reset-local','password-reset-link','recovery-codes-generated','recovery-code-used','password-changed-web','passkey-enrolled','passkey-revoked','passkey-used')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0)
);
INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms)
SELECT id,user_id,code,observed_at_ms FROM arr_account_security_notifications_before_passkeys;
DROP TABLE arr_account_security_notifications_before_passkeys;
CREATE INDEX arr_account_security_owner_idx ON arr_account_security_notifications(user_id,observed_at_ms DESC,id DESC);
CREATE INDEX arr_account_security_retention_idx ON arr_account_security_notifications(observed_at_ms);
-- The guarded TOTP update and its owner event commit as one SQLite statement.
-- An interactive ORM transaction would hold a writer while the competing
-- synchronous SQLite adapter waits on that writer in the same process.
CREATE TRIGGER arr_account_security_mfa_confirmed
AFTER UPDATE OF confirmed_at_ms ON totp_factors
WHEN OLD.confirmed_at_ms IS NULL AND NEW.confirmed_at_ms IS NOT NULL
BEGIN
  DELETE FROM arr_account_security_notifications WHERE observed_at_ms<NEW.confirmed_at_ms-31622400000;
  DELETE FROM arr_account_security_notifications WHERE id IN (
    SELECT id FROM arr_account_security_notifications WHERE user_id=NEW.user_id
    ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 255
  );
  DELETE FROM arr_account_security_notifications WHERE id IN (
    SELECT id FROM arr_account_security_notifications ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999
  );
  INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms)
  VALUES(lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab', (random() & 3)+1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))),NEW.user_id,'mfa-enrolled',NEW.confirmed_at_ms);
END;

-- An opaque handle is independent of the account email and cannot be selected
-- by other users. Only public WebAuthn credential key material is persisted.
CREATE TABLE account_passkey_handles (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  handle TEXT UNIQUE NOT NULL CHECK(length(handle)=43 AND handle NOT GLOB '*[^A-Za-z0-9_-]*' AND substr(handle,43,1) GLOB '[AEIMQUYcgkosw048]')
);
CREATE TABLE account_passkey_credentials (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  user_id TEXT NOT NULL REFERENCES account_passkey_handles(user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  credential_id TEXT NOT NULL UNIQUE CHECK(length(credential_id) BETWEEN 1 AND 1024 AND credential_id NOT GLOB '*[^A-Za-z0-9_-]*'),
  public_key BLOB NOT NULL CHECK(typeof(public_key)='blob' AND length(public_key) BETWEEN 16 AND 4096),
  counter INTEGER NOT NULL CHECK(typeof(counter)='integer' AND counter BETWEEN 0 AND 4294967295),
  device_type TEXT NOT NULL CHECK(device_type IN ('singleDevice','multiDevice')),
  backed_up INTEGER NOT NULL CHECK(backed_up IN(0,1) AND (device_type!='singleDevice' OR backed_up=0)),
  transports_json TEXT NOT NULL CHECK(length(transports_json) BETWEEN 2 AND 128 AND json_valid(transports_json) AND json_type(transports_json)='array'),
  created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
  last_used_at_ms INTEGER CHECK(last_used_at_ms IS NULL OR (typeof(last_used_at_ms)='integer' AND last_used_at_ms>=created_at_ms)),
  revoked_at_ms INTEGER CHECK(revoked_at_ms IS NULL OR (typeof(revoked_at_ms)='integer' AND revoked_at_ms>=created_at_ms AND (last_used_at_ms IS NULL OR revoked_at_ms>=last_used_at_ms)))
);
CREATE INDEX account_passkey_credentials_owner_idx ON account_passkey_credentials(user_id,revoked_at_ms,id);
COMMIT;
