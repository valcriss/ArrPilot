-- Separate, exact native addition OAuth consent. Source selection removal
-- removes the authorization binding, but not the original command receipt.
BEGIN IMMEDIATE;
CREATE TABLE oauth_prod_native_addition_bindings (
 grant_digest TEXT NOT NULL CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 source_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('movie-addition','series-addition')),
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 write_epoch TEXT NOT NULL CHECK(length(write_epoch)=36),
 binding_mac TEXT NOT NULL CHECK(length(binding_mac)=64 AND binding_mac NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(grant_digest,source_id),
 FOREIGN KEY(grant_digest,source_id) REFERENCES oauth_production_read_sources(grant_digest,source_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TRIGGER oauth_prod_native_addition_bindings_immutable BEFORE UPDATE ON oauth_prod_native_addition_bindings
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_BINDING_IMMUTABLE'); END;
CREATE TABLE oauth_prod_native_addition_movie_intents (
 intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_movie_addition_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*')
);
CREATE TRIGGER oauth_prod_native_addition_movie_intents_immutable BEFORE UPDATE ON oauth_prod_native_addition_movie_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_MOVIE_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_addition_movie_intents_insert_guard BEFORE INSERT ON oauth_prod_native_addition_movie_intents
WHEN NOT EXISTS(SELECT 1 FROM arr_movie_addition_intents WHERE id=NEW.intent_id AND channel='mcp' AND state='reserved' AND dispatched_at_ms IS NULL AND claim_digest IS NULL)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_MOVIE_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_addition_movie_intents_delete_guard BEFORE DELETE ON oauth_prod_native_addition_movie_intents
WHEN EXISTS(SELECT 1 FROM arr_movie_addition_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_MOVIE_INTENT_IMMUTABLE'); END;
CREATE TABLE oauth_prod_native_addition_series_intents (
 intent_id TEXT PRIMARY KEY NOT NULL REFERENCES arr_series_addition_intents(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 grant_stamp TEXT NOT NULL CHECK(length(grant_stamp)=64 AND grant_stamp NOT GLOB '*[^0-9a-f]*'),
 intent_mac TEXT NOT NULL CHECK(length(intent_mac)=64 AND intent_mac NOT GLOB '*[^0-9a-f]*')
);
CREATE TRIGGER oauth_prod_native_addition_series_intents_immutable BEFORE UPDATE ON oauth_prod_native_addition_series_intents
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_SERIES_INTENT_IMMUTABLE'); END;
CREATE TRIGGER oauth_prod_native_addition_series_intents_insert_guard BEFORE INSERT ON oauth_prod_native_addition_series_intents
WHEN NOT EXISTS(SELECT 1 FROM arr_series_addition_intents WHERE id=NEW.intent_id AND channel='mcp' AND state='reserved' AND dispatched_at_ms IS NULL AND claim_digest IS NULL)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_SERIES_INTENT_NOT_RESERVED'); END;
CREATE TRIGGER oauth_prod_native_addition_series_intents_delete_guard BEFORE DELETE ON oauth_prod_native_addition_series_intents
WHEN EXISTS(SELECT 1 FROM arr_series_addition_intents WHERE id=OLD.intent_id)
BEGIN SELECT RAISE(ABORT,'OAUTH_NATIVE_ADDITION_SERIES_INTENT_IMMUTABLE'); END;
COMMIT;
