import { randomUUID } from "node:crypto";
import type { Buffer } from "node:buffer";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  createWebSessionToken,
  matchTotpStep,
  totpSecretBytes,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import { roleIdentity, selectPersistedRole } from "./prisma-role-binding.js";
import { PrismaClient } from "./generated/prisma/client.js";
import { recoveryCodeDigest } from "./account-recovery-code-token.js";
import { accountSecurityStatements } from "./local-account-security-events.js";

type RunScoped = <T>(operation: () => Promise<T>) => Promise<T>;
type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;

async function withExistingDatabase<T>(
  canonical: string,
  readonly: boolean,
  operation: (db: PrismaClient) => Promise<T>,
): Promise<T> {
  const db = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly,
      fileMustExist: true,
      timeout: 2_000,
    }),
  });
  try {
    await db.$connect();
    return await operation(db);
  } finally {
    await db.$disconnect();
  }
}

const confirmationLifetimeMs = 5n * 60_000n;

export type PendingTotpMaterial = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;

function validIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !/[^A-Za-z0-9_-]/u.test(value)
  );
}

function validCode(value: unknown): value is string {
  return (
    typeof value === "string" && value.length === 6 && !/[^0-9]/u.test(value)
  );
}

/** Internal second-factor check only. Success requires consuming the matched
 * step while the same active account and confirmed factor still exist. */
export async function consumeWebTotpUnderStartupLease(
  canonical: string,
  runScoped: RunScoped,
  userId: string,
  code: unknown,
  openEnvelope: OpenEnvelope,
  now: () => number,
): Promise<boolean> {
  if (!validIdentifier(userId) || !validCode(code)) return false;

  const owner = { is: { id: userId, isActive: true } };
  const snapshot = await runScoped(() =>
    withExistingDatabase(canonical, true, (db) =>
      db.totpFactor.findFirst({
        where: { userId, confirmedAtMs: { not: null }, user: owner },
        select: {
          id: true,
          secretEnvelope: true,
          confirmedAtMs: true,
          lastAcceptedStep: true,
        },
      }),
    ),
  );
  if (
    snapshot === null ||
    snapshot.confirmedAtMs === null ||
    snapshot.lastAcceptedStep === null
  ) {
    return false;
  }
  const { id, secretEnvelope, confirmedAtMs, lastAcceptedStep } = snapshot;
  const seed = openEnvelope(secretEnvelope, {
    purpose: "totp",
    ownerId: userId,
    recordId: id,
  });
  if (seed === null) return false;

  try {
    return await runScoped(() =>
      withExistingDatabase(canonical, false, async (db) => {
        // Evaluate the time window only after acquiring the write operation slot.
        const candidate = matchTotpStep(seed, code, now(), lastAcceptedStep);
        if (candidate === null) return false;
        const updated = await db.totpFactor.updateMany({
          where: {
            id,
            userId,
            user: owner,
            secretEnvelope,
            confirmedAtMs,
            lastAcceptedStep: { equals: lastAcceptedStep, lt: candidate },
          },
          data: { lastAcceptedStep: candidate },
        });
        return updated.count === 1;
      }),
    );
  } finally {
    seed.fill(0);
  }
}

type LiveAdminCredential = Readonly<{
  email: string;
  hash: string;
  updatedAtMs: bigint;
}>;

/** Private confirmation primitive. Only the lease registry may supply the staged
 * material and credential bound to the admitted local ceremony. */
export async function confirmPendingAdminTotpUnderStartupLease(
  canonical: string,
  runScoped: RunScoped,
  material: PendingTotpMaterial,
  code: unknown,
  openEnvelope: OpenEnvelope,
  credential: LiveAdminCredential,
  mayWrite: () => boolean,
  now: () => number,
): Promise<boolean> {
  const { ownerId: userId, factorId, secretEnvelope } = material;
  if (
    !validIdentifier(userId) ||
    !validIdentifier(factorId) ||
    !validCode(code)
  ) {
    return false;
  }

  const pending = {
    id: factorId,
    userId,
    secretEnvelope,
    user: {
      is: {
        id: userId,
        isActive: true,
        emailNormalized: credential.email,
        roleKey: "administrator",
        role: { is: { isBuiltin: true } },
        passwordCredential: {
          is: {
            passwordHash: credential.hash,
            updatedAtMs: credential.updatedAtMs,
          },
        },
      },
    },
    confirmedAtMs: null,
    lastAcceptedStep: null,
  };
  const snapshot = await runScoped(() =>
    mayWrite()
      ? withExistingDatabase(canonical, true, (db) =>
          db.totpFactor.findFirst({
            where: pending,
            select: { createdAtMs: true },
          }),
        )
      : Promise.resolve(null),
  );
  if (snapshot === null) return false;

  const { createdAtMs } = snapshot;
  const seed = openEnvelope(secretEnvelope, {
    purpose: "totp",
    ownerId: userId,
    recordId: factorId,
  });
  if (seed === null) return false;

  try {
    return await runScoped(() =>
      withExistingDatabase(canonical, false, async (db) => {
        const clockMs = now();
        if (!Number.isSafeInteger(clockMs) || clockMs < 0) return false;
        const confirmedAtMs = BigInt(clockMs);
        const age = confirmedAtMs - createdAtMs;
        if (age < 0n || age >= confirmationLifetimeMs) return false;

        const step = matchTotpStep(seed, code, clockMs, null);
        // A step from before factor creation cannot prove this enrollment.
        if (step === null || step < createdAtMs / 30_000n || !mayWrite())
          return false;

        const result = await db.totpFactor.updateMany({
          where: { ...pending, createdAtMs },
          data: { confirmedAtMs, lastAcceptedStep: step },
        });
        return result.count === 1;
      }),
    );
  } finally {
    seed.fill(0);
  }
}

