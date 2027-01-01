-- Preserve account security history and add an owner-only reset-link event.
BEGIN IMMEDIATE;
DROP TRIGGER arr_account_security_mfa_confirmed;
ALTER TABLE arr_account_security_notifications RENAME TO arr_account_security_notifications_before_password_reset_link;
-- Personal security evidence is deliberately distinct from source and global
-- notification tables. It cannot be selected by an existing delivery route.
CREATE TABLE arr_account_security_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  code TEXT NOT NULL CHECK(code IN ('mfa-enrolled','arr-read-grant-activated','arr-write-grant-activated','arr-write-grant-revoked','arr-source-grant-revoked','oauth-refresh-replay','password-reset-local','password-reset-link')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0)
);
INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms)
SELECT id,user_id,code,observed_at_ms FROM arr_account_security_notifications_before_password_reset_link;
DROP TABLE arr_account_security_notifications_before_password_reset_link;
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


-- An operator-issued password reset is a single-use capability, not a session.
CREATE TABLE password_reset_links (
  id TEXT NOT NULL UNIQUE CHECK(length(id)=36),
  target_id TEXT PRIMARY KEY NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest)=64 AND token_digest NOT GLOB '*[^0-9a-f]'),
  issuer_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  issuer_credential_at_ms INTEGER NOT NULL CHECK(typeof(issuer_credential_at_ms)='integer' AND issuer_credential_at_ms>0),
  issuer_factor_id TEXT NOT NULL CHECK(length(issuer_factor_id) BETWEEN 1 AND 128),
  target_credential_at_ms INTEGER NOT NULL CHECK(typeof(target_credential_at_ms)='integer' AND target_credential_at_ms>0),
  target_factor_id TEXT NOT NULL CHECK(length(target_factor_id) BETWEEN 1 AND 128),
  target_role TEXT NOT NULL CHECK(target_role IN ('administrator','user','observer')),
  created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0 AND created_at_ms<=9007199252940991),
  expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms=created_at_ms+1800000)
);
CREATE INDEX password_reset_links_expiry_idx ON password_reset_links(expires_at_ms);
CREATE INDEX password_reset_links_issuer_idx ON password_reset_links(issuer_id);
-- Quota is separate from the bounded audit log: never evict a live attempt.
CREATE TABLE password_reset_quota (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  target_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  kind TEXT NOT NULL CHECK(kind IN ('issued','attempted')),
  observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX password_reset_quota_target_idx ON password_reset_quota(target_id,kind,observed_at_ms);
CREATE INDEX password_reset_quota_at_idx ON password_reset_quota(observed_at_ms);
CREATE TABLE password_reset_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  reset_id TEXT NOT NULL CHECK(length(reset_id)=36),
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
  target_id TEXT NOT NULL CHECK(length(target_id) BETWEEN 1 AND 128),
  action TEXT NOT NULL CHECK(action IN ('issued','superseded','cancelled','attempted','redeemed','account-disabled')),
  observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX password_reset_events_at_idx ON password_reset_events(observed_at_ms);
COMMIT;
