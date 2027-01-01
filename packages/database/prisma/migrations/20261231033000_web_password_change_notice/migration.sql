-- Preserve account security history and add owner-only Web password change events.
BEGIN IMMEDIATE;
DROP TRIGGER arr_account_security_mfa_confirmed;
ALTER TABLE arr_account_security_notifications RENAME TO arr_account_security_notifications_before_web_password_change;
-- Personal security evidence is deliberately distinct from source and global
-- notification tables. It cannot be selected by an existing delivery route.
CREATE TABLE arr_account_security_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  code TEXT NOT NULL CHECK(code IN ('mfa-enrolled','arr-read-grant-activated','arr-write-grant-activated','arr-write-grant-revoked','arr-source-grant-revoked','oauth-refresh-replay','password-reset-local','password-reset-link','recovery-codes-generated','recovery-code-used','password-changed-web')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0)
);
INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms)
SELECT id,user_id,code,observed_at_ms FROM arr_account_security_notifications_before_web_password_change;
DROP TABLE arr_account_security_notifications_before_web_password_change;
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
COMMIT;
