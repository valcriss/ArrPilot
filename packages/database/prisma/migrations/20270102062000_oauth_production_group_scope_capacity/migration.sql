-- Scope labels are still a closed vocabulary. Its complete canonical form
-- with three independent bulk qualifiers is 299 characters. Preserve all
-- existing scope consent/MAC bytes; no scope is added to an existing grant.
BEGIN IMMEDIATE;
DROP TRIGGER oauth_prod_scope_sets_immutable;
ALTER TABLE oauth_prod_scope_sets RENAME TO oauth_prod_scope_sets_previous;
CREATE TABLE oauth_prod_scope_sets (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 scope_set TEXT NOT NULL CHECK(length(scope_set) BETWEEN 13 AND 299 AND substr(scope_set,1,13)='library:read '),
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
COMMIT;
