BEGIN IMMEDIATE;
-- Independent policy opt-in per activation: no episode, global series, future-season policy, addition, search or file management authority.
CREATE TABLE arr_season_policy_grants (
  user_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  activation_id TEXT NOT NULL,
  write_epoch TEXT NOT NULL,
  approved_at_ms INTEGER NOT NULL CHECK(approved_at_ms>0),
  PRIMARY KEY(user_id,instance_id),
  FOREIGN KEY(user_id,instance_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY(instance_id) REFERENCES arr_instance_connections(instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX arr_season_policy_grants_instance_idx ON arr_season_policy_grants(instance_id);
CREATE TABLE arr_season_policy_intents (
  id TEXT PRIMARY KEY NOT NULL,
  creator_id TEXT REFERENCES user_accounts(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL,
  write_epoch TEXT NOT NULL,
  revision TEXT NOT NULL CHECK(length(revision)=64 AND revision NOT GLOB '*[^0-9a-f]*'),
  channel TEXT NOT NULL CHECK(channel IN ('web','mcp')),
  series_id INTEGER NOT NULL CHECK(series_id BETWEEN 1 AND 2147483647),
  tvdb_id INTEGER NOT NULL CHECK(tvdb_id BETWEEN 1 AND 2147483647),
  season_number INTEGER NOT NULL CHECK(typeof(season_number)='integer' AND season_number BETWEEN 0 AND 999),
  before_enabled INTEGER NOT NULL CHECK(before_enabled IN (0,1)),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1) AND enabled!=before_enabled),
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
-- Serialize one unresolved operation per source and TVDB or native identity across
-- actors/activations. A new review is possible only after exact observation
-- or proof of refusal before dispatch; no blind retry of unknown outcomes.
CREATE UNIQUE INDEX arr_season_policy_pending_guard ON arr_season_policy_intents(instance_id,tvdb_id) WHERE state IN ('reserved','dispatching','reported','outcome-unknown');
CREATE UNIQUE INDEX arr_season_policy_native_pending_guard ON arr_season_policy_intents(instance_id,series_id) WHERE state IN ('reserved','dispatching','reported','outcome-unknown');
CREATE INDEX arr_season_policy_owner_history_idx ON arr_season_policy_intents(creator_id,instance_id,created_at_ms,id);
CREATE TABLE arr_season_policy_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  intent_id TEXT NOT NULL REFERENCES arr_season_policy_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  state TEXT NOT NULL CHECK(state IN ('reserved','dispatching','reported','outcome-unknown','change-observed','refused')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','claimed','dispatch-admitted','native-reported','transport-unknown','restored-uncertain','restart-uncertain','authorization-changed','change-observed','revoked-before-dispatch','preflight-refused','interrupted-before-dispatch'))
);
CREATE INDEX arr_season_policy_events_intent_idx ON arr_season_policy_events(intent_id,id);
CREATE TRIGGER arr_season_policy_identity_guard BEFORE UPDATE ON arr_season_policy_intents
WHEN NEW.id IS NOT OLD.id OR (NEW.creator_id IS NOT OLD.creator_id AND NEW.creator_id IS NOT NULL) OR (NEW.instance_id IS NOT OLD.instance_id AND NEW.instance_id IS NOT NULL) OR NEW.activation_id IS NOT OLD.activation_id OR NEW.write_epoch IS NOT OLD.write_epoch OR NEW.revision IS NOT OLD.revision OR NEW.channel IS NOT OLD.channel OR NEW.series_id IS NOT OLD.series_id OR NEW.tvdb_id IS NOT OLD.tvdb_id OR NEW.season_number IS NOT OLD.season_number OR NEW.before_enabled IS NOT OLD.before_enabled OR NEW.enabled IS NOT OLD.enabled OR NEW.evidence_digest IS NOT OLD.evidence_digest OR NEW.expected_observation_digest IS NOT OLD.expected_observation_digest OR NEW.created_at_ms IS NOT OLD.created_at_ms OR NEW.updated_at_ms<OLD.updated_at_ms OR (OLD.dispatched_at_ms IS NOT NULL AND NEW.dispatched_at_ms IS NOT OLD.dispatched_at_ms) OR (OLD.claim_digest IS NOT NULL AND NEW.claim_digest IS NOT NULL AND NEW.claim_digest IS NOT OLD.claim_digest)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_IDENTITY'); END;
CREATE TRIGGER arr_season_policy_insert_guard BEFORE INSERT ON arr_season_policy_intents
WHEN NEW.state!='reserved' OR NEW.reason!='confirmed' OR NEW.claim_digest IS NOT NULL OR NEW.dispatched_at_ms IS NOT NULL
BEGIN SELECT RAISE(ABORT,'INVALID_SEASON_POLICY_INITIAL_STATE'); END;
CREATE TRIGGER arr_season_policy_state_guard BEFORE UPDATE OF state ON arr_season_policy_intents
WHEN NOT (NEW.state=OLD.state OR (OLD.state='reserved' AND NEW.state IN ('dispatching','refused')) OR (OLD.state='dispatching' AND ((OLD.dispatched_at_ms IS NULL AND NEW.state='refused') OR (OLD.dispatched_at_ms IS NOT NULL AND NEW.state IN ('reported','outcome-unknown')))) OR (OLD.state='reported' AND NEW.state IN ('change-observed','outcome-unknown')) OR (OLD.state='outcome-unknown' AND NEW.state='change-observed'))
BEGIN SELECT RAISE(ABORT,'INVALID_SEASON_POLICY_TRANSITION'); END;
CREATE TRIGGER arr_season_policy_intent_no_delete BEFORE DELETE ON arr_season_policy_intents BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_RECEIPT'); END;
CREATE TRIGGER arr_season_policy_event_no_update BEFORE UPDATE ON arr_season_policy_events BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_EVENT'); END;
CREATE TRIGGER arr_season_policy_event_no_delete BEFORE DELETE ON arr_season_policy_events BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_EVENT'); END;
CREATE TRIGGER arr_season_policy_audit_insert AFTER INSERT ON arr_season_policy_intents
BEGIN INSERT INTO arr_season_policy_events(intent_id,observed_at_ms,state,reason) VALUES(NEW.id,NEW.updated_at_ms,NEW.state,NEW.reason); END;
CREATE TRIGGER arr_season_policy_audit_update AFTER UPDATE OF state,reason,dispatched_at_ms ON arr_season_policy_intents
WHEN NEW.state IS NOT OLD.state OR NEW.reason IS NOT OLD.reason OR NEW.dispatched_at_ms IS NOT OLD.dispatched_at_ms
BEGIN INSERT INTO arr_season_policy_events(intent_id,observed_at_ms,state,reason) VALUES(NEW.id,NEW.updated_at_ms,NEW.state,NEW.reason); END;
CREATE TRIGGER arr_season_policy_grant_activation_guard BEFORE INSERT ON arr_season_policy_grants
WHEN NOT EXISTS(SELECT 1 FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id WHERE c.instance_id=NEW.instance_id AND c.activation_id=NEW.activation_id AND i.is_enabled=1 AND i.kind='sonarr' AND c.version='4.0.20.3014' AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id))
BEGIN SELECT RAISE(ABORT,'INVALID_SEASON_POLICY_GRANT_ACTIVATION'); END;
CREATE TRIGGER arr_season_policy_grant_no_update BEFORE UPDATE ON arr_season_policy_grants
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_GRANT'); END;
CREATE TRIGGER arr_season_policy_grant_revoke AFTER DELETE ON arr_season_policy_grants
BEGIN
  UPDATE arr_season_policy_intents
    SET state=CASE WHEN dispatched_at_ms IS NULL THEN 'refused' ELSE 'outcome-unknown' END,
      reason=CASE WHEN dispatched_at_ms IS NULL THEN 'revoked-before-dispatch' ELSE 'authorization-changed' END,
      claim_digest=NULL,updated_at_ms=max(updated_at_ms,CAST(unixepoch('subsec')*1000 AS INTEGER))
    WHERE instance_id=OLD.instance_id AND creator_id=OLD.user_id AND write_epoch=OLD.write_epoch AND state IN ('reserved','dispatching','reported');
END;


-- The inverse is a new intent; an original receipt is never rewritten or erased.
CREATE TABLE arr_season_policy_reversals (
  undo_intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_season_policy_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  original_intent_id TEXT NOT NULL REFERENCES arr_season_policy_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK(undo_intent_id!=original_intent_id)
);
CREATE INDEX arr_season_policy_reversals_original_idx ON arr_season_policy_reversals(original_intent_id);
CREATE TRIGGER arr_season_policy_reversal_insert_guard BEFORE INSERT ON arr_season_policy_reversals
WHEN NOT EXISTS (
  SELECT 1 FROM arr_season_policy_intents u JOIN arr_season_policy_intents o
  ON o.id=NEW.original_intent_id
  WHERE u.id=NEW.undo_intent_id AND u.state='reserved' AND o.state='change-observed'
  AND u.creator_id IS NOT NULL AND u.creator_id=o.creator_id
  AND u.instance_id IS NOT NULL AND u.instance_id=o.instance_id
  AND u.activation_id=o.activation_id AND u.write_epoch=o.write_epoch AND u.revision=o.revision
  AND u.series_id=o.series_id AND u.tvdb_id=o.tvdb_id AND u.season_number=o.season_number
  AND u.before_enabled=o.enabled AND u.enabled=o.before_enabled
  AND u.created_at_ms>=o.created_at_ms AND u.created_at_ms-o.created_at_ms<=2592000000
)
BEGIN SELECT RAISE(ABORT,'INVALID_SEASON_POLICY_REVERSAL'); END;
CREATE TRIGGER arr_season_policy_reversal_no_update BEFORE UPDATE ON arr_season_policy_reversals
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_REVERSAL'); END;
CREATE TRIGGER arr_season_policy_reversal_no_delete BEFORE DELETE ON arr_season_policy_reversals
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SEASON_POLICY_REVERSAL'); END;


-- Cross-capability serialization: even different actors or policy kinds may
-- not overlap an unresolved command affecting this exact series context.
CREATE TRIGGER arr_season_policy_episode_pending_guard BEFORE INSERT ON arr_season_policy_intents
WHEN EXISTS(SELECT 1 FROM arr_episode_monitoring_intents e WHERE e.instance_id=NEW.instance_id AND (e.series_id=NEW.series_id OR e.tvdb_id=NEW.tvdb_id) AND e.state IN ('reserved','dispatching','reported','outcome-unknown'))
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_CONFLICT'); END;
CREATE TRIGGER arr_episode_monitoring_season_policy_pending_guard BEFORE INSERT ON arr_episode_monitoring_intents
WHEN EXISTS(SELECT 1 FROM arr_season_policy_intents p WHERE p.instance_id=NEW.instance_id AND (p.series_id=NEW.series_id OR p.tvdb_id=NEW.tvdb_id) AND p.state IN ('reserved','dispatching','reported','outcome-unknown'))
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_CONFLICT'); END;
-- In addition to runtime undo validation, fail closed at the relational boundary
-- if a more recent or timestamp-tied cross-capability intent exists.
CREATE TRIGGER arr_season_policy_episode_later_undo_guard BEFORE INSERT ON arr_season_policy_reversals
WHEN EXISTS(SELECT 1 FROM arr_season_policy_intents o JOIN arr_episode_monitoring_intents e ON e.instance_id=o.instance_id AND (e.series_id=o.series_id OR e.tvdb_id=o.tvdb_id) WHERE o.id=NEW.original_intent_id AND e.created_at_ms>=o.created_at_ms)
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_LATER_INTENT'); END;
CREATE TRIGGER arr_episode_monitoring_season_policy_later_undo_guard BEFORE INSERT ON arr_episode_monitoring_reversals
WHEN EXISTS(SELECT 1 FROM arr_episode_monitoring_intents o JOIN arr_season_policy_intents p ON p.instance_id=o.instance_id AND (p.series_id=o.series_id OR p.tvdb_id=o.tvdb_id) WHERE o.id=NEW.original_intent_id AND p.created_at_ms>=o.created_at_ms)
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_LATER_INTENT'); END;
CREATE TRIGGER arr_season_policy_series_pending_guard BEFORE INSERT ON arr_season_policy_intents
WHEN EXISTS(SELECT 1 FROM arr_series_policy_intents e WHERE e.instance_id=NEW.instance_id AND (e.series_id=NEW.series_id OR e.tvdb_id=NEW.tvdb_id) AND e.state IN ('reserved','dispatching','reported','outcome-unknown'))
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_CONFLICT'); END;
CREATE TRIGGER arr_series_policy_season_policy_pending_guard BEFORE INSERT ON arr_series_policy_intents
WHEN EXISTS(SELECT 1 FROM arr_season_policy_intents p WHERE p.instance_id=NEW.instance_id AND (p.series_id=NEW.series_id OR p.tvdb_id=NEW.tvdb_id) AND p.state IN ('reserved','dispatching','reported','outcome-unknown'))
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_CONFLICT'); END;
-- In addition to runtime undo validation, fail closed at the relational boundary
-- if a more recent or timestamp-tied cross-capability intent exists.
CREATE TRIGGER arr_season_policy_series_later_undo_guard BEFORE INSERT ON arr_season_policy_reversals
WHEN EXISTS(SELECT 1 FROM arr_season_policy_intents o JOIN arr_series_policy_intents e ON e.instance_id=o.instance_id AND (e.series_id=o.series_id OR e.tvdb_id=o.tvdb_id) WHERE o.id=NEW.original_intent_id AND e.created_at_ms>=o.created_at_ms)
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_LATER_INTENT'); END;
CREATE TRIGGER arr_series_policy_season_policy_later_undo_guard BEFORE INSERT ON arr_series_policy_reversals
WHEN EXISTS(SELECT 1 FROM arr_series_policy_intents o JOIN arr_season_policy_intents p ON p.instance_id=o.instance_id AND (p.series_id=o.series_id OR p.tvdb_id=o.tvdb_id) WHERE o.id=NEW.original_intent_id AND p.created_at_ms>=o.created_at_ms)
BEGIN SELECT RAISE(ABORT,'SERIES_MONITORING_LATER_INTENT'); END;
COMMIT;
