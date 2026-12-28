BEGIN IMMEDIATE;
CREATE TABLE "arr_health_alert_acknowledgements" (
  "alert_id" TEXT NOT NULL PRIMARY KEY REFERENCES "arr_health_alerts"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "actor_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "acknowledged_at_ms" INTEGER NOT NULL CHECK(typeof("acknowledged_at_ms")='integer' AND "acknowledged_at_ms">0)
);
COMMIT;
