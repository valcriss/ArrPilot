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

/** Revoke the exact authenticated subject's session under its startup lease.
 * Never enumerates or revokes other sessions, and does not accept a session ID
 * supplied by a browser. The digest is the same one used for lookup. */
export async function revokeOwnWebSessionUnderStartupLease(
  canonical: string,
  userId: string,
  digest: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const now = Date.now();
  if (
    !Number.isSafeInteger(now) ||
    now <= 0 ||
    digest.byteLength !== 32 ||
    !userId
  )
    return false;
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      fileMustExist: true,
      timeout: 2000,
    }),
  });
  try {
    const result = await client.webSession.updateMany({
      where: {
        tokenDigest: digest,
        userId,
        revokedAtMs: null,
        lastActivityAtMs: { lte: BigInt(now) },
      },
      data: { revokedAtMs: BigInt(now) },
    });
    return result.count === 1;
  } finally {
    await client.$disconnect();
  }
}
