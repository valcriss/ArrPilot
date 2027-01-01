import type { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import type { DatabaseSync } from "node:sqlite";
import {
  hashPassword,
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { createStartupLeaseScope } from "./startup-lease-scope.mjs";
import { openOfflineWalDatabase } from "./offline-admin-totp-rotation.js";
import { readAccountMfaState } from "./mfa-policy-store.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import type { OfflinePasswordRecovery } from "./offline-password-recovery-contract.mjs";

export type PasswordRecoverySnapshot = Readonly<{
  id: string;
  email: string;
  role: string;
  roleRevision: number | null;
  assignmentRevision: number;
  hash: string;
  credentialAt: number;
  factor: string;
  envelope: string;
  created: number;
  confirmed: number;
  lastStep: number;
}>;
type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
const proofTtl = 120_000;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const identifier = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
export function readPasswordRecoverySnapshot(
  db: DatabaseSync,
  email: string,
  allowCustom = false,
): PasswordRecoverySnapshot | null {
  const row = db
    .prepare(
      `SELECT u.id,u.email_normalized AS email,u.role_key AS role,c.password_hash AS hash,
    c.updated_at_ms AS credentialAt,f.id AS factor,f.secret_envelope AS envelope,
    f.created_at_ms AS created,f.confirmed_at_ms AS confirmed,f.last_accepted_step AS lastStep
    FROM user_accounts u JOIN roles r ON r.key=u.role_key
    JOIN account_password_credentials c ON c.user_id=u.id
    JOIN totp_factors f ON f.user_id=u.id
    WHERE u.email_normalized=? AND u.is_active=1 AND (r.is_builtin=1 OR ?=1)
      AND f.confirmed_at_ms IS NOT NULL AND f.last_accepted_step IS NOT NULL`,
    )
    .get(email, allowCustom ? 1 : 0);
  if (
    !row ||
    !identifier(row.id) ||
    row.email !== email ||
    typeof row.hash !== "string" ||
    !time(row.credentialAt) ||
    !identifier(row.factor) ||
    typeof row.envelope !== "string" ||
    row.envelope.length < 67 ||
    row.envelope.length > 256 ||
    !time(row.created) ||
    !time(row.confirmed) ||
    row.confirmed < row.created ||
    typeof row.lastStep !== "number" ||
    !Number.isSafeInteger(row.lastStep) ||
    row.lastStep < 0
  )
    return null;
  const identity = readAccountMfaState(db, row.id);
  if (
    !identity ||
    identity.role !== row.role ||
    identity.factor !== "confirmed" ||
    identity.factorId !== row.factor ||
    identity.credentialAt !== row.credentialAt ||
    (!allowCustom && identity.roleRevision !== null)
  )
    return null;
  return {
    id: row.id,
    email,
    role: identity.role,
    roleRevision: identity.roleRevision,
    assignmentRevision: identity.assignmentRevision,
    hash: row.hash,
    credentialAt: row.credentialAt,
    factor: row.factor,
    envelope: row.envelope,
    created: row.created,
    confirmed: row.confirmed,
    lastStep: row.lastStep,
  };
}
export function matchesPasswordRecoverySnapshot(
  a: PasswordRecoverySnapshot,
  b: PasswordRecoverySnapshot | null,
) {
  return (
    b !== null &&
    a.id === b.id &&
    a.email === b.email &&
    a.role === b.role &&
    a.roleRevision === b.roleRevision &&
    a.assignmentRevision === b.assignmentRevision &&
    a.hash === b.hash &&
    a.credentialAt === b.credentialAt &&
    a.factor === b.factor &&
    a.envelope === b.envelope &&
    a.created === b.created &&
    a.confirmed === b.confirmed &&
    a.lastStep === b.lastStep
  );
}
function normalizeIdentity(email: unknown): email is string {
  return (
    typeof email === "string" &&
    email.length <= 254 &&
    email === email.toLowerCase() &&
    !/\p{C}/u.test(email) &&
    /^[^\s@]+@[^\s@]+$/u.test(email)
  );
}
/** Exact password and factor snapshot verified inside a caller-owned writer.
 * Revocations and the owner-only event are part of the same transaction. */
export function replacePasswordWithinWriter(
  db: DatabaseSync,
  account: PasswordRecoverySnapshot,
  step: bigint,
  next: string,
  now: number,
  notice:
    "password-reset-local" | "password-reset-link" | "password-changed-web",
) {
  if (
    !db.isTransaction ||
    !matchesPasswordRecoverySnapshot(
      account,
      readPasswordRecoverySnapshot(
        db,
        account.email,
        notice === "password-changed-web",
      ),
    )
  )
    return false;
  const factor = db
    .prepare(
      "UPDATE totp_factors SET last_accepted_step=? WHERE id=? AND user_id=? AND secret_envelope=? AND confirmed_at_ms=? AND last_accepted_step=?",
    )
    .run(
      step,
      account.factor,
      account.id,
      account.envelope,
      account.confirmed,
      account.lastStep,
    );
  if (factor.changes !== 1) return false;
  const credential = db
    .prepare(
      "UPDATE account_password_credentials SET password_hash=?,updated_at_ms=? WHERE user_id=? AND password_hash=? AND updated_at_ms=?",
    )
    .run(next, now, account.id, account.hash, account.credentialAt);
  if (credential.changes !== 1) return false;
  db.prepare(
    "UPDATE web_sessions SET revoked_at_ms=MAX(last_activity_at_ms,?) WHERE user_id=? AND revoked_at_ms IS NULL",
  ).run(now, account.id);
  db.prepare("UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?").run(
    account.id,
  );
  db.prepare("DELETE FROM oauth_read_consent_sources WHERE user_id=?").run(
    account.id,
  );
  db.prepare(
    "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
  ).run(account.id);
  db.prepare("DELETE FROM oauth_production_read_sources WHERE user_id=?").run(
    account.id,
  );
  recordAccountSecurityNotification(db, account.id, notice, now);
  db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(
    account.id,
  );

  // A new credential invalidates every pending reset issued by or to this account.
  db.prepare(
    "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
  ).run(account.id, account.id);
  return true;
}

/** Local host recovery only: the running service's lease cannot authorize this
 * operation. The existing private key and a fresh code from the account's
 * confirmed factor are required. No unauthenticated Web or MCP reset route,
 * no password or factor disclosure, no factor removal or account activation. */
export async function openOfflinePasswordRecovery(
  file: string,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<OfflinePasswordRecovery> {
  const lease = await acquireDatabaseMaintenance(file);
  try {
    assertDatabaseSchema(lease.database);
    openOfflineWalDatabase(lease.database, true).close();
  } catch {
    await lease.release();
    throw Error("DATABASE_OFFLINE_PASSWORD_RECOVERY_UNAVAILABLE");
  }
  const scope = createStartupLeaseScope(lease.release);
  let phase: "new" | "admitted" | "spent" = "new";
  let started = 0,
    closed = false;
  let authority: { account: PasswordRecoverySnapshot; step: bigint } | null =
    null;
  const fresh = () => {
    const age = monotonic() - started;
    return (
      !closed &&
      !signal.aborted &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < proofTtl
    );
  };
  async function close() {
    closed = true;
    authority = null;
    await scope.release();
  }
  return Object.freeze({
    async begin(email: string | null, code: unknown, open: OpenEnvelope) {
      if (phase !== "new" || closed || signal.aborted) return false;
      phase = "spent";
      started = monotonic();
      if (!Number.isFinite(started) || started < 0 || !normalizeIdentity(email))
        return false;
      try {
        return await scope.run(() => {
          const db = openOfflineWalDatabase(lease.database, true);
          let account: PasswordRecoverySnapshot | null;
          try {
            account = readPasswordRecoverySnapshot(db, email);
          } finally {
            db.close();
          }
          if (!account || !fresh()) return false;
          const seed = open(account.envelope, {
            purpose: "totp",
            ownerId: account.id,
            recordId: account.factor,
          });
          if (!seed) return false;
          try {
            const now = clock();
            if (
              !time(now) ||
              now < account.confirmed ||
              now < account.credentialAt ||
              seed.length !== totpSecretBytes
            )
              return false;
            const step = matchTotpStep(
              seed,
              code,
              now,
              BigInt(account.lastStep),
            );
            if (step === null || !fresh()) return false;
            authority = { account, step };
            phase = "admitted";
            return true;
          } finally {
            seed.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async replace(password: unknown) {
      if (phase !== "admitted" || !authority || !fresh()) return false;
      const { account, step } = authority;
      authority = null;
      phase = "spent";
      if (!isSupportedPassword(password)) return false;
      try {
        return await scope.run(async () => {
          if (
            (await verifyWebLoginPassword(password, account.hash)) ||
            !fresh()
          )
            return false;
          const next = await hashPassword(password);
          const now = clock();
          if (!time(now) || now <= account.credentialAt || !fresh())
            return false;
          const db = openOfflineWalDatabase(lease.database, false);
          try {
            db.exec("BEGIN IMMEDIATE");
            if (
              !fresh() ||
              !matchesPasswordRecoverySnapshot(
                account,
                readPasswordRecoverySnapshot(db, account.email),
              )
            )
              return false;
            if (
              !replacePasswordWithinWriter(
                db,
                account,
                step,
                next,
                now,
                "password-reset-local",
              )
            )
              return false;
            if (!fresh()) return false;
            db.exec("COMMIT");
            return true;
          } finally {
            try {
              if (db.isTransaction) db.exec("ROLLBACK");
            } finally {
              db.close();
            }
          }
        });
      } catch {
        return false;
      }
    },
    close,
  });
}
