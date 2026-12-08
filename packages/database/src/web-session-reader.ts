import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";
import type { WebSessionSnapshot } from "./startup-check.mjs";

/** The caller must own the verified startup lease for this canonical file. */
export async function readWebSessionUnderStartupLease(
  canonical: string,
  digest: Uint8Array<ArrayBuffer>,
): Promise<WebSessionSnapshot | null> {
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 2_000,
    }),
  });
  try {
    const row = await client.webSession.findUnique({
      // The owner check is part of the same read as the session lookup.
      where: {
        tokenDigest: digest,
        revokedAtMs: null,
        user: { is: { isActive: true } },
      },
      select: {
        userId: true,
        createdAtMs: true,
        lastActivityAtMs: true,
        absoluteExpiresAtMs: true,
      },
    });
    return row === null
      ? null
      : Object.freeze({
          ...row,
          accountActive: true,
          revokedAtMs: null,
        });
  } finally {
    await client.$disconnect();
  }
}
