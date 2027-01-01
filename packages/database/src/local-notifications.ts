import {
  readWebBusinessRoleProof,
  readCustomSourceProofUnderSnapshot,
} from "./web-business-role.js";
import type { CustomSourceReadAuthorization } from "./web-business-role-contract.mjs";
import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import type { DownloadIncidentCode } from "./arr-incident-centre-types.js";
import {
  accountSecurityCodes,
  type AccountSecurityCode,
  type AccountSecurityHistory,
} from "./local-account-security-events.js";
import {
  securityNotificationCodes,
  type SecurityNotificationCode,
} from "./local-notification-types.js";
import {
  calendarNotificationCodes,
  calendarWindowsAt,
  calendarPollMs,
  type CalendarNotificationCode,
  type CalendarNotificationChannel,
  type CalendarNotificationDetail,
} from "./local-calendar-notification-types.js";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
} from "./arr-active-connection.js";
import type {
  NotificationCategory,
  NotificationCode,
  NotificationDigest,
  NotificationEvent,
  NotificationInbox,
  ScopedSourceNotificationInbox,
  NotificationMode,
  NotificationQuery,
  NotificationSeverity,
  NotificationPreferences,
  CalendarNotificationPreference,
  CalendarCollectionSummary,
  CalendarCollectionWindow,
} from "./local-notification-types.js";
import type { LocalBackupStatus } from "./local-backup-status-types.js";
const day = 86400000,
  maxEvents = 100000,
  maxReads = 200000;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const modes = ["individual", "daily", "weekly", "none"] as const;
const severities = ["info", "warning", "critical"] as const;
const healthCodes = [
  "source-incident",
  "native-health-warning",
  "native-health-error",
  "storage-warning",
  "storage-critical",
  "latency-warning",
] as const;
const backupCodes = [
  "backup-failed",
  "backup-overdue",
  "backup-proof-missing",
] as const;
const time = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;
const validVersion = (s: unknown): s is string =>
  typeof s === "string" && /^(?:\d{1,5}\.){3}\d{1,5}$/u.test(s);
