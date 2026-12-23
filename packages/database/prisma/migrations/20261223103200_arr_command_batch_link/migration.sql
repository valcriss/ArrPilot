-- A grouped manual request produces separately verified singleton receipts.
-- Preserve the exact confirmed group reference/position, never infer a wider
-- target or resume a partially attempted batch.
BEGIN IMMEDIATE;
ALTER TABLE arr_command_intents ADD COLUMN batch_ref TEXT;
ALTER TABLE arr_command_intents ADD COLUMN batch_position INTEGER;
ALTER TABLE arr_command_intents ADD COLUMN batch_size INTEGER CHECK (
 (batch_ref IS NULL AND batch_position IS NULL AND batch_size IS NULL)
 OR (batch_ref IS NOT NULL AND batch_position IS NOT NULL AND batch_size IS NOT NULL
 AND length(batch_ref)=36 AND batch_ref<>id
 AND typeof(batch_position)='integer' AND typeof(batch_size)='integer'
 AND batch_size BETWEEN 2 AND 25 AND batch_position BETWEEN 1 AND batch_size
 AND operation='targeted-search' AND source_activation_id IS NOT NULL AND targeted_write_epoch IS NOT NULL)
);
CREATE UNIQUE INDEX "arr_command_batch_position_key"
 ON "arr_command_intents"("creator_id","instance_id","batch_ref","batch_position")
 WHERE "creator_id" IS NOT NULL AND "instance_id" IS NOT NULL AND "batch_ref" IS NOT NULL;
COMMIT;
