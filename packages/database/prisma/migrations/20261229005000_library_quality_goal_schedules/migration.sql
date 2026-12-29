-- Read-only goal evaluation requires separate, durable, owner opt-in.
-- No credentials, native commands or session identifiers are persisted here.
BEGIN IMMEDIATE;
CREATE TABLE library_quality_goal_schedules (
 goal_id TEXT PRIMARY KEY NOT NULL REFERENCES library_quality_goals(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 definition_version INTEGER NOT NULL CHECK(typeof(definition_version)='integer' AND definition_version BETWEEN 1 AND 2147483647),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 2147483647),
 interval_days INTEGER NOT NULL CHECK(typeof(interval_days)='integer' AND interval_days IN (1,7)),
 status TEXT NOT NULL CHECK(status IN ('enabled','disabled','suspended')),
 reason TEXT NOT NULL CHECK(reason IN ('configured','disabled','authority-changed','goal-changed','profile-changed','restored','interrupted')),
 next_due_at_ms INTEGER CHECK(next_due_at_ms IS NULL OR (typeof(next_due_at_ms)='integer' AND next_due_at_ms>0)),
 claim_id TEXT CHECK(claim_id IS NULL OR length(claim_id)=36),
 claimed_at_ms INTEGER CHECK(claimed_at_ms IS NULL OR (typeof(claimed_at_ms)='integer' AND claimed_at_ms>0)),
 CHECK((status='enabled' AND next_due_at_ms IS NOT NULL AND reason IN ('configured','interrupted')) OR (status<>'enabled' AND next_due_at_ms IS NULL)),
 CHECK((claim_id IS NULL AND claimed_at_ms IS NULL) OR (status='enabled' AND claim_id IS NOT NULL AND claimed_at_ms IS NOT NULL AND next_due_at_ms<=claimed_at_ms))
);
CREATE INDEX library_quality_goal_schedules_due_idx ON library_quality_goal_schedules(status,next_due_at_ms,goal_id);
CREATE UNIQUE INDEX library_quality_goal_schedules_single_claim_idx ON library_quality_goal_schedules((1)) WHERE claim_id IS NOT NULL;
-- Revocation remains effective even if the same grant is later added again.
-- A user must explicitly configure a new schedule, never silently re-enable it.
CREATE TRIGGER library_quality_schedule_grant_deleted AFTER DELETE ON arr_instance_grants
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT g.id FROM library_quality_goals g JOIN library_quality_goal_targets t ON t.goal_id=g.id WHERE g.creator_id=OLD.user_id AND t.source_id=OLD.instance_id);
END;
CREATE TRIGGER library_quality_schedule_grant_moved AFTER UPDATE OF user_id,instance_id ON arr_instance_grants WHEN OLD.user_id<>NEW.user_id OR OLD.instance_id<>NEW.instance_id
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT g.id FROM library_quality_goals g JOIN library_quality_goal_targets t ON t.goal_id=g.id WHERE g.creator_id=OLD.user_id AND t.source_id=OLD.instance_id);
END;
CREATE TRIGGER library_quality_schedule_owner_changed AFTER UPDATE OF is_active,role_key ON user_accounts WHEN NEW.is_active<>1 OR NEW.role_key NOT IN ('administrator','user')
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT id FROM library_quality_goals WHERE creator_id=OLD.id);
END;
CREATE TRIGGER library_quality_schedule_connection_deleted AFTER DELETE ON arr_instance_connections
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_quality_goal_targets WHERE source_id=OLD.instance_id);
END;
CREATE TRIGGER library_quality_schedule_connection_changed AFTER UPDATE ON arr_instance_connections WHEN OLD.base_url<>NEW.base_url OR OLD.api_key_envelope<>NEW.api_key_envelope OR OLD.address<>NEW.address OR OLD.version<>NEW.version OR OLD.activation_id<>NEW.activation_id OR OLD.activated_at_ms<>NEW.activated_at_ms
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_quality_goal_targets WHERE source_id=OLD.instance_id);
END;
CREATE TRIGGER library_quality_schedule_instance_changed AFTER UPDATE OF is_enabled,kind ON arr_instances WHEN NEW.is_enabled<>1 OR NEW.kind<>OLD.kind
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_quality_goal_targets WHERE source_id=OLD.id);
END;
CREATE TRIGGER library_quality_schedule_draft_created AFTER INSERT ON arr_instance_drafts
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id IN (SELECT goal_id FROM library_quality_goal_targets WHERE source_id=NEW.instance_id);
END;
CREATE TRIGGER library_quality_schedule_goal_changed AFTER UPDATE OF version,status ON library_quality_goals WHEN OLD.version<>NEW.version OR NEW.status<>'active'
BEGIN
 UPDATE library_quality_goal_schedules SET status='suspended',reason='goal-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL
 WHERE status='enabled' AND goal_id=OLD.id;
END;
COMMIT;
