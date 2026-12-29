-- Personal, consultative goals. A source reference is retained for review, not a
-- permission or write grant; source deletion must never be blocked by a goal.
BEGIN IMMEDIATE;
CREATE TABLE library_quality_goals (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 creator_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 criterion TEXT NOT NULL CHECK(criterion IN ('declared-file','configured-quality-cutoff','configured-quality-and-format-target')),
 due_on TEXT CHECK(due_on IS NULL OR (length(due_on)=10 AND date(due_on,'+0 days') IS NOT NULL AND date(due_on,'+0 days')=due_on)),
 status TEXT NOT NULL CHECK(status IN ('active','paused')),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647),
 created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0),
 updated_at_ms INTEGER NOT NULL CHECK(typeof(updated_at_ms)='integer' AND updated_at_ms>=created_at_ms)
);
CREATE INDEX library_quality_goals_creator_idx ON library_quality_goals(creator_id,updated_at_ms,id);
CREATE TABLE library_quality_goal_targets (
 goal_id TEXT NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 ordinal INTEGER NOT NULL CHECK(typeof(ordinal)='integer' AND ordinal BETWEEN 0 AND 24),
 source_id TEXT NOT NULL CHECK(length(source_id)=40 AND substr(source_id,1,4)='arr-'),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 source_revision TEXT NOT NULL CHECK(length(source_revision)=64 AND source_revision NOT GLOB '*[^0-9a-f]*'),
 kind TEXT NOT NULL CHECK(kind IN ('film','episode')),
 native_id INTEGER NOT NULL CHECK(typeof(native_id)='integer' AND native_id BETWEEN 1 AND 2147483647),
 tmdb_id INTEGER CHECK(tmdb_id IS NULL OR (typeof(tmdb_id)='integer' AND tmdb_id BETWEEN 1 AND 2147483647)),
 series_id INTEGER CHECK(series_id IS NULL OR (typeof(series_id)='integer' AND series_id BETWEEN 1 AND 2147483647)),
 season_number INTEGER CHECK(season_number IS NULL OR (typeof(season_number)='integer' AND season_number BETWEEN 0 AND 2147483647)),
 episode_number INTEGER CHECK(episode_number IS NULL OR (typeof(episode_number)='integer' AND episode_number BETWEEN 1 AND 2147483647)),
 profile_revision TEXT CHECK(profile_revision IS NULL OR (length(profile_revision)=64 AND profile_revision NOT GLOB '*[^0-9a-f]*')),
 CHECK((kind='film' AND tmdb_id IS NOT NULL AND series_id IS NULL AND season_number IS NULL AND episode_number IS NULL)
    OR (kind='episode' AND tmdb_id IS NULL AND series_id IS NOT NULL AND season_number IS NOT NULL AND episode_number IS NOT NULL)),
 PRIMARY KEY(goal_id,ordinal)
);
CREATE UNIQUE INDEX library_quality_goal_targets_identity_idx ON library_quality_goal_targets(goal_id,source_id,kind,native_id);
CREATE TABLE library_quality_goal_progress (
 goal_id TEXT PRIMARY KEY NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 definition_version INTEGER NOT NULL CHECK(typeof(definition_version)='integer' AND definition_version BETWEEN 1 AND 2147483647),
 evaluated_at_ms INTEGER NOT NULL CHECK(typeof(evaluated_at_ms)='integer' AND evaluated_at_ms>0),
 total INTEGER NOT NULL CHECK(typeof(total)='integer' AND total BETWEEN 1 AND 25),
 met INTEGER NOT NULL CHECK(typeof(met)='integer' AND met BETWEEN 0 AND total),
 not_met INTEGER NOT NULL CHECK(typeof(not_met)='integer' AND not_met BETWEEN 0 AND total),
 unknown INTEGER NOT NULL CHECK(typeof(unknown)='integer' AND unknown BETWEEN 0 AND total),
 profile_changed INTEGER NOT NULL CHECK(typeof(profile_changed)='integer' AND profile_changed BETWEEN 0 AND total),
 CHECK(met+not_met+unknown+profile_changed=total)
);
COMMIT;
