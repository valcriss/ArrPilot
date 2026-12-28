BEGIN IMMEDIATE;
-- Independent user/source/activation approval for precise release grabs.
-- Existing targeted-search or general write permission cannot imply this.
CREATE TABLE arr_release_grab_grants (
  user_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
  write_epoch TEXT NOT NULL CHECK(length(write_epoch)=36),
  approved_at_ms INTEGER NOT NULL CHECK(typeof(approved_at_ms)='integer' AND approved_at_ms BETWEEN 1 AND 8640000000000000),
  PRIMARY KEY(user_id,instance_id),
  FOREIGN KEY(user_id,instance_id) REFERENCES arr_instance_grants(user_id,instance_id) ON DELETE CASCADE ON UPDATE RESTRICT,
  FOREIGN KEY(instance_id) REFERENCES arr_instance_connections(instance_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX arr_release_grab_grants_instance_id_idx ON arr_release_grab_grants(instance_id);
ALTER TABLE arr_command_intents ADD COLUMN release_grab_write_epoch TEXT CHECK(release_grab_write_epoch IS NULL OR (length(release_grab_write_epoch)=36 AND operation='release-grab' AND source_activation_id IS NOT NULL AND targeted_write_epoch IS NULL AND channel IN ('web','mcp')));
CREATE TRIGGER arr_release_grab_epoch_guard BEFORE INSERT ON arr_command_intents
WHEN NEW.operation='release-grab' AND NEW.source_activation_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM arr_release_grab_grants g JOIN arr_instance_connections c ON c.instance_id=g.instance_id
 WHERE g.user_id=NEW.creator_id AND g.instance_id=NEW.instance_id AND g.activation_id=NEW.source_activation_id
 AND c.activation_id=g.activation_id AND g.write_epoch=NEW.release_grab_write_epoch AND NEW.targeted_write_epoch IS NULL
)
BEGIN SELECT RAISE(ABORT,'release grab approval missing'); END;
CREATE TRIGGER arr_release_grab_epoch_immutable BEFORE UPDATE OF release_grab_write_epoch,source_activation_id,operation,targeted_write_epoch ON arr_command_intents
WHEN (OLD.operation='release-grab' OR NEW.operation='release-grab') AND
 (NEW.release_grab_write_epoch IS NOT OLD.release_grab_write_epoch OR NEW.source_activation_id IS NOT OLD.source_activation_id OR NEW.operation IS NOT OLD.operation OR NEW.targeted_write_epoch IS NOT OLD.targeted_write_epoch)
BEGIN SELECT RAISE(ABORT,'immutable release grab provenance'); END;
COMMIT;