function insert(
  db: DatabaseSync,
  e: {
    key: string;
    source: string | null;
    activation: string | null;
    category: NotificationCategory;
    code: NotificationCode;
    transition: NotificationEvent["transition"];
    severity: NotificationSeverity;
    at: number;
    candidate: string | null;
  },
) {
  if (!time(e.at) || e.key.length > 160) return false;
  if (
    db
      .prepare("SELECT 1 FROM arr_notification_events WHERE dedup_key=?")
      .get(e.key)
  )
    return true;
  if (
    Number(
      db.prepare("SELECT count(*) AS n FROM arr_notification_events").get()?.n,
    ) >= maxEvents
  )
    return false;
  return (
    db
      .prepare(
        "INSERT OR IGNORE INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        e.key,
        e.source,
        e.activation,
        e.category,
        e.code,
        e.transition,
        e.severity,
        e.at,
        e.candidate,
      ).changes === 1
  );
}
export function pruneLocalNotifications(db: DatabaseSync, now: number) {
  db.prepare("DELETE FROM arr_notification_events WHERE observed_at_ms<?").run(
    now - 366 * day,
  );
}
export function recordHealthNotification(
  db: DatabaseSync,
  source: string,
  activation: string,
  alert: string,
  code: NotificationCode,
  transition: "opened" | "closed" | "interrupted",
  at: number,
) {
  if (
    !sourcePattern.test(source) ||
    !uuid.test(activation) ||
    !uuid.test(alert) ||
    !(healthCodes as readonly string[]).includes(code)
  )
    return;
  const severity =
    transition !== "opened"
      ? "info"
      : ["source-incident", "native-health-error", "storage-critical"].includes(
            code,
          )
        ? "critical"
        : "warning";
  insert(db, {
    key: "alert:" + alert + ":" + transition,
    source,
    activation,
    category: "health",
    code,
    transition,
    severity,
    at,
    candidate: null,
  });
}
const downloadCodes: readonly DownloadIncidentCode[] = [
  "download-queue-blocked",
  "download-queue-failed",
  "download-possible-stagnation",
];
export function recordDownloadConditionNotification(
  db: DatabaseSync,
  source: string,
  activation: string,
  episode: string,
  code: DownloadIncidentCode,
  transition: "opened" | "condition-ended" | "interrupted",
  at: number,
) {
  if (
    !sourcePattern.test(source) ||
    !uuid.test(activation) ||
    !uuid.test(episode) ||
    !downloadCodes.includes(code)
  )
    return;
  insert(db, {
    key: "download-incident:" + episode + ":" + transition,
    source,
    activation,
    category: "download",
    code,
    transition,
    severity: transition === "opened" ? "warning" : "info",
    at,
    candidate: null,
  });
}
export function recordVersionUpdateNotification(
  db: DatabaseSync,
  source: string,
  activation: string,
  candidate: string,
  at: number,
) {
  if (
    !sourcePattern.test(source) ||
    !uuid.test(activation) ||
    !validVersion(candidate)
  )
    return;
  insert(db, {
    key: "update:" + source + ":" + activation + ":" + candidate,
    source,
    activation,
    category: "version",
    code: "version-update",
    transition: "available",
    severity: "info",
    at,
    candidate,
  });
}
export function recordBackupNotificationsUnderLease(
  file: string,
  status: LocalBackupStatus,
) {
  const at = Date.now();
  if (!status || status.enabled !== true || !time(at)) return false;
  return write(file, (db) => {
    pruneLocalNotifications(db, at);
    for (const code of backupCodes) {
      const condition =
        code === "backup-failed"
          ? status.state === "failed"
          : code === "backup-overdue"
            ? status.overdue
            : status.archiveEvidence === "missing-or-changed";
      const clear =
        code === "backup-failed"
          ? status.state === "verified"
          : code === "backup-overdue"
            ? status.state === "verified" && !status.overdue
            : status.archiveEvidence === "verified";
      const old = db
        .prepare(
          "SELECT active,observed_at_ms FROM arr_notification_system_states WHERE code=?",
        )
        .get(code);
      if (time(old?.observed_at_ms) && old.observed_at_ms > at) continue;
      if (
        (condition === true && old?.active !== 1) ||
        (!condition && clear && old?.active === 1)
      ) {
        const transition = condition ? "opened" : "closed";
        if (
          !insert(db, {
            key: "system:" + code + ":" + at + ":" + transition,
            source: null,
            activation: null,
            category: "system",
            code,
            transition,
            severity: condition ? "critical" : "info",
            at,
            candidate: null,
          })
        )
          continue;
        db.prepare(
          "INSERT INTO arr_notification_system_states VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET active=excluded.active,observed_at_ms=excluded.observed_at_ms WHERE excluded.observed_at_ms>=arr_notification_system_states.observed_at_ms",
        ).run(code, condition ? 1 : 0, at);
      }
    }
    return true;
  });
}
function visible(db: DatabaseSync, actor: string, source: string) {
  const row = db
    .prepare(
      `SELECT c.activation_id AS activation,u.role_key AS role FROM arr_instances i
    JOIN arr_instance_connections c ON c.instance_id=i.id
    JOIN arr_instance_grants g ON g.instance_id=i.id
    JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
    WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1
    AND g.level IN ('read','write') AND r.key IN ('administrator','user','observer')
    AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
    )
    .get(source, actor);
  return row &&
    typeof row.activation === "string" &&
    uuid.test(row.activation) &&
    typeof row.role === "string"
    ? { activation: row.activation, role: row.role }
    : null;
}
function preferences(
  db: DatabaseSync,
  actor: string,
  source: string,
  role: string,
) {
  const fallback: NotificationMode =
    role === "administrator" ? "individual" : "none";
  const out: {
    downloadEvents?: {
      channel: CalendarNotificationChannel;
      mode: NotificationMode;
    }[];
    health: NotificationMode;
    version: NotificationMode;
    calendar: NotificationMode;
    calendarEvents: CalendarNotificationPreference[];
  } = {
    health: fallback,
    version: fallback,
    calendar: fallback,
    calendarEvents: [],
  };
  for (const row of db
    .prepare(
      "SELECT category,mode FROM arr_notification_preferences WHERE user_id=? AND instance_id=?",
    )
    .all(actor, source)) {
    if (
      (row.category === "health" ||
        row.category === "version" ||
        row.category === "calendar") &&
      modes.includes(row.mode as NotificationMode)
    )
      out[row.category] = row.mode as NotificationMode;
  }
  for (const row of db
    .prepare(
      "SELECT code,channel,mode FROM arr_calendar_notification_preferences WHERE user_id=? AND instance_id=? ORDER BY code,channel",
    )
    .all(actor, source)) {
    if (
      calendarNotificationCodes.includes(
        row.code as CalendarNotificationCode,
      ) &&
      ["internal", "smtp", "webhook"].includes(String(row.channel)) &&
      modes.includes(row.mode as NotificationMode)
    )
      out.calendarEvents.push({
        code: row.code as CalendarNotificationCode,
        channel: row.channel as CalendarNotificationChannel,
        mode: row.mode as NotificationMode,
      });
  }
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_download_notification_preferences' AND type='table'",
      )
      .get()
  ) {
    out.downloadEvents = [];
    for (const row of db
      .prepare(
        "SELECT channel,mode FROM arr_download_notification_preferences WHERE user_id=? AND instance_id=? ORDER BY channel",
      )
      .all(actor, source))
      if (
        ["internal", "smtp", "webhook"].includes(String(row.channel)) &&
        modes.includes(row.mode as NotificationMode)
      )
        out.downloadEvents.push({
          channel: row.channel as CalendarNotificationChannel,
          mode: row.mode as NotificationMode,
        });
  }
  return out;
}
type Filter = { where: string; params: (string | number)[] };
function sourceFilter(
  actor: string,
  source: string,
  activation: string,
  from: number,
  now: number,
  prefs: NotificationPreferences,
  category?: "health" | "version" | "calendar" | "download",
  severity?: NotificationSeverity,
  unreadOnly = false,
  code?: CalendarNotificationCode,
): Filter {
  const download = prefs.downloadEvents !== undefined;
  return {
    where: `e.instance_id=? AND e.activation_id=? AND e.observed_at_ms BETWEEN ? AND ?
    AND ((e.category='health' AND ?<>'none') OR (e.category='version' AND ?<>'none') OR
      (e.category='calendar' AND EXISTS(SELECT 1 FROM arr_calendar_notification_details cd WHERE cd.event_id=e.id)
        AND coalesce((SELECT p.mode FROM arr_calendar_notification_preferences p WHERE p.user_id=? AND p.instance_id=e.instance_id AND p.code=e.code AND p.channel='internal'),?)<>'none')
      ${download ? "OR (e.category='download' AND EXISTS(SELECT 1 FROM arr_download_notification_preferences dp WHERE dp.user_id=? AND dp.instance_id=e.instance_id AND dp.channel='internal' AND dp.mode<>'none' AND e.observed_at_ms>dp.updated_at_ms))" : ""})
    AND (?='' OR e.category=?) AND (?='' OR e.severity=?) AND (?='' OR e.code=?)
    ${unreadOnly ? "AND r.read_at_ms IS NULL" : ""}`,
    params: [
      actor,
      source,
      activation,
      from,
      now,
      prefs.health,
      prefs.version,
      actor,
      prefs.calendar ?? "none",
      ...(download ? [actor] : []),
      category ?? "",
      category ?? "",
      severity ?? "",
      severity ?? "",
      code ?? "",
      code ?? "",
    ],
  };
}
const joined =
  "FROM arr_notification_events e LEFT JOIN arr_notification_reads r ON r.event_id=e.id AND r.user_id=? LEFT JOIN arr_calendar_notification_details cd ON cd.event_id=e.id";
function rows(
  db: DatabaseSync,
  filter: Filter,
  limit: number,
  offset = 0,
): NotificationEvent[] {
  const { where, params } = filter;
  return db
    .prepare(
      `SELECT e.id,e.instance_id,e.category,e.code,e.transition,e.severity,e.observed_at_ms,e.candidate_version,r.read_at_ms,cd.media_kind,cd.native_id,cd.series_id,cd.season_number,cd.episode_number,cd.label,cd.date_kind,cd.previous_date,cd.current_date ${joined} WHERE ${where} ORDER BY e.observed_at_ms DESC,e.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset)
    .map((r) => ({
      id: String(r.id),
      source: r.instance_id === null ? null : String(r.instance_id),
      category: r.category as NotificationCategory,
      code: r.code as NotificationCode,
      transition: r.transition as NotificationEvent["transition"],
      severity: r.severity as NotificationSeverity,
      observedAtMs: Number(r.observed_at_ms),
      candidateVersion:
        r.candidate_version === null ? null : String(r.candidate_version),
      readAtMs: r.read_at_ms === null ? null : Number(r.read_at_ms),
      ...(r.category === "calendar" && r.media_kind !== null
        ? {
            calendarDetail: {
              mediaKind:
                r.media_kind as CalendarNotificationDetail["mediaKind"],
              nativeId: Number(r.native_id),
              seriesId: r.series_id === null ? null : Number(r.series_id),
              seasonNumber:
                r.season_number === null ? null : Number(r.season_number),
              episodeNumber:
                r.episode_number === null ? null : Number(r.episode_number),
              label: String(r.label),
              dateKind: r.date_kind as CalendarNotificationDetail["dateKind"],
              previousDate:
                r.previous_date === null ? null : String(r.previous_date),
              currentDate:
                r.current_date === null ? null : String(r.current_date),
            },
          }
        : {}),
    }));
}
function counts(db: DatabaseSync, filter: Filter) {
  const { where, params } = filter;
  const c = db
    .prepare(
      `SELECT count(*) AS count,coalesce(sum(CASE WHEN r.read_at_ms IS NULL THEN 1 ELSE 0 END),0) AS unread ${joined} WHERE ${where}`,
    )
    .get(...params);
  return { count: Number(c?.count ?? 0), unread: Number(c?.unread ?? 0) };
}
function collectionSummary(
  db: DatabaseSync,
  source: string,
  activation: string,
  now: number,
): CalendarCollectionSummary {
  const out: {
    near: CalendarCollectionWindow | null;
    far: CalendarCollectionWindow | null;
  } = { near: null, far: null };
  for (const row of db
    .prepare(
      "SELECT window_kind,slot,status,observed_at_ms,row_count FROM arr_calendar_scan_state WHERE instance_id=? AND activation_id=?",
    )
    .all(source, activation)) {
    if (
      (row.window_kind !== "near" && row.window_kind !== "far") ||
      !time(row.observed_at_ms) ||
      row.observed_at_ms > now ||
      typeof row.slot !== "number" ||
      !["claimed", "observed", "partial", "unavailable"].includes(
        String(row.status),
      )
    )
      continue;
    const window = calendarWindowsAt(row.slot * calendarPollMs).find(
      (w) => w.kind === row.window_kind,
    );
    if (!window) continue;
    out[row.window_kind] = {
      status: row.status as CalendarCollectionWindow["status"],
      observedAtMs: row.observed_at_ms,
      from: window.from,
      to: window.to,
      rowCount: row.row_count === null ? null : Number(row.row_count),
      stale: now - row.observed_at_ms > 2 * calendarPollMs,
    };
  }
  return out;
}
export function readSourceNotifications(
  db: DatabaseSync,
  actor: string,
  q: NotificationQuery,
  now = Date.now(),
): NotificationInbox | null {
  if (
    typeof actor !== "string" ||
    !q ||
    !time(now) ||
    now > Date.now() ||
    !sourcePattern.test(q.source) ||
    ![1, 7, 30, 365].includes(q.days) ||
    !Number.isSafeInteger(q.page) ||
    q.page < 1 ||
    q.page > 10 ||
    typeof q.unreadOnly !== "boolean" ||
    (q.category !== undefined &&
      q.category !== "health" &&
      q.category !== "version" &&
      q.category !== "calendar" &&
      q.category !== "download") ||
    (q.severity !== undefined && !severities.includes(q.severity)) ||
    (q.code !== undefined && !calendarNotificationCodes.includes(q.code))
  )
    return null;
  const v = visible(db, actor, q.source);
  if (!v) return null;
  const prefs = preferences(db, actor, q.source, v.role);
  const filter = sourceFilter(
    actor,
    q.source,
    v.activation,
    now - q.days * day,
    now,
    prefs,
    q.category,
    q.severity,
    q.unreadOnly,
    q.code,
  );
  const unread = counts(
    db,
    sourceFilter(
      actor,
      q.source,
      v.activation,
      now - q.days * day,
      now,
      prefs,
      q.category,
      q.severity,
    ),
  ).unread;
  const items = rows(db, filter, 31, (q.page - 1) * 30);
  return {
    source: q.source,
    observedAtMs: now,
    items: items.slice(0, 30),
    unread,
    page: q.page,
    nextPage: items.length > 30 && q.page < 10 ? q.page + 1 : null,
    preferences: prefs,
    calendarCollection: collectionSummary(db, q.source, v.activation, now),
  };
}
/** Category-scoped internal inbox. Counts and pagination are computed inside
 * the same source/session snapshot, before any projection. No delivery
 * configuration, account events, read markers or unrelated categories leak. */
