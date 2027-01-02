-- Extend the closed canonical OAuth vocabulary to exactly 327 characters.
-- Existing consent text and MAC remain byte-identical.
BEGIN IMMEDIATE;
DROP TRIGGER oauth_prod_scope_sets_immutable;
ALTER TABLE oauth_prod_scope_sets RENAME TO oauth_prod_scope_sets_previous;
CREATE TABLE oauth_prod_scope_sets (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 scope_set TEXT NOT NULL CHECK(length(scope_set) BETWEEN 13 AND 327 AND substr(scope_set,1,13)='library:read '),
 scope_mac TEXT NOT NULL CHECK(length(scope_mac)=64 AND scope_mac NOT GLOB '*[^0-9a-f]*'),
 FOREIGN KEY(grant_digest) REFERENCES oauth_production_read_grants(grant_digest) ON DELETE CASCADE ON UPDATE RESTRICT
);
INSERT INTO oauth_prod_scope_sets(grant_digest,scope_set,scope_mac)
SELECT grant_digest,scope_set,scope_mac FROM oauth_prod_scope_sets_previous;
DROP TABLE oauth_prod_scope_sets_previous;
CREATE TRIGGER oauth_prod_scope_sets_immutable BEFORE UPDATE ON oauth_prod_scope_sets
BEGIN
 SELECT RAISE(ABORT,'OAUTH_SCOPE_CONSENT_IMMUTABLE');
END;
CREATE TABLE oauth_prod_native_policy_bindings (
 grant_digest TEXT NOT NULL CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 source_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('series-policy','season-policy')),
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 write_epoch TEXT NOT NULL CHECK(length(write_epoch)=36),
 binding_mac TEXT NOT NULL CHECK(length(binding_mac)=64 AND binding_mac NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(grant_digest,source_id,operation),
 FOREIGN KEY(grant_digest,source_id) REFERENCES oauth_production_read_sources(grant_digest,source_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TRIGGER oauth_prod_native_policy_bindings_immutable BEFORE UPDATE ON oauth_prod_native_policy_bindings
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_BINDING_IMMUTABLE'); END;
CREATE TABLE oauth_prod_native_policy_series_intents (
 intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_series_policy_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*')
);
CREATE TRIGGER oauth_prod_native_policy_series_intents_immutable BEFORE UPDATE ON oauth_prod_native_policy_series_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_policy_series_intents_insert_guard BEFORE INSERT ON oauth_prod_native_policy_series_intents
WHEN NOT EXISTS(SELECT 1 FROM arr_series_policy_intents WHERE id=NEW.intent_id AND channel='mcp' AND state='reserved' AND dispatched_at_ms IS NULL AND claim_digest IS NULL)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_policy_series_intents_delete_guard BEFORE DELETE ON oauth_prod_native_policy_series_intents
WHEN EXISTS(SELECT 1 FROM arr_series_policy_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_INTENT_IMMUTABLE'); END;
CREATE TABLE oauth_prod_native_policy_season_intents (
 intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_season_policy_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*')
);
CREATE TRIGGER oauth_prod_native_policy_season_intents_immutable BEFORE UPDATE ON oauth_prod_native_policy_season_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_policy_season_intents_insert_guard BEFORE INSERT ON oauth_prod_native_policy_season_intents
WHEN NOT EXISTS(SELECT 1 FROM arr_season_policy_intents WHERE id=NEW.intent_id AND channel='mcp' AND state='reserved' AND dispatched_at_ms IS NULL AND claim_digest IS NULL)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_policy_season_intents_delete_guard BEFORE DELETE ON oauth_prod_native_policy_season_intents
WHEN EXISTS(SELECT 1 FROM arr_season_policy_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_POLICY_INTENT_IMMUTABLE'); END;
COMMIT;
