-- Exact release groups have their own immutable attribution. Old consent text
-- and MAC bytes remain unchanged; targeted batch coordinates are untouched.
BEGIN IMMEDIATE;
DROP TRIGGER oauth_prod_scope_sets_immutable;
ALTER TABLE oauth_prod_scope_sets RENAME TO oauth_prod_scope_sets_previous;
CREATE TABLE oauth_prod_scope_sets (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 scope_set TEXT NOT NULL CHECK(length(scope_set) BETWEEN 13 AND 371 AND substr(scope_set,1,13)='library:read '),
 scope_mac TEXT NOT NULL CHECK(length(scope_mac)=64 AND scope_mac NOT GLOB '*[^0-9a-f]*'),
 FOREIGN KEY(grant_digest) REFERENCES oauth_production_read_grants(grant_digest) ON DELETE CASCADE ON UPDATE RESTRICT
);
INSERT INTO oauth_prod_scope_sets(grant_digest,scope_set,scope_mac)
SELECT grant_digest,scope_set,scope_mac FROM oauth_prod_scope_sets_previous;
DROP TABLE oauth_prod_scope_sets_previous;
CREATE TRIGGER oauth_prod_scope_sets_immutable BEFORE UPDATE ON oauth_prod_scope_sets
BEGIN SELECT RAISE(ABORT,'OAUTH_SCOPE_CONSENT_IMMUTABLE'); END;
CREATE TABLE oauth_prod_native_release_group_intents (
 intent_id TEXT NOT NULL PRIMARY KEY REFERENCES arr_command_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 group_stamp TEXT NOT NULL CHECK(length(group_stamp)=64 AND group_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*'),
 group_ref TEXT NOT NULL CHECK(length(group_ref)=36),
 plan_digest TEXT NOT NULL CHECK(length(plan_digest)=64 AND plan_digest NOT GLOB '*[^0-9a-f]*'),
 group_position INTEGER NOT NULL CHECK(typeof(group_position)='integer' AND group_position BETWEEN 1 AND 10),
 group_size INTEGER NOT NULL CHECK(typeof(group_size)='integer' AND group_size BETWEEN 2 AND 10 AND group_position<=group_size),
 UNIQUE(group_ref,group_position)
);
CREATE TRIGGER oauth_prod_native_release_group_intents_immutable BEFORE UPDATE ON oauth_prod_native_release_group_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_RELEASE_GROUP_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_release_group_intents_insert_guard BEFORE INSERT ON oauth_prod_native_release_group_intents
WHEN NOT EXISTS(SELECT 1 FROM arr_command_intents i JOIN arr_release_grab_evidence e ON e.command_id=i.id WHERE i.id=NEW.intent_id AND i.operation='release-grab' AND i.channel='mcp' AND i.state='reserved' AND i.batch_ref IS NULL AND i.scheduler_run_id IS NULL AND i.dispatch_admitted_at_ms IS NULL AND i.claim_digest IS NULL AND i.source_activation_id IS NOT NULL AND i.release_grab_write_epoch IS NOT NULL AND i.creator_id IS NOT NULL AND i.instance_id IS NOT NULL)
OR EXISTS(SELECT 1 FROM oauth_prod_native_command_intents WHERE intent_id=NEW.intent_id)
OR EXISTS(SELECT 1 FROM oauth_prod_native_targeted_batch_intents WHERE intent_id=NEW.intent_id)
OR EXISTS(SELECT 1 FROM oauth_prod_native_release_group_intents s JOIN arr_command_intents i ON i.id=s.intent_id JOIN arr_command_intents n ON n.id=NEW.intent_id WHERE s.group_ref=NEW.group_ref AND (s.binding_revision<>NEW.binding_revision OR s.grant_stamp<>NEW.grant_stamp OR s.group_stamp<>NEW.group_stamp OR s.plan_digest<>NEW.plan_digest OR s.group_size<>NEW.group_size OR i.creator_id IS NOT n.creator_id OR i.instance_id IS NOT n.instance_id OR i.source_activation_id IS NOT n.source_activation_id OR i.release_grab_write_epoch IS NOT n.release_grab_write_epoch))
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_RELEASE_GROUP_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_release_group_intents_delete_guard BEFORE DELETE ON oauth_prod_native_release_group_intents
WHEN EXISTS(SELECT 1 FROM arr_command_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_RELEASE_GROUP_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_release_group_intents_cross_guard BEFORE INSERT ON oauth_prod_native_command_intents
WHEN EXISTS(SELECT 1 FROM oauth_prod_native_release_group_intents WHERE intent_id=NEW.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_RELEASE_GROUP_INTENT_IMMUTABLE'); END;
COMMIT;
