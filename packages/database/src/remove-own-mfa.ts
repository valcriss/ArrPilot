import type { Buffer } from "node:buffer";
import type { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import { readMfaPolicy } from "./mfa-policy-store.mjs";
import { signInDisposition, type MfaRole } from "./mfa-policy-model.mjs";
import {
  readPasswordRecoverySnapshot,
  matchesPasswordRecoverySnapshot,
} from "./offline-password-recovery.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const validRole = (v: unknown): v is MfaRole =>
  v === "administrator" || v === "user" || v === "observer";
function removableSnapshot(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const session = authenticatingWebSessionId(db, actor, digest, now);
  if (!session) return null;
  const row = db
    .prepare(
      "SELECT email_normalized AS email FROM user_accounts WHERE id=? AND is_active=1",
    )
    .get(actor);
  if (typeof row?.email !== "string") return null;
  const account = readPasswordRecoverySnapshot(db, row.email),
    policy = readMfaPolicy(db);
  if (
    account?.id !== actor ||
    !policy ||
    !validRole(account.role) ||
    signInDisposition({
      policy: policy.mode,
      role: account.role,
      factor: "missing",
      active: true,
    }) !== "password-only-permitted"
  )
    return null;
  if (account.role === "administrator") {
    const other = db
      .prepare(
        `SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key AND r.key='administrator' AND r.is_builtin=1
      JOIN account_password_credentials p ON p.user_id=u.id JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL AND f.last_accepted_step IS NOT NULL
      WHERE u.is_active=1 AND u.id<>? LIMIT 1`,
      )
      .get(actor);
    if (!other) return null;
  }
  return { session, account, policy };
}
export function readOwnMfaRemovalEligibilityUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
) {
  if (
    !time(now) ||
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32
  )
    return false;
  try {
    return withArrConnectionRead(
      file,
      (db) => !!removableSnapshot(db, actor, digest, now),
    );
  } catch {
    return false;
  }
}
/** Explicitly removes all MFA methods (confirmed TOTP, passkeys, old recovery
 * codes). This is never a generic factor removal. Only a policy-compatible
 * account with freshly verified password and TOTP may choose it. Last admin
 * with confirmed TOTP is preserved and all access is revoked atomically. */
export async function removeOwnMfaUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  password: unknown,
  code: unknown,
  confirmed: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
) {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    confirmed !== true ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    !/^\d{6}$/u.test(code)
  )
    return false;
  const start = monotonic();
  if (!Number.isFinite(start) || start < 0) return false;
  const fresh = () => {
    const age = monotonic() - start;
    return !signal.aborted && Number.isFinite(age) && age >= 0 && age < 120000;
  };
  if (!fresh()) return false;
  try {
    const initial = clock();
    if (!time(initial)) return false;
    const before = withArrConnectionRead(file, (db) =>
      removableSnapshot(db, actor, digest, initial),
    );
    if (
      !(await verifyWebLoginPassword(password, before?.account.hash)) ||
      !before ||
      !fresh()
    )
      return false;
    const { session, account, policy } = before;
    const seed = open(account.envelope, {
      purpose: "totp",
      ownerId: actor,
      recordId: account.factor,
    });
    if (!seed) return false;
    let observed: number, step: bigint | null;
    try {
      observed = clock();
      if (
        !time(observed) ||
        observed < initial ||
        observed < account.confirmed ||
        observed < account.credentialAt ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return false;
      step = matchTotpStep(seed, code, observed, BigInt(account.lastStep));
      if (step === null) return false;
    } finally {
      seed.fill(0);
    }
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (!time(now) || now < observed || !fresh()) return false;
      const exact = removableSnapshot(db, actor, digest, now);
      if (
        !exact ||
        exact.session !== session ||
        exact.policy.revision !== policy.revision ||
        exact.policy.mode !== policy.mode ||
        !matchesPasswordRecoverySnapshot(account, exact.account)
      )
        return false;
      if (
        db
          .prepare(
            "UPDATE totp_factors SET last_accepted_step=? WHERE id=? AND user_id=? AND last_accepted_step=?",
          )
          .run(step, account.factor, actor, account.lastStep).changes !== 1
      )
        throw Error("MFA_REMOVAL_ROLLBACK");
      db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(
        actor,
      );
      db.prepare(
        "UPDATE account_passkey_credentials SET revoked_at_ms=MAX(?,created_at_ms,COALESCE(last_used_at_ms,created_at_ms)) WHERE user_id=? AND revoked_at_ms IS NULL",
      ).run(now, actor);
      db.prepare(
        "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
      ).run(actor, actor);
      if (
        db
          .prepare(
            "DELETE FROM totp_factors WHERE id=? AND user_id=? AND last_accepted_step=?",
          )
          .run(account.factor, actor, step).changes !== 1
      )
        throw Error("MFA_REMOVAL_ROLLBACK");
      db.prepare(
        "UPDATE web_sessions SET revoked_at_ms=MAX(?,last_activity_at_ms) WHERE user_id=? AND revoked_at_ms IS NULL",
      ).run(now, actor);
      db.prepare(
        "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
      ).run(actor);
      db.prepare(
        "DELETE FROM oauth_production_read_sources WHERE user_id=?",
      ).run(actor);
      db.prepare(
        "UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?",
      ).run(actor);
      db.prepare("DELETE FROM oauth_read_consent_sources WHERE user_id=?").run(
        actor,
      );
      recordAccountSecurityNotification(db, actor, "mfa-removed", now);
      if (!fresh()) throw Error("MFA_REMOVAL_ROLLBACK");
      return true;
    });
  } catch {
    return false;
  }
}
