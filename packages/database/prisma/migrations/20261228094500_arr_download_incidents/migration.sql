BEGIN IMMEDIATE;
CREATE TABLE "arr_download_incidents" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "instance_id" TEXT NOT NULL REFERENCES "arr_instances"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "activation_id" TEXT NOT NULL,
  "code" TEXT NOT NULL CHECK("code" IN ('download-queue-blocked','download-queue-failed','download-possible-stagnation')),
  "opened_at_ms" INTEGER NOT NULL CHECK(typeof("opened_at_ms")='integer' AND "opened_at_ms">0),
  "last_seen_ms" INTEGER NOT NULL CHECK(typeof("last_seen_ms")='integer' AND "last_seen_ms">="opened_at_ms"),
  "last_observed_count" INTEGER NOT NULL CHECK(typeof("last_observed_count")='integer' AND "last_observed_count" BETWEEN 1 AND 25),
  "acknowledged_at_ms" INTEGER CHECK("acknowledged_at_ms" IS NULL OR (typeof("acknowledged_at_ms")='integer' AND "acknowledged_at_ms">="opened_at_ms")),
  "actor_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "closed_at_ms" INTEGER CHECK("closed_at_ms" IS NULL OR (typeof("closed_at_ms")='integer' AND "closed_at_ms">="last_seen_ms")),
  "resolution" TEXT CHECK("resolution" IS NULL OR "resolution" IN ('condition-not-observed','activation-ended','restored')),
  CHECK(("closed_at_ms" IS NULL)=("resolution" IS NULL)),
  CHECK("actor_id" IS NULL OR "acknowledged_at_ms" IS NOT NULL)
);
CREATE UNIQUE INDEX "arr_download_incidents_open_idx" ON "arr_download_incidents"("instance_id","activation_id","code") WHERE "closed_at_ms" IS NULL;
CREATE INDEX "arr_download_incidents_retention_idx" ON "arr_download_incidents"("closed_at_ms");
COMMIT;
