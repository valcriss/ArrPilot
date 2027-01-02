-- Dedicated local upgrade draft authority only; never a native command or scheduler grant.
BEGIN IMMEDIATE;
CREATE TABLE oauth_prod_upgrade_draft_bindings (
 grant_digest TEXT NOT NULL CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 source_id TEXT NOT NULL,
 binding_revision TEXT NOT NULL CHECK(length(binding_revision)=64 AND binding_revision NOT GLOB '*[^0-9a-f]*'),
 source_grant_revision TEXT NOT NULL CHECK(length(source_grant_revision)=32 AND source_grant_revision NOT GLOB '*[^0-9a-f]*'),
 activation_id TEXT NOT NULL CHECK(length(activation_id)=36),
 write_epoch TEXT NOT NULL CHECK(length(write_epoch)=36),
 binding_mac TEXT NOT NULL CHECK(length(binding_mac)=64 AND binding_mac NOT GLOB '*[^0-9a-f]*'),
 PRIMARY KEY(grant_digest,source_id),
 FOREIGN KEY(grant_digest,source_id) REFERENCES oauth_production_read_sources(grant_digest,source_id) ON DELETE CASCADE ON UPDATE RESTRICT
) STRICT;
CREATE TRIGGER oauth_prod_upgrade_draft_bindings_immutable BEFORE UPDATE ON oauth_prod_upgrade_draft_bindings
BEGIN
 SELECT RAISE(ABORT,'OAUTH_UPGRADE_DRAFT_BINDING_IMMUTABLE');
END;
COMMIT;
