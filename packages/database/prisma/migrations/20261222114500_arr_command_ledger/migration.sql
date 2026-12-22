-- Minimal command provenance, not a release cache or execution capability.
-- Existing installations require an explicit future reconciliation review
-- before command dispatch can be enabled; fresh installs start with no history.
BEGIN IMMEDIATE;

CREATE TABLE "arr_command_ledger_state" (
  "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
  "write_hold" INTEGER NOT NULL CHECK ("write_hold" IN (0, 1)),
  "hold_reason" TEXT NOT NULL CHECK (
    ("write_hold" = 0 AND "hold_reason" = 'fresh') OR
    ("write_hold" = 1 AND "hold_reason" IN ('migration-review', 'restored'))
  )
);
INSERT INTO "arr_command_ledger_state" ("id", "write_hold", "hold_reason")
  SELECT 1, CASE WHEN EXISTS (SELECT 1 FROM "user_accounts") OR EXISTS (SELECT 1 FROM "arr_instances") THEN 1 ELSE 0 END,
  CASE WHEN EXISTS (SELECT 1 FROM "user_accounts") OR EXISTS (SELECT 1 FROM "arr_instances") THEN 'migration-review' ELSE 'fresh' END;

CREATE TABLE "arr_command_intents" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK (length("id") = 36),
  "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('release-grab', 'targeted-search')),
  "channel" TEXT NOT NULL CHECK ("channel" IN ('web', 'mcp')),
  "target_kind" TEXT NOT NULL CHECK ("target_kind" IN ('film', 'episode')),
  "media_id" INTEGER NOT NULL CHECK (typeof("media_id") = 'integer' AND "media_id" BETWEEN 1 AND 2147483647),
  "item_id" INTEGER NOT NULL CHECK (typeof("item_id") = 'integer' AND "item_id" BETWEEN 1 AND 2147483647),
  "tmdb_id" INTEGER,
  "season_number" INTEGER,
  "episode_number" INTEGER,
  "state" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at_ms" INTEGER NOT NULL CHECK (typeof("created_at_ms") = 'integer' AND "created_at_ms" BETWEEN 1 AND 8640000000000000),
  "updated_at_ms" INTEGER NOT NULL CHECK (typeof("updated_at_ms") = 'integer' AND "updated_at_ms" BETWEEN 1 AND 8640000000000000),
  "claim_digest" TEXT CHECK ("claim_digest" IS NULL OR (length("claim_digest") = 64 AND "claim_digest" NOT GLOB '*[^0-9a-f]*')),
  "dispatch_admitted_at_ms" INTEGER CHECK ("dispatch_admitted_at_ms" IS NULL OR (typeof("dispatch_admitted_at_ms") = 'integer' AND "dispatch_admitted_at_ms" BETWEEN 1 AND 8640000000000000)),
  "native_command_id" INTEGER CHECK ("native_command_id" IS NULL OR (typeof("native_command_id") = 'integer' AND "native_command_id" BETWEEN 1 AND 2147483647)),
  CHECK (
    ("target_kind" = 'film' AND "item_id" = "media_id" AND typeof("tmdb_id") = 'integer' AND "tmdb_id" BETWEEN 1 AND 2147483647 AND "season_number" IS NULL AND "episode_number" IS NULL) OR
    ("target_kind" = 'episode' AND "tmdb_id" IS NULL AND typeof("season_number") = 'integer' AND "season_number" BETWEEN 0 AND 9999 AND typeof("episode_number") = 'integer' AND "episode_number" BETWEEN 1 AND 9999)
  ),
  CHECK (
    ("state" = 'reserved' AND "reason" = 'confirmed-intent' AND "claim_digest" IS NULL) OR
    ("state" = 'dispatching' AND "reason" = 'dispatch-intent' AND "claim_digest" IS NOT NULL) OR
    ("state" = 'accepted' AND "reason" = 'adapter-accepted' AND "claim_digest" IS NOT NULL) OR
    ("state" = 'rejected' AND "reason" = 'adapter-rejected' AND "claim_digest" IS NOT NULL) OR
    ("state" = 'outcome-unknown' AND (
      "reason" = 'restored-uncertain' OR ("claim_digest" IS NOT NULL AND "reason" IN ('ambiguous-response', 'startup-interrupted', 'authorization-changed'))
    )) OR
    ("state" = 'cancelled-before-dispatch' AND "reason" IN ('actor-cancelled', 'startup-reservation') AND "claim_digest" IS NULL)
  ),
  CHECK (
    ("dispatch_admitted_at_ms" IS NULL OR "claim_digest" IS NOT NULL) AND
    ("state" NOT IN ('accepted','rejected') OR "dispatch_admitted_at_ms" IS NOT NULL)
  ),
  CHECK (
    ("state" = 'accepted' AND "operation" = 'targeted-search' AND "native_command_id" IS NOT NULL) OR
    ("native_command_id" IS NULL AND NOT ("state" = 'accepted' AND "operation" = 'targeted-search'))
  )
);
CREATE INDEX "arr_command_intents_creator_id_instance_id_created_at_ms_id_idx"
  ON "arr_command_intents"("creator_id", "instance_id", "created_at_ms", "id");
