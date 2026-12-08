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
  if (
    typeof userId !== "string" ||
    userId.length < 1 ||
    userId.length > 128 ||
    /[^A-Za-z0-9_-]/u.test(userId) ||
    typeof code !== "string" ||
    code.length !== 6 ||
    /[^0-9]/u.test(code)
  ) {
    return false;
  }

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
