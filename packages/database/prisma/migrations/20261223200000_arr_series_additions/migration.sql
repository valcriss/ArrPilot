BEGIN IMMEDIATE;
-- Draft: independent per-activation addition grant and durable external TVDB
-- command receipts. No default grant and no reuse of targeted-search grants.
CREATE TABLE arr_series_addition_grants (
  user_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  activation_id TEXT NOT NULL,
  write_epoch TEXT NOT NULL,
  approved_at_ms INTEGER NOT NULL CHECK(approved_at_ms > 0),
  PRIMARY KEY (user_id, instance_id),
  FOREIGN KEY (user_id, instance_id) REFERENCES arr_instance_grants(user_id, instance_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY (instance_id) REFERENCES arr_instance_connections(instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX arr_series_addition_grants_instance_idx ON arr_series_addition_grants(instance_id);
CREATE TABLE arr_series_addition_intents (
  id TEXT PRIMARY KEY NOT NULL,
  creator_id TEXT REFERENCES user_accounts(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL,
  write_epoch TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('web','mcp')),
  tvdb_id INTEGER NOT NULL CHECK(tvdb_id BETWEEN 1 AND 2147483647),
  profile_id INTEGER NOT NULL CHECK(profile_id BETWEEN 1 AND 2147483647),
  folder_id INTEGER NOT NULL CHECK(folder_id BETWEEN 1 AND 2147483647),
  tags_json TEXT NOT NULL CHECK(json_valid(tags_json) AND json_type(tags_json)='array' AND json_array_length(tags_json)<=30),
  series_type TEXT NOT NULL CHECK(series_type IN ('standard','anime','daily')),
  season_folder INTEGER NOT NULL CHECK(season_folder IN (0,1)),
  revision TEXT NOT NULL CHECK(length(revision)=64 AND revision NOT GLOB '*[^0-9a-f]*'),
  addition_mode TEXT NOT NULL CHECK(addition_mode='unmonitored'),
  evidence_digest TEXT NOT NULL CHECK(length(evidence_digest)=64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'),
  state TEXT NOT NULL CHECK(state IN ('reserved','dispatching','accepted','outcome-unknown','registration-observed','refused')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','claimed','dispatch-admitted','native-accepted','transport-unknown','restored-uncertain','restart-uncertain','authorization-changed','registration-observed','revoked-before-dispatch','duplicate-before-dispatch','preflight-refused')),
  created_at_ms INTEGER NOT NULL CHECK(created_at_ms>0),
  updated_at_ms INTEGER NOT NULL CHECK(updated_at_ms>=created_at_ms),
  claim_digest TEXT CHECK(claim_digest IS NULL OR (length(claim_digest)=64 AND claim_digest NOT GLOB '*[^0-9a-f]*')),
  dispatched_at_ms INTEGER CHECK(dispatched_at_ms IS NULL OR dispatched_at_ms>=created_at_ms),
  native_series_id INTEGER CHECK(native_series_id IS NULL OR native_series_id BETWEEN 1 AND 2147483647),
  CHECK((state IN ('accepted','registration-observed'))=(native_series_id IS NOT NULL)),
  CHECK((state='dispatching')=(claim_digest IS NOT NULL)),
  CHECK(state!='reserved' OR dispatched_at_ms IS NULL),
  CHECK(state!='accepted' OR dispatched_at_ms IS NOT NULL),
  CHECK((state='reserved' AND reason='confirmed') OR (state='dispatching' AND ((reason='claimed' AND dispatched_at_ms IS NULL) OR (reason='dispatch-admitted' AND dispatched_at_ms IS NOT NULL))) OR (state='accepted' AND reason='native-accepted') OR (state='outcome-unknown' AND reason IN ('transport-unknown','restored-uncertain','restart-uncertain','authorization-changed')) OR (state='registration-observed' AND reason='registration-observed') OR (state='refused' AND reason IN ('revoked-before-dispatch','duplicate-before-dispatch','preflight-refused')))
);
-- Unknown / dispatching blocks duplicates across actors and activation changes.
-- An accepted or subsequently observed exact registration also blocks retry.
CREATE UNIQUE INDEX arr_series_addition_duplicate_guard ON arr_series_addition_intents(instance_id,tvdb_id) WHERE state IN ('reserved','dispatching','accepted','outcome-unknown','registration-observed');
CREATE INDEX arr_series_addition_owner_history_idx ON arr_series_addition_intents(creator_id,instance_id,created_at_ms,id);
CREATE TABLE arr_series_addition_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  addition_id TEXT NOT NULL REFERENCES arr_series_addition_intents(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  state TEXT NOT NULL CHECK(state IN ('reserved','dispatching','accepted','outcome-unknown','registration-observed','refused')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','claimed','dispatch-admitted','native-accepted','transport-unknown','restored-uncertain','restart-uncertain','authorization-changed','registration-observed','revoked-before-dispatch','duplicate-before-dispatch','preflight-refused'))
);
CREATE INDEX arr_series_addition_events_intent_idx ON arr_series_addition_events(addition_id,id);
-- immutable identity/settings; only state, reason, timestamps and proof fields may change
CREATE TRIGGER arr_series_addition_intent_identity_guard BEFORE UPDATE ON arr_series_addition_intents
WHEN NEW.id IS NOT OLD.id OR (NEW.creator_id IS NOT OLD.creator_id AND NEW.creator_id IS NOT NULL) OR (NEW.instance_id IS NOT OLD.instance_id AND NEW.instance_id IS NOT NULL) OR NEW.activation_id IS NOT OLD.activation_id OR NEW.write_epoch IS NOT OLD.write_epoch OR NEW.channel IS NOT OLD.channel OR NEW.tvdb_id IS NOT OLD.tvdb_id OR NEW.profile_id IS NOT OLD.profile_id OR NEW.folder_id IS NOT OLD.folder_id OR NEW.tags_json IS NOT OLD.tags_json OR NEW.series_type IS NOT OLD.series_type OR NEW.season_folder IS NOT OLD.season_folder OR NEW.revision IS NOT OLD.revision OR NEW.addition_mode IS NOT OLD.addition_mode OR NEW.evidence_digest IS NOT OLD.evidence_digest OR NEW.created_at_ms IS NOT OLD.created_at_ms OR NEW.updated_at_ms < OLD.updated_at_ms OR (OLD.dispatched_at_ms IS NOT NULL AND NEW.dispatched_at_ms IS NOT OLD.dispatched_at_ms) OR (OLD.native_series_id IS NOT NULL AND NEW.native_series_id IS NOT OLD.native_series_id)
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SERIES_ADDITION_IDENTITY'); END;
CREATE TRIGGER arr_series_addition_intent_state_guard BEFORE UPDATE OF state ON arr_series_addition_intents
WHEN NOT (NEW.state=OLD.state OR (OLD.state='reserved' AND NEW.state IN ('dispatching','refused','outcome-unknown')) OR (OLD.state='dispatching' AND (NEW.state IN ('accepted','outcome-unknown') OR (NEW.state='refused' AND OLD.dispatched_at_ms IS NULL AND NEW.dispatched_at_ms IS NULL))) OR (OLD.state='outcome-unknown' AND NEW.state='registration-observed'))
BEGIN SELECT RAISE(ABORT,'INVALID_SERIES_ADDITION_TRANSITION'); END;
CREATE TRIGGER arr_series_addition_intent_no_delete BEFORE DELETE ON arr_series_addition_intents BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SERIES_ADDITION_RECEIPT'); END;
CREATE TRIGGER arr_series_addition_event_no_update BEFORE UPDATE ON arr_series_addition_events BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SERIES_ADDITION_EVENT'); END;
CREATE TRIGGER arr_series_addition_event_no_delete BEFORE DELETE ON arr_series_addition_events BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SERIES_ADDITION_EVENT'); END;

-- Audit append is inseparable from the receipt transition; a failed write
-- to the append-only event table rolls back the state change.
CREATE TRIGGER arr_series_addition_intent_audit_insert AFTER INSERT ON arr_series_addition_intents
BEGIN INSERT INTO arr_series_addition_events(addition_id,observed_at_ms,state,reason) VALUES(NEW.id,NEW.updated_at_ms,NEW.state,NEW.reason); END;
CREATE TRIGGER arr_series_addition_intent_audit_update AFTER UPDATE OF state,reason,dispatched_at_ms ON arr_series_addition_intents
WHEN NEW.state IS NOT OLD.state OR NEW.reason IS NOT OLD.reason OR NEW.dispatched_at_ms IS NOT OLD.dispatched_at_ms
BEGIN INSERT INTO arr_series_addition_events(addition_id,observed_at_ms,state,reason) VALUES(NEW.id,NEW.updated_at_ms,NEW.state,NEW.reason); END;

-- Deleting a grant, including source disable, removes all future admission.
-- Any in-flight operation is uncertain rather than reissued.
CREATE TRIGGER arr_series_addition_grant_activation_guard BEFORE INSERT ON arr_series_addition_grants
WHEN NOT EXISTS(SELECT 1 FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id WHERE c.instance_id=NEW.instance_id AND c.activation_id=NEW.activation_id AND i.is_enabled=1 AND i.kind='sonarr' AND c.version='4.0.20.3014' AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id))
BEGIN SELECT RAISE(ABORT,'INVALID_SERIES_ADDITION_GRANT_ACTIVATION'); END;
CREATE TRIGGER arr_series_addition_grant_revoke AFTER DELETE ON arr_series_addition_grants
BEGIN UPDATE arr_series_addition_intents SET state='outcome-unknown',reason='authorization-changed',claim_digest=NULL,updated_at_ms=max(updated_at_ms,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE instance_id=OLD.instance_id AND creator_id=OLD.user_id AND write_epoch=OLD.write_epoch AND state IN ('reserved','dispatching'); END;
COMMIT;
