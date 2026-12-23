-- An administrative review only releases the migration hold when the command
-- ledger is genuinely empty. A restored or historical-uncertainty hold is
-- not eligible. The witness is durable and never contains a session token.
BEGIN IMMEDIATE;
CREATE TABLE "arr_command_migration_review" (
 "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id"=1),
 "reviewer_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "reviewed_at_ms" INTEGER NOT NULL CHECK(typeof("reviewed_at_ms")='integer' AND "reviewed_at_ms" BETWEEN 1 AND 8640000000000000),
 "evidence" TEXT NOT NULL CHECK("evidence"='empty-migration-journal')
);
COMMIT;
