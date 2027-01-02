-- No prior named or local schedules gain aggregate consent.
BEGIN IMMEDIATE;
CREATE TABLE library_production_quality_goal_aggregate_consents (
  goal_id TEXT NOT NULL PRIMARY KEY REFERENCES library_production_quality_goal_consents(goal_id) ON DELETE CASCADE ON UPDATE RESTRICT CHECK(length(goal_id)=36),
  reference_kind TEXT NOT NULL CHECK(reference_kind IN ('sonarr-instance','sonarr-personal-list')),
  selection_digest TEXT NOT NULL CHECK(length(selection_digest)=64 AND selection_digest NOT GLOB '*[^0-9a-f]*')
) STRICT;
COMMIT;
