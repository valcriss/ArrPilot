-- Original bounded membership is never silently expanded.
BEGIN IMMEDIATE;
CREATE TABLE library_quality_goal_groups (
 goal_id TEXT PRIMARY KEY NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('sonarr-series','radarr-collection','radarr-instance')),
 source_id TEXT NOT NULL CHECK(length(source_id)=40),
 native_id INTEGER,
 provider_id INTEGER,
 state TEXT NOT NULL CHECK(state IN ('reviewed','review-required')),
 checked_at_ms INTEGER NOT NULL CHECK(typeof(checked_at_ms)='integer' AND checked_at_ms>0),
 CHECK((kind='radarr-instance' AND native_id IS NULL AND provider_id IS NULL) OR
 (kind<>'radarr-instance' AND typeof(native_id)='integer' AND native_id BETWEEN 1 AND 2147483647 AND typeof(provider_id)='integer' AND provider_id BETWEEN 1 AND 2147483647))
);
ALTER TABLE library_quality_goal_notices RENAME TO library_quality_goal_notices_before_groups;
CREATE TABLE library_quality_goal_notices (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 goal_id TEXT NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 definition_version INTEGER NOT NULL CHECK(typeof(definition_version)='integer' AND definition_version BETWEEN 1 AND 2147483647),
 code TEXT NOT NULL CHECK(code IN ('goal-met','profile-changed','group-changed')),
 observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0),
 read_at_ms INTEGER CHECK(read_at_ms IS NULL OR (typeof(read_at_ms)='integer' AND read_at_ms>=observed_at_ms))
);
INSERT INTO library_quality_goal_notices SELECT * FROM library_quality_goal_notices_before_groups;
DROP TABLE library_quality_goal_notices_before_groups;
CREATE UNIQUE INDEX library_quality_goal_notices_dedup_idx ON library_quality_goal_notices(goal_id,definition_version,code);
CREATE INDEX library_quality_goal_notices_recent_idx ON library_quality_goal_notices(goal_id,observed_at_ms,id);
COMMIT;
