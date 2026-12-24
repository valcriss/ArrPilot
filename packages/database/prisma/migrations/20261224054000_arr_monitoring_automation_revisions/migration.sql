BEGIN IMMEDIATE;
-- Revisions never rewrite an approved rule or its worker identity. Both
-- rules and the link are retained as immutable audit evidence.
CREATE TABLE arr_monitoring_automation_revisions (
  old_rule_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_monitoring_automation_rules(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  new_rule_id TEXT NOT NULL UNIQUE REFERENCES arr_monitoring_automation_rules(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  revised_at_ms INTEGER NOT NULL CHECK(revised_at_ms>0),
  CHECK(old_rule_id<>new_rule_id)
);
CREATE TRIGGER arr_monitoring_automation_revision_insert_guard BEFORE INSERT ON arr_monitoring_automation_revisions
WHEN NOT EXISTS(
  SELECT 1 FROM arr_monitoring_automation_rules o JOIN arr_monitoring_automation_rules n ON n.id=NEW.new_rule_id
  WHERE o.id=NEW.old_rule_id AND o.status='cancelled' AND o.reason='operator'
  AND n.status='scheduled' AND n.reason='confirmed' AND o.creator_id=n.creator_id
  AND o.instance_id=n.instance_id AND o.activation_id=n.activation_id AND o.write_epoch=n.write_epoch
  AND o.revision=n.revision AND o.target_kind=n.target_kind AND o.native_id=n.native_id AND o.external_id=n.external_id
  AND o.updated_at_ms=NEW.revised_at_ms AND n.approved_at_ms=NEW.revised_at_ms
  AND NOT EXISTS(SELECT 1 FROM arr_monitoring_automation_runs r WHERE r.rule_id IN (o.id,n.id))
)
BEGIN SELECT RAISE(ABORT,'INVALID_MONITORING_AUTOMATION_REVISION'); END;
CREATE TRIGGER arr_monitoring_automation_revision_no_update BEFORE UPDATE ON arr_monitoring_automation_revisions
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MONITORING_AUTOMATION_REVISION'); END;
CREATE TRIGGER arr_monitoring_automation_revision_no_delete BEFORE DELETE ON arr_monitoring_automation_revisions
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_MONITORING_AUTOMATION_REVISION'); END;
COMMIT;
