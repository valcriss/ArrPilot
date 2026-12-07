import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

type InstallationSettings = Readonly<{
  locale: string;
  timeZone: string;
}>;

/**
 * Internal one-shot offline reader. It owns the maintenance lease and cannot
 * be used concurrently by the server that already owns it.
 */
export async function readInstallationSettings(
  databaseFile: string,
): Promise<InstallationSettings | null> {
  return withDatabaseMaintenance(databaseFile, async (canonical: string) => {
    assertDatabaseSchema(canonical);
    const client = new PrismaClient({
      adapter: new PrismaBetterSqlite3({
        url: canonical,
        readonly: true,
        fileMustExist: true,
      }),
    });
    try {
      return await client.installationSettings.findUnique({
        where: { id: 1 },
        select: { locale: true, timeZone: true },
      });
    } finally {
      await client.$disconnect();
    }
  });
}
