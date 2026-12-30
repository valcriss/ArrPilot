-- Production OAuth consent deliberately remains separate from the five-minute
-- fictional fixture. Issuance requires a live approving browser session, while
-- the durable grant has its own rolling refresh deadline and explicit revocation.
BEGIN IMMEDIATE;
CREATE TABLE oauth_production_read_clock (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 high_water_ms INTEGER NOT NULL CHECK(typeof(high_water_ms)='integer' AND high_water_ms BETWEEN 0 AND 253370764800000)
);
INSERT INTO oauth_production_read_clock VALUES(1,0);
CREATE TABLE oauth_production_read_grants (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 issuer_digest TEXT NOT NULL CHECK(length(issuer_digest)=64 AND issuer_digest NOT GLOB '*[^0-9a-f]*'),
 client_digest TEXT NOT NULL CHECK(length(client_digest)=64 AND client_digest NOT GLOB '*[^0-9a-f]*'),
 client_kind TEXT NOT NULL CHECK(client_kind IN ('chatgpt-metadata','registered-client','manual-client')),
 approval_session_id TEXT NOT NULL CHECK(length(approval_session_id) BETWEEN 1 AND 128),
 user_id TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope='library:read'),
 created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
 refreshed_at_ms INTEGER NOT NULL CHECK(typeof(refreshed_at_ms)='integer' AND refreshed_at_ms>=created_at_ms),
 expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms-refreshed_at_ms=7776000000),
 revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1)),
 FOREIGN KEY(user_id) REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX oauth_production_read_grants_digest_user_key ON oauth_production_read_grants(grant_digest,user_id);
CREATE INDEX oauth_production_read_grants_issuer_user_idx ON oauth_production_read_grants(issuer_digest,user_id);
CREATE INDEX oauth_production_read_grants_session_idx ON oauth_production_read_grants(approval_session_id);
CREATE INDEX oauth_production_read_grants_expires_idx ON oauth_production_read_grants(expires_at_ms);
CREATE TABLE oauth_production_read_sources (
 grant_digest TEXT NOT NULL,
 user_id TEXT NOT NULL,
 source_id TEXT NOT NULL CHECK(length(source_id)=40),
 PRIMARY KEY(grant_digest,source_id),
 FOREIGN KEY(grant_digest,user_id) REFERENCES oauth_production_read_grants(grant_digest,user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 FOREIGN KEY(user_id,source_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX oauth_production_read_sources_user_source_idx ON oauth_production_read_sources(user_id,source_id);
CREATE INDEX oauth_production_read_sources_source_idx ON oauth_production_read_sources(source_id);
-- Explicit logout or a changed session identity revokes exactly its grants;
-- passive expiry/deletion does not renew or recreate a grant. Recovery purges all.
CREATE TRIGGER oauth_production_read_session_changed AFTER UPDATE OF revoked_at_ms,user_id,token_digest,absolute_expires_at_ms,created_at_ms ON web_sessions
WHEN NEW.revoked_at_ms IS NOT NULL OR OLD.user_id<>NEW.user_id OR OLD.token_digest<>NEW.token_digest OR OLD.absolute_expires_at_ms<>NEW.absolute_expires_at_ms OR OLD.created_at_ms<>NEW.created_at_ms
BEGIN
 UPDATE oauth_production_read_grants SET revoked=1 WHERE approval_session_id=OLD.id AND user_id=OLD.user_id;
 DELETE FROM oauth_production_read_sources WHERE grant_digest IN (SELECT grant_digest FROM oauth_production_read_grants WHERE approval_session_id=OLD.id AND user_id=OLD.user_id);
END;
CREATE TRIGGER oauth_production_read_owner_changed AFTER UPDATE OF is_active,role_key ON user_accounts
WHEN OLD.is_active<>NEW.is_active OR OLD.role_key<>NEW.role_key
BEGIN
 UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=OLD.id;
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.id;
END;
CREATE TRIGGER oauth_production_read_password_changed AFTER UPDATE ON account_password_credentials
WHEN OLD.password_hash<>NEW.password_hash
BEGIN
 UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=OLD.user_id;
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER oauth_production_read_password_deleted BEFORE DELETE ON account_password_credentials
BEGIN
 UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=OLD.user_id;
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER oauth_production_read_factor_changed AFTER UPDATE OF secret_envelope,confirmed_at_ms ON totp_factors
WHEN OLD.secret_envelope<>NEW.secret_envelope OR OLD.confirmed_at_ms IS NOT NEW.confirmed_at_ms
BEGIN
 UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=OLD.user_id;
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER oauth_production_read_factor_deleted BEFORE DELETE ON totp_factors
BEGIN
 UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=OLD.user_id;
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER oauth_production_read_grant_changed AFTER UPDATE OF level ON arr_instance_grants
WHEN OLD.level<>NEW.level
BEGIN
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.user_id AND source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_production_read_grant_deleted BEFORE DELETE ON arr_instance_grants
BEGIN
 DELETE FROM oauth_production_read_sources WHERE user_id=OLD.user_id AND source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_production_read_connection_created AFTER INSERT ON arr_instance_connections
BEGIN
 DELETE FROM oauth_production_read_sources WHERE source_id=NEW.instance_id;
END;
CREATE TRIGGER oauth_production_read_connection_deleted AFTER DELETE ON arr_instance_connections
BEGIN
 DELETE FROM oauth_production_read_sources WHERE source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_production_read_connection_changed AFTER UPDATE ON arr_instance_connections
WHEN OLD.base_url<>NEW.base_url OR OLD.api_key_envelope<>NEW.api_key_envelope OR OLD.address<>NEW.address OR OLD.version<>NEW.version OR OLD.activation_id<>NEW.activation_id OR OLD.activated_at_ms<>NEW.activated_at_ms
BEGIN
 DELETE FROM oauth_production_read_sources WHERE source_id=OLD.instance_id;
END;
CREATE TRIGGER oauth_production_read_instance_changed AFTER UPDATE OF is_enabled,kind ON arr_instances
WHEN OLD.is_enabled<>NEW.is_enabled OR NEW.kind<>OLD.kind
BEGIN
 DELETE FROM oauth_production_read_sources WHERE source_id=OLD.id;
END;
CREATE TRIGGER oauth_production_read_draft_created AFTER INSERT ON arr_instance_drafts
BEGIN
 DELETE FROM oauth_production_read_sources WHERE source_id=NEW.instance_id;
END;
COMMIT;
