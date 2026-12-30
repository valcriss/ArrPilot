-- Existing grants have no extra scope set and stay library:read only.
-- New explicitly approved read scopes are MAC-bound to the exact grant,
-- issuer/client/account/session and checked on every token read/renewal.
BEGIN IMMEDIATE;
CREATE TABLE oauth_prod_scope_sets (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 scope_set TEXT NOT NULL CHECK(length(scope_set) BETWEEN 13 AND 256 AND substr(scope_set,1,13)='library:read '),
 scope_mac TEXT NOT NULL CHECK(length(scope_mac)=64 AND scope_mac NOT GLOB '*[^0-9a-f]*'),
 FOREIGN KEY(grant_digest) REFERENCES oauth_production_read_grants(grant_digest) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE TRIGGER oauth_prod_scope_sets_immutable BEFORE UPDATE ON oauth_prod_scope_sets
BEGIN
 SELECT RAISE(ABORT,'OAUTH_SCOPE_CONSENT_IMMUTABLE');
END;
COMMIT;
