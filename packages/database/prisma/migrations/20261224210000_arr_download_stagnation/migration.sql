-- One bounded, private latest continuity record per source. Only opaque process-scoped fingerprints.
BEGIN IMMEDIATE;
CREATE TABLE "arr_download_stagnation" (
 "instance_id" TEXT PRIMARY KEY NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "observed_at_ms" INTEGER NOT NULL CHECK(typeof("observed_at_ms")='integer' AND "observed_at_ms">0),
 "threshold_minutes" INTEGER NOT NULL CHECK(typeof("threshold_minutes")='integer' AND "threshold_minutes" BETWEEN 1 AND 1440),
 "rows_json" TEXT NOT NULL CHECK(length("rows_json")<=8192 AND json_valid("rows_json") AND json_type("rows_json")='array')
);
COMMIT;
