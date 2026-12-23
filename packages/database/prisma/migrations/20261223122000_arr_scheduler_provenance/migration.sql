-- Separate persistent scheduler consent and run ownership. A prepared Web/MCP
-- session proof is never reusable as worker authorization. Preserve all exact
-- interactive receipts, events and their global target-conflict index.
BEGIN IMMEDIATE;
CREATE TABLE "arr_scheduled_search_rules" (
 "id" TEXT NOT NULL PRIMARY KEY CHECK(length("id")=36),
 "draft_id" TEXT NOT NULL UNIQUE REFERENCES "arr_scheduled_search_drafts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "activation_id" TEXT NOT NULL CHECK(length("activation_id")=36),
 "write_epoch" TEXT NOT NULL CHECK(length("write_epoch")=36),
 "draft_version" INTEGER NOT NULL CHECK(typeof("draft_version")='integer' AND "draft_version"=1),
 "configuration_digest" TEXT NOT NULL CHECK(length("configuration_digest")=64 AND "configuration_digest" NOT GLOB '*[^0-9a-f]*'),
 "approved_at_ms" INTEGER NOT NULL CHECK(typeof("approved_at_ms")='integer' AND "approved_at_ms" BETWEEN 1 AND 8640000000000000),
 "updated_at_ms" INTEGER NOT NULL CHECK(typeof("updated_at_ms")='integer' AND "updated_at_ms" BETWEEN "approved_at_ms" AND 8640000000000000),
 "next_run_ms" INTEGER CHECK("next_run_ms" IS NULL OR (typeof("next_run_ms")='integer' AND "next_run_ms" BETWEEN 1 AND 8640000000000000)),
 "status" TEXT NOT NULL CHECK("status" IN ('enabled','suspended','cancelled','completed')),
 "reason" TEXT NOT NULL CHECK("reason" IN ('approved','cycle-finished','maintenance','source-unavailable','authorization-changed','profile-changed','command-hold','uncertain','interrupted','restored','operator-cancelled','target-achieved','quota','invalid-evidence')),
 "failure_count" INTEGER NOT NULL DEFAULT 0 CHECK(typeof("failure_count")='integer' AND "failure_count" BETWEEN 0 AND 12),
 CHECK (("status"='enabled' AND "next_run_ms" IS NOT NULL AND "reason" IN ('approved','cycle-finished','quota'))
  OR ("status"='suspended' AND "reason" IN ('maintenance','source-unavailable','authorization-changed','profile-changed','command-hold','uncertain','interrupted','restored','target-achieved','invalid-evidence')
      AND (("reason" IN ('maintenance','source-unavailable') AND "next_run_ms" IS NOT NULL) OR ("reason" NOT IN ('maintenance','source-unavailable') AND "next_run_ms" IS NULL)))
  OR ("status"='cancelled' AND "reason"='operator-cancelled' AND "next_run_ms" IS NULL)
  OR ("status"='completed' AND "reason"='target-achieved' AND "next_run_ms" IS NULL))
);
CREATE INDEX "arr_scheduled_search_rules_due_idx" ON "arr_scheduled_search_rules"("status","next_run_ms","id");
CREATE TABLE "arr_scheduled_search_rule_events" (
 "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
 "rule_id" TEXT NOT NULL REFERENCES "arr_scheduled_search_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "observed_at_ms" INTEGER NOT NULL CHECK(typeof("observed_at_ms")='integer' AND "observed_at_ms" BETWEEN 1 AND 8640000000000000),
 "status" TEXT NOT NULL CHECK("status" IN ('enabled','suspended','cancelled','completed')),
 "reason" TEXT NOT NULL CHECK("reason" IN ('approved','cycle-finished','maintenance','source-unavailable','authorization-changed','profile-changed','command-hold','uncertain','interrupted','restored','operator-cancelled','target-achieved','quota','invalid-evidence')),
 "origin" TEXT NOT NULL CHECK("origin" IN ('actor','scheduler','system'))
);
CREATE INDEX "arr_scheduled_search_rule_events_rule_idx" ON "arr_scheduled_search_rule_events"("rule_id","id");
CREATE TABLE "arr_scheduled_search_runs" (
 "id" TEXT NOT NULL PRIMARY KEY CHECK(length("id")=36),
 "rule_id" TEXT NOT NULL REFERENCES "arr_scheduled_search_rules"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "due_at_ms" INTEGER NOT NULL CHECK(typeof("due_at_ms")='integer' AND "due_at_ms" BETWEEN 1 AND 8640000000000000),
 "started_at_ms" INTEGER NOT NULL CHECK(typeof("started_at_ms")='integer' AND "started_at_ms" BETWEEN "due_at_ms" AND 8640000000000000),
 "finished_at_ms" INTEGER CHECK("finished_at_ms" IS NULL OR (typeof("finished_at_ms")='integer' AND "finished_at_ms" BETWEEN "started_at_ms" AND 8640000000000000)),
 "claim_digest" TEXT NOT NULL CHECK(length("claim_digest")=64 AND "claim_digest" NOT GLOB '*[^0-9a-f]*'),
 "state" TEXT NOT NULL CHECK("state" IN ('claimed','completed','deferred','suspended','uncertain')),
 "reason" TEXT NOT NULL CHECK("reason" IN ('admitted','cycle-finished','quota','maintenance','source-unavailable','authorization-changed','profile-changed','command-hold','uncertain','interrupted','restored','operator-cancelled','target-achieved','invalid-evidence')),
 CHECK (("state"='claimed' AND "reason"='admitted' AND "finished_at_ms" IS NULL)
     OR ("state"<>'claimed' AND "reason"<>'admitted' AND "finished_at_ms" IS NOT NULL)),
 UNIQUE ("rule_id","due_at_ms")
);
CREATE UNIQUE INDEX "arr_scheduled_search_runs_one_source" ON "arr_scheduled_search_runs"("instance_id") WHERE "instance_id" IS NOT NULL AND "state"='claimed';
CREATE INDEX "arr_scheduled_search_runs_rule_idx" ON "arr_scheduled_search_runs"("rule_id","started_at_ms","id");
CREATE TABLE "arr_command_intents_next" (
  "id" TEXT NOT NULL PRIMARY KEY CHECK (length("id") = 36),
  "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  "operation" TEXT NOT NULL CHECK ("operation" IN ('release-grab', 'targeted-search')),
  "channel" TEXT NOT NULL CHECK ("channel" IN ('web', 'mcp', 'scheduler')),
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
  "native_command_id" INTEGER CHECK ("native_command_id" IS NULL OR (typeof("native_command_id") = 'integer' AND "native_command_id" BETWEEN 1 AND 2147483647)), source_activation_id TEXT
  CHECK (source_activation_id IS NULL OR length(source_activation_id) = 36), "targeted_write_epoch" TEXT CHECK(targeted_write_epoch IS NULL OR length(targeted_write_epoch)=36), reconciled_status TEXT, reconciled_queued_at_ms INTEGER, reconciled_observed_at_ms INTEGER, reconciled_at_ms INTEGER CHECK (
  (reconciled_at_ms IS NULL AND reconciled_status IS NULL
    AND reconciled_queued_at_ms IS NULL AND reconciled_observed_at_ms IS NULL)
  OR (reconciled_at_ms IS NOT NULL AND reconciled_status IS NOT NULL
    AND reconciled_queued_at_ms IS NOT NULL AND reconciled_observed_at_ms IS NOT NULL
    AND state='accepted' AND operation='targeted-search'
    AND source_activation_id IS NOT NULL AND native_command_id IS NOT NULL
    AND dispatch_admitted_at_ms IS NOT NULL
    AND reconciled_status IN ('completed','failed','aborted','cancelled')
    AND typeof(reconciled_at_ms)='integer'
    AND typeof(reconciled_queued_at_ms)='integer'
    AND typeof(reconciled_observed_at_ms)='integer'
    AND reconciled_queued_at_ms BETWEEN 1 AND 8640000000000000
    AND reconciled_observed_at_ms BETWEEN updated_at_ms AND 8640000000000000
    AND reconciled_at_ms BETWEEN reconciled_observed_at_ms AND 8640000000000000
    AND reconciled_queued_at_ms BETWEEN dispatch_admitted_at_ms-120000 AND updated_at_ms+120000)
), batch_ref TEXT, batch_position INTEGER, batch_size INTEGER CHECK (
 (batch_ref IS NULL AND batch_position IS NULL AND batch_size IS NULL)
 OR (batch_ref IS NOT NULL AND batch_position IS NOT NULL AND batch_size IS NOT NULL
 AND length(batch_ref)=36 AND batch_ref<>id
 AND typeof(batch_position)='integer' AND typeof(batch_size)='integer'
 AND batch_size BETWEEN 2 AND 25 AND batch_position BETWEEN 1 AND batch_size
 AND operation='targeted-search' AND source_activation_id IS NOT NULL AND targeted_write_epoch IS NOT NULL)
),
  "scheduler_run_id" TEXT REFERENCES "arr_scheduled_search_runs"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (
    ("channel" IN ('web','mcp') AND "scheduler_run_id" IS NULL)
    OR ("channel"='scheduler' AND "operation"='targeted-search' AND "scheduler_run_id" IS NOT NULL
       AND "source_activation_id" IS NOT NULL AND "targeted_write_epoch" IS NOT NULL
       AND "batch_ref" IS NULL)
  ),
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
CREATE TABLE "arr_command_events_next" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "command_id" TEXT NOT NULL REFERENCES "arr_command_intents_next"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  "observed_at_ms" INTEGER NOT NULL CHECK (typeof("observed_at_ms") = 'integer' AND "observed_at_ms" BETWEEN 1 AND 8640000000000000),
  "state" TEXT NOT NULL CHECK ("state" IN ('reserved', 'dispatching', 'accepted', 'rejected', 'outcome-unknown', 'cancelled-before-dispatch')),
  "reason" TEXT NOT NULL CHECK ("reason" IN ('confirmed-intent', 'dispatch-intent', 'adapter-accepted', 'adapter-rejected', 'ambiguous-response', 'startup-interrupted', 'authorization-changed', 'restored-uncertain', 'actor-cancelled', 'startup-reservation')),
  "origin" TEXT NOT NULL CHECK ("origin" IN ('actor', 'scheduler', 'adapter', 'system')),
  CHECK (
    ("state" = 'reserved' AND "reason" = 'confirmed-intent' AND "origin" IN ('actor','scheduler')) OR
    ("state" = 'dispatching' AND "reason" = 'dispatch-intent' AND "origin" IN ('actor','scheduler')) OR
    ("state" = 'accepted' AND "reason" = 'adapter-accepted' AND "origin" = 'adapter') OR
    ("state" = 'rejected' AND "reason" = 'adapter-rejected' AND "origin" = 'adapter') OR
    ("state" = 'outcome-unknown' AND (
      ("reason" = 'ambiguous-response' AND "origin" = 'adapter') OR
      ("reason" IN ('startup-interrupted', 'authorization-changed', 'restored-uncertain') AND "origin" = 'system')
    )) OR
    ("state" = 'cancelled-before-dispatch' AND (
      ("reason" = 'actor-cancelled' AND "origin" IN ('actor','scheduler')) OR
      ("reason" = 'startup-reservation' AND "origin" = 'system')
    ))
  )
);