/**
 * The password-proof registry is the only caller. The INSERT predicate
 * atomically requires the credential observed by Argon2 and an active admin.
 * A fresh enrollment may replace an expired pending factor, never a confirmed one.
 */
export async function insertPendingAdminTotp(
  canonical: string,
  material: PendingTotpMaterial,
  openEnvelope: OpenEnvelope,
  credential: LiveAdminCredential,
  mayWrite: () => boolean,
  wallNow: () => number,
): Promise<boolean> {
  const { ownerId, factorId, secretEnvelope } = material;
  if (
    !validIdentifier(ownerId) ||
    !validIdentifier(factorId) ||
    typeof secretEnvelope !== "string" ||
    secretEnvelope.length < 67 ||
    secretEnvelope.length > 256
  )
    return false;
  const seed = openEnvelope(secretEnvelope, {
    purpose: "totp",
    ownerId,
    recordId: factorId,
  });
  if (seed === null) return false;
  const validSeed = seed.length === totpSecretBytes;
  seed.fill(0);
  if (!validSeed) return false;

  return withExistingDatabase(canonical, false, async (db) => {
    const clockMs = wallNow();
    if (!Number.isSafeInteger(clockMs) || clockMs <= 0 || !mayWrite())
      return false;
    const created = BigInt(clockMs);
    const expiredBeforeOrAt = created - confirmationLifetimeMs;
    const count = await db.$executeRaw`
      INSERT INTO totp_factors
        (id, user_id, secret_envelope, created_at_ms, confirmed_at_ms, last_accepted_step)
      SELECT ${factorId}, u.id, ${secretEnvelope}, ${created}, NULL, NULL
        FROM user_accounts u
        JOIN account_password_credentials c ON c.user_id = u.id
        JOIN roles r ON r.key = u.role_key
       WHERE u.id = ${ownerId}
         AND u.email_normalized = ${credential.email}
         AND u.is_active = 1 AND u.role_key = 'administrator' AND r.is_builtin = 1
         AND c.password_hash = ${credential.hash} AND c.updated_at_ms = ${credential.updatedAtMs}
      ON CONFLICT (user_id) DO UPDATE SET
        id = excluded.id, secret_envelope = excluded.secret_envelope,
        created_at_ms = excluded.created_at_ms
      WHERE totp_factors.confirmed_at_ms IS NULL AND totp_factors.last_accepted_step IS NULL
        AND totp_factors.created_at_ms <= ${expiredBeforeOrAt}
        AND totp_factors.id <> excluded.id
    `;
    return count === 1;
  });
}

type LoginCredential = Readonly<{
  userId: string;
  emailNormalized: string;
  roleKey: string;
  roleRevision?: number | null;
  assignmentRevision?: number;
  passwordHash: string;
  updatedAtMs: bigint;
}>;

const defaultSessionMs = 24 * 60 * 60 * 1_000;
const extendedSessionMs = 30 * defaultSessionMs;

/** Only the proof registry supplies the credential and live-attempt guard.
 * Persist a fresh digest and consume the verified TOTP step atomically. */
