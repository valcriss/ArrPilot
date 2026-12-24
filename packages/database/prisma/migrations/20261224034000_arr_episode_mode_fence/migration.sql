BEGIN IMMEDIATE;
-- Durable child binding, immutable even if a process restarts between steps.
-- An absent second child is never interpreted as an authorization to replay.
CREATE TABLE arr_episode_mode_steps (
  intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_episode_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  review_id TEXT NOT NULL CHECK(length(review_id)=36),
  step INTEGER NOT NULL CHECK(step IN (1,2)),
  decision_digest TEXT NOT NULL CHECK(length(decision_digest)=64 AND decision_digest NOT GLOB '*[^0-9a-f]*'),
  before_observation_digest TEXT NOT NULL CHECK(length(before_observation_digest)=64 AND before_observation_digest NOT GLOB '*[^0-9a-f]*'),
  prior_intent_id TEXT REFERENCES arr_episode_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK((step=1 AND prior_intent_id IS NULL) OR (step=2 AND prior_intent_id IS NOT NULL AND prior_intent_id!=intent_id))
);
CREATE UNIQUE INDEX arr_episode_mode_steps_review_step_idx ON arr_episode_mode_steps(review_id,step);
CREATE INDEX arr_episode_mode_steps_prior_idx ON arr_episode_mode_steps(prior_intent_id);
CREATE TRIGGER arr_episode_mode_step_insert_guard BEFORE INSERT ON arr_episode_mode_steps
WHEN NOT EXISTS (
  SELECT 1 FROM arr_episode_monitoring_intents i
  WHERE i.id=NEW.intent_id AND i.state='reserved' AND i.creator_id IS NOT NULL AND i.instance_id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM arr_episode_monitoring_reversals r WHERE r.undo_intent_id=i.id)
  AND (NEW.step=1 OR (
    i.operation='add-only' AND EXISTS (
      SELECT 1 FROM arr_episode_mode_steps p JOIN arr_episode_monitoring_intents j ON j.id=p.intent_id
      WHERE p.intent_id=NEW.prior_intent_id AND p.review_id=NEW.review_id AND p.step=1
      AND p.decision_digest=NEW.decision_digest AND j.state='change-observed' AND j.operation='remove-only'
      AND j.creator_id=i.creator_id AND j.instance_id=i.instance_id AND j.activation_id=i.activation_id
      AND j.write_epoch=i.write_epoch AND j.revision=i.revision AND j.channel=i.channel
      AND j.series_id=i.series_id AND j.tvdb_id=i.tvdb_id
      AND j.expected_observation_digest=NEW.before_observation_digest
    )
  ))
)
BEGIN SELECT RAISE(ABORT,'INVALID_EPISODE_MODE_STEP'); END;
CREATE TRIGGER arr_episode_mode_step_no_update BEFORE UPDATE ON arr_episode_mode_steps
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MODE_STEP'); END;
CREATE TRIGGER arr_episode_mode_step_no_delete BEFORE DELETE ON arr_episode_mode_steps
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MODE_STEP'); END;
COMMIT;
