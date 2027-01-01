import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import {
  defaultDashboardWidgets,
  normalizeDashboardWidgets,
  type DashboardLayout,
  type DashboardLayoutResult,
} from "./dashboard-layout-types.js";
const integer = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
const exact = (
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const denied = { state: "not-visible" } as const,
  invalid = { state: "invalid" } as const,
  unavailable = { state: "unavailable" } as const;
const day = 86400000;
function validSession(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const s = db
    .prepare(
      `SELECT s.id AS session_id,s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry
 FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key
 WHERE s.user_id=? AND s.token_digest=? AND s.revoked_at_ms IS NULL AND u.is_active=1
 AND r.is_builtin=1 AND r.key IN ('administrator','user','observer') LIMIT 1`,
    )
    .get(actor, digest);
  return (
    !!s &&
    typeof s.session_id === "string" &&
    readLiveSessionAssurance(db, s.session_id, actor, now) !== null &&
    integer(s.created, 1, now) &&
    integer(s.last, s.created, now) &&
    integer(s.expiry, now + 1, s.created + 30 * day) &&
    now - s.last < day
  );
}
function view(
  row: Record<string, unknown> | undefined,
  now: number,
): DashboardLayout | null {
  if (!row)
    return {
      widgets: defaultDashboardWidgets(),
      version: 0,
      updatedAtMs: null,
    };
  if (
    typeof row.widgets !== "string" ||
    row.widgets.length > 2048 ||
    !integer(row.version, 1, 2147483647) ||
    !integer(row.updated_at_ms, 1, now)
  )
    return null;
  try {
    const widgets = normalizeDashboardWidgets(JSON.parse(row.widgets));
    return widgets && JSON.stringify(widgets) === row.widgets
      ? { widgets, version: row.version, updatedAtMs: row.updated_at_ms }
      : null;
  } catch {
    return null;
  }
}
/** Local visual preference, scoped to the current authenticated Web account
 * (including built-in observer). No source or native permission is derived. */
export function runDashboardLayoutUnderLease(
  canonical: string,
  actor: unknown,
  action: unknown,
  raw: unknown,
  sessionDigest: unknown,
): DashboardLayoutResult {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(sessionDigest instanceof Uint8Array) ||
    sessionDigest.length !== 32 ||
    (action !== "read" && action !== "save" && action !== "reset") ||
    !exact(
      raw,
      action === "read"
        ? []
        : action === "reset"
          ? ["expectedVersion"]
          : ["expectedVersion", "widgets"],
    )
  )
    return invalid;
  const saving = action !== "read";
  const widgets =
    action === "save"
      ? normalizeDashboardWidgets(raw.widgets)
      : defaultDashboardWidgets();
  if (saving && (!widgets || !integer(raw.expectedVersion, 0, 2147483646)))
    return invalid;
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(saving ? uri.href : canonical, {
    readOnly: !saving,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (saving) {
      if (
        !isSupportedWalEngine(
          db.prepare("SELECT sqlite_version() AS version").get()?.version,
        ) ||
        db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
      )
        return unavailable;
      db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    } else db.exec("PRAGMA query_only=ON; BEGIN");
    const now = Date.now();
    if (!validSession(db, actor, sessionDigest, now)) return denied;
    const current = view(
      db
        .prepare(
          "SELECT widgets,version,updated_at_ms FROM dashboard_layout_preferences WHERE user_id=?",
        )
        .get(actor),
      now,
    );
    if (!current) return unavailable;
    if (!saving) return { state: "visible", layout: current };
    if (!widgets) return invalid;
    if (current.version !== raw.expectedVersion) return { state: "conflict" };
    const version = current.version + 1;
    db.prepare(
      "INSERT INTO dashboard_layout_preferences(user_id,widgets,version,updated_at_ms) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET widgets=excluded.widgets,version=excluded.version,updated_at_ms=excluded.updated_at_ms",
    ).run(actor, JSON.stringify(widgets), version, now);
    if (!validSession(db, actor, sessionDigest, Date.now())) return denied;
    db.exec("COMMIT");
    return { state: "saved", layout: { widgets, version, updatedAtMs: now } };
  } catch {
    return unavailable;
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}
