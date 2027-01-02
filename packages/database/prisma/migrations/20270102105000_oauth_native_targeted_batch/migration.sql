-- Extend only the closed targeted search batch qualifier. Existing text and MAC
-- stay byte-identical; the grant and receipt attribution remain independent.
BEGIN IMMEDIATE;
DROP TRIGGER oauth_prod_scope_sets_immutable;
ALTER TABLE oauth_prod_scope_sets RENAME TO oauth_prod_scope_sets_previous;
CREATE TABLE oauth_prod_scope_sets (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 scope_set TEXT NOT NULL CHECK(length(scope_set) BETWEEN 13 AND 358 AND substr(scope_set,1,13)='library:read '),
 scope_mac TEXT NOT NULL CHECK(length(scope_mac)=64 AND scope_mac NOT GLOB '*[^0-9a-f]*'),
 FOREIGN KEY(grant_digest) REFERENCES oauth_production_read_grants(grant_digest) ON DELETE CASCADE ON UPDATE RESTRICT
);
INSERT INTO oauth_prod_scope_sets(grant_digest,scope_set,scope_mac)
SELECT grant_digest,scope_set,scope_mac FROM oauth_prod_scope_sets_previous;
DROP TABLE oauth_prod_scope_sets_previous;
CREATE TRIGGER oauth_prod_scope_sets_immutable BEFORE UPDATE ON oauth_prod_scope_sets
BEGIN SELECT RAISE(ABORT,'OAUTH_SCOPE_CONSENT_IMMUTABLE'); END;
CREATE TABLE oauth_prod_native_targeted_batch_intents (
 intent_id TEXT NOT NULL PRIMARY KEY REFERENCES arr_command_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 group_stamp TEXT NOT NULL CHECK(length(group_stamp)=64 AND group_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*'),
 batch_ref TEXT NOT NULL CHECK(length(batch_ref)=36),
 plan_digest TEXT NOT NULL CHECK(length(plan_digest)=64 AND plan_digest NOT GLOB '*[^0-9a-f]*'),
 batch_position INTEGER NOT NULL CHECK(typeof(batch_position)='integer' AND batch_position BETWEEN 1 AND 25),
 batch_size INTEGER NOT NULL CHECK(typeof(batch_size)='integer' AND batch_size BETWEEN 2 AND 25 AND batch_position<=batch_size)
);
CREATE TRIGGER oauth_prod_native_targeted_batch_intents_immutable BEFORE UPDATE ON oauth_prod_native_targeted_batch_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_TARGETED_BATCH_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_targeted_batch_intents_insert_guard BEFORE INSERT ON oauth_prod_native_targeted_batch_intents
WHEN NOT EXISTS(SELECT 1 FROM arr_command_intents WHERE id=NEW.intent_id AND operation='targeted-search' AND channel='mcp' AND state='reserved' AND batch_ref=NEW.batch_ref AND batch_position=NEW.batch_position AND batch_size=NEW.batch_size AND scheduler_run_id IS NULL AND dispatch_admitted_at_ms IS NULL AND claim_digest IS NULL)
OR EXISTS(SELECT 1 FROM oauth_prod_native_command_intents WHERE intent_id=NEW.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_TARGETED_BATCH_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_targeted_batch_intents_delete_guard BEFORE DELETE ON oauth_prod_native_targeted_batch_intents
WHEN EXISTS(SELECT 1 FROM arr_command_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_TARGETED_BATCH_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_targeted_batch_intents_cross_guard BEFORE INSERT ON oauth_prod_native_command_intents
WHEN EXISTS(SELECT 1 FROM oauth_prod_native_targeted_batch_intents WHERE intent_id=NEW.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_TARGETED_BATCH_INTENT_IMMUTABLE'); END;
COMMIT;
