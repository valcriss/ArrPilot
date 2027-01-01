-- A pending invitation is a bounded, single-use capability, not a user account.
-- Only a SHA-256 digest of the random capability is persisted.
BEGIN IMMEDIATE;
CREATE TABLE offline_account_invitations (
  id TEXT NOT NULL UNIQUE CHECK(length(id)=36),
  email_normalized TEXT PRIMARY KEY NOT NULL CHECK(length(email_normalized) BETWEEN 3 AND 254 AND email_normalized=lower(email_normalized) AND instr(email_normalized,char(0))=0),
  token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest)=64 AND token_digest NOT GLOB '*[^0-9a-f]*'),
  issuer_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  issuer_credential_at_ms INTEGER NOT NULL CHECK(typeof(issuer_credential_at_ms)='integer' AND issuer_credential_at_ms>0),
  issuer_factor_id TEXT NOT NULL CHECK(length(issuer_factor_id) BETWEEN 1 AND 128),
  role_key TEXT NOT NULL CHECK(role_key IN ('administrator','user','observer')),
  created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0 AND created_at_ms<=9007199081940991),
  expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms=created_at_ms+172800000)
);
CREATE INDEX offline_account_invitations_expiry_idx ON offline_account_invitations(expires_at_ms);
CREATE INDEX offline_account_invitations_issuer_idx ON offline_account_invitations(issuer_id);
CREATE TABLE offline_invitation_events (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  invitation_id TEXT NOT NULL CHECK(length(invitation_id)=36),
  actor_id TEXT NOT NULL CHECK(length(actor_id) BETWEEN 1 AND 128),
  action TEXT NOT NULL CHECK(action IN ('issued','superseded','cancelled','redeemed','issuer-disabled','superseded-by-account')),
  role_key TEXT NOT NULL CHECK(role_key IN ('administrator','user','observer')),
  observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX offline_invitation_events_at_idx ON offline_invitation_events(observed_at_ms);
COMMIT;
