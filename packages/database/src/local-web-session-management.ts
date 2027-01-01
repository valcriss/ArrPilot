import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
} from "./arr-active-connection.js";

import {
  readAccountMfaState,
  readLiveSessionAssurance,
} from "./mfa-policy-store.mjs";
const day = 86_400_000;
const maxPage = 9999;
const pageSize = 30;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const validId = (id: unknown): id is string =>
  typeof id === "string" && id.length === 36 && uuid.test(id);
const validTime = (time: unknown): time is number =>
  typeof time === "number" && Number.isSafeInteger(time) && time > 0;

import type {
  LocalWebSessionItem,
  LocalWebSessionList,
  LocalWebSessionRevocation,
  LocalWebSessionTarget,
} from "./local-web-session-management-contract.mjs";

// Same strict boundaries as server-side session resolution. No public caller
// can supply a clock or an owner: the startup lease binds those internally.
const live = `s.revoked_at_ms IS NULL AND s.created_at_ms>0
  AND s.last_activity_at_ms>=s.created_at_ms AND s.last_activity_at_ms<=?
  AND s.absolute_expires_at_ms>? AND s.absolute_expires_at_ms<=9007199254740991
  AND s.absolute_expires_at_ms-s.created_at_ms<=2592000000
  AND s.last_activity_at_ms>?`;
const times = (now: number) => [now, now, now - day] as const;
function valid(
  actor: unknown,
  digest: unknown,
  now: unknown,
): digest is Uint8Array {
  return (
    typeof actor === "string" &&
    actor.length > 0 &&
    actor.length <= 128 &&
    digest instanceof Uint8Array &&
    digest.byteLength === 32 &&
    validTime(now)
  );
}
export function authenticatingWebSessionId(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
  requireMfa = true,
): string | null {
  const row = db
    .prepare(
      `SELECT s.id FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id
    JOIN roles r ON r.key=u.role_key
    WHERE s.user_id=? AND s.token_digest=? AND u.is_active=1 AND ${live}`,
    )
    .get(actor, digest, ...times(now));
  if (!validId(row?.id)) return null;
  const assurance = readLiveSessionAssurance(db, row.id, actor, now);
  return assurance && (requireMfa ? assurance === "mfa" : true) ? row.id : null;
}

/** Only the live, confirmed account can list its own Web sessions, all from a
 * single consistent SQLite snapshot. Token digests and identity are never in
 * the returned object. Current session comes first in a bounded stable page. */
export function readLocalWebSessionsUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  page: number,
  now = Date.now(),
): LocalWebSessionList | null {
  if (
    !valid(actor, digest, now) ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > maxPage
  )
    return null;
  return withArrConnectionRead(file, (db) => {
    const current = authenticatingWebSessionId(db, actor, digest, now, false);
    if (!current) return null;
    const identity = readAccountMfaState(db, actor),
      assurance = readLiveSessionAssurance(db, current, actor, now);
    if (!identity || !assurance) return null;
    const evidence = `JOIN web_session_security_evidence e ON e.session_id=s.id AND e.user_id=s.user_id AND e.role_key=? AND e.role_revision IS ? AND e.credential_at_ms=? AND e.assurance=? AND e.factor_id IS ? AND e.factor_confirmed_at_ms IS ? AND e.policy_revision<=?`;
    const params = [
      identity.role,
      identity.roleRevision,
      identity.credentialAt,
      assurance,
      identity.factorId,
      identity.factorConfirmedAt,
      identity.policyRevision,
    ] as const;
    const total = db
      .prepare(
        `SELECT count(*) AS n FROM web_sessions s ${evidence} WHERE s.user_id=? AND ${live}`,
      )
      .get(...params, actor, ...times(now))?.n;
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 1)
      throw Error("WEB_SESSION_LIST_EVIDENCE");
    const rows = db
      .prepare(
        `SELECT s.id,s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expires
      FROM web_sessions s ${evidence} WHERE s.user_id=? AND ${live}
      ORDER BY (s.id=?) DESC,s.last_activity_at_ms DESC,s.id COLLATE BINARY ASC LIMIT ? OFFSET ?`,
      )
      .all(
        ...params,
        actor,
        ...times(now),
        current,
        pageSize,
        (page - 1) * pageSize,
      );
    if (
      rows.length !==
      Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize))
    )
      throw Error("WEB_SESSION_LIST_EVIDENCE");
    const items = rows.map((row): LocalWebSessionItem => {
      if (
        !validId(row.id) ||
        !validTime(row.created) ||
        !validTime(row.last) ||
        !validTime(row.expires)
      )
        throw Error("WEB_SESSION_LIST_EVIDENCE");
      return {
        id: row.id,
        createdAtMs: row.created,
        lastActivityAtMs: row.last,
        absoluteExpiresAtMs: row.expires,
        current: row.id === current,
      };
    });
    return { page, total, items };
  });
}

