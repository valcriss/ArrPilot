-- Dormant, explicit business-role definitions. Existing role admission remains
-- fail closed until the complete runtime permission matrix is connected.
BEGIN IMMEDIATE;
CREATE TABLE custom_role_definitions (
 role_key TEXT PRIMARY KEY NOT NULL REFERENCES roles(key) ON DELETE RESTRICT ON UPDATE RESTRICT,
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 2147483647),
 permissions_json TEXT NOT NULL CHECK(length(permissions_json) BETWEEN 2 AND 2048 AND json_valid(permissions_json) AND json_type(permissions_json)='array'),
 updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>0),
 CHECK(length(role_key) BETWEEN 8 AND 55 AND substr(role_key,1,7)='custom:' AND substr(role_key,8,1) GLOB '[a-z0-9]' AND substr(role_key,8) NOT GLOB '*[^a-z0-9-]*')
);
CREATE TRIGGER custom_role_definition_insert_guard BEFORE INSERT ON custom_role_definitions
WHEN NEW.revision<>1 OR EXISTS(SELECT 1 FROM custom_role_definitions WHERE role_key=NEW.role_key) OR NOT EXISTS(SELECT 1 FROM roles WHERE key=NEW.role_key AND is_builtin=0)
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_DEFINITION');
END;
CREATE TRIGGER custom_role_definition_update_guard BEFORE UPDATE ON custom_role_definitions
WHEN OLD.role_key<>NEW.role_key OR NEW.revision<>OLD.revision+1 OR OLD.permissions_json=NEW.permissions_json OR NEW.updated_at_ms<OLD.updated_at_ms
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_REVISION');
END;
CREATE TRIGGER custom_role_definition_delete_guard BEFORE DELETE ON custom_role_definitions
WHEN EXISTS(SELECT 1 FROM user_accounts WHERE role_key=OLD.role_key)
BEGIN
 SELECT RAISE(ABORT,'CUSTOM_ROLE_IN_USE');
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
