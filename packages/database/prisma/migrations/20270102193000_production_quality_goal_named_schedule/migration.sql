-- No historical named group or schedule is silently enrolled.
BEGIN IMMEDIATE;
CREATE TABLE library_production_quality_goal_named_consents (
  goal_id TEXT NOT NULL PRIMARY KEY REFERENCES library_production_quality_goal_consents(goal_id) ON DELETE CASCADE ON UPDATE RESTRICT CHECK(length(goal_id)=36),
  reference_kind TEXT NOT NULL CHECK(reference_kind IN ('sonarr-series','radarr-collection','radarr-instance','radarr-personal-list')),
  selection_digest TEXT NOT NULL CHECK(length(selection_digest)=64 AND selection_digest NOT GLOB '*[^0-9a-f]*')
) STRICT;
COMMIT;
