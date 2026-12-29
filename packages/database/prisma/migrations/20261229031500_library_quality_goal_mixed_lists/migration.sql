-- Bind a mixed personal list to two distinct explicitly selected sources.
BEGIN IMMEDIATE;
ALTER TABLE library_quality_goal_groups RENAME TO library_quality_goal_groups_before_mixed_lists;
CREATE TABLE library_quality_goal_groups (
 goal_id TEXT PRIMARY KEY NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('sonarr-series','radarr-collection','radarr-instance','radarr-personal-list','sonarr-instance','sonarr-personal-list','mixed-personal-list')),
 source_id TEXT NOT NULL CHECK(length(source_id)=40),
 native_id INTEGER,
 provider_id INTEGER,
 state TEXT NOT NULL CHECK(state IN ('reviewed','review-required')),
 checked_at_ms INTEGER NOT NULL CHECK(typeof(checked_at_ms)='integer' AND checked_at_ms>0),
 list_id TEXT,
 series_json TEXT,
 series_source_id TEXT,
 CHECK((kind='mixed-personal-list' AND typeof(series_source_id)='text' AND length(series_source_id)=40 AND series_source_id<>source_id) OR (kind<>'mixed-personal-list' AND series_source_id IS NULL)),
 CHECK((kind='radarr-instance' AND native_id IS NULL AND provider_id IS NULL AND list_id IS NULL AND series_json IS NULL) OR
 (kind='radarr-personal-list' AND native_id IS NULL AND provider_id IS NULL AND typeof(list_id)='text' AND length(list_id)=36 AND series_json IS NULL) OR
 (kind IN ('sonarr-series','radarr-collection') AND typeof(native_id)='integer' AND native_id BETWEEN 1 AND 2147483647 AND typeof(provider_id)='integer' AND provider_id BETWEEN 1 AND 2147483647 AND list_id IS NULL AND series_json IS NULL) OR
 (kind IN ('sonarr-instance','sonarr-personal-list','mixed-personal-list') AND native_id IS NULL AND provider_id IS NULL AND ((kind='sonarr-instance' AND list_id IS NULL) OR (kind IN ('sonarr-personal-list','mixed-personal-list') AND typeof(list_id)='text' AND length(list_id)=36)) AND typeof(series_json)='text' AND json_valid(series_json) AND json_type(series_json)='array' AND json_array_length(series_json) BETWEEN 1 AND 25))
);
INSERT INTO library_quality_goal_groups(goal_id,kind,source_id,native_id,provider_id,state,checked_at_ms,list_id,series_json,series_source_id)
 SELECT goal_id,kind,source_id,native_id,provider_id,state,checked_at_ms,list_id,series_json,NULL FROM library_quality_goal_groups_before_mixed_lists;
DROP TABLE library_quality_goal_groups_before_mixed_lists;
COMMIT;
