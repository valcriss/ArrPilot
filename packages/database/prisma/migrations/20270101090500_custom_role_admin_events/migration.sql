BEGIN IMMEDIATE;
CREATE TABLE custom_role_admin_events (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
 target_id TEXT CHECK(target_id IS NULL OR length(target_id) BETWEEN 1 AND 128),
 action TEXT NOT NULL CHECK(action IN ('role-created','role-updated','role-deleted','role-assigned','custom-account-disabled')),
 role_key TEXT NOT NULL CHECK(length(role_key) BETWEEN 1 AND 55),
 previous_role_key TEXT CHECK(previous_role_key IS NULL OR length(previous_role_key) BETWEEN 1 AND 55),
 role_revision INTEGER CHECK(role_revision IS NULL OR (typeof(role_revision)='integer' AND role_revision BETWEEN 1 AND 2147483647)),
 observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0),
 CHECK((action IN ('role-assigned','custom-account-disabled') AND target_id IS NOT NULL) OR (action IN ('role-created','role-updated','role-deleted') AND target_id IS NULL))
);
CREATE INDEX custom_role_admin_events_at_idx ON custom_role_admin_events(observed_at_ms DESC,id);
-- A source permission change must invalidate stale review/native read stamps,
-- including revoke/re-grant to the same level. Keep tombstones until the user
-- or instance is removed. No permission is inferred from this revision table.
CREATE TABLE custom_source_grant_revisions (
 user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 revision TEXT NOT NULL CHECK(length(revision)=32 AND revision NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(user_id,instance_id)
);
INSERT INTO custom_source_grant_revisions SELECT user_id,instance_id,lower(hex(randomblob(16))) FROM arr_instance_grants;
CREATE TRIGGER custom_source_grant_revision_insert AFTER INSERT ON arr_instance_grants
BEGIN
 INSERT INTO custom_source_grant_revisions VALUES(NEW.user_id,NEW.instance_id,lower(hex(randomblob(16))))
 ON CONFLICT(user_id,instance_id) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER custom_source_grant_revision_update AFTER UPDATE OF level ON arr_instance_grants WHEN NEW.level<>OLD.level
BEGIN
 UPDATE custom_source_grant_revisions SET revision=lower(hex(randomblob(16))) WHERE user_id=OLD.user_id AND instance_id=OLD.instance_id;
END;
CREATE TRIGGER custom_source_grant_identity_guard BEFORE UPDATE OF user_id,instance_id ON arr_instance_grants WHEN NEW.user_id<>OLD.user_id OR NEW.instance_id<>OLD.instance_id
BEGIN SELECT RAISE(ABORT,'IMMUTABLE_SOURCE_GRANT_IDENTITY'); END;
CREATE TRIGGER custom_source_grant_revision_delete AFTER DELETE ON arr_instance_grants
BEGIN
 UPDATE custom_source_grant_revisions SET revision=lower(hex(randomblob(16))) WHERE user_id=OLD.user_id AND instance_id=OLD.instance_id;
END;
CREATE TABLE custom_source_grant_events (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
 target_id TEXT NOT NULL CHECK(length(target_id) BETWEEN 1 AND 128),
 role_key TEXT NOT NULL CHECK(length(role_key) BETWEEN 1 AND 55),
 instance_id TEXT NOT NULL CHECK(length(instance_id) BETWEEN 1 AND 64),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 before_level TEXT NOT NULL CHECK(before_level IN ('none','read','write')),
 after_level TEXT NOT NULL CHECK(after_level IN ('none','read','write') AND after_level<>before_level),
 observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX custom_source_grant_events_at_idx ON custom_source_grant_events(observed_at_ms DESC,id);
CREATE TABLE custom_native_approval_revisions (
 user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 instance_id TEXT NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 operation TEXT NOT NULL CHECK(operation IN ('targeted-search','release-grab','movie-addition','series-addition','episode-monitoring','movie-monitoring','series-policy','season-policy')),
 write_epoch TEXT CHECK(write_epoch IS NULL OR length(write_epoch)=36),
 role_key TEXT NOT NULL CHECK(length(role_key) BETWEEN 1 AND 55),
 role_revision INTEGER NOT NULL CHECK(typeof(role_revision)='integer' AND role_revision BETWEEN 1 AND 2147483647),
 assignment_revision INTEGER NOT NULL CHECK(typeof(assignment_revision)='integer' AND assignment_revision BETWEEN 1 AND 2147483647),
 grant_revision TEXT NOT NULL CHECK(length(grant_revision)=32 AND grant_revision NOT GLOB '*[^0-9a-f]*'),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 pin_revision TEXT NOT NULL CHECK(length(pin_revision)=64 AND pin_revision NOT GLOB '*[^0-9a-f]*'),
 revision TEXT NOT NULL CHECK(length(revision)=32 AND revision NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(user_id,instance_id,operation)
);
CREATE TABLE custom_native_approval_events (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
 target_id TEXT NOT NULL CHECK(length(target_id) BETWEEN 1 AND 128),
 role_key TEXT NOT NULL CHECK(length(role_key) BETWEEN 1 AND 55),
 instance_id TEXT NOT NULL CHECK(length(instance_id) BETWEEN 1 AND 64),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 operation TEXT NOT NULL CHECK(operation IN ('targeted-search','release-grab','movie-addition','series-addition','episode-monitoring','movie-monitoring','series-policy','season-policy')),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX custom_native_approval_events_at_idx ON custom_native_approval_events(observed_at_ms DESC,id);
COMMIT;
