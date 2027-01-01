import { readCustomRoleDefinition } from "./custom-role-store.mjs";
import {
  admitSession,
  signInDisposition,
  validMfaRoleBinding,
} from "./mfa-policy-model.mjs";
const validTime = (v) =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const isPolicy = (v) =>
  v === "all" || v === "administrator" || v === "optional";
const isRole = (v) => v === "administrator" || v === "user" || v === "observer";
const isAssurance = (v) => v === "mfa" || v === "password-only";
export function readMfaPolicy(db) {
  const row = db
    .prepare(
      "SELECT mode,revision,updated_at_ms FROM installation_mfa_policy WHERE singleton=1",
    )
    .get();
  if (
    !row ||
    !isPolicy(row.mode) ||
    !validTime(row.revision) ||
    row.revision > 2147483647 ||
    (row.updated_at_ms !== null && !validTime(row.updated_at_ms))
  )
    return null;
  return {
    mode: row.mode,
    revision: row.revision,
    updatedAtMs: row.updated_at_ms,
  };
}
export function readAccountMfaState(db, userId) {
  const policy = readMfaPolicy(db);
  if (!policy) return null;
  const row = db
    .prepare(
      `SELECT u.id,u.role_key AS role,r.is_builtin AS builtin,ar.revision AS assignment_revision,p.updated_at_ms AS credential_at,
    f.id AS factor_id,f.confirmed_at_ms AS confirmed_at,f.last_accepted_step AS last_step
    FROM user_accounts u JOIN roles r ON r.key=u.role_key
    JOIN account_role_assignment_revisions ar ON ar.user_id=u.id
    JOIN account_password_credentials p ON p.user_id=u.id
    LEFT JOIN totp_factors f ON f.user_id=u.id
    WHERE u.id=? AND u.is_active=1`,
    )
    .get(userId);
  if (!row || row.id !== userId || !validTime(row.credential_at)) return null;
  const revision =
    row.builtin === 1 && isRole(row.role)
      ? null
      : row.builtin === 0
        ? readCustomRoleDefinition(db, row.role)?.revision
        : undefined;
  if (revision === undefined || !validMfaRoleBinding(row.role, revision))
    return null;
  let factor;
  let factorId = null,
    factorConfirmedAt = null;
  if (
    row.factor_id === null &&
    row.confirmed_at === null &&
    row.last_step === null
  ) {
    // The absence of TOTP is not enough to prove there is no second factor.
    // An orphaned active passkey or recovery-code set is inconsistent state,
    // never permission to downgrade to password-only authentication. Check
    // only this missing-factor branch to avoid work for established MFA.
    const orphaned = db
      .prepare(
        `SELECT EXISTS(SELECT 1 FROM account_passkey_credentials WHERE user_id=? AND revoked_at_ms IS NULL) OR EXISTS(SELECT 1 FROM account_recovery_codes WHERE user_id=?) AS present`,
      )
      .get(userId, userId);
    if (orphaned?.present !== 0) return null;
    factor = "missing";
  } else if (
    typeof row.factor_id === "string" &&
    row.factor_id.length >= 1 &&
    row.factor_id.length <= 128
  ) {
    if (row.confirmed_at === null && row.last_step === null) {
      factor = "pending";
      factorId = row.factor_id;
    } else if (
      validTime(row.confirmed_at) &&
      typeof row.last_step === "number" &&
      Number.isSafeInteger(row.last_step) &&
      row.last_step >= 0
    ) {
      factor = "confirmed";
      factorId = row.factor_id;
      factorConfirmedAt = row.confirmed_at;
    } else return null;
  } else return null;
  return {
    userId,
    role: row.role,
    roleRevision: revision,
    assignmentRevision: row.assignment_revision,
    credentialAt: row.credential_at,
    factor,
    factorId,
    factorConfirmedAt,
    policy: policy.mode,
    policyRevision: policy.revision,
    active: true,
  };
}
function exactEvidence(row, account) {
  return (
    row.user_id === account.userId &&
    row.role_key === account.role &&
    row.role_revision === account.roleRevision &&
    row.credential_at_ms === account.credentialAt &&
    isAssurance(row.assurance) &&
    row.factor_id === account.factorId &&
    row.factor_confirmed_at_ms === account.factorConfirmedAt &&
    validTime(row.policy_revision) &&
    row.policy_revision <= account.policyRevision &&
    admitSession({ ...account, assurance: row.assurance })
  );
}
/** For callers that already verified the credential and factor in the same writer.
 * The record is not a proof by itself: it must be written atomically with a
 * verified authentication path, and must agree with the live policy and account. */