INSERT INTO "arr_command_intents_next"("id","creator_id","instance_id","operation","channel","target_kind","media_id","item_id","tmdb_id","season_number","episode_number","state","reason","created_at_ms","updated_at_ms","claim_digest","dispatch_admitted_at_ms","native_command_id","source_activation_id","targeted_write_epoch","reconciled_status","reconciled_queued_at_ms","reconciled_observed_at_ms","reconciled_at_ms","batch_ref","batch_position","batch_size") SELECT "id","creator_id","instance_id","operation","channel","target_kind","media_id","item_id","tmdb_id","season_number","episode_number","state","reason","created_at_ms","updated_at_ms","claim_digest","dispatch_admitted_at_ms","native_command_id","source_activation_id","targeted_write_epoch","reconciled_status","reconciled_queued_at_ms","reconciled_observed_at_ms","reconciled_at_ms","batch_ref","batch_position","batch_size" FROM "arr_command_intents";
INSERT INTO "arr_command_events_next"("id","command_id","observed_at_ms","state","reason","origin") SELECT "id","command_id","observed_at_ms","state","reason","origin" FROM "arr_command_events";
CREATE TEMP TABLE scheduler_event_sequence AS SELECT seq FROM sqlite_sequence WHERE name='arr_command_events';
DROP TABLE "arr_command_events";
DROP TABLE "arr_command_intents";
ALTER TABLE "arr_command_intents_next" RENAME TO "arr_command_intents";
ALTER TABLE "arr_command_events_next" RENAME TO "arr_command_events";
UPDATE sqlite_sequence SET seq=MAX(seq,COALESCE((SELECT seq FROM scheduler_event_sequence),seq)) WHERE name='arr_command_events';
INSERT INTO sqlite_sequence(name,seq) SELECT 'arr_command_events',seq FROM scheduler_event_sequence
 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='arr_command_events');
