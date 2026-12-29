-- Persist the canonical Sonarr series manifest, including series with no episodes.
BEGIN IMMEDIATE;
ALTER TABLE library_quality_goal_groups RENAME TO library_quality_goal_groups_before_sonarr_aggregates;
CREATE TABLE library_quality_goal_groups (
 goal_id TEXT PRIMARY KEY NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('sonarr-series','radarr-collection','radarr-instance','radarr-personal-list','sonarr-instance','sonarr-personal-list')),
 source_id TEXT NOT NULL CHECK(length(source_id)=40),
 native_id INTEGER,
 provider_id INTEGER,
 state TEXT NOT NULL CHECK(state IN ('reviewed','review-required')),
 checked_at_ms INTEGER NOT NULL CHECK(typeof(checked_at_ms)='integer' AND checked_at_ms>0),
 list_id TEXT,
 series_json TEXT,
 CHECK((kind='radarr-instance' AND native_id IS NULL AND provider_id IS NULL AND list_id IS NULL AND series_json IS NULL) OR
 (kind='radarr-personal-list' AND native_id IS NULL AND provider_id IS NULL AND typeof(list_id)='text' AND length(list_id)=36 AND series_json IS NULL) OR
 (kind IN ('sonarr-series','radarr-collection') AND typeof(native_id)='integer' AND native_id BETWEEN 1 AND 2147483647 AND typeof(provider_id)='integer' AND provider_id BETWEEN 1 AND 2147483647 AND list_id IS NULL AND series_json IS NULL) OR
 (kind IN ('sonarr-instance','sonarr-personal-list') AND native_id IS NULL AND provider_id IS NULL AND ((kind='sonarr-instance' AND list_id IS NULL) OR (kind='sonarr-personal-list' AND typeof(list_id)='text' AND length(list_id)=36)) AND typeof(series_json)='text' AND json_valid(series_json) AND json_type(series_json)='array' AND json_array_length(series_json) BETWEEN 1 AND 25))
);
INSERT INTO library_quality_goal_groups(goal_id,kind,source_id,native_id,provider_id,state,checked_at_ms,list_id,series_json)
 SELECT goal_id,kind,source_id,native_id,provider_id,state,checked_at_ms,list_id,NULL FROM library_quality_goal_groups_before_sonarr_aggregates;
DROP TABLE library_quality_goal_groups_before_sonarr_aggregates;
COMMIT;
