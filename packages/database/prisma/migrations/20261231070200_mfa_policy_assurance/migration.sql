-- Record installation MFA policy and exact session/grant assurance.
-- Legacy sessions and grants are backfilled only from coherent confirmed MFA evidence.
BEGIN IMMEDIATE;
CREATE TABLE installation_mfa_policy (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 mode TEXT NOT NULL CHECK(mode IN ('all','administrator','optional')),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 2147483647),
 updated_at_ms INTEGER CHECK(updated_at_ms IS NULL OR (typeof(updated_at_ms)='integer' AND updated_at_ms>0))
);
INSERT INTO installation_mfa_policy VALUES(1,'administrator',1,NULL);
CREATE TABLE web_session_security_evidence (
 session_id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 role_key TEXT NOT NULL CHECK(role_key IN ('administrator','user','observer')),
 credential_at_ms INTEGER NOT NULL CHECK(typeof(credential_at_ms)='integer' AND credential_at_ms>0),
 assurance TEXT NOT NULL CHECK(assurance IN ('mfa','password-only')),
 factor_id TEXT CHECK(factor_id IS NULL OR length(factor_id) BETWEEN 1 AND 128),
 factor_confirmed_at_ms INTEGER CHECK(factor_confirmed_at_ms IS NULL OR (typeof(factor_confirmed_at_ms)='integer' AND factor_confirmed_at_ms>0)),
 policy_revision INTEGER NOT NULL CHECK(typeof(policy_revision)='integer' AND policy_revision BETWEEN 1 AND 2147483647),
 FOREIGN KEY(session_id,user_id) REFERENCES web_sessions(id,user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CHECK((assurance='mfa' AND factor_id IS NOT NULL AND factor_confirmed_at_ms IS NOT NULL) OR
       (assurance='password-only' AND factor_id IS NULL AND factor_confirmed_at_ms IS NULL))
);
CREATE INDEX web_session_security_owner_idx ON web_session_security_evidence(user_id,assurance,session_id);
-- The old application issued sessions only after confirmed MFA. Existing
-- unrevoked sessions with coherent current factor/password/role may be
-- carried as such; any missing/invalid evidence remains fail closed.
INSERT INTO web_session_security_evidence
SELECT s.id,s.user_id,u.role_key,p.updated_at_ms,'mfa',f.id,f.confirmed_at_ms,1
FROM web_sessions s
JOIN user_accounts u ON u.id=s.user_id AND u.is_active=1
JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
JOIN account_password_credentials p ON p.user_id=u.id AND p.updated_at_ms<=s.created_at_ms
JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL AND f.last_accepted_step IS NOT NULL AND f.confirmed_at_ms<=s.created_at_ms
WHERE s.revoked_at_ms IS NULL AND u.role_key IN('administrator','user','observer');

CREATE TABLE production_oauth_security_evidence (
 grant_digest TEXT NOT NULL PRIMARY KEY,
 user_id TEXT NOT NULL,
 role_key TEXT NOT NULL CHECK(role_key IN ('administrator','user','observer')),
 credential_at_ms INTEGER NOT NULL CHECK(typeof(credential_at_ms)='integer' AND credential_at_ms>0),
 assurance TEXT NOT NULL CHECK(assurance IN ('mfa','password-only')),
 factor_id TEXT CHECK(factor_id IS NULL OR length(factor_id) BETWEEN 1 AND 128),
 factor_confirmed_at_ms INTEGER CHECK(factor_confirmed_at_ms IS NULL OR (typeof(factor_confirmed_at_ms)='integer' AND factor_confirmed_at_ms>0)),
 policy_revision INTEGER NOT NULL CHECK(typeof(policy_revision)='integer' AND policy_revision BETWEEN 1 AND 2147483647),
 FOREIGN KEY(grant_digest,user_id) REFERENCES oauth_production_read_grants(grant_digest,user_id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CHECK((assurance='mfa' AND factor_id IS NOT NULL AND factor_confirmed_at_ms IS NOT NULL) OR
       (assurance='password-only' AND factor_id IS NULL AND factor_confirmed_at_ms IS NULL))
);
CREATE INDEX production_oauth_security_owner_idx ON production_oauth_security_evidence(user_id,assurance,grant_digest);
-- Historical consent required confirmed MFA at issuance and existing triggers
-- revoke by account/password/factor changes. A rolling grant may legitimately
-- outlive its approval session; do not require a separate historical session.
INSERT INTO production_oauth_security_evidence
SELECT g.grant_digest,g.user_id,u.role_key,p.updated_at_ms,'mfa',f.id,f.confirmed_at_ms,1
FROM oauth_production_read_grants g
JOIN user_accounts u ON u.id=g.user_id AND u.is_active=1
JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
JOIN account_password_credentials p ON p.user_id=u.id AND p.updated_at_ms<=g.created_at_ms
JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL AND f.last_accepted_step IS NOT NULL AND f.confirmed_at_ms<=g.created_at_ms
WHERE g.revoked=0 AND u.role_key IN('administrator','user','observer');
CREATE TABLE mfa_policy_events (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 actor_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 previous_mode TEXT NOT NULL CHECK(previous_mode IN ('all','administrator','optional')),
 next_mode TEXT NOT NULL CHECK(next_mode IN ('all','administrator','optional') AND next_mode<>previous_mode),
 revision INTEGER NOT NULL UNIQUE CHECK(typeof(revision)='integer' AND revision BETWEEN 2 AND 2147483647),
 observed_at_ms INTEGER NOT NULL CHECK(typeof(observed_at_ms)='integer' AND observed_at_ms>0)
);
CREATE INDEX mfa_policy_events_at_idx ON mfa_policy_events(observed_at_ms DESC,id);
DROP TRIGGER arr_account_security_mfa_confirmed;
ALTER TABLE arr_account_security_notifications RENAME TO arr_account_security_notifications_before_mfa_policy;
-- Personal security evidence is deliberately distinct from source and global
-- notification tables. It cannot be selected by an existing delivery route.
CREATE TABLE arr_account_security_notifications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  user_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  code TEXT NOT NULL CHECK(code IN ('mfa-enrolled','arr-read-grant-activated','arr-write-grant-activated','arr-write-grant-revoked','arr-source-grant-revoked','oauth-refresh-replay','password-reset-local','password-reset-link','recovery-codes-generated','recovery-code-used','password-changed-web','passkey-enrolled','passkey-revoked','passkey-used','mfa-removed')),
  observed_at_ms INTEGER NOT NULL CHECK(observed_at_ms>0)
);
INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms)
SELECT id,user_id,code,observed_at_ms FROM arr_account_security_notifications_before_mfa_policy;
DROP TABLE arr_account_security_notifications_before_mfa_policy;
CREATE INDEX arr_account_security_owner_idx ON arr_account_security_notifications(user_id,observed_at_ms DESC,id DESC);
CREATE INDEX arr_account_security_retention_idx ON arr_account_security_notifications(observed_at_ms);
-- The guarded TOTP update and its owner event commit as one SQLite statement.
-- An interactive ORM transaction would hold a writer while the competing
-- synchronous SQLite adapter waits on that writer in the same process.
CREATE TRIGGER arr_account_security_mfa_confirmed
AFTER UPDATE OF confirmed_at_ms ON totp_factors
WHEN OLD.confirmed_at_ms IS NULL AND NEW.confirmed_at_ms IS NOT NULL
BEGIN
  DELETE FROM arr_account_security_notifications WHERE observed_at_ms<NEW.confirmed_at_ms-31622400000;
  DELETE FROM arr_account_security_notifications WHERE id IN (
    SELECT id FROM arr_account_security_notifications WHERE user_id=NEW.user_id
    ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 255
  );
  DELETE FROM arr_account_security_notifications WHERE id IN (
    SELECT id FROM arr_account_security_notifications ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999
  );
  INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms)
  VALUES(lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab', (random() & 3)+1, 1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))),NEW.user_id,'mfa-enrolled',NEW.confirmed_at_ms);
END;

ALTER TABLE password_reset_links RENAME TO password_reset_links_before_policy;
CREATE TABLE password_reset_links (
  id TEXT NOT NULL UNIQUE CHECK(length(id)=36),
  target_id TEXT PRIMARY KEY NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest)=64 AND token_digest NOT GLOB '*[^0-9a-f]'),
  issuer_id TEXT NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  issuer_credential_at_ms INTEGER NOT NULL CHECK(typeof(issuer_credential_at_ms)='integer' AND issuer_credential_at_ms>0),
  issuer_factor_id TEXT NOT NULL CHECK(length(issuer_factor_id) BETWEEN 1 AND 128),
  target_credential_at_ms INTEGER NOT NULL CHECK(typeof(target_credential_at_ms)='integer' AND target_credential_at_ms>0),
  target_factor_id TEXT CHECK(target_factor_id IS NULL OR length(target_factor_id) BETWEEN 1 AND 128),
  target_role TEXT NOT NULL CHECK(target_role IN ('administrator','user','observer')),
  created_at_ms INTEGER NOT NULL CHECK(typeof(created_at_ms)='integer' AND created_at_ms>0 AND created_at_ms<=9007199252940991),
  expires_at_ms INTEGER NOT NULL CHECK(typeof(expires_at_ms)='integer' AND expires_at_ms=created_at_ms+1800000),
  target_assurance TEXT NOT NULL DEFAULT 'mfa' CHECK(target_assurance IN ('mfa','password-only')),
  target_policy_revision INTEGER CHECK(target_policy_revision IS NULL OR (typeof(target_policy_revision)='integer' AND target_policy_revision BETWEEN 1 AND 2147483647)),
  CHECK((target_assurance='mfa' AND target_factor_id IS NOT NULL AND target_policy_revision IS NULL) OR
        (target_assurance='password-only' AND target_factor_id IS NULL AND target_policy_revision IS NOT NULL))
);
INSERT INTO password_reset_links(id,target_id,token_digest,issuer_id,issuer_credential_at_ms,issuer_factor_id,target_credential_at_ms,target_factor_id,target_role,created_at_ms,expires_at_ms,target_assurance,target_policy_revision)
SELECT id,target_id,token_digest,issuer_id,issuer_credential_at_ms,issuer_factor_id,target_credential_at_ms,target_factor_id,target_role,created_at_ms,expires_at_ms,'mfa',NULL FROM password_reset_links_before_policy;
DROP TABLE password_reset_links_before_policy;
CREATE INDEX password_reset_links_expiry_idx ON password_reset_links(expires_at_ms);
CREATE INDEX password_reset_links_issuer_idx ON password_reset_links(issuer_id);
-- Removing explicit proof permanently is safe even if a separate action later
-- restores the old account role, factor timestamp or active flag. The normal
-- credential and account writers still perform their targeted revocations;
-- changing only the last accepted TOTP step must not invalidate sessions.
CREATE TRIGGER web_mfa_evidence_account_changed AFTER UPDATE OF role_key,is_active ON user_accounts
WHEN OLD.role_key<>NEW.role_key OR OLD.is_active<>NEW.is_active
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.id;
END;
CREATE TRIGGER web_mfa_evidence_password_changed AFTER UPDATE OF password_hash,updated_at_ms ON account_password_credentials
WHEN OLD.password_hash<>NEW.password_hash OR OLD.updated_at_ms<>NEW.updated_at_ms
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER web_mfa_evidence_password_removed AFTER DELETE ON account_password_credentials
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.user_id;
END;
CREATE TRIGGER web_mfa_evidence_factor_added AFTER INSERT ON totp_factors
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=NEW.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=NEW.user_id;
END;
CREATE TRIGGER web_mfa_evidence_factor_changed AFTER UPDATE OF id,user_id,secret_envelope,confirmed_at_ms ON totp_factors
WHEN OLD.id<>NEW.id OR OLD.user_id<>NEW.user_id OR OLD.secret_envelope<>NEW.secret_envelope OR OLD.confirmed_at_ms IS NOT NEW.confirmed_at_ms
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id IN (OLD.user_id,NEW.user_id);
 DELETE FROM production_oauth_security_evidence WHERE user_id IN (OLD.user_id,NEW.user_id);
END;
CREATE TRIGGER web_mfa_evidence_factor_removed AFTER DELETE ON totp_factors
BEGIN
 DELETE FROM web_session_security_evidence WHERE user_id=OLD.user_id;
 DELETE FROM production_oauth_security_evidence WHERE user_id=OLD.user_id;
END;

COMMIT;
