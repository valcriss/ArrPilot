import {
  signedInAdministrator,
  withArrConnectionRead,
} from "./arr-active-connection.js";
export const accountDirectoryPageSize = 50;
import type { LocalAccountDirectory } from "./local-account-directory-contract.mjs";
const email = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 254 &&
  value === value.toLowerCase() &&
  !/\p{C}/u.test(value) &&
  /^[^\s@]+@[^\s@]+$/u.test(value);
const role = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9._:-]{1,64}$/u.test(value);
/** An administrator's exact confirmed Web session authorizes a bounded
 * directory read, independently from source/OAuth rights. The role and digest
 * are checked within the same SQLite snapshot as the rows. No identifiers,
 * credential hashes, factor material, sessions or grants leave this reader. */
export function readLocalAccountDirectoryUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  page: number,
  now = Date.now(),
): LocalAccountDirectory | null {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    !Number.isSafeInteger(now) ||
    now <= 0 ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 9999
  )
    return null;
  return withArrConnectionRead(file, (db) => {
    if (!signedInAdministrator(db, actor, digest, now)) return null;
    const total = Number(
      db.prepare("SELECT count(*) AS total FROM user_accounts").get()?.total,
    );
    if (!Number.isSafeInteger(total) || total < 1)
      throw Error("ACCOUNT_DIRECTORY_EVIDENCE");
    const offset = (page - 1) * accountDirectoryPageSize;
    const rows = db
      .prepare(
        `SELECT u.email_normalized AS email,u.role_key AS role,r.is_builtin AS builtinRole,u.is_active AS active,
      CASE WHEN f.id IS NULL THEN 'missing' WHEN f.confirmed_at_ms IS NULL THEN 'pending' ELSE 'confirmed' END AS mfa,
      CASE WHEN u.id=? THEN 1 ELSE 0 END AS self
      FROM user_accounts u JOIN roles r ON r.key=u.role_key LEFT JOIN totp_factors f ON f.user_id=u.id
      ORDER BY u.email_normalized COLLATE BINARY LIMIT ? OFFSET ?`,
      )
      .all(actor, accountDirectoryPageSize, offset);
    if (
      rows.length !==
      Math.min(accountDirectoryPageSize, Math.max(0, total - offset))
    )
      throw Error("ACCOUNT_DIRECTORY_EVIDENCE");
    const items = rows.map((row): LocalAccountDirectory["items"][number] => {
      if (
        !email(row.email) ||
        !role(row.role) ||
        (row.builtinRole !== 0 && row.builtinRole !== 1) ||
        (row.active !== 0 && row.active !== 1) ||
        (row.self !== 0 && row.self !== 1) ||
        (row.mfa !== "confirmed" &&
          row.mfa !== "pending" &&
          row.mfa !== "missing")
      )
        throw Error("ACCOUNT_DIRECTORY_EVIDENCE");
      return {
        email: row.email,
        role: row.role,
        builtinRole: row.builtinRole === 1,
        active: row.active === 1,
        mfa: row.mfa,
        self: row.self === 1,
      };
    });
    return { page, total, items };
  });
}
