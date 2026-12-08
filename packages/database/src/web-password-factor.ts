import type { Buffer } from "node:buffer";
import { performance } from "node:perf_hooks";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  isSupportedPassword,
  type SecretEnvelopeContext,
  verifyWebLoginPassword,
} from "@arrpilot/security";
import { PrismaClient } from "./generated/prisma/client.js";

import {
  insertPendingAdminTotp,
  confirmPendingAdminTotpUnderStartupLease,
  type PendingTotpMaterial,
} from "./web-totp-factor.js";

type ReadScoped = <T>(read: () => Promise<T>) => Promise<T>;

async function readOnly<T>(
  canonical: string,
  read: (db: PrismaClient) => Promise<T>,
) {
  const db = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 2_000,
    }),
  });
  try {
    return await read(db);
  } finally {
    await db.$disconnect();
  }
}

const adminProofTtlMs = 120_000;
const maxEnrollmentCodeAttempts = 5;

declare const proofBrand: unique symbol;
export type AdminEnrollmentPasswordProof = Readonly<{
  [proofBrand]: true;
}>;

function passwordOwner(normalizedEmail: string, adminOnly: boolean) {
  return {
    is: {
      emailNormalized: normalizedEmail,
      isActive: true,
      ...(adminOnly
        ? { roleKey: "administrator", role: { is: { isBuiltin: true } } }
        : {}),
    },
  };
}

const selectCredential = {
  userId: true,
  passwordHash: true,
  updatedAtMs: true,
} as const;

type CredentialSnapshot = {
  userId: string;
  passwordHash: string;
  updatedAtMs: bigint;
};

async function verifiedPasswordSnapshot(
  canonical: string,
  readScoped: ReadScoped,
  owner: ReturnType<typeof passwordOwner> | null,
  password: unknown,
): Promise<CredentialSnapshot | null> {
  if (!isSupportedPassword(password)) return null;
  const snapshot = await readScoped(async () => {
    if (owner === null) return null;
    try {
      return await readOnly(canonical, (db) =>
        db.accountPasswordCredential.findFirst({
          where: { user: owner },
          select: selectCredential,
        }),
      );
    } catch {
      return null;
    }
  });

  // Release the single database operation slot during Argon2. HTTP callers
  // must still use a separate admission/concurrency limit before this step.
  const verified = await verifyWebLoginPassword(
    password,
    snapshot?.passwordHash,
  );
  if (!verified || snapshot === null || owner === null) return null;

  // Return only an exact snapshot of the credential that was verified.
  return readScoped(() =>
    readOnly(canonical, (db) =>
      db.accountPasswordCredential.findFirst({
        where: { ...snapshot, user: owner },
        select: selectCredential,
      }),
    ),
  );
}

/** Internal password check. Both reads require the existing startup lease. */
export async function checkWebPasswordUnderStartupLease(
  canonical: string,
  readScoped: ReadScoped,
  normalizedEmail: string | null,
  password: unknown,
): Promise<{ userId: string } | null> {
  const snapshot = await verifiedPasswordSnapshot(
    canonical,
    readScoped,
    normalizedEmail === null ? null : passwordOwner(normalizedEmail, false),
    password,
  );
  return snapshot === null ? null : { userId: snapshot.userId };
}

/**
 * Private proof registry instantiated once per startup lease. Ceremony object
 * identity comes from a future local admission flow, never a request body.
 * Read-only resolution is not an authorization for a later write: a mutation
 * must require the same live credential in its own SQLite transaction.
 */
