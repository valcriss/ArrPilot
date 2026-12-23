-- Observations and incident chronology scoped to exact active installation
-- identities. Nothing in this inventory grants access or authorizes commands.
BEGIN IMMEDIATE;
CREATE TABLE "arr_health_observations" (
 "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "observed_at_ms" INTEGER NOT NULL CHECK(typeof("observed_at_ms")='integer' AND "observed_at_ms">0),
 "slot" INTEGER NOT NULL CHECK(typeof("slot")='integer' AND "slot"="observed_at_ms"/60000),
 "state" TEXT NOT NULL CHECK("state" IN ('operational','degraded','unavailable','auth-rejected','incompatible','maintenance','unknown')),
 "latency_ms" INTEGER CHECK("latency_ms" IS NULL OR (typeof("latency_ms")='integer' AND "latency_ms" BETWEEN 0 AND 60000)),
 PRIMARY KEY ("instance_id","activation_id","slot")
);
CREATE INDEX "arr_health_observations_retention_idx" ON "arr_health_observations"("observed_at_ms");
CREATE TABLE "arr_health_trackers" (
 "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "last_observation_ms" INTEGER NOT NULL CHECK(typeof("last_observation_ms")='integer' AND "last_observation_ms">0),
 "consecutive_failures" INTEGER NOT NULL CHECK("consecutive_failures" BETWEEN 0 AND 3),
 "suspected_since_ms" INTEGER CHECK("suspected_since_ms" IS NULL OR "suspected_since_ms" BETWEEN 1 AND "last_observation_ms"),
 "incident_since_ms" INTEGER CHECK("incident_since_ms" IS NULL OR "incident_since_ms" BETWEEN 1 AND "last_observation_ms"),
 PRIMARY KEY ("instance_id","activation_id")
);
CREATE TABLE "arr_health_incidents" (
 "id" TEXT NOT NULL PRIMARY KEY CHECK(length("id")=36),
 "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "suspected_at_ms" INTEGER NOT NULL CHECK(typeof("suspected_at_ms")='integer' AND "suspected_at_ms">0),
 "opened_at_ms" INTEGER NOT NULL CHECK(typeof("opened_at_ms")='integer' AND "opened_at_ms">="suspected_at_ms"),
 "closed_at_ms" INTEGER CHECK("closed_at_ms" IS NULL OR "closed_at_ms">="opened_at_ms"),
 "reason" TEXT NOT NULL CHECK("reason" IN ('unavailable','auth-rejected','incompatible')),
 "resolution" TEXT CHECK("resolution" IS NULL OR "resolution" IN ('observed-recovery','activation-ended','restored')),
 CHECK(("closed_at_ms" IS NULL)=("resolution" IS NULL))
);
CREATE UNIQUE INDEX "arr_health_incident_open_idx" ON "arr_health_incidents"("instance_id","activation_id") WHERE "closed_at_ms" IS NULL;
CREATE INDEX "arr_health_incident_history_idx" ON "arr_health_incidents"("instance_id","activation_id","opened_at_ms");
CREATE INDEX "arr_health_incident_retention_idx" ON "arr_health_incidents"("closed_at_ms");
COMMIT;
