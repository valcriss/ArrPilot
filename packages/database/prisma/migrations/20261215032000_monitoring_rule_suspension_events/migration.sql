-- Record observed suspensions only; existing rule dates are not backfilled.
CREATE TABLE "monitoring_rule_suspension_events" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "rule_id" TEXT NOT NULL REFERENCES "monitoring_rule_intents"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "observed_at_ms" BIGINT NOT NULL CHECK (typeof("observed_at_ms") = 'integer' AND "observed_at_ms" BETWEEN 1 AND 8640000000000000),
  "reason" TEXT NOT NULL CHECK ("reason" = 'restored')
);
CREATE INDEX "monitoring_rule_suspension_events_rule_id_id_idx" ON "monitoring_rule_suspension_events"("rule_id", "id");
