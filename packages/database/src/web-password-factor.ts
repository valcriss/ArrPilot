import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import {
  isSupportedPassword,
  verifyWebLoginPassword,
} from "@arrpilot/security";
import { PrismaClient } from "./generated/prisma/client.js";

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

/** Internal password check. Both reads require the existing startup lease. */
export async function checkWebPasswordUnderStartupLease(
  canonical: string,
  readScoped: ReadScoped,
  normalizedEmail: string | null,
  password: unknown,
): Promise<{ userId: string } | null> {
  if (!isSupportedPassword(password)) return null;
  const owner =
    normalizedEmail === null
      ? null
      : { is: { emailNormalized: normalizedEmail, isActive: true } };
  const snapshot = await readScoped(async () => {
    if (owner === null) return null;
    try {
      return await readOnly(canonical, (db) =>
        db.accountPasswordCredential.findFirst({
          where: { user: owner },
          select: { userId: true, passwordHash: true, updatedAtMs: true },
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

  // Recheck the same active owner and credential after Argon2. A closed
  // lease, changed password or disabled account cannot produce a result.
  return readScoped(() =>
    readOnly(canonical, (db) =>
      db.accountPasswordCredential.findFirst({
        where: { ...snapshot, user: owner },
        select: { userId: true },
      }),
    ),
  );
}
