import { readMfaPolicy } from "./mfa-policy-store.mjs";
import { signInDisposition } from "./mfa-policy-model.mjs";
import { Buffer } from "node:buffer";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { DatabaseSync } from "node:sqlite";
import {
  hashPassword,
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { createStartupLeaseScope } from "./startup-lease-scope.mjs";
import {
  openOfflineWalDatabase,
  readOfflineAdminSnapshot,
  matchesOfflineAdminSnapshot,
  type OfflineAdminSnapshot,
} from "./offline-admin-totp-rotation.js";
import {
  auditOfflineAccountTransition,
  isOfflineAccountRole,
  validAccountInvitationEmail,
} from "./offline-account-admin.js";
import {
  invitationDigest,
  invitationLifetimeMs,
} from "./local-invitation-token.js";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import type { OfflineAccountRole } from "./offline-account-admin-contract.mjs";
import type { OfflineInvitationRedemption } from "./offline-invitation-redemption-contract.mjs";
import { recordOfflineInvitationEvent } from "./offline-invitation-audit.js";

type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
type Invitation = Readonly<{
  id: string;
  email: string;
  digest: string;
  issuer: OfflineAdminSnapshot;
  role: OfflineAccountRole;
  createdAt: number;
  expiresAt: number;
}>;
const proofTtl = 120000;
const timestamp = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
function pending(
  db: DatabaseSync,
  digest: string,
  now: number,
): Invitation | null {
  if (!timestamp(now)) return null;
  const row = db
    .prepare(
      `SELECT i.id,i.email_normalized AS email,i.token_digest AS digest,i.issuer_id AS issuerId,i.issuer_credential_at_ms AS credentialAt,i.issuer_factor_id AS issuerFactor,i.role_key AS role,i.created_at_ms AS createdAt,i.expires_at_ms AS expiresAt,u.email_normalized AS issuerEmail FROM offline_account_invitations i JOIN user_accounts u ON u.id=i.issuer_id JOIN roles r ON r.key=i.role_key AND r.is_builtin=1 WHERE i.token_digest=? AND NOT EXISTS(SELECT 1 FROM user_accounts t WHERE t.email_normalized=i.email_normalized)`,
    )
    .get(digest);
  if (
    !row ||
    typeof row.id !== "string" ||
    !/^[-a-f0-9]{36}$/u.test(row.id) ||
    row.digest !== digest ||
    !validAccountInvitationEmail(row.email) ||
    !validAccountInvitationEmail(row.issuerEmail) ||
    row.email === row.issuerEmail ||
    !id(row.issuerId) ||
    !id(row.issuerFactor) ||
    !timestamp(row.credentialAt) ||
    !isOfflineAccountRole(row.role) ||
    !timestamp(row.createdAt) ||
    !timestamp(row.expiresAt) ||
    row.expiresAt - row.createdAt !== invitationLifetimeMs ||
    now < row.createdAt ||
    now >= row.expiresAt
  )
    return null;
  const issuer = readOfflineAdminSnapshot(db, row.issuerEmail);
  if (
    !issuer ||
    issuer.userId !== row.issuerId ||
    issuer.credentialUpdatedAt !== row.credentialAt ||
    issuer.factorId !== row.issuerFactor
  )
    return null;
  return {
    id: row.id,
    email: row.email,
    digest,
    issuer,
    role: row.role,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}
function same(a: Invitation, b: Invitation | null) {
  return (
    b !== null &&
    a.id === b.id &&
    a.email === b.email &&
    a.digest === b.digest &&
    a.role === b.role &&
    a.createdAt === b.createdAt &&
    a.expiresAt === b.expiresAt &&
    matchesOfflineAdminSnapshot(a.issuer, b.issuer)
  );
}
function issuerSeed(open: OpenEnvelope, invite: Invitation) {
  return open(invite.issuer.envelope, {
    purpose: "totp",
    ownerId: invite.issuer.userId,
    recordId: invite.issuer.factorId,
  });
}
function recipientSeed(open: OpenEnvelope, m: Material) {
  return open(m.secretEnvelope, {
    purpose: "totp",
    ownerId: m.ownerId,
    recordId: m.factorId,
  });
}
/** Local host-only single-use invitation. No account is created until the
 * recipient supplies a password and proves the newly enrolled authenticator.
 * Issuer role/credentials, expiry and the exact invitation are checked again
 * under the committing writer; cancellation leaves a valid invitation intact. */
export async function openOfflineInvitationRedemption(
  file: string,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<OfflineInvitationRedemption> {
  const lease = await acquireDatabaseMaintenance(file);
  try {
    assertDatabaseSchema(lease.database);
    openOfflineWalDatabase(lease.database, true).close();
  } catch {
    await lease.release();
    throw Error("DATABASE_OFFLINE_INVITATION_UNAVAILABLE");
  }
  const scope = createStartupLeaseScope(lease.release);
  return createInvitationRedemptionUnderLease(
    lease.database,
    signal,
    scope.run,
    scope.release,
    clock,
    monotonic,
  );
}

/** Internal factory only for an already verified database lease. The caller
 * supplies its serial operation admission. No lease is taken between Web
 * requests, and closing an individual Web ceremony never closes the server. */
export function createInvitationRedemptionUnderLease(
  file: string,
  signal: AbortSignal,
  run: <T>(operation: () => T | Promise<T>) => Promise<T>,
  release: () => Promise<void>,
  clock = Date.now,
  monotonic = () => performance.now(),
): OfflineInvitationRedemption {
  let phase: "new" | "admitted" | "prepared" | "staged" | "spent" = "new",
    closed = false,
    started = 0;
  let invite: Invitation | null = null,
    account: { userId: string; hash: string | null } | null = null,
    staged: (Material & { createdAt: number }) | null = null;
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
    invite = account = staged = null;
    await release();
  }
  return Object.freeze({
    async begin(token: unknown, open: OpenEnvelope) {
      if (phase !== "new" || closed || signal.aborted) return null;
      phase = "spent";
      started = monotonic();
      if (!Number.isFinite(started) || started < 0) return null;
      const digest = invitationDigest(token);
      if (!digest) return null;
      try {
        return await run(() => {
          const db = openOfflineWalDatabase(file, true);
          let row: Invitation | null;
          try {
            row = pending(db, digest, clock());
          } finally {
            db.close();
          }
          if (!row || !fresh()) return null;
          const seed = issuerSeed(open, row);
          if (!seed) return null;
          try {
            if (seed.length !== totpSecretBytes || !fresh()) return null;
            invite = row;
            account = { userId: randomUUID(), hash: null };
            phase = "admitted";
            return { userId: account.userId, email: row.email, role: row.role };
          } finally {
            seed.fill(0);
          }
        });
      } catch {
        return null;
      }
    },
    async canSkipFactor() {
      if (phase !== "admitted" || !invite || !account || !fresh()) return false;
      const row = invite;
      try {
        return await run(() => {
          const db = openOfflineWalDatabase(file, true);
          try {
            const now = clock(),
              policy = readMfaPolicy(db);
            return (
              !!policy &&
              same(row, pending(db, row.digest, now)) &&
              fresh() &&
              signInDisposition({
                policy: policy.mode,
                role: row.role,
                factor: "missing",
                active: true,
              }) === "password-only-permitted"
            );
          } finally {
            db.close();
          }
        });
      } catch {
        return false;
      }
    },
    async preparePassword(password: unknown) {
      if (phase !== "admitted" || !account || !invite || !fresh()) return false;
      phase = "spent";
      if (!isSupportedPassword(password)) return false;
      try {
        return await run(async () => {
          const hash = await hashPassword(password);
          if (!fresh() || !account) return false;
          account.hash = hash;
          phase = "prepared";
          return true;
        });
      } catch {
        return false;
      }
    },
    async completeWithoutMfa(confirmed: unknown, open: OpenEnvelope) {
      if (
        confirmed !== true ||
        phase !== "prepared" ||
        !invite ||
        !account?.hash ||
        !fresh()
      )
        return false;
      const row = invite,
        target = account,
        hash = account.hash;
      phase = "spent";
      invite = account = staged = null;
      try {
        return await run(() => {
          const seed = issuerSeed(open, row);
          if (!seed) return false;
          try {
            const now = clock();
            if (
              seed.length !== totpSecretBytes ||
              !timestamp(now) ||
              now < row.createdAt ||
              now >= row.expiresAt ||
              !fresh()
            )
              return false;
            const db = openOfflineWalDatabase(file, false);
            try {
              db.exec("BEGIN IMMEDIATE");
              const policy = readMfaPolicy(db);
              if (
                !policy ||
                signInDisposition({
                  policy: policy.mode,
                  role: row.role,
                  factor: "missing",
                  active: true,
                }) !== "password-only-permitted" ||
                !same(row, pending(db, row.digest, now)) ||
                !fresh()
              )
                return false;
              if (
                db
                  .prepare(
                    "DELETE FROM offline_account_invitations WHERE email_normalized=? AND token_digest=? AND issuer_id=? AND expires_at_ms=?",
                  )
                  .run(row.email, row.digest, row.issuer.userId, row.expiresAt)
                  .changes !== 1
              )
                return false;
              db.prepare(
                "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
              ).run(target.userId, row.email, row.role);
              db.prepare(
                "INSERT INTO account_password_credentials(user_id,password_hash,updated_at_ms) VALUES(?,?,?)",
              ).run(target.userId, hash, now);
              recordOfflineInvitationEvent(
                db,
                row.id,
                target.userId,
                "redeemed",
                row.role,
                now,
              );
              auditOfflineAccountTransition(
                db,
                row.issuer.userId,
                target.userId,
                "account-created",
                row.role,
                now,
              );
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
          } finally {
            seed.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async stageAccount(material: Material, open: OpenEnvelope) {
      if (phase !== "prepared" || !invite || !account || !fresh() || !material)
        return false;
      const row = invite;
      phase = "spent";
      if (
        material.ownerId !== account.userId ||
        !id(material.factorId) ||
        material.factorId === row.issuer.factorId ||
        typeof material.secretEnvelope !== "string" ||
        material.secretEnvelope.length < 67 ||
        material.secretEnvelope.length > 256
      )
        return false;
      try {
        return await run(() => {
          const original = issuerSeed(open, row);
          if (!original) return false;
          let seed: Buffer | null = null;
          try {
            seed = recipientSeed(open, material);
            const now = clock();
            if (
              !seed ||
              seed.length !== totpSecretBytes ||
              original.length !== totpSecretBytes ||
              timingSafeEqual(seed, original) ||
              !timestamp(now) ||
              now < row.createdAt ||
              now >= row.expiresAt ||
              !fresh()
            )
              return false;
            staged = { ...material, createdAt: now };
            phase = "staged";
            return true;
          } finally {
            original.fill(0);
            seed?.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    async confirmAccount(code: unknown, open: OpenEnvelope) {
      if (
        phase !== "staged" ||
        !invite ||
        !account?.hash ||
        !staged ||
        !fresh()
      )
        return false;
      const row = invite,
        target = account,
        hash = account.hash,
        m = staged;
      phase = "spent";
      invite = account = staged = null;
      try {
        return await run(() => {
          const seed = recipientSeed(open, m);
          if (!seed) return false;
          try {
            const now = clock();
            if (
              !timestamp(now) ||
              now < m.createdAt ||
              now - m.createdAt >= proofTtl ||
              now >= row.expiresAt ||
              seed.length !== totpSecretBytes ||
              !fresh()
            )
              return false;
            const step = matchTotpStep(seed, code, now, null);
            if (
              step === null ||
              step < BigInt(m.createdAt) / 30000n ||
              !fresh()
            )
              return false;
            const db = openOfflineWalDatabase(file, false);
            try {
              db.exec("BEGIN IMMEDIATE");
              if (!fresh() || !same(row, pending(db, row.digest, now)))
                return false;
              if (
                db
                  .prepare(
                    "DELETE FROM offline_account_invitations WHERE email_normalized=? AND token_digest=? AND issuer_id=? AND expires_at_ms=?",
                  )
                  .run(row.email, row.digest, row.issuer.userId, row.expiresAt)
                  .changes !== 1
              )
                return false;
              db.prepare(
                "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
              ).run(target.userId, row.email, row.role);
              db.prepare(
                "INSERT INTO account_password_credentials(user_id,password_hash,updated_at_ms) VALUES(?,?,?)",
              ).run(target.userId, hash, now);
              db.prepare(
                "INSERT INTO totp_factors(id,user_id,secret_envelope,created_at_ms,confirmed_at_ms,last_accepted_step) VALUES(?,?,?,?,?,?)",
              ).run(
                m.factorId,
                target.userId,
                m.secretEnvelope,
                m.createdAt,
                now,
                step,
              );
              recordAccountSecurityNotification(
                db,
                target.userId,
                "mfa-enrolled",
                now,
              );
              recordOfflineInvitationEvent(
                db,
                row.id,
                target.userId,
                "redeemed",
                row.role,
                now,
              );
              auditOfflineAccountTransition(
                db,
                row.issuer.userId,
                target.userId,
                "account-created",
                row.role,
                now,
              );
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
          } finally {
            seed.fill(0);
          }
        });
      } catch {
        return false;
      }
    },
    close,
  });
}
