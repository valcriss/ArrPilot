import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { readCustomLibrarySourceIds } from "./custom-role-authority.mjs";
import { withArrConnectionRead } from "./arr-active-connection.js";
import { PrismaClient } from "./generated/prisma/client.js";

/** Library scope is the intersection of live role and source grant.
 * The caller must own the verified lease and supply an authenticated subject.
 * No write permission or OAuth scope is granted by this read. */
export async function readArrReadScopeUnderStartupLease(
  canonical: string,
  userId: string,
): Promise<readonly string[] | null> {
  const client = new PrismaClient({
    adapter: new PrismaBetterSqlite3({
      url: canonical,
      readonly: true,
      fileMustExist: true,
      timeout: 500,
    }),
  });
  try {
    // One SQLite statement reads the active account and its current grants.
    // LEFT JOIN keeps eligible accounts with no usable grants distinct.
    const rows = await client.$queryRaw<{ sourceId: string | null }[]>`
      SELECT permission.instance_id AS sourceId
      FROM user_accounts AS account
      JOIN roles AS role ON role.key = account.role_key
      LEFT JOIN (
        SELECT grant_row.user_id, grant_row.instance_id
        FROM arr_instance_grants AS grant_row
        JOIN arr_instances AS source ON source.id = grant_row.instance_id
        WHERE source.is_enabled = 1 AND grant_row.level IN ('read', 'write')
          AND NOT EXISTS (
            SELECT 1 FROM arr_instance_drafts AS draft WHERE draft.instance_id = source.id
          )
      ) AS permission ON permission.user_id = account.id
      WHERE account.id = ${userId} AND account.is_active = 1
        AND role.is_builtin = 1 AND role.key IN ('administrator', 'user', 'observer')
      ORDER BY permission.instance_id
    `;
    return rows.length === 0
      ? withArrConnectionRead(canonical, (db) =>
          readCustomLibrarySourceIds(db, userId),
        )
      : Object.freeze(
          rows.flatMap(({ sourceId }) => (sourceId === null ? [] : [sourceId])),
        );
  } finally {
    await client.$disconnect();
  }
}