export function insertSessionAssuranceWithinWriter(
  db,
  sessionId,
  userId,
  assurance,
  expectedRoleRevision = null,
) {
  const account = readAccountMfaState(db, userId);
  if (
    !account ||
    account.roleRevision !== expectedRoleRevision ||
    !admitSession({ ...account, assurance })
  )
    return false;
  const session = db
    .prepare(
      "SELECT user_id,created_at_ms,revoked_at_ms FROM web_sessions WHERE id=?",
    )
    .get(sessionId);
  if (
    !session ||
    session.user_id !== userId ||
    session.revoked_at_ms !== null ||
    !validTime(session.created_at_ms) ||
    session.created_at_ms < account.credentialAt ||
    (account.factorConfirmedAt !== null &&
      session.created_at_ms < account.factorConfirmedAt)
  )
    return false;
  return (
    db
      .prepare(
        "INSERT INTO web_session_security_evidence(session_id,user_id,role_key,credential_at_ms,assurance,factor_id,factor_confirmed_at_ms,policy_revision,role_revision) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        sessionId,
        userId,
        account.role,
        account.credentialAt,
        assurance,
        account.factorId,
        account.factorConfirmedAt,
        account.policyRevision,
        account.roleRevision,
      ).changes === 1
  );
}
export function readSessionAssuranceForResolution(db, sessionId, userId) {
  const account = readAccountMfaState(db, userId);
  if (!account) return null;
  const row = db
    .prepare(
      "SELECT evidence.* FROM web_session_security_evidence evidence JOIN web_sessions s ON s.id=evidence.session_id AND s.user_id=evidence.user_id WHERE evidence.session_id=? AND evidence.user_id=? AND s.revoked_at_ms IS NULL",
    )
    .get(sessionId, userId);
  return row && exactEvidence(row, account) && isAssurance(row.assurance)
    ? row.assurance
    : null;
}
export function readLiveSessionAssurance(db, sessionId, userId, now) {
  if (!validTime(now)) return null;
  const account = readAccountMfaState(db, userId);
  if (!account) return null;
  const row = db
    .prepare(
      `SELECT evidence.* FROM web_session_security_evidence evidence JOIN web_sessions s ON s.id=evidence.session_id AND s.user_id=evidence.user_id
    WHERE evidence.session_id=? AND evidence.user_id=? AND s.revoked_at_ms IS NULL AND s.created_at_ms>0
      AND s.last_activity_at_ms>=s.created_at_ms AND s.last_activity_at_ms<=?
      AND s.absolute_expires_at_ms>? AND s.absolute_expires_at_ms<=9007199254740991
      AND s.absolute_expires_at_ms-s.created_at_ms<=2592000000 AND s.last_activity_at_ms>?`,
    )
    .get(sessionId, userId, now, now, now - 86400000);
  return row && exactEvidence(row, account) && isAssurance(row.assurance)
    ? row.assurance
    : null;
}
export function insertGrantAssuranceWithinWriter(
  db,
  grantDigest,
  sessionId,
  userId,
  now,
) {
  const account = readAccountMfaState(db, userId),
    assurance = readLiveSessionAssurance(db, sessionId, userId, now);
  if (!account || !assurance) return false;
  const grant = db
    .prepare(
      "SELECT user_id,approval_session_id,created_at_ms,revoked FROM oauth_production_read_grants WHERE grant_digest=?",
    )
    .get(grantDigest);
  if (
    !grant ||
    grant.user_id !== userId ||
    grant.approval_session_id !== sessionId ||
    grant.revoked !== 0 ||
    !validTime(grant.created_at_ms) ||
    grant.created_at_ms < account.credentialAt ||
    (account.factorConfirmedAt !== null &&
      grant.created_at_ms < account.factorConfirmedAt)
  )
    return false;
  return (
    db
      .prepare(
        "INSERT INTO production_oauth_security_evidence(grant_digest,user_id,role_key,credential_at_ms,assurance,factor_id,factor_confirmed_at_ms,policy_revision,role_revision) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .run(
        grantDigest,
        userId,
        account.role,
        account.credentialAt,
        assurance,
        account.factorId,
        account.factorConfirmedAt,
        account.policyRevision,
        account.roleRevision,
      ).changes === 1
  );
}
export function readLiveGrantAssurance(db, grantDigest, userId, now) {
  if (!validTime(now)) return null;
  const account = readAccountMfaState(db, userId);
  if (!account) return null;
  const row = db
    .prepare(
      "SELECT evidence.* FROM production_oauth_security_evidence evidence JOIN oauth_production_read_grants g ON g.grant_digest=evidence.grant_digest AND g.user_id=evidence.user_id WHERE evidence.grant_digest=? AND evidence.user_id=? AND g.revoked=0 AND g.created_at_ms<=? AND g.expires_at_ms>?",
    )
    .get(grantDigest, userId, now, now);
  return row && exactEvidence(row, account) && isAssurance(row.assurance)
    ? row.assurance
    : null;
}
export function readAccountSignInDisposition(db, userId) {
  const account = readAccountMfaState(db, userId);
  return account ? signInDisposition(account) : "blocked";
}
