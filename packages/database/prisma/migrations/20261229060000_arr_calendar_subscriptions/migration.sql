-- Private calendar feed capabilities are bound to two current read grants.
-- Only a SHA-256 digest is persisted, never the secret or its URL.
BEGIN IMMEDIATE;
CREATE TABLE arr_calendar_subscription_clock (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 high_water_ms INTEGER NOT NULL CHECK(typeof(high_water_ms)='integer' AND high_water_ms BETWEEN 0 AND 253370764800000)
);
INSERT INTO arr_calendar_subscription_clock VALUES(1,0);
CREATE TABLE arr_calendar_subscriptions (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),
 owner_id TEXT NOT NULL,
 sonarr_source_id TEXT NOT NULL CHECK(length(sonarr_source_id)=40),
 radarr_source_id TEXT NOT NULL CHECK(length(radarr_source_id)=40 AND radarr_source_id<>sonarr_source_id),
 sonarr_revision TEXT NOT NULL CHECK(length(sonarr_revision)=64 AND sonarr_revision NOT GLOB '*[^0-9a-f]*'),
 radarr_revision TEXT NOT NULL CHECK(length(radarr_revision)=64 AND radarr_revision NOT GLOB '*[^0-9a-f]*'),
 digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
 horizon_days INTEGER NOT NULL CHECK(typeof(horizon_days)='integer' AND horizon_days IN (30,90,180,365)),
 include_unmonitored INTEGER NOT NULL CHECK(include_unmonitored IN (0,1)),
 file_state TEXT CHECK(file_state IS NULL OR file_state IN ('reported','none','unknown')),
 event_kind TEXT CHECK(event_kind IS NULL OR event_kind IN ('episode','movie-release','theatricalOn','digitalOn','physicalOn')),
 monitoring TEXT CHECK(monitoring IS NULL OR monitoring IN ('monitored','unmonitored','unknown')),
 expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms BETWEEN 1 AND 253370764800000),
 CHECK(monitoring IS NULL OR monitoring='monitored' OR include_unmonitored=1),
 FOREIGN KEY(owner_id,sonarr_source_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 FOREIGN KEY(owner_id,radarr_source_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX arr_calendar_subscriptions_owner_idx ON arr_calendar_subscriptions(owner_id,expires_at_ms);
CREATE INDEX arr_calendar_subscriptions_sonarr_idx ON arr_calendar_subscriptions(sonarr_source_id);
CREATE INDEX arr_calendar_subscriptions_radarr_idx ON arr_calendar_subscriptions(radarr_source_id);
-- Authority cannot be silently resumed after disable, draft or reconnect.
CREATE TRIGGER arr_calendar_subscriptions_owner_changed AFTER UPDATE OF is_active,role_key ON user_accounts
WHEN NEW.is_active<>1 OR NEW.role_key NOT IN ('administrator','user')
BEGIN
 DELETE FROM arr_calendar_subscriptions WHERE owner_id=OLD.id;
END;
CREATE TRIGGER arr_calendar_subscriptions_connection_deleted AFTER DELETE ON arr_instance_connections
BEGIN
 DELETE FROM arr_calendar_subscriptions WHERE sonarr_source_id=OLD.instance_id OR radarr_source_id=OLD.instance_id;
END;
CREATE TRIGGER arr_calendar_subscriptions_connection_changed AFTER UPDATE ON arr_instance_connections
WHEN OLD.base_url<>NEW.base_url OR OLD.api_key_envelope<>NEW.api_key_envelope OR OLD.address<>NEW.address OR OLD.version<>NEW.version OR OLD.activation_id<>NEW.activation_id OR OLD.activated_at_ms<>NEW.activated_at_ms
BEGIN
 DELETE FROM arr_calendar_subscriptions WHERE sonarr_source_id=OLD.instance_id OR radarr_source_id=OLD.instance_id;
END;
CREATE TRIGGER arr_calendar_subscriptions_instance_changed AFTER UPDATE OF is_enabled,kind ON arr_instances
WHEN NEW.is_enabled<>1 OR NEW.kind<>OLD.kind
BEGIN
 DELETE FROM arr_calendar_subscriptions WHERE sonarr_source_id=OLD.id OR radarr_source_id=OLD.id;
END;
CREATE TRIGGER arr_calendar_subscriptions_draft_created AFTER INSERT ON arr_instance_drafts
BEGIN
 DELETE FROM arr_calendar_subscriptions WHERE sonarr_source_id=NEW.instance_id OR radarr_source_id=NEW.instance_id;
END;
COMMIT;
