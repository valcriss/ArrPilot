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
import {
  readAccountMfaState,
  readLiveSessionAssurance,
} from "./mfa-policy-store.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
type RunScope = <T>(operation: () => T | Promise<T>) => Promise<T>;
const ttl = 120000;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v);
function ownWeakSnapshot(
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
type Snapshot = NonNullable<ReturnType<typeof ownWeakSnapshot>>;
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
/** Existing policy-admitted password-only session, fresh current password,
 * serialized single-use ceremony. No pending factor is persisted at begin or
 * stage. Server generates material, opens it here to validate exact envelope,
 * then discloses setup URI only through its bound HTTPS ceremony. */
export async function beginFirstFactorEnrollmentUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  password: unknown,
  run: RunScope,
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
    !isSupportedPassword(password) ||
    signal.aborted
  )
    return null;
  const key = new Uint8Array(digest),
    start = monotonic();
  let closed = false,
    handed = false,
    phase: "prepared" | "staging" | "staged" | "spent" = "prepared";
  let staged: (Material & { at: number }) | null = null;
  const fresh = () => {
    const age = monotonic() - start;
    return (
      !closed &&
      !signal.aborted &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < ttl
    );
  };
  const close = () => {
    closed = true;
    staged = null;
    key.fill(0);
  };
  try {
    if (!Number.isFinite(start) || start < 0 || !fresh()) return null;
    const initial = clock();
    if (!time(initial)) return null;
    const before = await run(() =>
      withArrConnectionRead(file, (db) =>
        ownWeakSnapshot(db, actor, key, initial),
      ),
    );
    if (
      !(await verifyWebLoginPassword(password, before?.hash)) ||
      !before ||
      !fresh()
    )
      return null;
    handed = true;
    return Object.freeze({
      ownerId: actor,
      email: before.email,
      close,
      async stage(material: Material, open: Open) {
        if (
          phase !== "prepared" ||
          !fresh() ||
          !material ||
          material.ownerId !== actor ||
          !uuid(material.factorId) ||
          typeof material.secretEnvelope !== "string" ||
          material.secretEnvelope.length < 67 ||
          material.secretEnvelope.length > 256
        )
          return false;
        phase = "staging";
        try {
          const now = clock();
          if (!time(now) || now < initial || !fresh()) return false;
          const current = await run(() =>
            withArrConnectionRead(file, (db) =>
              ownWeakSnapshot(db, actor, key, now),
            ),
          );
          if (!same(before, current) || !fresh()) return false;
          const seed = open(material.secretEnvelope, {
            purpose: "totp",
            ownerId: actor,
            recordId: material.factorId,
          });
          if (!seed) return false;
          try {
            if (seed.length !== totpSecretBytes || !fresh()) return false;
            staged = { ...material, at: now };
            phase = "staged";
            return true;
          } finally {
            seed.fill(0);
          }
        } catch {
          return false;
        } finally {
          if (phase !== "staged") close();
        }
      },
      async confirm(code: unknown, open: Open) {
        if (
          phase !== "staged" ||
          !staged ||
          !fresh() ||
          typeof code !== "string" ||
          !/^\d{6}$/u.test(code)
        )
          return false;
        const material = staged;
        phase = "spent";
        staged = null;
        try {
          const now = clock();
          if (
            !time(now) ||
            now < material.at ||
            now - material.at >= ttl ||
            !fresh()
          )
            return false;
          const seed = open(material.secretEnvelope, {
            purpose: "totp",
            ownerId: actor,
            recordId: material.factorId,
          });
          if (!seed) return false;
          let step: bigint | null;
          try {
            if (seed.length !== totpSecretBytes || !fresh()) return false;
            step = matchTotpStep(seed, code, now, null);
            if (step === null || step < BigInt(material.at) / 30000n)
              return false;
          } finally {
            seed.fill(0);
          }
          return await run(() =>
            withArrConnectionWrite(file, (db) => {
              const observed = clock();
              if (
                !time(observed) ||
                observed < now ||
                !fresh() ||
                !same(before, ownWeakSnapshot(db, actor, key, observed))
              )
                return false;
              if (
                db
                  .prepare("SELECT 1 FROM totp_factors WHERE user_id=? OR id=?")
                  .get(actor, material.factorId)
              )
                return false;
              db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
                material.factorId,
                actor,
                material.secretEnvelope,
                material.at,
                observed,
                step,
              );
              db.prepare(
                "UPDATE web_sessions SET revoked_at_ms=MAX(?,last_activity_at_ms) WHERE user_id=? AND revoked_at_ms IS NULL",
              ).run(observed, actor);
              db.prepare(
                "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
              ).run(actor);
              db.prepare(
                "DELETE FROM oauth_production_read_sources WHERE user_id=?",
              ).run(actor);
              db.prepare(
                "UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?",
              ).run(actor);
              db.prepare(
                "DELETE FROM oauth_read_consent_sources WHERE user_id=?",
              ).run(actor);
              db.prepare(
                "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
              ).run(actor, actor);
              db.prepare(
                "DELETE FROM account_recovery_codes WHERE user_id=?",
              ).run(actor);
              recordAccountSecurityNotification(
                db,
                actor,
                "mfa-enrolled",
                observed,
              );
              if (!fresh()) throw Error("FIRST_FACTOR_ROLLBACK");
              return true;
            }),
          );
        } catch {
          return false;
        } finally {
          close();
        }
      },
    });
  } catch {
    return null;
  } finally {
    if (!handed) close();
  }
}
