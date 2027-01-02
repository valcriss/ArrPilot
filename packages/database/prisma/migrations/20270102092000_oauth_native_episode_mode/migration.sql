-- Only the closed monitoring:mode qualifier expands the canonical vocabulary.
-- Existing scope text and MAC remain byte-identical.
BEGIN IMMEDIATE;
DROP TRIGGER oauth_prod_scope_sets_immutable;
ALTER TABLE oauth_prod_scope_sets RENAME TO oauth_prod_scope_sets_previous;
CREATE TABLE oauth_prod_scope_sets (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 scope_set TEXT NOT NULL CHECK(length(scope_set) BETWEEN 13 AND 343 AND substr(scope_set,1,13)='library:read '),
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
CREATE TABLE oauth_prod_native_episode_mode_intents (
 intent_id TEXT NOT NULL PRIMARY KEY REFERENCES arr_episode_monitoring_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 plan_stamp TEXT NOT NULL CHECK(length(plan_stamp)=64 AND plan_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*'),
 review_id TEXT NOT NULL CHECK(length(review_id)=36),
 plan_digest TEXT NOT NULL CHECK(length(plan_digest)=64 AND plan_digest NOT GLOB '*[^0-9a-f]*'),
 step INTEGER NOT NULL CHECK(step IN (1,2))
);
CREATE TRIGGER oauth_prod_native_episode_mode_intents_immutable BEFORE UPDATE ON oauth_prod_native_episode_mode_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_EPISODE_MODE_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_episode_mode_intents_insert_guard BEFORE INSERT ON oauth_prod_native_episode_mode_intents
WHEN NOT EXISTS(
 SELECT 1 FROM arr_episode_monitoring_intents i JOIN arr_episode_mode_steps s ON s.intent_id=i.id
 WHERE i.id=NEW.intent_id AND i.channel='mcp' AND i.state='reserved' AND i.dispatched_at_ms IS NULL AND i.claim_digest IS NULL
 AND s.review_id=NEW.review_id AND s.step=NEW.step
) OR EXISTS(SELECT 1 FROM oauth_prod_native_monitoring_episode_intents c WHERE c.intent_id=NEW.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_EPISODE_MODE_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_episode_mode_intents_delete_guard BEFORE DELETE ON oauth_prod_native_episode_mode_intents
WHEN EXISTS(SELECT 1 FROM arr_episode_monitoring_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_EPISODE_MODE_INTENT_IMMUTABLE'); END;
-- Cross-domain attribution is forbidden regardless of insertion order.
CREATE TRIGGER oauth_prod_native_episode_mode_intents_cross_guard BEFORE INSERT ON oauth_prod_native_monitoring_episode_intents
WHEN EXISTS(SELECT 1 FROM oauth_prod_native_episode_mode_intents m WHERE m.intent_id=NEW.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_EPISODE_MODE_INTENT_IMMUTABLE'); END;
COMMIT;