export function createAdminEnrollmentProofs(
  canonical: string,
  readScoped: ReadScoped,
  now = () => performance.now(),
  wallNow = Date.now,
) {
  const entries = new WeakMap<
    AdminEnrollmentPasswordProof,
    {
      ceremony: object;
      owner: ReturnType<typeof passwordOwner>;
      credential: CredentialSnapshot;
      startedAt: number;
      staged?: PendingTotpMaterial;
      confirmationAttempts?: number;
    }
  >();
  const fresh = (startedAt: number) => {
    const age = now() - startedAt;
    return Number.isFinite(age) && age >= 0 && age < adminProofTtlMs;
  };

  return {
    async issue(
      ceremony: object,
      normalizedEmail: string | null,
      password: unknown,
    ): Promise<AdminEnrollmentPasswordProof | null> {
      if (typeof ceremony !== "object" || ceremony === null) return null;
      const startedAt = now();
      if (!Number.isFinite(startedAt) || startedAt < 0) return null;
      const owner =
        typeof normalizedEmail === "string" && normalizedEmail.length <= 254
          ? passwordOwner(normalizedEmail, true)
          : null;
      const credential = await verifiedPasswordSnapshot(
        canonical,
        readScoped,
        owner,
        password,
      );
      if (credential === null || owner === null || !fresh(startedAt))
        return null;
      const proof = Object.freeze(
        Object.create(null),
      ) as AdminEnrollmentPasswordProof;
      entries.set(proof, { ceremony, owner, credential, startedAt });
      return proof;
    },

    async stageTotp(
      ceremony: object,
      proof: AdminEnrollmentPasswordProof,
      input: PendingTotpMaterial,
      openEnvelope: (
        envelope: string,
        context: SecretEnvelopeContext,
      ) => Buffer | null,
    ): Promise<boolean> {
      const entry = entries.get(proof);
      if (entry === undefined || entry.ceremony !== ceremony || !input)
        return false;
      const { ownerId, factorId, secretEnvelope } = input;
      if (ownerId !== entry.credential.userId) return false;
      const canStage = () =>
        entries.get(proof) === entry &&
        entry.staged === undefined &&
        fresh(entry.startedAt);
      return readScoped(async () => {
        if (!canStage()) return false;
        const saved = await insertPendingAdminTotp(
          canonical,
          { ownerId, factorId, secretEnvelope },
          openEnvelope,
          {
            email: entry.owner.is.emailNormalized,
            hash: entry.credential.passwordHash,
            updatedAtMs: entry.credential.updatedAtMs,
          },
          canStage,
          wallNow,
        );
        if (saved) entry.staged = { ownerId, factorId, secretEnvelope };
        return saved;
      });
    },

    async confirmTotp(
      ceremony: object,
      proof: AdminEnrollmentPasswordProof,
      code: unknown,
      openEnvelope: (
        envelope: string,
        context: SecretEnvelopeContext,
      ) => Buffer | null,
    ): Promise<boolean> {
      const entry = entries.get(proof);
      if (
        entry === undefined ||
        entry.ceremony !== ceremony ||
        entry.staged === undefined ||
        !fresh(entry.startedAt)
      )
        return false;
      const attempts = entry.confirmationAttempts ?? 0;
      if (attempts >= maxEnrollmentCodeAttempts) return false;
      // Reserve synchronously before any read. Concurrent calls share this budget.
      entry.confirmationAttempts = attempts + 1;
      const staged = entry.staged;
      const saved = await confirmPendingAdminTotpUnderStartupLease(
        canonical,
        readScoped,
        staged,
        code,
        openEnvelope,
        {
          email: entry.owner.is.emailNormalized,
          hash: entry.credential.passwordHash,
          updatedAtMs: entry.credential.updatedAtMs,
        },
        () =>
          entries.get(proof) === entry &&
          entry.staged === staged &&
          fresh(entry.startedAt),
        wallNow,
      );
      if (saved) entries.delete(proof);
      return saved;
    },

    discard(ceremony: object, proof: AdminEnrollmentPasswordProof): void {
      const entry = entries.get(proof);
      if (entry !== undefined && entry.ceremony === ceremony)
        entries.delete(proof);
    },

    async recheck(
      ceremony: object,
      proof: AdminEnrollmentPasswordProof,
    ): Promise<{ userId: string } | null> {
      const entry = entries.get(proof);
      if (entry === undefined || entry.ceremony !== ceremony) return null;
      if (!fresh(entry.startedAt)) {
        entries.delete(proof);
        return null;
      }
      return readScoped(async () => {
        if (entries.get(proof) !== entry || !fresh(entry.startedAt))
          return null;
        const result = await readOnly(canonical, (db) =>
          db.accountPasswordCredential.findFirst({
            where: { ...entry.credential, user: entry.owner },
            select: { userId: true },
          }),
        );
        if (result === null || !fresh(entry.startedAt)) {
          entries.delete(proof);
          return null;
        }
        return result;
      });
    },
  };
}