export function readScopedSourceNotificationsUnderLease(
  file: string,
  actor: string,
  source: string,
  category: "health" | "download" | "calendar",
  days: 1 | 7 | 30 | 365,
  page: number,
  digest: Uint8Array,
  custom?: CustomSourceReadAuthorization,
): ScopedSourceNotificationInbox | null {
  if (
    !sourcePattern.test(source) ||
    !["health", "download", "calendar"].includes(category) ||
    ![1, 7, 30, 365].includes(days) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 10 ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(file, (db) => {
    const identity = readWebBusinessRoleProof(db, actor, digest, Date.now());
    if (!identity) return null;
    let v: { activation: string; role: string } | null = null;
    if (identity.kind === "builtin" && custom === undefined)
      v = visible(db, actor, source);
    else if (
      identity.kind === "custom" &&
      custom &&
      !("channel" in custom) &&
      custom.sessionDigest instanceof Uint8Array &&
      custom.sessionDigest.length === 32 &&
      custom.sessionDigest.every((n, i) => n === digest[i])
    ) {
      const required =
        category === "health"
          ? (["library:read", "health:read"] as const)
          : category === "download"
            ? (["library:read", "downloads:read", "history:read"] as const)
            : (["library:read", "calendar:read"] as const);
      const proof = readCustomSourceProofUnderSnapshot(
        db,
        actor,
        source,
        custom,
        required,
      );
      if (
        typeof proof?.authority.activationId === "string" &&
        uuid.test(proof.authority.activationId)
      )
        v = {
          activation: proof.authority.activationId,
          role: identity.roleKey,
        };
    }
    if (!v) return null;
    const now = Date.now(),
      prefs = preferences(db, actor, source, v.role);
    const filter = sourceFilter(
      actor,
      source,
      v.activation,
      now - days * day,
      now,
      prefs,
      category,
    );
    // Keep every category restricted to its own safe code family before counts/page.
    if (category === "health") {
      filter.where +=
        " AND e.code IN (" + healthCodes.map(() => "?").join(",") + ")";
      filter.params.push(...healthCodes);
    }
    const items = rows(db, filter, 31, (page - 1) * 30);
    return {
      source,
      category,
      days,
      observedAtMs: now,
      page,
      unread: counts(db, filter).unread,
      items: items.slice(0, 30),
      nextPage: items.length > 30 && page < 10 ? page + 1 : null,
      truncated: items.length > 30 && page === 10,
    };
  });
}
function dateFormatter(zone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      calendar: "iso8601",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    return null;
  }
}
function localDate(f: Intl.DateTimeFormat, at: number) {
  const p = Object.fromEntries(
    f.formatToParts(at).map(({ type, value }) => [type, value]),
  );
  return p["year"] + "-" + p["month"] + "-" + p["day"];
}
function localMidnight(f: Intl.DateTimeFormat, label: string) {
  const approx = Date.parse(label + "T00:00:00Z");
  let lo = approx - 2 * day,
    hi = approx + 2 * day;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (localDate(f, mid) < label) lo = mid;
    else hi = mid;
  }
  return hi;
}
export function readSourceDigest(
  db: DatabaseSync,
  actor: string,
  source: string,
  period: "daily" | "weekly",
): NotificationDigest | null {
  if (
    typeof actor !== "string" ||
    !sourcePattern.test(source) ||
    (period !== "daily" && period !== "weekly")
  )
    return null;
  const v = visible(db, actor, source);
  if (!v) return null;
  const zone = db
    .prepare("SELECT timeZone FROM installation_settings WHERE id=1")
    .get()?.timeZone;
  const timeZone =
    typeof zone === "string" && dateFormatter(zone) ? zone : "UTC";
  const format = dateFormatter(timeZone)!;
  const now = Date.now(),
    throughLocalDate = localDate(format, now),
    serial = Date.parse(throughLocalDate + "T00:00:00Z") / day;
  const start = period === "weekly" ? serial - ((serial + 3) % 7) : serial;
  const fromLocalDate = new Date(start * day).toISOString().slice(0, 10),
    from = localMidnight(format, fromLocalDate);
  const filter = sourceFilter(
    actor,
    source,
    v.activation,
    from,
    now,
    preferences(db, actor, source, v.role),
  );
  const { count, unread } = counts(db, filter),
    items = rows(db, filter, 100);
  return {
    source,
    observedAtMs: now,
    period,
    timeZone,
    fromLocalDate,
    throughLocalDate,
    count,
    unread,
    items,
    truncated: count > items.length,
  };
}
function signedInNotificationActor(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
  ownAccountOnly = false,
) {
  const row = db
    .prepare(
      `SELECT s.id AS session_id,s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry
    FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key
    WHERE s.token_digest=? AND s.user_id=? AND s.revoked_at_ms IS NULL AND u.is_active=1
      AND ((r.is_builtin=1 AND r.key IN ('administrator','user','observer')) OR (?=1 AND r.is_builtin=0)) LIMIT 1`,
    )
    .get(digest, actor, ownAccountOnly ? 1 : 0);
  return (
    !!row &&
    typeof row.session_id === "string" &&
    readLiveSessionAssurance(db, row.session_id, actor, now) !== null &&
    time(row.created) &&
    time(row.last) &&
    time(row.expiry) &&
    row.last >= row.created &&
    row.last <= now &&
    row.expiry > now &&
    row.expiry - row.created <= 30 * day &&
    now - row.last < day
  );
}
/** Account events require an exact current policy-admitted session, irrespective of any
 * source grants. The actor is never returned, nor is there an admin bypass. */
export function readAccountSecurityNotificationsUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
): AccountSecurityHistory | null {
  const now = Date.now();
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    !time(now)
  )
    return null;
  return read(file, (db) => {
    if (!signedInNotificationActor(db, actor, digest, now, true)) return null;
    const count = Number(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND observed_at_ms BETWEEN ? AND ?",
        )
        .get(actor, now - 30 * day, now)?.n ?? 0,
    );
    const items = db
      .prepare(
        "SELECT id,code,observed_at_ms FROM arr_account_security_notifications WHERE user_id=? AND observed_at_ms BETWEEN ? AND ? ORDER BY observed_at_ms DESC,id DESC LIMIT 30",
      )
      .all(actor, now - 30 * day, now)
      .map((row) => {
        if (
          typeof row.id !== "string" ||
          !uuid.test(row.id) ||
          !accountSecurityCodes.includes(row.code as AccountSecurityCode) ||
          !time(row.observed_at_ms)
        )
          throw Error("ACCOUNT_SECURITY_EVIDENCE");
        return {
          id: row.id,
          code: row.code as AccountSecurityCode,
          observedAtMs: row.observed_at_ms,
        };
      });
    return { count, items, truncated: count > items.length };
  });
}
export function markSourceNotificationUnderLease(
  file: string,
  actor: string,
  source: string,
  eventId: string,
  digest: Uint8Array,
) {
  if (
    typeof actor !== "string" ||
    !sourcePattern.test(source) ||
    !uuid.test(eventId) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  const now = Date.now();
  return write(file, (db) => {
    if (!signedInNotificationActor(db, actor, digest, now)) return false;
    const v = visible(db, actor, source);
    if (!v) return false;
    const prefs = preferences(db, actor, source, v.role);
    const row = db
      .prepare(
        "SELECT category,code,observed_at_ms FROM arr_notification_events WHERE id=? AND instance_id=? AND activation_id=?",
      )
      .get(eventId, source, v.activation);
    if (
      !row ||
      !time(row.observed_at_ms) ||
      row.observed_at_ms > now ||
      (row.category !== "health" &&
        row.category !== "version" &&
        row.category !== "calendar" &&
        row.category !== "download") ||
      (row.category === "calendar"
        ? !db
            .prepare(
              "SELECT 1 FROM arr_calendar_notification_details WHERE event_id=?",
            )
            .get(eventId) ||
          (prefs.calendarEvents.find(
            (p) => p.code === row.code && p.channel === "internal",
          )?.mode ?? prefs.calendar) === "none"
        : row.category === "download"
          ? !prefs.downloadEvents ||
            !db
              .prepare(
                "SELECT 1 FROM arr_download_notification_preferences WHERE user_id=? AND instance_id=? AND channel='internal' AND mode<>'none' AND updated_at_ms<?",
              )
              .get(actor, source, row.observed_at_ms)
          : prefs[row.category] === "none")
    )
      return false;
    if (
      db
        .prepare(
          "SELECT 1 FROM arr_notification_reads WHERE user_id=? AND event_id=?",
        )
        .get(actor, eventId)
    )
      return true;
    if (
      Number(
        db.prepare("SELECT count(*) AS n FROM arr_notification_reads").get()?.n,
      ) >= maxReads
    )
      return false;
    return (
      db
        .prepare("INSERT INTO arr_notification_reads VALUES(?,?,?)")
        .run(actor, eventId, now).changes === 1
    );
  });
}
export function setSourceNotificationPreferenceUnderLease(
  file: string,
  actor: string,
  source: string,
  category: "health" | "version" | "calendar",
  mode: NotificationMode,
  digest: Uint8Array,
) {
  if (
    typeof actor !== "string" ||
    !sourcePattern.test(source) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    (category !== "health" &&
      category !== "version" &&
      category !== "calendar") ||
    !modes.includes(mode)
  )
    return false;
  return write(file, (db) => {
    if (
      !signedInNotificationActor(db, actor, digest, Date.now()) ||
      !visible(db, actor, source)
    )
      return false;
    db.prepare(
      "INSERT INTO arr_notification_preferences VALUES(?,?,?,?) ON CONFLICT(user_id,instance_id,category) DO UPDATE SET mode=excluded.mode",
    ).run(actor, source, category, mode);
    return true;
  });
}
/** Independent opt-in per channel; changing a mode never backfills prior events. */
export function setDownloadNotificationPreferenceUnderLease(
  file: string,
  actor: string,
  source: string,
  channel: CalendarNotificationChannel,
  mode: NotificationMode,
  digest: Uint8Array,
) {
  if (
    typeof actor !== "string" ||
    !sourcePattern.test(source) ||
    !["internal", "smtp", "webhook"].includes(channel) ||
    !modes.includes(mode) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  return write(file, (db) => {
    const now = Date.now();
    if (
      !signedInNotificationActor(db, actor, digest, now) ||
      !visible(db, actor, source)
    )
      return false;
    db.prepare(
      `INSERT INTO arr_download_notification_preferences(user_id,instance_id,channel,mode,updated_at_ms) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id,instance_id,channel) DO UPDATE SET mode=excluded.mode,updated_at_ms=excluded.updated_at_ms WHERE mode<>excluded.mode`,
    ).run(actor, source, channel, mode, now);
    return true;
  });
}
/** Exact current actor and source grant. External calendar delivery is opt-in
 * for each code and channel, with no backfill before preference approval. */
export function setCalendarNotificationPreferenceUnderLease(
  file: string,
  actor: string,
  source: string,
  code: CalendarNotificationCode,
  channel: CalendarNotificationChannel,
  mode: NotificationMode | "inherit",
  digest: Uint8Array,
) {
  if (
    typeof actor !== "string" ||
    !sourcePattern.test(source) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    !calendarNotificationCodes.includes(code) ||
    !["internal", "smtp", "webhook"].includes(channel) ||
    !(
      modes.includes(mode as NotificationMode) ||
      (channel === "internal" && mode === "inherit")
    )
  )
    return false;
  const now = Date.now();
  return write(file, (db) => {
    if (
      !signedInNotificationActor(db, actor, digest, now) ||
      !visible(db, actor, source)
    )
      return false;
    if (mode === "inherit")
      db.prepare(
        "DELETE FROM arr_calendar_notification_preferences WHERE user_id=? AND instance_id=? AND code=? AND channel='internal'",
      ).run(actor, source, code);
    else
      db.prepare(
        `INSERT INTO arr_calendar_notification_preferences VALUES(?,?,?,?,?,?)
      ON CONFLICT(user_id,instance_id,code,channel) DO UPDATE SET mode=excluded.mode,updated_at_ms=excluded.updated_at_ms
      WHERE arr_calendar_notification_preferences.mode<>excluded.mode`,
      ).run(actor, source, code, channel, mode, now);
    return true;
  });
}
/** Aggregate one observed throttle threshold per factor/15-minute UTC window.
 * Never accept or persist a peer identity; this separate internal-only table
 * cannot be enqueued on an existing SMTP or webhook route. */
export function recordSecurityNotificationUnderLease(
  file: string,
  code: SecurityNotificationCode,
) {
  if (!securityNotificationCodes.includes(code)) return false;
  const now = Date.now();
  if (!time(now)) return false;
  return write(file, (db) => {
    db.prepare(
      "DELETE FROM arr_security_notifications WHERE observed_at_ms<?",
    ).run(now - 366 * day);
    if (
      Number(
        db.prepare("SELECT count(*) AS n FROM arr_security_notifications").get()
          ?.n,
      ) >= 20000
    )
      return false;
    return (
      db
        .prepare(
          "INSERT OR IGNORE INTO arr_security_notifications VALUES(?,?,?,?)",
        )
        .run(randomUUID(), code, Math.floor(now / 900000), now).changes === 1
    );
  });
}
export function readGlobalNotificationSummary(
  db: DatabaseSync,
  actor: string,
  now: number,
) {
  const filter = {
    where:
      "e.instance_id IS NULL AND e.category='system' AND e.observed_at_ms BETWEEN ? AND ?",
    params: [actor, now - 30 * day, now],
  };
  const { count, unread } = counts(db, filter);
  const securityCount = Number(
    db
      .prepare(
        "SELECT count(*) AS n FROM arr_security_notifications WHERE observed_at_ms BETWEEN ? AND ?",
      )
      .get(now - 30 * day, now)?.n ?? 0,
  );
  const security: NotificationEvent[] = db
    .prepare(
      "SELECT id,code,observed_at_ms FROM arr_security_notifications WHERE observed_at_ms BETWEEN ? AND ? ORDER BY observed_at_ms DESC,id DESC LIMIT 30",
    )
    .all(now - 30 * day, now)
    .map((row) => ({
      id: String(row.id),
      source: null,
      category: "system",
      code: row.code as SecurityNotificationCode,
      transition: "opened",
      severity: "warning",
      observedAtMs: Number(row.observed_at_ms),
      candidateVersion: null,
      readAtMs: null,
    }));
  const items = [...rows(db, filter, 30), ...security]
    .sort((a, b) => b.observedAtMs - a.observedAtMs || b.id.localeCompare(a.id))
    .slice(0, 30);
  const total = count + securityCount;
  return {
    count: total,
    unread: unread + securityCount,
    items,
    truncated: total > items.length,
  };
}
