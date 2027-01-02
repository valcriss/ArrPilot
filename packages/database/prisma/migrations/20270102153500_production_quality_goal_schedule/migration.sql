-- Existing local goal schedules have no production consent.
BEGIN IMMEDIATE;
CREATE TABLE library_production_quality_goal_consents (
  goal_id TEXT NOT NULL PRIMARY KEY REFERENCES library_quality_goal_schedules(goal_id) ON DELETE CASCADE ON UPDATE RESTRICT CHECK(length(goal_id)=36),
  schedule_version INTEGER NOT NULL CHECK(typeof(schedule_version)='integer' AND schedule_version BETWEEN 1 AND 2147483647),
  definition_version INTEGER NOT NULL CHECK(typeof(definition_version)='integer' AND definition_version BETWEEN 1 AND 2147483647),
  assignment_revision INTEGER NOT NULL CHECK(typeof(assignment_revision)='integer' AND assignment_revision BETWEEN 1 AND 9007199254740991),
  factor_id TEXT NOT NULL CHECK(length(factor_id) BETWEEN 1 AND 128),
  factor_confirmed_at_ms INTEGER NOT NULL CHECK(typeof(factor_confirmed_at_ms)='integer' AND factor_confirmed_at_ms BETWEEN 1 AND 8640000000000000),
  source_grant_revision TEXT NOT NULL CHECK(length(source_grant_revision)=32 AND source_grant_revision NOT GLOB '*[^0-9a-f]*')
) STRICT;
COMMIT;
