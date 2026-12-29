-- Personal goal notices are not shared source events. The goal owns the
-- recipient, and source grants are re-checked when reading or marking them.
BEGIN IMMEDIATE;
CREATE TABLE library_quality_goal_notice_preferences (
 goal_id TEXT PRIMARY KEY NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 mode TEXT NOT NULL CHECK(mode IN ('none','internal')),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647)
);
CREATE TABLE library_quality_goal_notices (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 goal_id TEXT NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 definition_version INTEGER NOT NULL CHECK(typeof(definition_version)='integer' AND definition_version BETWEEN 1 AND 2147483647),
 code TEXT NOT NULL CHECK(code IN ('goal-met','profile-changed')),
 observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0),
 read_at_ms INTEGER CHECK(read_at_ms IS NULL OR (typeof(read_at_ms)='integer' AND read_at_ms>=observed_at_ms))
);
CREATE UNIQUE INDEX library_quality_goal_notices_dedup_idx ON library_quality_goal_notices(goal_id,definition_version,code);
CREATE INDEX library_quality_goal_notices_recent_idx ON library_quality_goal_notices(goal_id,observed_at_ms,id);
COMMIT;
