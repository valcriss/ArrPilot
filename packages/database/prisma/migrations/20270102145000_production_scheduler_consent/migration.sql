-- No legacy or restored local rule gains production dispatch authority.
BEGIN IMMEDIATE;
CREATE TABLE arr_production_scheduler_consents (
  rule_id TEXT NOT NULL PRIMARY KEY REFERENCES arr_scheduled_search_rules(id) ON DELETE RESTRICT ON UPDATE RESTRICT CHECK(length(rule_id)=36),
  configuration_digest TEXT NOT NULL CHECK(length(configuration_digest)=64 AND configuration_digest NOT GLOB '*[^0-9a-f]*'),
  assignment_revision INTEGER NOT NULL CHECK(typeof(assignment_revision)='integer' AND assignment_revision BETWEEN 1 AND 9007199254740991),
  factor_id TEXT NOT NULL CHECK(length(factor_id) BETWEEN 1 AND 128),
  factor_confirmed_at_ms INTEGER NOT NULL CHECK(typeof(factor_confirmed_at_ms)='integer' AND factor_confirmed_at_ms BETWEEN 1 AND 8640000000000000)
) STRICT;
COMMIT;
