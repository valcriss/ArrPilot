BEGIN IMMEDIATE;
-- The inverse is a new intent; an original receipt is never rewritten or erased.
CREATE TABLE arr_episode_monitoring_reversals (
  undo_intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_episode_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  original_intent_id TEXT NOT NULL REFERENCES arr_episode_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK(undo_intent_id!=original_intent_id)
);
CREATE INDEX arr_episode_monitoring_reversals_original_idx ON arr_episode_monitoring_reversals(original_intent_id);
CREATE TRIGGER arr_episode_monitoring_reversal_insert_guard BEFORE INSERT ON arr_episode_monitoring_reversals
WHEN NOT EXISTS (
  SELECT 1 FROM arr_episode_monitoring_intents u JOIN arr_episode_monitoring_intents o
  ON o.id=NEW.original_intent_id
  WHERE u.id=NEW.undo_intent_id AND u.state='reserved' AND o.state='change-observed'
  AND u.creator_id IS NOT NULL AND u.creator_id=o.creator_id
  AND u.instance_id IS NOT NULL AND u.instance_id=o.instance_id
  AND u.activation_id=o.activation_id AND u.write_epoch=o.write_epoch AND u.revision=o.revision
  AND u.series_id=o.series_id AND u.tvdb_id=o.tvdb_id
  AND u.operation!=o.operation AND u.changed_ids_json=o.changed_ids_json
  AND u.created_at_ms>=o.created_at_ms AND u.created_at_ms-o.created_at_ms<=2592000000
)
BEGIN SELECT RAISE(ABORT,'INVALID_EPISODE_MONITORING_REVERSAL'); END;
CREATE TRIGGER arr_episode_monitoring_reversal_no_update BEFORE UPDATE ON arr_episode_monitoring_reversals
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_REVERSAL'); END;
CREATE TRIGGER arr_episode_monitoring_reversal_no_delete BEFORE DELETE ON arr_episode_monitoring_reversals
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_REVERSAL'); END;
COMMIT;
