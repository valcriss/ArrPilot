-- Durable dated monitoring intent. No worker, network route, or Arr operation
-- is attached to these records. Restoration must invalidate eligibility.
CREATE TABLE "monitoring_rule_intents" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK (length("id") BETWEEN 1 AND 128 AND instr("id", char(0)) = 0),
  "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "item_ref" INTEGER NOT NULL CHECK (typeof("item_ref") = 'integer' AND "item_ref" BETWEEN 1 AND 2147483647),
  "initial_monitored" BOOLEAN NOT NULL CHECK ("initial_monitored" IN (0, 1)),
  "desired_monitored" BOOLEAN NOT NULL CHECK ("desired_monitored" IN (0, 1)),
  "due_at_ms" BIGINT NOT NULL CHECK (typeof("due_at_ms") = 'integer' AND "due_at_ms" BETWEEN 1 AND 8640000000000000),
  "status" TEXT NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'scheduled', 'suspended', 'cancelled')),
  "suspension_reason" TEXT,
  CHECK (
    ("status" = 'suspended' AND "suspension_reason" IS NOT NULL AND "suspension_reason" IN ('operator', 'restored'))
    OR ("status" <> 'suspended' AND "suspension_reason" IS NULL)
  )
);
CREATE INDEX "monitoring_rule_intents_creator_id_idx" ON "monitoring_rule_intents"("creator_id");
CREATE INDEX "monitoring_rule_intents_instance_id_idx" ON "monitoring_rule_intents"("instance_id");
