-- Write consent is never inferred from an existing read source.
-- Source revision and MAC are immutable and deleted with the selected source.
BEGIN IMMEDIATE;
CREATE TABLE oauth_prod_preference_write_bindings (
 grant_digest TEXT NOT NULL CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 source_id TEXT NOT NULL,
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 binding_mac TEXT NOT NULL CHECK(length(binding_mac)=64 AND binding_mac NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(grant_digest,source_id),
 FOREIGN KEY(grant_digest,source_id) REFERENCES oauth_production_read_sources(grant_digest,source_id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TRIGGER oauth_prod_preference_write_bindings_immutable BEFORE UPDATE ON oauth_prod_preference_write_bindings
BEGIN
 SELECT RAISE(ABORT,'OAUTH_PREFERENCE_WRITE_BINDING_IMMUTABLE');
END;
COMMIT;