-- An accepted command does not prove an imported file. Until independent
-- reconciliation exists, even acceptance blocks a new command on that media.
CREATE UNIQUE INDEX "arr_command_unresolved_target_key"
  ON "arr_command_intents"("instance_id", "target_kind", "item_id")
  WHERE "instance_id" IS NOT NULL AND "state" IN ('reserved', 'dispatching', 'accepted', 'outcome-unknown');

CREATE TABLE "arr_command_events" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "command_id" TEXT NOT NULL REFERENCES "arr_command_intents"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "observed_at_ms" INTEGER NOT NULL CHECK (typeof("observed_at_ms") = 'integer' AND "observed_at_ms" BETWEEN 1 AND 8640000000000000),
  "state" TEXT NOT NULL CHECK ("state" IN ('reserved', 'dispatching', 'accepted', 'rejected', 'outcome-unknown', 'cancelled-before-dispatch')),
  "reason" TEXT NOT NULL CHECK ("reason" IN ('confirmed-intent', 'dispatch-intent', 'adapter-accepted', 'adapter-rejected', 'ambiguous-response', 'startup-interrupted', 'authorization-changed', 'restored-uncertain', 'actor-cancelled', 'startup-reservation')),
  "origin" TEXT NOT NULL CHECK ("origin" IN ('actor', 'adapter', 'system')),
  CHECK (
    ("state" = 'reserved' AND "reason" = 'confirmed-intent' AND "origin" = 'actor') OR
    ("state" = 'dispatching' AND "reason" = 'dispatch-intent' AND "origin" = 'actor') OR
    ("state" = 'accepted' AND "reason" = 'adapter-accepted' AND "origin" = 'adapter') OR
    ("state" = 'rejected' AND "reason" = 'adapter-rejected' AND "origin" = 'adapter') OR
    ("state" = 'outcome-unknown' AND (
      ("reason" = 'ambiguous-response' AND "origin" = 'adapter') OR
      ("reason" IN ('startup-interrupted', 'authorization-changed', 'restored-uncertain') AND "origin" = 'system')
    )) OR
    ("state" = 'cancelled-before-dispatch' AND (
      ("reason" = 'actor-cancelled' AND "origin" = 'actor') OR
      ("reason" = 'startup-reservation' AND "origin" = 'system')
    ))
  )
);
CREATE UNIQUE INDEX "arr_command_events_command_id_state_key"
  ON "arr_command_events"("command_id", "state");
CREATE INDEX "arr_command_events_command_id_id_idx"
  ON "arr_command_events"("command_id", "id");

COMMIT;
