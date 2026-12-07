import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient, type Prisma } from "./generated/prisma/client.js";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";

type SettingsTransaction = Readonly<
  Pick<Prisma.TransactionClient, "installationSettings">
>;

function failure(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

/**
 * Internal offline transaction. Its caller supplies fixed repository work;
 * never pass external callbacks, network work, or an active server's lease.
 */
export async function runSettingsTransaction<Result>(
  databaseFile: string,
  work: (tx: SettingsTransaction) => Promise<Result>,
): Promise<Result> {
  return withDatabaseMaintenance(databaseFile, async (canonical: string) => {
    assertDatabaseSchema(canonical);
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
      return await client.$transaction(
        (tx) => work({ installationSettings: tx.installationSettings }),
        { maxWait: 500, timeout: 2_000 },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "DATABASE_WAL_ENGINE_UNSUPPORTED" ||
          error.code === "DATABASE_WAL_REQUIRED")
      ) {
        throw error;
      }
      throw failure("DATABASE_SETTINGS_TRANSACTION_FAILED");
    } finally {
      await client.$disconnect();
    }
  });
}
