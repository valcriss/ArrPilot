-- A positive, independently observed terminal native command does not prove
-- transfer or file presence. Preserve the accepted receipt and its events.
-- Missing, ambiguous and unknown outcomes remain blocking.
BEGIN IMMEDIATE;
ALTER TABLE arr_command_intents ADD COLUMN reconciled_status TEXT;
ALTER TABLE arr_command_intents ADD COLUMN reconciled_queued_at_ms INTEGER;
ALTER TABLE arr_command_intents ADD COLUMN reconciled_observed_at_ms INTEGER;
ALTER TABLE arr_command_intents ADD COLUMN reconciled_at_ms INTEGER CHECK (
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
);
DROP INDEX arr_command_unresolved_target_key;
CREATE UNIQUE INDEX "arr_command_unresolved_target_key"
 ON "arr_command_intents"("instance_id", "target_kind", "item_id")
 WHERE "instance_id" IS NOT NULL AND "state" IN ('reserved', 'dispatching', 'accepted', 'outcome-unknown') AND "reconciled_at_ms" IS NULL;
CREATE INDEX "arr_command_target_updated_at_idx"
 ON "arr_command_intents"("instance_id", "target_kind", "item_id", "updated_at_ms");
COMMIT;
