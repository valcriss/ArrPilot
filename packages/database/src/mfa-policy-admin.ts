import { randomUUID } from "node:crypto";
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
import {
  readPasswordRecoverySnapshot,
  matchesPasswordRecoverySnapshot,
} from "./offline-password-recovery.js";
import type { MfaPolicyMode } from "./mfa-policy-model.mjs";
const proofMs = 120000;
const validTime = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const mode = (v: unknown): v is MfaPolicyMode =>
  v === "all" || v === "administrator" || v === "optional";
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
function snapshot(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const session = authenticatingWebSessionId(db, actor, digest, now);
  if (!session) return null;
  const row = db
    .prepare(
      "SELECT email_normalized AS email FROM user_accounts WHERE id=? AND is_active=1 AND role_key='administrator'",
    )
    .get(actor);
  if (typeof row?.email !== "string") return null;
  const account = readPasswordRecoverySnapshot(db, row.email),
    policy = readMfaPolicy(db);
  return account?.id === actor && account.role === "administrator" && policy
    ? { session, account, policy }
    : null;
}
export function readOwnAdminMfaPolicyUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
) {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !validTime(now)
  )
    return null;
  try {
    return withArrConnectionRead(
      file,
      (db) => snapshot(db, actor, digest, now)?.policy ?? null,
    );
  } catch {
    return null;
  }
}
/** The current administrator must have a confirmed MFA session, fresh
 * password/TOTP and explicit mode/revision confirmation. Invalidate weaker
 * admissions atomically when tightening. No other actor may set policy. */
export async function changeMfaPolicyUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  next: unknown,
  revision: unknown,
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
    !mode(next) ||
    !validTime(revision) ||
    revision >= 2147483647 ||
    confirmed !== true ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    !/^\d{6}$/u.test(code)
  )
    return null;
  const start = monotonic();
  if (!Number.isFinite(start) || start < 0) return null;
  const fresh = () => {
    const age = monotonic() - start;
    return !signal.aborted && Number.isFinite(age) && age >= 0 && age < proofMs;
  };
  if (!fresh()) return null;
  try {
    const initial = clock();
    if (!validTime(initial)) return null;
    const before = withArrConnectionRead(file, (db) =>
      snapshot(db, actor, digest, initial),
    );
    if (
      !(await verifyWebLoginPassword(password, before?.account.hash)) ||
      !before ||
      !fresh() ||
      before.policy.mode === next ||
      before.policy.revision !== revision
    )
      return null;
    const { account, session, policy } = before;
    const seed = open(account.envelope, {
      purpose: "totp",
      ownerId: account.id,
      recordId: account.factor,
    });
    if (!seed) return null;
    let observed: number, step: bigint | null;
    try {
      observed = clock();
      if (
        !validTime(observed) ||
        observed < initial ||
        observed < account.confirmed ||
        observed < account.credentialAt ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return null;
      step = matchTotpStep(seed, code, observed, BigInt(account.lastStep));
      if (step === null) return null;
    } finally {
      seed.fill(0);
    }
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (!validTime(now) || now < observed || !fresh()) return null;
      const exact = snapshot(db, actor, digest, now);
      if (
        !exact ||
        exact.session !== session ||
        exact.policy.mode !== policy.mode ||
        exact.policy.revision !== revision ||
        !matchesPasswordRecoverySnapshot(account, exact.account)
      )
        return null;
      if (
        db
          .prepare(
            "UPDATE totp_factors SET last_accepted_step=? WHERE id=? AND user_id=? AND last_accepted_step=?",
          )
          .run(step, account.factor, actor, account.lastStep).changes !== 1
      )
        throw Error("MFA_POLICY_ROLLBACK");
      if (
        db
          .prepare(
            "UPDATE installation_mfa_policy SET mode=?,revision=revision+1,updated_at_ms=? WHERE singleton=1 AND mode=? AND revision=?",
          )
          .run(next, now, policy.mode, revision).changes !== 1
      )
        throw Error("MFA_POLICY_ROLLBACK");
      // SQL expressions use the server-confirmed mode, never a SQL snippet from the browser.
      const sessionPredicate =
        "assurance='password-only' AND (?='all' OR (?='administrator' AND role_key='administrator'))";
      // Existing session-revocation triggers also revoke dependent grants.
      // Count the exact before/after state in the same writer so the result
      // includes those trigger-driven revocations, not just direct changes.
      const grantsBefore = db
        .prepare(
          "SELECT count(*) AS n FROM oauth_production_read_grants WHERE revoked=0",
        )
        .get()?.n;
      if (
        typeof grantsBefore !== "number" ||
        !Number.isSafeInteger(grantsBefore) ||
        grantsBefore < 0
      )
        throw Error("MFA_POLICY_ROLLBACK");
      const changedSessions = db
        .prepare(
          `UPDATE web_sessions SET revoked_at_ms=MAX(?,last_activity_at_ms) WHERE revoked_at_ms IS NULL AND id IN(SELECT session_id FROM web_session_security_evidence WHERE ${sessionPredicate})`,
        )
        .run(now, next, next).changes;
      db.prepare(
        `UPDATE oauth_production_read_grants SET revoked=1 WHERE revoked=0 AND grant_digest IN(SELECT grant_digest FROM production_oauth_security_evidence WHERE ${sessionPredicate})`,
      ).run(next, next);
      db.prepare(
        `DELETE FROM oauth_production_read_sources WHERE grant_digest IN(SELECT grant_digest FROM production_oauth_security_evidence WHERE ${sessionPredicate})`,
      ).run(next, next);
      const grantsAfter = db
        .prepare(
          "SELECT count(*) AS n FROM oauth_production_read_grants WHERE revoked=0",
        )
        .get()?.n;
      if (
        typeof changedSessions !== "number" ||
        typeof grantsAfter !== "number" ||
        !Number.isSafeInteger(grantsAfter) ||
        grantsAfter < 0 ||
        grantsAfter > grantsBefore
      )
        throw Error("MFA_POLICY_ROLLBACK");
      const changedGrants = grantsBefore - grantsAfter;
      db.prepare("INSERT INTO mfa_policy_events VALUES(?,?,?,?,?,?)").run(
        randomUUID(),
        actor,
        policy.mode,
        next,
        revision + 1,
        now,
      );
      if (!fresh()) throw Error("MFA_POLICY_ROLLBACK");
      return {
        mode: next,
        revision: revision + 1,
        updatedAtMs: now,
        revokedSessions: changedSessions,
        revokedGrants: changedGrants,
      };
    });
  } catch {
    return null;
  }
}