export async function createWebTotpSessionUnderStartupLease(
  canonical: string,
  runScoped: RunScoped,
  credential: LoginCredential,
  code: unknown,
  openEnvelope: OpenEnvelope,
  isLive: () => boolean,
  now: () => number,
  prolonged = false,
): Promise<{ token: string } | null> {
  if (typeof prolonged !== "boolean") return null;
  const lifetimeMs = prolonged ? extendedSessionMs : defaultSessionMs;
  const { userId, emailNormalized, roleKey, passwordHash, updatedAtMs } =
    credential;
  const expectedRoleRevision = credential.roleRevision ?? null;
  const assignmentRevision = credential.assignmentRevision;
  if (expectedRoleRevision !== null && assignmentRevision === undefined)
    return null;
  if (!validIdentifier(userId) || !validCode(code)) return null;
  try {
    return await runScoped(() =>
      withExistingDatabase(canonical, false, (db) =>
        db.$transaction(async (tx) => {
          if (!isLive()) return null;
          const owner = {
            is: {
              id: userId,
              isActive: true,
              emailNormalized,
              roleKey,
              ...(credential.assignmentRevision !== undefined
                ? {
                    roleAssignment: {
                      is: { revision: credential.assignmentRevision },
                    },
                  }
                : {}),
              role: {
                is: {
                  isBuiltin: expectedRoleRevision === null,
                  ...(expectedRoleRevision === null
                    ? {}
                    : {
                        customDefinition: {
                          is: { revision: expectedRoleRevision },
                        },
                      }),
                },
              },
              passwordCredential: { is: { passwordHash, updatedAtMs } },
            },
          };
          const roleRow = await tx.userAccount.findFirst({
            where: owner.is,
            select: { role: { select: selectPersistedRole } },
          });
          const identity = roleIdentity(roleRow?.role);
          if (
            !identity ||
            identity.roleKey !== roleKey ||
            identity.roleRevision !== expectedRoleRevision
          )
            return null;
          const factor = await tx.totpFactor.findFirst({
            where: { userId, confirmedAtMs: { not: null }, user: owner },
            select: {
              id: true,
              secretEnvelope: true,
              confirmedAtMs: true,
              lastAcceptedStep: true,
            },
          });
          if (
            factor === null ||
            factor.confirmedAtMs === null ||
            factor.lastAcceptedStep === null ||
            !isLive()
          )
            return null;
          const seed = openEnvelope(factor.secretEnvelope, {
            purpose: "totp",
            ownerId: userId,
            recordId: factor.id,
          });
          if (seed === null) return null;
          let step: bigint | null;
          let clock: number;
          try {
            clock = now();
            if (
              !Number.isSafeInteger(clock) ||
              clock <= 0 ||
              clock > Number.MAX_SAFE_INTEGER - lifetimeMs ||
              BigInt(clock) < factor.confirmedAtMs
            )
              return null;
            step = matchTotpStep(seed, code, clock, factor.lastAcceptedStep);
          } finally {
            seed.fill(0);
          }
          if (step === null || !isLive()) return null;
          const policy = await tx.installationMfaPolicy.findUnique({
            where: { singleton: 1 },
          });
          if (
            !policy ||
            !["all", "administrator", "optional"].includes(policy.mode) ||
            !Number.isSafeInteger(policy.revision) ||
            policy.revision < 1 ||
            !isLive()
          )
            return null;
          const consumed = await tx.totpFactor.updateMany({
            where: {
              id: factor.id,
              userId,
              user: owner,
              confirmedAtMs: factor.confirmedAtMs,
              secretEnvelope: factor.secretEnvelope,
              lastAcceptedStep: { equals: factor.lastAcceptedStep, lt: step },
            },
            data: { lastAcceptedStep: step },
          });
          if (consumed.count !== 1) return null;
          // After the first write, any failure must reject the transaction.
          if (!isLive()) throw new Error("Login attempt ended");
          const { token, digest } = createWebSessionToken();
          const persistedDigest = new Uint8Array(digest);
          digest.fill(0);
          try {
            const sessionId = randomUUID();
            await tx.webSession.create({
              data: {
                id: sessionId,
                userId,
                tokenDigest: persistedDigest,
                createdAtMs: BigInt(clock),
                lastActivityAtMs: BigInt(clock),
                absoluteExpiresAtMs: BigInt(clock + lifetimeMs),
              },
            });
            await tx.webSessionSecurityEvidence.create({
              data: {
                sessionId,
                userId,
                roleKey,
                roleRevision: expectedRoleRevision,
                credentialAtMs: updatedAtMs,
                assurance: "mfa",
                factorId: factor.id,
                factorConfirmedAtMs: factor.confirmedAtMs,
                policyRevision: policy.revision,
              },
            });
            if (!isLive()) throw new Error("Login attempt ended");
            return { token };
          } finally {
            persistedDigest.fill(0);
          }
        }),
      ),
    );
  } catch {
    // Infrastructure failures and rejected credentials have the same result.
    return null;
  }
}

/** Only the password-proof registry can supply the proved credential and
 * live-attempt guard. A recovery code is an alternative second factor, not
 * authority to reset, remove or enroll a factor. Consumption and the regular
 * session are atomic, including the owner-only event. */