DROP TABLE scheduler_event_sequence;
CREATE UNIQUE INDEX "arr_command_batch_position_key"
 ON "arr_command_intents"("creator_id","instance_id","batch_ref","batch_position")
 WHERE "creator_id" IS NOT NULL AND "instance_id" IS NOT NULL AND "batch_ref" IS NOT NULL;
CREATE INDEX "arr_command_events_command_id_id_idx"
  ON "arr_command_events"("command_id", "id");
CREATE UNIQUE INDEX "arr_command_events_command_id_state_key"
  ON "arr_command_events"("command_id", "state");
CREATE INDEX "arr_command_intents_creator_id_instance_id_created_at_ms_id_idx"
  ON "arr_command_intents"("creator_id", "instance_id", "created_at_ms", "id");
CREATE INDEX "arr_command_target_updated_at_idx"
 ON "arr_command_intents"("instance_id", "target_kind", "item_id", "updated_at_ms");
CREATE UNIQUE INDEX "arr_command_unresolved_target_key"
 ON "arr_command_intents"("instance_id", "target_kind", "item_id")
 WHERE "instance_id" IS NOT NULL AND "state" IN ('reserved', 'dispatching', 'accepted', 'outcome-unknown') AND "reconciled_at_ms" IS NULL;
CREATE UNIQUE INDEX "arr_command_scheduler_target_key" ON "arr_command_intents"("scheduler_run_id","target_kind","item_id") WHERE "scheduler_run_id" IS NOT NULL;
CREATE INDEX "arr_command_scheduler_quota_idx" ON "arr_command_intents"("channel","instance_id","created_at_ms");
-- SQL guards assert scheduler provenance and the exact immutable draft
-- identity at insertion, independently from the application admission.
CREATE TRIGGER "arr_command_scheduler_identity_guard" BEFORE INSERT ON "arr_command_intents"
WHEN NEW.channel='scheduler' AND NOT EXISTS (
 SELECT 1 FROM arr_scheduled_search_runs run
 JOIN arr_scheduled_search_rules rule ON rule.id=run.rule_id
 JOIN arr_scheduled_search_drafts draft ON draft.id=rule.draft_id
 JOIN arr_scheduled_search_draft_targets target ON target.draft_id=draft.id
 JOIN user_accounts owner ON owner.id=rule.creator_id AND owner.is_active=1
 JOIN roles role ON role.key=owner.role_key AND role.is_builtin=1 AND role.key IN ('administrator','user')
 JOIN arr_instances source ON source.id=rule.instance_id AND source.is_enabled=1
 JOIN arr_instance_connections connection ON connection.instance_id=source.id AND connection.activation_id=rule.activation_id
 JOIN arr_instance_grants grant_row ON grant_row.user_id=owner.id AND grant_row.instance_id=source.id AND grant_row.level='write'
 JOIN arr_targeted_search_grants grant_epoch ON grant_epoch.user_id=owner.id AND grant_epoch.instance_id=source.id
   AND grant_epoch.activation_id=rule.activation_id AND grant_epoch.write_epoch=rule.write_epoch
 JOIN arr_command_ledger_state gate ON gate.id=1 AND gate.write_hold=0 AND gate.hold_reason='fresh'
 WHERE run.id=NEW.scheduler_run_id AND run.state='claimed'
 AND run.creator_id=NEW.creator_id AND run.instance_id=NEW.instance_id
 AND rule.creator_id=NEW.creator_id AND rule.instance_id=NEW.instance_id
 AND rule.status='enabled' AND rule.activation_id=NEW.source_activation_id
 AND rule.write_epoch=NEW.targeted_write_epoch
 AND draft.status='draft' AND draft.version=rule.draft_version
 AND target.target_kind=NEW.target_kind AND target.media_id=NEW.media_id AND target.item_id=NEW.item_id
 AND target.tmdb_id IS NEW.tmdb_id AND target.season_number IS NEW.season_number
 AND target.episode_number IS NEW.episode_number
)
BEGIN SELECT RAISE(ABORT,'invalid scheduler provenance'); END;

