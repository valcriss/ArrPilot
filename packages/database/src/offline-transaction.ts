import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient, type Prisma } from "./generated/prisma/client.js";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";

function failure(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

/**
 * Internal offline transaction. Its caller supplies fixed repository work;
 * never pass external callbacks, network work, or an active server's lease.
 */
export async function runOfflineTransaction<Result>(
  databaseFile: string,
  errorCode: string,
  work: (tx: Prisma.TransactionClient) => Promise<Result>,
): Promise<Result> {
  return withDatabaseMaintenance(databaseFile, async (canonical: string) => {
    assertDatabaseSchema(canonical);
    return runTransactionUnderVerifiedLease(canonical, errorCode, work);
  });
}

/** Package-internal only; caller already owns and maintains the verified lease. */
export async function runTransactionUnderVerifiedLease<Result>(
  canonical: string,
  errorCode: string,
  work: (tx: Prisma.TransactionClient) => Promise<Result>,
): Promise<Result> {
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      fileMustExist: true,
      timeout: 500,
    }),
  });

  try {
    const versions = await client.$queryRaw<{ version: string }[]>`
      SELECT sqlite_version() AS version
    `;
    if (!isSupportedWalEngine(versions[0]?.version)) {
      throw failure("DATABASE_WAL_ENGINE_UNSUPPORTED");
    }
    const modes = await client.$queryRaw<{ journal_mode: string }[]>`
      PRAGMA journal_mode
    `;
    if (modes[0]?.journal_mode !== "wal") {
      throw failure("DATABASE_WAL_REQUIRED");
    }
    return await client.$transaction(work, { maxWait: 500, timeout: 2_000 });
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "DATABASE_WAL_ENGINE_UNSUPPORTED" ||
        error.code === "DATABASE_WAL_REQUIRED")
    ) {
      throw error;
    }
    throw failure(errorCode);
  } finally {
    await client.$disconnect();
  }
}