/** Scoped by the session's current owner, not a browser-supplied identity.
 * Unknown/other/expired IDs give an identical neutral no-change result. The
 * operation uses BEGIN IMMEDIATE and revalidates the authenticating session
 * within that transaction; revocation never creates or renews a session. */
export function revokeLocalWebSessionsUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  target: LocalWebSessionTarget,
  now = Date.now(),
): LocalWebSessionRevocation | null {
  if (
    !valid(actor, digest, now) ||
    typeof target !== "object" ||
    target === null ||
    Object.keys(target).length !== 1
  )
    return null;
  const all = "all" in target && target.all === true;
  const id = "id" in target && validId(target.id) ? target.id : null;
  if (!all && !id) return null;
  return withArrConnectionWrite(file, (db) => {
    const current = authenticatingWebSessionId(db, actor, digest, now, false);
    if (!current) return null;
    const changed = all
      ? db
          .prepare(
            "UPDATE web_sessions SET revoked_at_ms=MAX(?,last_activity_at_ms) WHERE user_id=? AND revoked_at_ms IS NULL",
          )
          .run(now, actor).changes
      : db
          .prepare(
            `UPDATE web_sessions AS s SET revoked_at_ms=? WHERE s.user_id=? AND ${live} AND s.id=?`,
          )
          .run(now, actor, ...times(now), id).changes;
    if (
      typeof changed !== "number" ||
      !Number.isSafeInteger(changed) ||
      changed < 0 ||
      (!all && changed > 1)
    )
      throw Error("WEB_SESSION_REVOCATION_EVIDENCE");
    if (all && changed < 1) throw Error("WEB_SESSION_REVOCATION_EVIDENCE");
    return { current: all || id === current, changed };
  });
}
/** Record an explicit authenticated foreground activity at server time. Do
 * not renew the absolute expiry or touch on page assets/health/polling GETs.
 * The exact live digest is checked after the writer lock is held. A short
 * write floor limits database churn; expiry remains conservative. */
export function touchLocalWebSessionUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
): boolean {
  if (!valid(actor, digest, now)) return false;
  return withArrConnectionWrite(file, (db) => {
    const current = authenticatingWebSessionId(db, actor, digest, now, false);
    if (!current) return false;
    const row = db
      .prepare(
        "SELECT last_activity_at_ms AS last FROM web_sessions WHERE id=? AND user_id=? AND token_digest=? AND revoked_at_ms IS NULL",
      )
      .get(current, actor, digest);
    if (!validTime(row?.last) || row.last > now) return false;
    if (now - row.last < 60_000) return true;
    const result = db
      .prepare(
        `UPDATE web_sessions AS s SET last_activity_at_ms=? WHERE s.id=? AND s.user_id=? AND s.token_digest=? AND ${live} AND s.last_activity_at_ms=?`,
      )
      .run(now, current, actor, digest, ...times(now), row.last);
    return result.changes === 1;
  });
}
