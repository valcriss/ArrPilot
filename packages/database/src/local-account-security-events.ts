import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const accountSecurityCodes = [
  "mfa-enrolled",
  "mfa-removed",
  "arr-read-grant-activated",
  "arr-write-grant-activated",
  "arr-write-grant-revoked",
  "arr-source-grant-revoked",
  "oauth-refresh-replay",
  "password-reset-local",
  "password-reset-link",
  "recovery-codes-generated",
  "passkey-enrolled",
  "passkey-revoked",
  "passkey-used",
  "password-changed-web",
  "recovery-code-used",
] as const;
export type AccountSecurityCode = (typeof accountSecurityCodes)[number];
export type AccountSecurityHistory = Readonly<{
  count: number;
  truncated: boolean;
  items: readonly Readonly<{
    id: string;
    code: AccountSecurityCode;
    observedAtMs: number;
  }>[];
}>;

/** Fixed SQL for connection writes. An event records only
 * the committed transition, never a secret, source identifier or peer. */
export function accountSecurityStatements(
  actor: string,
  code: AccountSecurityCode,
  now: number,
) {
  if (
    !actor ||
    actor.length > 128 ||
    !accountSecurityCodes.includes(code) ||
    !Number.isSafeInteger(now) ||
    now <= 0
  )
    throw Error("ACCOUNT_SECURITY_EVIDENCE");
  return [
    {
      sql: "DELETE FROM arr_account_security_notifications WHERE observed_at_ms<?",
      params: [now - 366 * 86400000],
    },
    {
      sql: "DELETE FROM arr_account_security_notifications WHERE id IN (SELECT id FROM arr_account_security_notifications WHERE user_id=? ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 255)",
      params: [actor],
    },
    {
      sql: "DELETE FROM arr_account_security_notifications WHERE id IN (SELECT id FROM arr_account_security_notifications ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
      params: [],
    },
    {
      sql: "INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms) VALUES(?,?,?,?)",
      params: [randomUUID(), actor, code, now],
    },
  ] as const;
}
export function recordAccountSecurityNotification(
  db: DatabaseSync,
  actor: string,
  code: AccountSecurityCode,
  now: number,
) {
  for (const { sql, params } of accountSecurityStatements(actor, code, now))
    db.prepare(sql).run(...params);
}