CREATE TRIGGER "arr_command_scheduler_identity_immutable" BEFORE UPDATE OF channel,scheduler_run_id,operation,target_kind,media_id,item_id,tmdb_id,season_number,episode_number,source_activation_id,targeted_write_epoch ON "arr_command_intents"
WHEN (OLD.channel='scheduler' OR NEW.channel='scheduler') AND (
 NEW.channel IS NOT OLD.channel OR NEW.scheduler_run_id IS NOT OLD.scheduler_run_id OR NEW.operation IS NOT OLD.operation
 OR NEW.target_kind IS NOT OLD.target_kind OR NEW.media_id IS NOT OLD.media_id OR NEW.item_id IS NOT OLD.item_id
 OR NEW.tmdb_id IS NOT OLD.tmdb_id OR NEW.season_number IS NOT OLD.season_number OR NEW.episode_number IS NOT OLD.episode_number
 OR NEW.source_activation_id IS NOT OLD.source_activation_id OR NEW.targeted_write_epoch IS NOT OLD.targeted_write_epoch)
BEGIN SELECT RAISE(ABORT,'immutable scheduler provenance'); END;
CREATE TRIGGER "arr_command_event_origin_guard" BEFORE INSERT ON "arr_command_events"
WHEN (NEW.state IN ('reserved','dispatching') AND NEW.origin <>
 (SELECT CASE WHEN channel='scheduler' THEN 'scheduler' ELSE 'actor' END FROM arr_command_intents WHERE id=NEW.command_id))
 OR (NEW.origin='scheduler' AND NEW.state NOT IN ('reserved','dispatching'))
