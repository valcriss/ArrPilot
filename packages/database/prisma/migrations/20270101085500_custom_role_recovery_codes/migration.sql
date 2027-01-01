-- Bind one-use recovery codes to the exact account role identity and assignment
-- revision. A role change permanently invalidates the old binding without
-- silently deleting the stored recovery-code set.
BEGIN IMMEDIATE;
DROP INDEX account_recovery_codes_user_idx;
ALTER TABLE account_recovery_codes RENAME TO account_recovery_codes_before_roles;
CREATE TABLE account_recovery_codes (
 digest TEXT PRIMARY KEY NOT NULL CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]'),
 user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 role_key TEXT NOT NULL,
 factor_id TEXT NOT NULL CHECK(length(factor_id) BETWEEN 1 AND 128),
 credential_at_ms INTEGER NOT NULL CHECK(typeof(credential_at_ms)='integer' AND credential_at_ms>0),
 created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
 role_revision INTEGER CHECK(role_revision IS NULL OR (typeof(role_revision)='integer' AND role_revision BETWEEN 1 AND 2147483647)),
 assignment_revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(assignment_revision)='integer' AND assignment_revision BETWEEN 1 AND 2147483647),
 CHECK((role_key IN ('administrator','user','observer') AND role_revision IS NULL) OR (role_revision IS NOT NULL AND length(role_key) BETWEEN 8 AND 55 AND substr(role_key,1,7)='custom:' AND substr(role_key,8,1) GLOB '[a-z0-9]' AND substr(role_key,8) NOT GLOB '*[^a-z0-9-]*'))
);
INSERT INTO account_recovery_codes
 SELECT c.digest,c.user_id,c.role_key,c.factor_id,c.credential_at_ms,c.created_at_ms,NULL,ar.revision
 FROM account_recovery_codes_before_roles c JOIN account_role_assignment_revisions ar ON ar.user_id=c.user_id;
DROP TABLE account_recovery_codes_before_roles;
CREATE INDEX account_recovery_codes_user_idx ON account_recovery_codes(user_id);
COMMIT;
