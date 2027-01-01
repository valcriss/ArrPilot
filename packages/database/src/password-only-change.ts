import type { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
import {
  hashPassword,
  isSupportedPassword,
  verifyWebLoginPassword,
} from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import {
  readAccountMfaState,
  readLiveSessionAssurance,
} from "./mfa-policy-store.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
function ownSnapshot(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const session = authenticatingWebSessionId(db, actor, digest, now, false);
  if (
    !session ||
    readLiveSessionAssurance(db, session, actor, now) !== "password-only"
  )
    return null;
  const account = readAccountMfaState(db, actor);
  if (!account || account.factor !== "missing") return null;
  const row = db
    .prepare(
      "SELECT u.email_normalized AS email,p.password_hash AS hash FROM user_accounts u JOIN account_password_credentials p ON p.user_id=u.id WHERE u.id=? AND u.is_active=1",
    )
    .get(actor);
  if (typeof row?.email !== "string" || typeof row.hash !== "string")
    return null;
  return { session, account, email: row.email, hash: row.hash };
}
type Snapshot = NonNullable<ReturnType<typeof ownSnapshot>>;
function same(a: Snapshot, b: Snapshot | null) {
  return (
    !!b &&
    a.session === b.session &&
    a.email === b.email &&
    a.hash === b.hash &&
    a.account.userId === b.account.userId &&
    a.account.role === b.account.role &&
    a.account.roleRevision === b.account.roleRevision &&
    a.account.assignmentRevision === b.account.assignmentRevision &&
    a.account.credentialAt === b.account.credentialAt &&
    a.account.policyRevision === b.account.policyRevision &&
    a.account.factor === b.account.factor
  );
}
/** Only an account that legitimately has no enrolled/pending factor may
 * change its own password after a fresh password proof (policy remains
 * rechecked); a confirmed factor cannot be bypassed by selecting this path. */
export async function changeOwnPasswordOnlyUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  current: unknown,
  next: unknown,
  repeat: unknown,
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
    !isSupportedPassword(current) ||
    !isSupportedPassword(next) ||
    next !== repeat ||
    next === current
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
      ownSnapshot(db, actor, digest, initial),
    );
    if (
      !(await verifyWebLoginPassword(current, before?.hash)) ||
      !before ||
      !fresh()
    )
      return false;
    const hash = await hashPassword(next);
    if (!fresh()) return false;
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (
        !time(now) ||
        now < initial ||
        now <= before.account.credentialAt ||
        !fresh() ||
        !same(before, ownSnapshot(db, actor, digest, now))
      )
        return false;
      if (
        db
          .prepare(
            "UPDATE account_password_credentials SET password_hash=?,updated_at_ms=? WHERE user_id=? AND password_hash=? AND updated_at_ms=?",
          )
          .run(hash, now, actor, before.hash, before.account.credentialAt)
          .changes !== 1
      )
        throw Error("PASSWORD_ONLY_CHANGE_ROLLBACK");
      db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(
        actor,
      );
      db.prepare(
        "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
      ).run(actor, actor);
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
      recordAccountSecurityNotification(db, actor, "password-changed-web", now);
      if (!fresh()) throw Error("PASSWORD_ONLY_CHANGE_ROLLBACK");
      return true;
    });
  } catch {
    return false;
  }
}
