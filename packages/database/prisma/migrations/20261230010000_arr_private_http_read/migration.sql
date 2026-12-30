-- Preserve every existing activation, foreign key and authorization trigger.
-- Explicit private HTTP is read-only. Existing HTTPS rows retain their state.
PRAGMA foreign_keys=OFF;
PRAGMA legacy_alter_table=ON;
BEGIN IMMEDIATE;
CREATE TABLE "arr_instance_connections_v13" (
  "instance_id" TEXT NOT NULL PRIMARY KEY,
  "base_url" TEXT NOT NULL,
  "api_key_envelope" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "activated_at_ms" INTEGER NOT NULL,
  "activation_id" TEXT NOT NULL,
  CHECK (length("base_url") BETWEEN 1 AND 2048 AND (substr("base_url",1,8)='https://' OR substr("base_url",1,7)='http://')),
  CHECK (length("api_key_envelope") BETWEEN 1 AND 1024),
  CHECK (length("address") BETWEEN 1 AND 64),
  CHECK (length("version") BETWEEN 7 AND 23),
  CHECK ("activated_at_ms" BETWEEN 1 AND 8640000000000000),
  CHECK (length("activation_id") = 36),
  FOREIGN KEY ("instance_id") REFERENCES "arr_instances" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
INSERT INTO arr_instance_connections_v13 SELECT * FROM arr_instance_connections;
DROP TABLE arr_instance_connections;
ALTER TABLE arr_instance_connections_v13 RENAME TO arr_instance_connections;
CREATE TRIGGER library_quality_schedule_connection_deleted AFTER DELETE ON arr_instance_connections
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_quality_goal_targets WHERE source_id=OLD.instance_id);
END;
CREATE TRIGGER library_quality_schedule_connection_changed AFTER UPDATE ON arr_instance_connections WHEN OLD.base_url<>NEW.base_url OR OLD.api_key_envelope<>NEW.api_key_envelope OR OLD.address<>NEW.address OR OLD.version<>NEW.version OR OLD.activation_id<>NEW.activation_id OR OLD.activated_at_ms<>NEW.activated_at_ms
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_quality_goal_targets WHERE source_id=OLD.instance_id);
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
CREATE TRIGGER arr_http_read_only_connection_created BEFORE INSERT ON arr_instance_connections
WHEN substr(NEW.base_url,1,7)='http://' AND EXISTS (SELECT 1 FROM arr_instance_grants g WHERE g.instance_id=NEW.instance_id AND g.level<>'read')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_connection_changed BEFORE UPDATE ON arr_instance_connections
WHEN substr(OLD.base_url,1,7)='http://' OR substr(NEW.base_url,1,7)='http://'
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_REACTIVATION_REQUIRED');
END;
CREATE TRIGGER arr_http_read_only_general_insert BEFORE INSERT ON arr_instance_grants
WHEN NEW.level<>'read' AND EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_targeted_search_insert BEFORE INSERT ON arr_targeted_search_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_release_grab_insert BEFORE INSERT ON arr_release_grab_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_movie_addition_insert BEFORE INSERT ON arr_movie_addition_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_series_addition_insert BEFORE INSERT ON arr_series_addition_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_episode_monitoring_insert BEFORE INSERT ON arr_episode_monitoring_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_movie_monitoring_insert BEFORE INSERT ON arr_movie_monitoring_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_series_policy_insert BEFORE INSERT ON arr_series_policy_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_season_policy_insert BEFORE INSERT ON arr_season_policy_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_general_update BEFORE UPDATE ON arr_instance_grants
WHEN NEW.level<>'read' AND EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_targeted_search_update BEFORE UPDATE ON arr_targeted_search_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_release_grab_update BEFORE UPDATE ON arr_release_grab_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_movie_addition_update BEFORE UPDATE ON arr_movie_addition_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_series_addition_update BEFORE UPDATE ON arr_series_addition_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_episode_monitoring_update BEFORE UPDATE ON arr_episode_monitoring_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_movie_monitoring_update BEFORE UPDATE ON arr_movie_monitoring_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_series_policy_update BEFORE UPDATE ON arr_series_policy_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
CREATE TRIGGER arr_http_read_only_season_policy_update BEFORE UPDATE ON arr_season_policy_grants
WHEN EXISTS (SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=NEW.instance_id AND substr(c.base_url,1,7)='http://')
BEGIN
 SELECT RAISE(ABORT,'ARR_PRIVATE_HTTP_READ_ONLY');
END;
-- Refuse commit if any original foreign key failed to survive the rebuild.
CREATE TEMP TABLE arr_http_migration_fk_check (ok INTEGER NOT NULL CHECK(ok=1));
INSERT INTO arr_http_migration_fk_check SELECT CASE WHEN EXISTS(SELECT 1 FROM pragma_foreign_key_check) THEN 0 ELSE 1 END;
DROP TABLE arr_http_migration_fk_check;
COMMIT;
PRAGMA legacy_alter_table=OFF;
PRAGMA foreign_keys=ON;
