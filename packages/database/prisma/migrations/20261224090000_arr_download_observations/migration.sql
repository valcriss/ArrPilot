-- Read-only aggregate samples: no media, download IDs, paths, or raw native payloads.
BEGIN IMMEDIATE;
CREATE TABLE "arr_download_observations" (
 "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "observed_at_ms" INTEGER NOT NULL CHECK(typeof("observed_at_ms")='integer' AND "observed_at_ms">0),
 "slot" INTEGER NOT NULL CHECK(typeof("slot")='integer' AND "slot"="observed_at_ms"/60000),
 "state" TEXT NOT NULL CHECK("state" IN ('observed','unavailable','maintenance')),
 "queue_json" TEXT CHECK("queue_json" IS NULL OR (length("queue_json")<=2048 AND json_valid("queue_json") AND json_type("queue_json")='object')),
 "history_json" TEXT CHECK("history_json" IS NULL OR (length("history_json")<=2048 AND json_valid("history_json") AND json_type("history_json")='object')),
 CHECK(("state"='observed')=("queue_json" IS NOT NULL OR "history_json" IS NOT NULL)),
 PRIMARY KEY ("instance_id","activation_id","slot")
);
CREATE INDEX "arr_download_observations_retention_idx" ON "arr_download_observations"("observed_at_ms");
COMMIT;
