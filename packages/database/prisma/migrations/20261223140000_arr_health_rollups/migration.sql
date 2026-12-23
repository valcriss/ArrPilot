-- Immutable completed-hour contributions and their transactionally accumulated
-- UTC daily rows. Payload contains numerical coverage and a bounded histogram.
BEGIN IMMEDIATE;
CREATE TABLE "arr_health_rollups" (
 "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "period" TEXT NOT NULL CHECK("period" IN ('hour','day')),
 "bucket_start_ms" INTEGER NOT NULL CHECK(typeof("bucket_start_ms")='integer' AND "bucket_start_ms">0 AND
   "bucket_start_ms"%CASE WHEN "period"='hour' THEN 3600000 ELSE 86400000 END=0),
 "payload_json" TEXT NOT NULL CHECK(typeof("payload_json")='text' AND length("payload_json") BETWEEN 2 AND 16000),
 PRIMARY KEY("instance_id","activation_id","period","bucket_start_ms")
);
CREATE INDEX "arr_health_rollup_retention_idx" ON "arr_health_rollups"("period","bucket_start_ms");
CREATE TABLE "arr_health_alerts" (
 "id" TEXT NOT NULL PRIMARY KEY CHECK(length("id")=36),
 "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "code" TEXT NOT NULL CHECK("code" IN ('source-incident','native-health-warning','native-health-error','storage-warning','storage-critical','latency-warning')),
 "opened_at_ms" INTEGER NOT NULL CHECK(typeof("opened_at_ms")='integer' AND "opened_at_ms">0),
 "last_seen_ms" INTEGER NOT NULL CHECK(typeof("last_seen_ms")='integer' AND "last_seen_ms">="opened_at_ms"),
 "closed_at_ms" INTEGER CHECK("closed_at_ms" IS NULL OR "closed_at_ms">="last_seen_ms"),
 "resolution" TEXT CHECK("resolution" IS NULL OR "resolution" IN ('observed-recovery','observed-severity-change','activation-ended','restored')),
 CHECK(("closed_at_ms" IS NULL)=("resolution" IS NULL))
);
CREATE UNIQUE INDEX "arr_health_alerts_open_idx" ON "arr_health_alerts"("instance_id","activation_id","code") WHERE "closed_at_ms" IS NULL;
CREATE INDEX "arr_health_alerts_retention_idx" ON "arr_health_alerts"("closed_at_ms");
CREATE TABLE "arr_health_alert_events" (
 "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
 "alert_id" TEXT NOT NULL REFERENCES "arr_health_alerts"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "observed_at_ms" INTEGER NOT NULL CHECK(typeof("observed_at_ms")='integer' AND "observed_at_ms">0),
 "kind" TEXT NOT NULL CHECK("kind" IN ('opened','closed','interrupted')),
 UNIQUE("alert_id","kind")
);
CREATE INDEX "arr_health_alert_events_alert_idx" ON "arr_health_alert_events"("alert_id","observed_at_ms");
COMMIT;
