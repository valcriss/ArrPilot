import type { Buffer } from "node:buffer";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { matchTotpStep, type SecretEnvelopeContext } from "@arrpilot/security";
import { PrismaClient } from "./generated/prisma/client.js";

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

/**
 * Private persistence step only, not an authorization check. The future local
 * ceremony must supply both IDs from server-held recent password proof and
 * its pending enrollment, never from untrusted input.
 */
export async function confirmPendingAdminTotpUnderStartupLease(
  canonical: string,
  runScoped: RunScoped,
  userId: string,
  factorId: string,
  code: unknown,
  openEnvelope: OpenEnvelope,
  now: () => number,
): Promise<boolean> {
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
    user: {
      is: {
        id: userId,
        isActive: true,
        roleKey: "administrator",
        role: { is: { isBuiltin: true } },
      },
    },
    confirmedAtMs: null,
    lastAcceptedStep: null,
  };
  const snapshot = await runScoped(() =>
    withExistingDatabase(canonical, true, (db) =>
      db.totpFactor.findFirst({
        where: pending,
        select: { secretEnvelope: true, createdAtMs: true },
      }),
    ),
  );
  if (snapshot === null) return false;

  const { secretEnvelope, createdAtMs } = snapshot;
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
        if (step === null || step < createdAtMs / 30_000n) return false;

        const result = await db.totpFactor.updateMany({
          where: { ...pending, secretEnvelope, createdAtMs },
          data: { confirmedAtMs, lastAcceptedStep: step },
        });
        return result.count === 1;
      }),
    );
  } finally {
    seed.fill(0);
  }
}