BEGIN SELECT RAISE(ABORT,'invalid command event provenance'); END;
-- Administrative maintenance windows use absolute UTC instants and explicit
-- fixed recurrence, with a bounded lifetime. Cancellation is retained.
CREATE TABLE "arr_scheduler_maintenance_windows" (
 "id" TEXT PRIMARY KEY NOT NULL,
 "instance_id" TEXT REFERENCES "arr_instances"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "creator_id" TEXT REFERENCES "user_accounts"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
 "created_at_ms" INTEGER NOT NULL CHECK("created_at_ms">0),
 "starts_at_ms" INTEGER NOT NULL CHECK("starts_at_ms">="created_at_ms"),
 "duration_ms" INTEGER NOT NULL CHECK("duration_ms" BETWEEN 60000 AND 86400000),
 "repeat_ms" INTEGER NOT NULL CHECK("repeat_ms" IN (0,86400000,604800000) AND ("repeat_ms"=0 OR "duration_ms"<"repeat_ms")),
 "ends_at_ms" INTEGER NOT NULL CHECK("ends_at_ms">="starts_at_ms"+"duration_ms" AND "ends_at_ms"<="starts_at_ms"+31622400000 AND ("repeat_ms"<>0 OR "ends_at_ms"="starts_at_ms"+"duration_ms")),
 "cancelled_at_ms" INTEGER CHECK("cancelled_at_ms" IS NULL OR "cancelled_at_ms">="created_at_ms")
);
CREATE INDEX "arr_scheduler_maintenance_source_idx" ON "arr_scheduler_maintenance_windows"("instance_id","starts_at_ms","ends_at_ms");
COMMIT;
