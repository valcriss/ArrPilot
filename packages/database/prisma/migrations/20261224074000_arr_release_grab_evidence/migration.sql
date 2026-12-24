BEGIN IMMEDIATE;
-- Receipt-specific, keyed opaque evidence only; never raw GUID, URL, indexer
-- or download identifier. Existing receipts deliberately have no proof.
CREATE TABLE arr_release_grab_evidence (
  command_id TEXT NOT NULL PRIMARY KEY,
  version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version=1),
  key_generation TEXT NOT NULL CHECK(length(key_generation)=64 AND key_generation NOT GLOB '*[^0-9a-f]*'),
  scope_digest TEXT NOT NULL CHECK(length(scope_digest)=64 AND scope_digest NOT GLOB '*[^0-9a-f]*'),
  reference_digest TEXT CHECK(reference_digest IS NULL OR (length(reference_digest)=64 AND reference_digest NOT GLOB '*[^0-9a-f]*')),
  torrent_digest TEXT CHECK(torrent_digest IS NULL OR (length(torrent_digest)=64 AND torrent_digest NOT GLOB '*[^0-9a-f]*')),
  CHECK(reference_digest IS NOT NULL OR torrent_digest IS NOT NULL),
  FOREIGN KEY(command_id) REFERENCES arr_command_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TRIGGER arr_release_evidence_reservation_guard BEFORE INSERT ON arr_release_grab_evidence
WHEN NOT EXISTS (
 SELECT 1 FROM arr_command_intents c WHERE c.id=NEW.command_id AND c.operation='release-grab'
 AND c.state='reserved' AND c.dispatch_admitted_at_ms IS NULL AND c.source_activation_id IS NOT NULL
 AND c.release_grab_write_epoch IS NOT NULL AND c.creator_id IS NOT NULL AND c.instance_id IS NOT NULL
)
BEGIN SELECT RAISE(ABORT,'release evidence requires bound reservation'); END;
CREATE TRIGGER arr_release_evidence_immutable BEFORE UPDATE ON arr_release_grab_evidence
BEGIN SELECT RAISE(ABORT,'immutable release evidence'); END;
CREATE TRIGGER arr_release_evidence_erase_anonymized AFTER UPDATE OF creator_id,instance_id ON arr_command_intents
WHEN NEW.creator_id IS NULL OR NEW.instance_id IS NULL
BEGIN DELETE FROM arr_release_grab_evidence WHERE command_id=NEW.id; END;
COMMIT;
