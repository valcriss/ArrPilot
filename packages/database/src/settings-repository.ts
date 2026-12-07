import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";
import { withDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";

type InstallationSettings = Readonly<{
  locale: string;
  timeZone: string;
}>;

/** Used only by callers that hold a lease and already verified the schema. */
export async function readSettingsFromVerifiedDatabase(
  canonical: string,
): Promise<InstallationSettings | null> {
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 2_000,
    }),
  });
  try {
    const row = await client.installationSettings.findUnique({
      where: { id: 1 },
      select: { locale: true, timeZone: true },
    });
    if (row === null) return null;
    if (typeof row.locale !== "string" || typeof row.timeZone !== "string") {
      throw new Error("Invalid installation settings");
    }
    return Object.freeze(row);
  } finally {
    await client.$disconnect();
  }
}

/** Internal offline reader. It cannot be used while a server holds the lease. */
export async function readInstallationSettings(
  databaseFile: string,
): Promise<InstallationSettings | null> {
  return withDatabaseMaintenance(databaseFile, async (canonical: string) => {
    assertDatabaseSchema(canonical);
    return readSettingsFromVerifiedDatabase(canonical);
  });
}
