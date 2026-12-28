BEGIN IMMEDIATE;
-- Independent opt-in per activation. The grant confers no series addition,
-- search, global/season monitoring or file management authority.
CREATE TABLE arr_episode_monitoring_grants (
  user_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  activation_id TEXT NOT NULL,
  write_epoch TEXT NOT NULL,
  approved_at_ms INTEGER NOT NULL CHECK(approved_at_ms>0),
  PRIMARY KEY(user_id,instance_id),
  FOREIGN KEY(user_id,instance_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY(instance_id) REFERENCES arr_instance_connections(instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX arr_episode_monitoring_grants_instance_idx ON arr_episode_monitoring_grants(instance_id);
CREATE TABLE arr_episode_monitoring_intents (
  id TEXT PRIMARY KEY NOT NULL,
  creator_id TEXT REFERENCES user_accounts(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL,
  write_epoch TEXT NOT NULL,
  revision TEXT NOT NULL CHECK(length(revision)=64 AND revision NOT GLOB '*[^0-9a-f]*'),
  channel TEXT NOT NULL CHECK(channel IN ('web','mcp')),
  series_id INTEGER NOT NULL CHECK(series_id BETWEEN 1 AND 2147483647),
  tvdb_id INTEGER NOT NULL CHECK(tvdb_id BETWEEN 1 AND 2147483647),
  operation TEXT NOT NULL CHECK(operation IN ('add-only','remove-only')),
  include_specials INTEGER NOT NULL CHECK(include_specials IN (0,1)),
  targets_json TEXT NOT NULL CHECK(length(targets_json)<=16384 AND json_valid(targets_json) AND json_type(targets_json)='array' AND json_array_length(targets_json) BETWEEN 1 AND 100),
  changed_ids_json TEXT NOT NULL CHECK(length(changed_ids_json)<=2048 AND json_valid(changed_ids_json) AND json_type(changed_ids_json)='array' AND json_array_length(changed_ids_json) BETWEEN 1 AND json_array_length(targets_json)),
  evidence_digest TEXT NOT NULL CHECK(length(evidence_digest)=64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'),
  expected_observation_digest TEXT NOT NULL CHECK(length(expected_observation_digest)=64 AND expected_observation_digest NOT GLOB '*[^0-9a-f]*'),
  state TEXT NOT NULL CHECK(state IN ('reserved','dispatching','reported','outcome-unknown','change-observed','refused')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','claimed','dispatch-admitted','native-reported','transport-unknown','restored-uncertain','restart-uncertain','authorization-changed','change-observed','revoked-before-dispatch','preflight-refused','interrupted-before-dispatch')),
  created_at_ms INTEGER NOT NULL CHECK(created_at_ms>0),
  updated_at_ms INTEGER NOT NULL CHECK(updated_at_ms>=created_at_ms),
  claim_digest TEXT CHECK(claim_digest IS NULL OR (length(claim_digest)=64 AND claim_digest NOT GLOB '*[^0-9a-f]*')),
  dispatched_at_ms INTEGER CHECK(dispatched_at_ms IS NULL OR dispatched_at_ms>=created_at_ms),
  CHECK((state='dispatching')=(claim_digest IS NOT NULL)),
  CHECK(state NOT IN ('reserved','refused') OR dispatched_at_ms IS NULL),
  CHECK(state NOT IN ('reported','outcome-unknown','change-observed') OR dispatched_at_ms IS NOT NULL),
  CHECK((state='reserved' AND reason='confirmed') OR
        (state='dispatching' AND ((reason='claimed' AND dispatched_at_ms IS NULL) OR (reason='dispatch-admitted' AND dispatched_at_ms IS NOT NULL))) OR
        (state='reported' AND reason='native-reported') OR
        (state='outcome-unknown' AND reason IN ('transport-unknown','restored-uncertain','restart-uncertain','authorization-changed')) OR
        (state='change-observed' AND reason='change-observed') OR
        (state='refused' AND reason IN ('revoked-before-dispatch','preflight-refused','interrupted-before-dispatch')))
);
-- Serialize one unresolved operation per source and TVDB identity across
-- actors/activations. A new review is possible only after exact observation
-- or proof of refusal before dispatch; no blind retry of unknown outcomes.
CREATE UNIQUE INDEX arr_episode_monitoring_pending_guard ON arr_episode_monitoring_intents(instance_id,tvdb_id) WHERE state IN ('reserved','dispatching','reported','outcome-unknown');
CREATE INDEX arr_episode_monitoring_owner_history_idx ON arr_episode_monitoring_intents(creator_id,instance_id,created_at_ms,id);
CREATE TABLE arr_episode_monitoring_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  intent_id TEXT NOT NULL REFERENCES arr_episode_monitoring_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  state TEXT NOT NULL CHECK(state IN ('reserved','dispatching','reported','outcome-unknown','change-observed','refused')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','claimed','dispatch-admitted','native-reported','transport-unknown','restored-uncertain','restart-uncertain','authorization-changed','change-observed','revoked-before-dispatch','preflight-refused','interrupted-before-dispatch'))
);
CREATE INDEX arr_episode_monitoring_events_intent_idx ON arr_episode_monitoring_events(intent_id,id);
CREATE TRIGGER arr_episode_monitoring_identity_guard BEFORE UPDATE ON arr_episode_monitoring_intents
WHEN NEW.id IS NOT OLD.id OR (NEW.creator_id IS NOT OLD.creator_id AND NEW.creator_id IS NOT NULL) OR (NEW.instance_id IS NOT OLD.instance_id AND NEW.instance_id IS NOT NULL) OR NEW.activation_id IS NOT OLD.activation_id OR NEW.write_epoch IS NOT OLD.write_epoch OR NEW.revision IS NOT OLD.revision OR NEW.channel IS NOT OLD.channel OR NEW.series_id IS NOT OLD.series_id OR NEW.tvdb_id IS NOT OLD.tvdb_id OR NEW.operation IS NOT OLD.operation OR NEW.include_specials IS NOT OLD.include_specials OR NEW.targets_json IS NOT OLD.targets_json OR NEW.changed_ids_json IS NOT OLD.changed_ids_json OR NEW.evidence_digest IS NOT OLD.evidence_digest OR NEW.expected_observation_digest IS NOT OLD.expected_observation_digest OR NEW.created_at_ms IS NOT OLD.created_at_ms OR NEW.updated_at_ms<OLD.updated_at_ms OR (OLD.dispatched_at_ms IS NOT NULL AND NEW.dispatched_at_ms IS NOT OLD.dispatched_at_ms) OR (OLD.claim_digest IS NOT NULL AND NEW.claim_digest IS NOT NULL AND NEW.claim_digest IS NOT OLD.claim_digest)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_IDENTITY'); END;
CREATE TRIGGER arr_episode_monitoring_insert_guard BEFORE INSERT ON arr_episode_monitoring_intents
WHEN NEW.state!='reserved' OR NEW.reason!='confirmed' OR NEW.claim_digest IS NOT NULL OR NEW.dispatched_at_ms IS NOT NULL
BEGIN SELECT RAISE(ABORT,'INVALID_EPISODE_MONITORING_INITIAL_STATE'); END;
CREATE TRIGGER arr_episode_monitoring_state_guard BEFORE UPDATE OF state ON arr_episode_monitoring_intents
WHEN NOT (NEW.state=OLD.state OR (OLD.state='reserved' AND NEW.state IN ('dispatching','refused')) OR (OLD.state='dispatching' AND ((OLD.dispatched_at_ms IS NULL AND NEW.state='refused') OR (OLD.dispatched_at_ms IS NOT NULL AND NEW.state IN ('reported','outcome-unknown')))) OR (OLD.state='reported' AND NEW.state IN ('change-observed','outcome-unknown')) OR (OLD.state='outcome-unknown' AND NEW.state='change-observed'))
BEGIN SELECT RAISE(ABORT,'INVALID_EPISODE_MONITORING_TRANSITION'); END;
CREATE TRIGGER arr_episode_monitoring_intent_no_delete BEFORE DELETE ON arr_episode_monitoring_intents BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_RECEIPT'); END;
CREATE TRIGGER arr_episode_monitoring_event_no_update BEFORE UPDATE ON arr_episode_monitoring_events BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_EVENT'); END;
CREATE TRIGGER arr_episode_monitoring_event_no_delete BEFORE DELETE ON arr_episode_monitoring_events BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_EVENT'); END;
CREATE TRIGGER arr_episode_monitoring_audit_insert AFTER INSERT ON arr_episode_monitoring_intents
BEGIN INSERT INTO arr_episode_monitoring_events(intent_id,observed_at_ms,state,reason) VALUES(NEW.id,NEW.updated_at_ms,NEW.state,NEW.reason); END;
CREATE TRIGGER arr_episode_monitoring_audit_update AFTER UPDATE OF state,reason,dispatched_at_ms ON arr_episode_monitoring_intents
WHEN NEW.state IS NOT OLD.state OR NEW.reason IS NOT OLD.reason OR NEW.dispatched_at_ms IS NOT OLD.dispatched_at_ms
BEGIN INSERT INTO arr_episode_monitoring_events(intent_id,observed_at_ms,state,reason) VALUES(NEW.id,NEW.updated_at_ms,NEW.state,NEW.reason); END;
CREATE TRIGGER arr_episode_monitoring_grant_activation_guard BEFORE INSERT ON arr_episode_monitoring_grants
WHEN NOT EXISTS(SELECT 1 FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id WHERE c.instance_id=NEW.instance_id AND c.activation_id=NEW.activation_id AND i.is_enabled=1 AND i.kind='sonarr' AND c.version='4.0.20.3014' AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id))
BEGIN SELECT RAISE(ABORT,'INVALID_EPISODE_MONITORING_GRANT_ACTIVATION'); END;
CREATE TRIGGER arr_episode_monitoring_grant_no_update BEFORE UPDATE ON arr_episode_monitoring_grants
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_EPISODE_MONITORING_GRANT'); END;
CREATE TRIGGER arr_episode_monitoring_grant_revoke AFTER DELETE ON arr_episode_monitoring_grants
BEGIN
  UPDATE arr_episode_monitoring_intents
    SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
      reason=CASE WHEN dispatched_at_ms IS NULL THEN 'revoked-before-dispatch' ELSE 'authorization-changed' END,
      claim_digest=NULL,updated_at_ms=max(updated_at_ms,CAST(unixepoch('subsec')*1000 AS INTEGER))
    WHERE instance_id=OLD.instance_id AND creator_id=OLD.user_id AND write_epoch=OLD.write_epoch AND state IN ('reserved','dispatching','reported');
END;
COMMIT;
