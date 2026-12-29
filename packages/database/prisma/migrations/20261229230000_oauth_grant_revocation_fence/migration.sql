-- A durable tombstone prevents late issuance after a refresh-token replay.
-- Exhaustion fails closed for this provider binding until explicit recovery.
BEGIN IMMEDIATE;
ALTER TABLE oauth_provider_binding ADD COLUMN revocation_hold INTEGER NOT NULL DEFAULT 0 CHECK(revocation_hold IN (0,1));
CREATE TABLE oauth_provider_revocations (
 grant_digest TEXT NOT NULL PRIMARY KEY CHECK(length(grant_digest)=64 AND grant_digest NOT GLOB '*[^0-9a-f]*'),
 expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms>0),
 reason TEXT NOT NULL CHECK(reason IN ('revoked','refresh-replay'))
);
CREATE INDEX oauth_provider_revocations_expires_at_ms_idx ON oauth_provider_revocations(expires_at_ms);
COMMIT;
