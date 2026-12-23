-- Draft configuration only. No durable scheduled consent or dispatch path
-- exists yet; a draft cannot be promoted merely by changing a status value.
BEGIN IMMEDIATE;
CREATE TABLE "arr_scheduled_search_drafts" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK(length("id")=36),
  "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
  "write_epoch" TEXT NOT NULL CHECK(length("write_epoch")=36),
  "mode" TEXT NOT NULL CHECK("mode" IN ('missing','upgrade')),
  "status" TEXT NOT NULL DEFAULT 'draft' CHECK("status" IN ('draft','cancelled')),
  "version" INTEGER NOT NULL DEFAULT 1 CHECK(typeof("version")='integer' AND "version">=1),
  "created_at_ms" INTEGER NOT NULL CHECK(typeof("created_at_ms")='integer' AND "created_at_ms" BETWEEN 1 AND 8640000000000000),
  "next_run_ms" INTEGER NOT NULL CHECK(typeof("next_run_ms")='integer' AND "next_run_ms" BETWEEN 1 AND 8640000000000000),
  "interval_ms" INTEGER NOT NULL CHECK(typeof("interval_ms")='integer' AND "interval_ms" BETWEEN 86400000 AND 31536000000),
  "per_run" INTEGER NOT NULL CHECK(typeof("per_run")='integer' AND "per_run" BETWEEN 1 AND 10),
  "per_day" INTEGER NOT NULL CHECK(typeof("per_day")='integer' AND "per_day" BETWEEN "per_run" AND 50),
  "cooldown_ms" INTEGER NOT NULL CHECK(typeof("cooldown_ms")='integer' AND "cooldown_ms" BETWEEN 86400000 AND 31536000000)
);
CREATE INDEX "arr_scheduled_search_drafts_owner_source_idx" ON "arr_scheduled_search_drafts"("creator_id","instance_id","status","id");
CREATE TABLE "arr_scheduled_search_draft_targets" (
  "draft_id" TEXT NOT NULL REFERENCES "arr_scheduled_search_drafts"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "ordinal" INTEGER NOT NULL CHECK(typeof("ordinal")='integer' AND "ordinal" BETWEEN 0 AND 24),
  "target_key" TEXT NOT NULL CHECK(length("target_key")=64 AND "target_key" NOT GLOB '*[^0-9a-f]*'),
  "target_kind" TEXT NOT NULL CHECK("target_kind" IN ('film','episode')),
  "media_id" INTEGER NOT NULL CHECK(typeof("media_id")='integer' AND "media_id" BETWEEN 1 AND 2147483647),
  "item_id" INTEGER NOT NULL CHECK(typeof("item_id")='integer' AND "item_id" BETWEEN 1 AND 2147483647),
  "tmdb_id" INTEGER,
  "season_number" INTEGER,
  "episode_number" INTEGER,
  "profile_revision" TEXT NOT NULL CHECK(length("profile_revision")=64 AND "profile_revision" NOT GLOB '*[^0-9a-f]*'),
  "priority" INTEGER NOT NULL CHECK(typeof("priority")='integer' AND "priority" BETWEEN 0 AND 100),
  PRIMARY KEY ("draft_id","ordinal"),
  UNIQUE ("draft_id","target_kind","item_id"),
  UNIQUE ("draft_id","target_key"),
  CHECK(
    ("target_kind"='film' AND "media_id"="item_id" AND typeof("tmdb_id")='integer' AND "tmdb_id" BETWEEN 1 AND 2147483647 AND "season_number" IS NULL AND "episode_number" IS NULL)
    OR ("target_kind"='episode' AND "tmdb_id" IS NULL AND typeof("season_number")='integer' AND "season_number" BETWEEN 0 AND 9999 AND typeof("episode_number")='integer' AND "episode_number" BETWEEN 1 AND 9999)
  )
);
COMMIT;
