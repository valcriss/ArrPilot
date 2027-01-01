-- Forward migration. Preserve builtin MFA records; bind future custom evidence to exact role revision.
BEGIN IMMEDIATE;
DROP TRIGGER web_mfa_evidence_account_changed;
DROP TRIGGER web_mfa_evidence_password_changed;
DROP TRIGGER web_mfa_evidence_password_removed;
DROP TRIGGER web_mfa_evidence_factor_added;
DROP TRIGGER web_mfa_evidence_factor_changed;
DROP TRIGGER web_mfa_evidence_factor_removed;
DROP TRIGGER custom_role_definition_changed;
DROP INDEX web_session_security_owner_idx;
ALTER TABLE web_session_security_evidence RENAME TO web_session_security_evidence_before_roles;
CREATE TABLE web_session_security_evidence (
 session_id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 role_key TEXT NOT NULL,
 credential_at_ms INTEGER NOT NULL CHECK(typeof(credential_at_ms)='integer' AND credential_at_ms>0),
 assurance TEXT NOT NULL CHECK(assurance IN ('mfa','password-only')),
 factor_id TEXT CHECK(factor_id IS NULL OR length(factor_id) BETWEEN 1 AND 128),
 factor_confirmed_at_ms INTEGER CHECK(factor_confirmed_at_ms IS NULL OR (typeof(factor_confirmed_at_ms)='integer' AND factor_confirmed_at_ms>0)),
 policy_revision INTEGER NOT NULL CHECK(typeof(policy_revision)='integer' AND policy_revision BETWEEN 1 AND 2147483647),
 role_revision INTEGER CHECK(role_revision IS NULL OR (typeof(role_revision)='integer' AND role_revision BETWEEN 1 AND 2147483647)),
 CHECK((role_key IN ('administrator','user','observer') AND role_revision IS NULL) OR (role_revision IS NOT NULL AND length(role_key) BETWEEN 8 AND 55 AND substr(role_key,1,7)='custom:' AND substr(role_key,8,1) GLOB '[a-z0-9]' AND substr(role_key,8) NOT GLOB '*[^a-z0-9-]*')),
 FOREIGN KEY(session_id,user_id) REFERENCES web_sessions(id,user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CHECK((assurance='mfa' AND factor_id IS NOT NULL AND factor_confirmed_at_ms IS NOT NULL) OR
       (assurance='password-only' AND factor_id IS NULL AND factor_confirmed_at_ms IS NULL))
);
INSERT INTO web_session_security_evidence SELECT *,NULL FROM web_session_security_evidence_before_roles;
DROP TABLE web_session_security_evidence_before_roles;
CREATE INDEX web_session_security_owner_idx ON web_session_security_evidence(user_id,assurance,session_id);
CREATE TRIGGER web_session_security_evidence_custom_insert_guard BEFORE INSERT ON web_session_security_evidence
WHEN NEW.role_revision IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM user_accounts a JOIN custom_role_definitions d ON d.role_key=a.role_key
 WHERE a.id=NEW.user_id AND a.is_active=1 AND a.role_key=NEW.role_key AND d.revision=NEW.role_revision
)
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_EVIDENCE');
END;
CREATE TRIGGER web_session_security_evidence_custom_update_guard BEFORE UPDATE ON web_session_security_evidence
WHEN OLD.role_revision IS NOT NULL OR NEW.role_revision IS NOT NULL
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_EVIDENCE');
END;
DROP INDEX production_oauth_security_owner_idx;
ALTER TABLE production_oauth_security_evidence RENAME TO production_oauth_security_evidence_before_roles;
CREATE TABLE production_oauth_security_evidence (
 grant_digest TEXT NOT NULL PRIMARY KEY,
 user_id TEXT NOT NULL,
 role_key TEXT NOT NULL,
 credential_at_ms INTEGER NOT NULL CHECK(typeof(credential_at_ms)='integer' AND credential_at_ms>0),
 assurance TEXT NOT NULL CHECK(assurance IN ('mfa','password-only')),
 factor_id TEXT CHECK(factor_id IS NULL OR length(factor_id) BETWEEN 1 AND 128),
 factor_confirmed_at_ms INTEGER CHECK(factor_confirmed_at_ms IS NULL OR (typeof(factor_confirmed_at_ms)='integer' AND factor_confirmed_at_ms>0)),
 policy_revision INTEGER NOT NULL CHECK(typeof(policy_revision)='integer' AND policy_revision BETWEEN 1 AND 2147483647),
 role_revision INTEGER CHECK(role_revision IS NULL OR (typeof(role_revision)='integer' AND role_revision BETWEEN 1 AND 2147483647)),
 CHECK((role_key IN ('administrator','user','observer') AND role_revision IS NULL) OR (role_revision IS NOT NULL AND length(role_key) BETWEEN 8 AND 55 AND substr(role_key,1,7)='custom:' AND substr(role_key,8,1) GLOB '[a-z0-9]' AND substr(role_key,8) NOT GLOB '*[^a-z0-9-]*')),
 FOREIGN KEY(grant_digest,user_id) REFERENCES oauth_production_read_grants(grant_digest,user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CHECK((assurance='mfa' AND factor_id IS NOT NULL AND factor_confirmed_at_ms IS NOT NULL) OR
       (assurance='password-only' AND factor_id IS NULL AND factor_confirmed_at_ms IS NULL))
);
INSERT INTO production_oauth_security_evidence SELECT *,NULL FROM production_oauth_security_evidence_before_roles;
DROP TABLE production_oauth_security_evidence_before_roles;
CREATE INDEX production_oauth_security_owner_idx ON production_oauth_security_evidence(user_id,assurance,grant_digest);
CREATE TRIGGER production_oauth_security_evidence_custom_insert_guard BEFORE INSERT ON production_oauth_security_evidence
WHEN NEW.role_revision IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM user_accounts a JOIN custom_role_definitions d ON d.role_key=a.role_key
 WHERE a.id=NEW.user_id AND a.is_active=1 AND a.role_key=NEW.role_key AND d.revision=NEW.role_revision
)
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_EVIDENCE');
END;
CREATE TRIGGER production_oauth_security_evidence_custom_update_guard BEFORE UPDATE ON production_oauth_security_evidence
WHEN OLD.role_revision IS NOT NULL OR NEW.role_revision IS NOT NULL
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_EVIDENCE');
END;
CREATE TRIGGER web_mfa_evidence_account_changed AFTER UPDATE OF role_key,is_active ON user_accounts
WHEN OLD.role_key<>NEW.role_key OR OLD.is_active<>NEW.is_active
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.id;
END;
CREATE TRIGGER web_mfa_evidence_password_changed AFTER UPDATE OF password_hash,updated_at_ms ON account_password_credentials
WHEN OLD.password_hash<>NEW.password_hash OR OLD.updated_at_ms<>NEW.updated_at_ms
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER web_mfa_evidence_password_removed AFTER DELETE ON account_password_credentials
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER web_mfa_evidence_factor_added AFTER INSERT ON totp_factors
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=NEW.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=NEW.user_id;
END;
CREATE TRIGGER web_mfa_evidence_factor_changed AFTER UPDATE OF id,user_id,secret_envelope,confirmed_at_ms ON totp_factors
WHEN OLD.id<>NEW.id OR OLD.user_id<>NEW.user_id OR OLD.secret_envelope<>NEW.secret_envelope OR OLD.confirmed_at_ms IS NOT NEW.confirmed_at_ms
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id IN (OLD.user_id,NEW.user_id);
 DELETE FROM production_oauth_security_evidence WHERE user_id IN (OLD.user_id,NEW.user_id);
END;
CREATE TRIGGER web_mfa_evidence_factor_removed AFTER DELETE ON totp_factors
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER custom_role_definition_changed AFTER UPDATE ON custom_role_definitions
BEGIN
 UPDATE web_sessions SET revoked_at_ms=MAX(last_activity_at_ms,NEW.updated_at_ms)
 WHERE revoked_at_ms IS NULL AND user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
 UPDATE oauth_read_consents SET revoked=1 WHERE user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
 DELETE FROM oauth_read_consent_sources WHERE user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
 UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
 DELETE FROM oauth_production_read_sources WHERE user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
 DELETE FROM web_session_security_evidence WHERE user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
 DELETE FROM production_oauth_security_evidence WHERE user_id IN(SELECT id FROM user_accounts WHERE role_key=NEW.role_key);
END;
COMMIT;
