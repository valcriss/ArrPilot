BEGIN IMMEDIATE;
-- New exact reviewed rules. Legacy monitoring_rule_intents remain offline
-- review records, not automatically migrated to executable authorization.
CREATE TABLE arr_monitoring_automation_rules (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  creator_id TEXT REFERENCES user_accounts(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  instance_id TEXT REFERENCES arr_instances(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
  write_epoch TEXT NOT NULL CHECK(length(write_epoch)=36),
  revision TEXT NOT NULL CHECK(length(revision)=64 AND revision NOT GLOB '*[^0-9a-f]*'),
  target_kind TEXT NOT NULL CHECK(target_kind IN ('radarr-movie','sonarr-series')),
  native_id INTEGER NOT NULL CHECK(native_id BETWEEN 1 AND 2147483647),
  external_id INTEGER NOT NULL CHECK(external_id BETWEEN 1 AND 2147483647),
  review_digest TEXT NOT NULL CHECK(length(review_digest)=64 AND review_digest NOT GLOB '*[^0-9a-f]*'),
  rule_json TEXT NOT NULL CHECK(length(rule_json) BETWEEN 1 AND 8192 AND json_valid(rule_json)),
  approved_at_ms INTEGER NOT NULL CHECK(approved_at_ms>0),
  start_at_ms INTEGER NOT NULL CHECK(start_at_ms>0),
  updated_at_ms INTEGER NOT NULL CHECK(updated_at_ms>=approved_at_ms),
  status TEXT NOT NULL CHECK(status IN ('scheduled','suspended','cancelled')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','operator','restored')),
  next_check_ms INTEGER CHECK(next_check_ms>0),
  CHECK((status='scheduled' AND reason='confirmed' AND next_check_ms IS NOT NULL) OR
    (status='suspended' AND reason='restored' AND next_check_ms IS NULL) OR
    (status='cancelled' AND reason='operator' AND next_check_ms IS NULL))
);
CREATE INDEX arr_monitoring_automation_rules_due_idx ON arr_monitoring_automation_rules(status,next_check_ms,id);
CREATE INDEX arr_monitoring_automation_rules_owner_idx ON arr_monitoring_automation_rules(creator_id,instance_id,approved_at_ms,id);
CREATE UNIQUE INDEX arr_monitoring_automation_rules_external_active_idx ON arr_monitoring_automation_rules(instance_id,target_kind,external_id) WHERE status IN ('scheduled','suspended');
CREATE UNIQUE INDEX arr_monitoring_automation_rules_native_active_idx ON arr_monitoring_automation_rules(instance_id,target_kind,native_id) WHERE status IN ('scheduled','suspended');
CREATE TABLE arr_monitoring_automation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id TEXT NOT NULL REFERENCES arr_monitoring_automation_rules(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0),
  status TEXT NOT NULL CHECK(status IN ('scheduled','suspended','cancelled')),
  reason TEXT NOT NULL CHECK(reason IN ('confirmed','operator','restored')),
  origin TEXT NOT NULL CHECK(origin IN ('actor','system'))
);
CREATE INDEX arr_monitoring_automation_events_rule_idx ON arr_monitoring_automation_events(rule_id,id);
CREATE TRIGGER arr_monitoring_automation_insert_guard BEFORE INSERT ON arr_monitoring_automation_rules
WHEN NEW.creator_id IS NULL OR NEW.instance_id IS NULL OR NEW.status!='scheduled' OR NEW.reason!='confirmed' OR NEW.next_check_ms!=NEW.start_at_ms
BEGIN SELECT RAISE(ABORT,'INVALID_MONITORING_AUTOMATION_RULE'); END;
CREATE TRIGGER arr_monitoring_automation_identity_guard BEFORE UPDATE ON arr_monitoring_automation_rules
WHEN NEW.id IS NOT OLD.id OR (NEW.creator_id IS NOT OLD.creator_id AND NEW.creator_id IS NOT NULL) OR
 (NEW.instance_id IS NOT OLD.instance_id AND NEW.instance_id IS NOT NULL) OR NEW.activation_id IS NOT OLD.activation_id OR
 NEW.write_epoch IS NOT OLD.write_epoch OR NEW.revision IS NOT OLD.revision OR NEW.target_kind IS NOT OLD.target_kind OR
 NEW.native_id IS NOT OLD.native_id OR NEW.external_id IS NOT OLD.external_id OR NEW.review_digest IS NOT OLD.review_digest OR
 NEW.rule_json IS NOT OLD.rule_json OR NEW.approved_at_ms IS NOT OLD.approved_at_ms OR NEW.start_at_ms IS NOT OLD.start_at_ms OR
 NEW.updated_at_ms<OLD.updated_at_ms
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MONITORING_AUTOMATION_RULE'); END;
CREATE TRIGGER arr_monitoring_automation_transition_guard BEFORE UPDATE OF status,reason,next_check_ms ON arr_monitoring_automation_rules
WHEN NOT ((OLD.status='scheduled' AND NEW.status IN ('suspended','cancelled')) OR
 (OLD.status='suspended' AND NEW.status='cancelled') OR (OLD.status=NEW.status AND OLD.reason=NEW.reason AND OLD.next_check_ms IS NEW.next_check_ms))
BEGIN SELECT RAISE(ABORT,'INVALID_MONITORING_AUTOMATION_TRANSITION'); END;
CREATE TRIGGER arr_monitoring_automation_no_delete BEFORE DELETE ON arr_monitoring_automation_rules
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MONITORING_AUTOMATION_RULE'); END;
CREATE TRIGGER arr_monitoring_automation_event_no_update BEFORE UPDATE ON arr_monitoring_automation_events
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MONITORING_AUTOMATION_EVENT'); END;
CREATE TRIGGER arr_monitoring_automation_event_no_delete BEFORE DELETE ON arr_monitoring_automation_events
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MONITORING_AUTOMATION_EVENT'); END;
CREATE TRIGGER arr_monitoring_automation_audit_insert AFTER INSERT ON arr_monitoring_automation_rules
BEGIN INSERT INTO arr_monitoring_automation_events(rule_id,observed_at_ms,status,reason,origin) VALUES(NEW.id,NEW.approved_at_ms,NEW.status,NEW.reason,'actor'); END;
CREATE TRIGGER arr_monitoring_automation_audit_update AFTER UPDATE OF status ON arr_monitoring_automation_rules WHEN OLD.status IS NOT NEW.status
BEGIN INSERT INTO arr_monitoring_automation_events(rule_id,observed_at_ms,status,reason,origin) VALUES(NEW.id,NEW.updated_at_ms,NEW.status,NEW.reason,CASE WHEN NEW.reason='restored' THEN 'system' ELSE 'actor' END); END;
COMMIT;
