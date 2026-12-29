-- Explicit fixture read consent is separate from the provider's records.
-- A grant cannot grow when a source is removed and subsequently regranted.
BEGIN IMMEDIATE;
CREATE UNIQUE INDEX web_sessions_id_user_id_key ON web_sessions(id,user_id);
CREATE TABLE oauth_read_consent_clock (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 high_water_ms INTEGER NOT NULL CHECK(typeof(high_water_ms)='integer' AND high_water_ms BETWEEN 0 AND 253370764800000)
);
INSERT INTO oauth_read_consent_clock VALUES(1,0);
CREATE TABLE oauth_read_consents (
 grant_digest TEXT PRIMARY KEY NOT NULL CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 issuer_digest TEXT NOT NULL CHECK(length(issuer_digest)=64 AND issuer_digest NOT GLOB '*[^0-9a-f]*'),
 client_digest TEXT NOT NULL CHECK(length(client_digest)=64 AND client_digest NOT GLOB '*[^0-9a-f]*'),
 session_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
 expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms>created_at_ms AND expires_at_ms-created_at_ms<=300000),
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
 FOREIGN KEY(session_id,user_id) REFERENCES web_sessions(id,user_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX oauth_read_consents_grant_digest_user_id_key ON oauth_read_consents(grant_digest,user_id);
CREATE INDEX oauth_read_consents_user_id_idx ON oauth_read_consents(user_id);
CREATE INDEX oauth_read_consents_session_id_idx ON oauth_read_consents(session_id);
CREATE INDEX oauth_read_consents_expires_at_ms_idx ON oauth_read_consents(expires_at_ms);
CREATE TABLE oauth_read_consent_sources (
 grant_digest TEXT NOT NULL,
 user_id TEXT NOT NULL,
 source_id TEXT NOT NULL CHECK(length(source_id)=40),
 PRIMARY KEY(grant_digest,source_id),
 FOREIGN KEY(grant_digest,user_id) REFERENCES oauth_read_consents(grant_digest,user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 FOREIGN KEY(user_id,source_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX oauth_read_consent_sources_user_id_source_id_idx ON oauth_read_consent_sources(user_id,source_id);
CREATE INDEX oauth_read_consent_sources_source_id_idx ON oauth_read_consent_sources(source_id);
CREATE TRIGGER oauth_read_consent_session_changed AFTER UPDATE OF revoked_at_ms,user_id,token_digest,absolute_expires_at_ms,created_at_ms ON web_sessions
WHEN NEW.revoked_at_ms IS NOT NULL OR OLD.user_id<>NEW.user_id OR OLD.token_digest<>NEW.token_digest OR OLD.absolute_expires_at_ms<>NEW.absolute_expires_at_ms OR OLD.created_at_ms<>NEW.created_at_ms
BEGIN
 UPDATE oauth_read_consents SET revoked=1 WHERE session_id=OLD.id;
 DELETE FROM oauth_read_consent_sources WHERE grant_digest IN (SELECT grant_digest FROM oauth_read_consents WHERE session_id=OLD.id);
END;
CREATE TRIGGER oauth_read_consent_session_deleted BEFORE DELETE ON web_sessions
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE grant_digest IN (SELECT grant_digest FROM oauth_read_consents WHERE session_id=OLD.id);
 DELETE FROM oauth_read_consents WHERE session_id=OLD.id;
END;
CREATE TRIGGER oauth_read_consent_owner_changed AFTER UPDATE OF is_active,role_key ON user_accounts
WHEN OLD.is_active<>NEW.is_active OR OLD.role_key<>NEW.role_key
BEGIN
 UPDATE oauth_read_consents SET revoked=1 WHERE user_id=OLD.id;
 DELETE FROM oauth_read_consent_sources WHERE user_id=OLD.id;
END;
CREATE TRIGGER oauth_read_consent_grant_changed AFTER UPDATE OF level ON arr_instance_grants
WHEN OLD.level<>NEW.level
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE user_id=OLD.user_id AND source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_read_consent_grant_deleted BEFORE DELETE ON arr_instance_grants
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE user_id=OLD.user_id AND source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_read_consent_connection_created AFTER INSERT ON arr_instance_connections
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE source_id=NEW.instance_id;
END;
CREATE TRIGGER oauth_read_consent_connection_deleted AFTER DELETE ON arr_instance_connections
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_read_consent_connection_changed AFTER UPDATE ON arr_instance_connections
WHEN OLD.base_url<>NEW.base_url OR OLD.api_key_envelope<>NEW.api_key_envelope OR OLD.address<>NEW.address OR OLD.version<>NEW.version OR OLD.activation_id<>NEW.activation_id OR OLD.activated_at_ms<>NEW.activated_at_ms
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_read_consent_instance_changed AFTER UPDATE OF is_enabled,kind ON arr_instances
WHEN OLD.is_enabled<>NEW.is_enabled OR NEW.kind<>OLD.kind
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE source_id=OLD.id;
END;
CREATE TRIGGER oauth_read_consent_draft_created AFTER INSERT ON arr_instance_drafts
BEGIN
 DELETE FROM oauth_read_consent_sources WHERE source_id=NEW.instance_id;
END;
COMMIT;