export async function createWebRecoveryCodeSessionUnderStartupLease(
  canonical: string,
  runScoped: RunScoped,
  credential: LoginCredential,
  code: unknown,
  isLive: () => boolean,
  now: () => number,
  prolonged = false,
): Promise<{ token: string } | null> {
  if (typeof prolonged !== "boolean") return null;
  const lifetimeMs = prolonged ? extendedSessionMs : defaultSessionMs;
  const digest = recoveryCodeDigest(code);
  const { userId, emailNormalized, roleKey, passwordHash, updatedAtMs } =
    credential;
  const expectedRoleRevision = credential.roleRevision ?? null;
  if (
    !digest ||
    !validIdentifier(userId) ||
    (expectedRoleRevision !== null &&
      credential.assignmentRevision === undefined)
  )
    return null;
  try {
    return await runScoped(() =>
      withExistingDatabase(canonical, false, (db) =>
        db.$transaction(async (tx) => {
          if (!isLive()) return null;
          const owner = {
            is: {
              id: userId,
              isActive: true,
              emailNormalized,
              roleKey,
              ...(credential.assignmentRevision !== undefined
                ? {
                    roleAssignment: {
                      is: { revision: credential.assignmentRevision },
                    },
                  }
                : {}),
              role: {
                is: {
                  isBuiltin: expectedRoleRevision === null,
                  ...(expectedRoleRevision === null
                    ? {}
                    : {
                        customDefinition: {
                          is: { revision: expectedRoleRevision },
                        },
                      }),
                },
              },
              passwordCredential: { is: { passwordHash, updatedAtMs } },
            },
          };
          const roleRow = await tx.userAccount.findFirst({
            where: owner.is,
            select: {
              role: { select: selectPersistedRole },
              roleAssignment: { select: { revision: true } },
            },
          });
          const identity = roleIdentity(roleRow?.role);
          const assignmentRevision = roleRow?.roleAssignment?.revision;
          if (
            !identity ||
            identity.roleKey !== roleKey ||
            identity.roleRevision !== expectedRoleRevision ||
            assignmentRevision === undefined ||
            (credential.assignmentRevision !== undefined &&
              credential.assignmentRevision !== assignmentRevision)
          )
            return null;
          const factor = await tx.totpFactor.findFirst({
            where: {
              userId,
              confirmedAtMs: { not: null },
              lastAcceptedStep: { not: null },
              user: owner,
            },
            select: { id: true, confirmedAtMs: true },
          });
          const clock = now();
          if (
            !factor ||
            factor.confirmedAtMs === null ||
            !Number.isSafeInteger(clock) ||
            clock <= 0 ||
            clock > Number.MAX_SAFE_INTEGER - lifetimeMs ||
            BigInt(clock) < factor.confirmedAtMs ||
            !isLive()
          )
            return null;
          const policy = await tx.installationMfaPolicy.findUnique({
            where: { singleton: 1 },
          });
          if (
            !policy ||
            !["all", "administrator", "optional"].includes(policy.mode) ||
            !Number.isSafeInteger(policy.revision) ||
            policy.revision < 1 ||
            !isLive()
          )
            return null;
          const used = await tx.accountRecoveryCode.deleteMany({
            where: {
              digest,
              userId,
              roleKey,
              roleRevision: expectedRoleRevision,
              assignmentRevision,
              factorId: factor.id,
              credentialAtMs: updatedAtMs,
              createdAtMs: { lte: BigInt(clock) },
              user: owner,
            },
          });
          if (used.count !== 1) return null;
          if (!isLive()) throw Error("Login attempt ended");
          const session = createWebSessionToken(),
            persistedDigest = new Uint8Array(session.digest);
          session.digest.fill(0);
          try {
            const sessionId = randomUUID();
            await tx.webSession.create({
              data: {
                id: sessionId,
                userId,
                tokenDigest: persistedDigest,
                createdAtMs: BigInt(clock),
                lastActivityAtMs: BigInt(clock),
                absoluteExpiresAtMs: BigInt(clock + lifetimeMs),
              },
            });
            await tx.webSessionSecurityEvidence.create({
              data: {
                sessionId,
                userId,
                roleKey,
                roleRevision: expectedRoleRevision,
                credentialAtMs: updatedAtMs,
                assurance: "mfa",
                factorId: factor.id,
                factorConfirmedAtMs: factor.confirmedAtMs,
                policyRevision: policy.revision,
              },
            });
            for (const { sql, params } of accountSecurityStatements(
              userId,
              "recovery-code-used",
              clock,
            ))
              await tx.$executeRawUnsafe(sql, ...params);
            if (!isLive()) throw Error("Login attempt ended");
            return { token: session.token };
          } finally {
            persistedDigest.fill(0);
          }
        }),
      ),
    );
  } catch {
    return null;
  }
}
