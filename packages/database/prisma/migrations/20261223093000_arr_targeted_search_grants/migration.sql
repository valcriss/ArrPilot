-- Targeted automatic search can cause a download. Existing read or write
-- grants are never interpreted as an explicit targeted-search approval.
BEGIN IMMEDIATE;
CREATE TABLE "arr_targeted_search_grants" (
  "user_id" TEXT NOT NULL,
  "instance_id" TEXT NOT NULL,
  "activation_id" TEXT NOT NULL CHECK(length(activation_id)=36),
  "write_epoch" TEXT NOT NULL CHECK(length(write_epoch)=36),
  "approved_at_ms" INTEGER NOT NULL CHECK(typeof(approved_at_ms)='integer' AND approved_at_ms BETWEEN 1 AND 8640000000000000),
  PRIMARY KEY ("user_id","instance_id"),
  CONSTRAINT "arr_targeted_search_grants_grant_fkey" FOREIGN KEY ("user_id","instance_id") REFERENCES "arr_instance_grants"("user_id","instance_id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "arr_targeted_search_grants_connection_fkey" FOREIGN KEY ("instance_id") REFERENCES "arr_instance_connections"("instance_id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "arr_targeted_search_grants_instance_id_idx" ON "arr_targeted_search_grants"("instance_id");
ALTER TABLE "arr_command_intents" ADD COLUMN "targeted_write_epoch" TEXT CHECK(targeted_write_epoch IS NULL OR length(targeted_write_epoch)=36);
COMMIT;
