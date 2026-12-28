BEGIN IMMEDIATE;
-- The inverse is a new intent; an original receipt is never rewritten or erased.
CREATE TABLE arr_movie_monitoring_reversals (
  undo_intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_movie_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  original_intent_id TEXT NOT NULL REFERENCES arr_movie_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK(undo_intent_id!=original_intent_id)
);
CREATE INDEX arr_movie_monitoring_reversals_original_idx ON arr_movie_monitoring_reversals(original_intent_id);
CREATE TRIGGER arr_movie_monitoring_reversal_insert_guard BEFORE INSERT ON arr_movie_monitoring_reversals
WHEN NOT EXISTS (
  SELECT 1 FROM arr_movie_monitoring_intents u JOIN arr_movie_monitoring_intents o
  ON o.id=NEW.original_intent_id
  WHERE u.id=NEW.undo_intent_id AND u.state='reserved' AND o.state='change-observed'
  AND u.creator_id IS NOT NULL AND u.creator_id=o.creator_id
  AND u.instance_id IS NOT NULL AND u.instance_id=o.instance_id
  AND u.activation_id=o.activation_id AND u.write_epoch=o.write_epoch AND u.revision=o.revision
  AND u.native_movie_id=o.native_movie_id AND u.tmdb_id=o.tmdb_id
  AND u.before_monitored=o.monitored AND u.monitored=o.before_monitored
  AND u.created_at_ms>=o.created_at_ms AND u.created_at_ms-o.created_at_ms<=2592000000
)
BEGIN SELECT RAISE(ABORT,'INVALID_MOVIE_MONITORING_REVERSAL'); END;
CREATE TRIGGER arr_movie_monitoring_reversal_no_update BEFORE UPDATE ON arr_movie_monitoring_reversals
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MOVIE_MONITORING_REVERSAL'); END;
CREATE TRIGGER arr_movie_monitoring_reversal_no_delete BEFORE DELETE ON arr_movie_monitoring_reversals
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MOVIE_MONITORING_REVERSAL'); END;
COMMIT;
