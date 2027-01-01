import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client.js";
import type { WebSessionSnapshot } from "./startup-check.mjs";
import { withArrConnectionRead } from "./arr-active-connection.js";
import { readSessionAssuranceForResolution } from "./mfa-policy-store.mjs";

/** The caller must own the verified startup lease for this canonical file. */
export async function readWebSessionUnderStartupLease(
  canonical: string,
  digest: Uint8Array<ArrayBuffer>,
): Promise<WebSessionSnapshot | null> {
  try {
    return withArrConnectionRead(canonical, (db) => {
      const row = db
        .prepare(
          "SELECT s.id,s.user_id,s.created_at_ms,s.last_activity_at_ms,s.absolute_expires_at_ms FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id AND u.is_active=1 WHERE s.token_digest=? AND s.revoked_at_ms IS NULL",
        )
        .get(digest);
      if (
        !row ||
        typeof row.id !== "string" ||
        typeof row.user_id !== "string" ||
        typeof row.created_at_ms !== "number" ||
        typeof row.last_activity_at_ms !== "number" ||
        typeof row.absolute_expires_at_ms !== "number" ||
        ![
          row.created_at_ms,
          row.last_activity_at_ms,
          row.absolute_expires_at_ms,
        ].every(Number.isSafeInteger) ||
        !readSessionAssuranceForResolution(db, row.id, row.user_id)
      )
        return null;
      return Object.freeze({
        userId: row.user_id,
        createdAtMs: BigInt(row.created_at_ms),
        lastActivityAtMs: BigInt(row.last_activity_at_ms),
        absoluteExpiresAtMs: BigInt(row.absolute_expires_at_ms),
        accountActive: true,
        revokedAtMs: null,
      });
    });
  } catch {
    return null;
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
