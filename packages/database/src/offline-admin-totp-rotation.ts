import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { createStartupLeaseScope } from "./startup-lease-scope.mjs";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import type { PendingTotpMaterial } from "./web-totp-factor.js";
import type { OfflineAdminTotpRotation } from "./offline-admin-totp-rotation-contract.mjs";

type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
export type OfflineAdminSnapshot = {
  userId: string;
  email: string;
  hash: string;
  credentialUpdatedAt: number;
  factorId: string;
  envelope: string;
  createdAt: number;
  confirmedAt: number;
  lastStep: number;
};
const proofLifetimeMs = 120_000;
const identifier = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const envelope = (v: unknown): v is string =>
  typeof v === "string" && v.length >= 67 && v.length <= 256;

export function openOfflineWalDatabase(file: string, readonly: boolean) {
  const uri = pathToFileURL(file);
  uri.searchParams.set("mode", readonly ? "ro" : "rw");
  const db = new DatabaseSync(uri.href, {
    readOnly: readonly,
    allowExtension: false,
    timeout: 500,
  });
  try {
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      throw Error("DATABASE_TOTP_ROTATION_UNAVAILABLE");
    if (!readonly) db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
export function readOfflineAdminSnapshot(
  db: DatabaseSync,
  email: string,
): OfflineAdminSnapshot | null {
  const v = db
    .prepare(
      `
    SELECT u.id AS userId,u.email_normalized AS email,c.password_hash AS hash,
      c.updated_at_ms AS credentialUpdatedAt,f.id AS factorId,
      f.secret_envelope AS envelope,f.created_at_ms AS createdAt,
      f.confirmed_at_ms AS confirmedAt,f.last_accepted_step AS lastStep
    FROM user_accounts u
    JOIN roles r ON r.key=u.role_key
    JOIN account_password_credentials c ON c.user_id=u.id
    JOIN totp_factors f ON f.user_id=u.id
    WHERE u.email_normalized=? AND u.is_active=1
      AND u.role_key='administrator' AND r.is_builtin=1
      AND f.confirmed_at_ms IS NOT NULL AND f.last_accepted_step IS NOT NULL
  `,
    )
    .get(email);
  if (
    !v ||
    !identifier(v.userId) ||
    v.email !== email ||
    typeof v.hash !== "string" ||
    !time(v.credentialUpdatedAt) ||
    !identifier(v.factorId) ||
    !envelope(v.envelope) ||
    !time(v.createdAt) ||
    !time(v.confirmedAt) ||
    v.confirmedAt < v.createdAt ||
    typeof v.lastStep !== "number" ||
    !Number.isSafeInteger(v.lastStep) ||
    v.lastStep < 0
  )
    return null;
  return {
    userId: v.userId,
    email,
    hash: v.hash,
    credentialUpdatedAt: v.credentialUpdatedAt,
    factorId: v.factorId,
    envelope: v.envelope,
    createdAt: v.createdAt,
    confirmedAt: v.confirmedAt,
    lastStep: v.lastStep,
  };
}

export function matchesOfflineAdminSnapshot(
  a: OfflineAdminSnapshot,
  b: OfflineAdminSnapshot | null,
) {
  return (
    b !== null &&
    a.userId === b.userId &&
    a.email === b.email &&
    a.hash === b.hash &&
    a.credentialUpdatedAt === b.credentialUpdatedAt &&
    a.factorId === b.factorId &&
    a.envelope === b.envelope &&
    a.createdAt === b.createdAt &&
    a.confirmedAt === b.confirmedAt &&
    a.lastStep === b.lastStep
  );
}

/**
 * An explicitly offline, single-use, host-local ceremony, not a server
 * authentication method. A distinct package entry acquires the exclusive
 * maintenance lock itself; an active server cannot lend its lease to this
 * writer. Keep the existing confirmed factor until a new code is proven.
 * No pending factor, password change, session or clear seed is persisted.
 */
export async function openOfflineAdminTotpRotation(
  file: string,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<OfflineAdminTotpRotation> {
  const lease = await acquireDatabaseMaintenance(file);
  try {
    assertDatabaseSchema(lease.database);
    const db = openOfflineWalDatabase(lease.database, true);
    db.close();
  } catch {
    await lease.release();
    throw Error("DATABASE_TOTP_ROTATION_UNAVAILABLE");
  }
  const scope = createStartupLeaseScope(lease.release);
  let closed = false;
  let phase: "new" | "begun" | "staged" | "spent" = "new";
  let start = 0;
  let old: OfflineAdminSnapshot | null = null;
  let pending: (PendingTotpMaterial & { createdAt: number }) | null = null;
  const fresh = () => {
    const age = monotonic() - start;
    return (
      !closed &&
      !signal.aborted &&
      Number.isFinite(age) &&
      age >= 0 &&
      age < proofLifetimeMs
    );
  };
  async function close() {
    closed = true;
    old = null;
    pending = null;
    await scope.release();
  }
  const openSeed = (
    open: OpenEnvelope,
    material: { ownerId: string; factorId: string; secretEnvelope: string },
  ) =>
    open(material.secretEnvelope, {
      purpose: "totp",
      ownerId: material.ownerId,
      recordId: material.factorId,
    });

  return Object.freeze({
    async begin(email: string | null, password: unknown, open: OpenEnvelope) {
      if (phase !== "new" || closed || signal.aborted) return null;
      phase = "spent";
      start = monotonic();
      if (
        !Number.isFinite(start) ||
        start < 0 ||
        !isSupportedPassword(password)
      )
        return null;
      try {
        return await scope.run(async () => {
          let before: OfflineAdminSnapshot | null = null;
          const db = openOfflineWalDatabase(lease.database, true);
          try {
            if (typeof email === "string" && email.length <= 254)
              before = readOfflineAdminSnapshot(db, email);
          } finally {
            db.close();
          }
          const valid = await verifyWebLoginPassword(password, before?.hash);
          if (!valid || !before || !fresh()) return null;
          const seed = openSeed(open, {
            ownerId: before.userId,
            factorId: before.factorId,
            secretEnvelope: before.envelope,
          });
          if (!seed) return null;
          try {
            if (seed.length !== totpSecretBytes) return null;
          } finally {
            seed.fill(0);
          }
          const current = openOfflineWalDatabase(lease.database, true);
          try {
            if (
              !fresh() ||
              !matchesOfflineAdminSnapshot(
                before,
                readOfflineAdminSnapshot(current, before.email),
              )
            )
              return null;
          } finally {
            current.close();
          }
          old = before;
          phase = "begun";
          return { userId: before.userId };
        });
      } catch {
        return null;
      }
    },
    async stage(material: PendingTotpMaterial, open: OpenEnvelope) {
      if (phase !== "begun" || !old || !fresh() || !material) return false;
      const before = old;
      phase = "spent";
      const { ownerId, factorId, secretEnvelope } = material;
      if (
        ownerId !== before.userId ||
        !identifier(factorId) ||
        factorId === before.factorId ||
        !envelope(secretEnvelope) ||
        secretEnvelope === before.envelope
      )
        return false;
      try {
        return await scope.run(async () => {
          if (!fresh()) return false;
          const original = openSeed(open, {
            ownerId: before.userId,
            factorId: before.factorId,
            secretEnvelope: before.envelope,
          });
          if (!original) return false;
          let next: Buffer | null = null;
          try {
            next = openSeed(open, { ownerId, factorId, secretEnvelope });
            if (
              !next ||
              original.length !== totpSecretBytes ||
              next.length !== totpSecretBytes ||
              timingSafeEqual(original, next)
            )
              return false;
            const createdAt = clock();
            if (!time(createdAt) || createdAt < before.confirmedAt || !fresh())
              return false;
            pending = { ownerId, factorId, secretEnvelope, createdAt };
            phase = "staged";
            return true;
          } finally {
            original.fill(0);
            next?.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async confirm(code: unknown, open: OpenEnvelope) {
      if (phase !== "staged" || !old || !pending || !fresh()) return false;
      phase = "spent"; // one verification/commit attempt, even under concurrency
      const before = old,
        replacement = pending;
      old = pending = null;
      try {
        return await scope.run(async () => {
          if (!fresh()) return false;
          const seed = openSeed(open, replacement);
          if (!seed) return false;
          let db: DatabaseSync | undefined;
          try {
            const now = clock();
            if (
              !time(now) ||
              now < replacement.createdAt ||
              now - replacement.createdAt >= proofLifetimeMs ||
              seed.length !== totpSecretBytes
            )
              return false;
            const step = matchTotpStep(seed, code, now, null);
            if (
              step === null ||
              step < BigInt(replacement.createdAt) / 30_000n ||
              !fresh()
            )
              return false;
            db = openOfflineWalDatabase(lease.database, false);
            db.exec("BEGIN IMMEDIATE");
            if (
              !fresh() ||
              !matchesOfflineAdminSnapshot(
                before,
                readOfflineAdminSnapshot(db, before.email),
              )
            )
              return false;
            const changed = db
              .prepare(
                `UPDATE totp_factors SET id=?,secret_envelope=?,
              created_at_ms=?,confirmed_at_ms=?,last_accepted_step=?
              WHERE user_id=? AND id=? AND secret_envelope=? AND created_at_ms=?
                AND confirmed_at_ms=? AND last_accepted_step=?`,
              )
              .run(
                replacement.factorId,
                replacement.secretEnvelope,
                replacement.createdAt,
                now,
                step,
                before.userId,
                before.factorId,
                before.envelope,
                before.createdAt,
                before.confirmedAt,
                before.lastStep,
              );
            if (changed.changes !== 1) return false;
            // Revocation and new confirmed factor are one transaction. Explicit
            // owner revocation also covers grants with no retained session row.
            db.prepare(
              "UPDATE web_sessions SET revoked_at_ms=MAX(last_activity_at_ms,?) WHERE user_id=? AND revoked_at_ms IS NULL",
            ).run(now, before.userId);
            db.prepare(
              "UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?",
            ).run(before.userId);
            db.prepare(
              "DELETE FROM oauth_read_consent_sources WHERE user_id=?",
            ).run(before.userId);
            db.prepare(
              "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
            ).run(before.userId);
            db.prepare(
              "DELETE FROM oauth_production_read_sources WHERE user_id=?",
            ).run(before.userId);
            db.prepare(
              "UPDATE account_passkey_credentials SET revoked_at_ms=MAX(?,created_at_ms,COALESCE(last_used_at_ms,created_at_ms)) WHERE user_id=? AND revoked_at_ms IS NULL",
            ).run(now, before.userId);
            db.prepare(
              "DELETE FROM account_recovery_codes WHERE user_id=?",
            ).run(before.userId);
            db.prepare(
              "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
            ).run(before.userId, before.userId);
            // Existing owner-only code truthfully records enrollment of the new
            // confirmed method. No new schema or secret-bearing audit record.
            recordAccountSecurityNotification(
              db,
              before.userId,
              "mfa-enrolled",
              now,
            );
            if (!fresh()) return false;
            db.exec("COMMIT");
            return true;
          } finally {
            seed.fill(0);
            try {
              if (db?.isTransaction) db.exec("ROLLBACK");
            } finally {
              db?.close();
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
