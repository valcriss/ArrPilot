import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
} from "./arr-active-connection.js";
import { currentHealthCollectorBinding } from "./arr-health-observation.js";
import type { HealthCollectorBinding } from "./arr-health-types.js";
import { pruneLocalNotifications } from "./local-notifications.js";
import { retireCalendarScanBindings } from "./local-notification-retention.js";
import {
  calendarWindowsAt,
  calendarPollMs,
  type CalendarDateKind,
  type CalendarNativeObservation,
  type CalendarNotificationCode,
  type CalendarObservationStatus,
  type CalendarObservationWindow,
} from "./local-calendar-notification-types.js";
const day = 86400000,
  maxObservations = 100000,
  maxEvents = 100000;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const nativeId = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 2147483647;
const ordinal = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 2147483647;
const validDay = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/u.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(Date.parse(v)).toISOString().slice(0, 10) === v;
const validInstant = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length === 24 &&
  Number.isFinite(Date.parse(v)) &&
  new Date(Date.parse(v)).toISOString() === v;
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
function validBinding(b: HealthCollectorBinding) {
  return (
    !!b &&
    sourcePattern.test(b.sourceId) &&
    uuid.test(b.activationId) &&
    typeof b.actorId === "string" &&
    (b.kind === "sonarr" || b.kind === "radarr") &&
    typeof b.version === "string"
  );
}
function validWindow(
  w: CalendarObservationWindow,
  now: number,
  nearPrevious = false,
) {
  if (!w || !Number.isSafeInteger(w.slot)) return false;
  const accepted = [
    ...calendarWindowsAt(now),
    ...(nearPrevious ? calendarWindowsAt(now - calendarPollMs) : []),
  ];
  return accepted.some(
    (p) =>
      p.kind === w.kind &&
      p.slot === w.slot &&
      p.from === w.from &&
      p.to === w.to,
  );
}
function identity(r: CalendarNativeObservation) {
  return hash(
    JSON.stringify([
      r.mediaKind,
      r.nativeId,
      r.externalId,
      r.seriesId,
      r.seasonNumber,
      r.episodeNumber,
    ]),
  );
}
function validRow(
  r: CalendarNativeObservation,
  b: HealthCollectorBinding,
  w: CalendarObservationWindow,
) {
  if (
    !r ||
    !nativeId(r.nativeId) ||
    !(r.externalId === null || nativeId(r.externalId)) ||
    typeof r.label !== "string" ||
    r.label.trim() !== r.label ||
    r.label.length < 1 ||
    r.label.length > 160 ||
    /\p{C}/u.test(r.label) ||
    !(r.fileState === null || typeof r.fileState === "boolean") ||
    !(
      r.finaleType === null ||
      ["none", "midseason", "season", "series"].includes(r.finaleType)
    )
  )
    return false;
  if (r.mediaKind === "episode") {
    return (
      b.kind === "sonarr" &&
      nativeId(r.seriesId) &&
      ordinal(r.seasonNumber) &&
      ordinal(r.episodeNumber) &&
      validInstant(r.airAt) &&
      r.airAt.slice(0, 10) >= w.from &&
      r.airAt.slice(0, 10) <= w.to &&
      r.cinemaDate === null &&
      r.digitalDate === null &&
      r.physicalDate === null
    );
  }
  return (
    r.mediaKind === "movie" &&
    b.kind === "radarr" &&
    nativeId(r.externalId) &&
    r.seriesId === null &&
    r.seasonNumber === null &&
    r.episodeNumber === null &&
    r.airAt === null &&
    r.finaleType === null &&
    [r.cinemaDate, r.digitalDate, r.physicalDate].every(
      (d) => d === null || validDay(d),
    ) &&
    [r.cinemaDate, r.digitalDate, r.physicalDate].some(
      (d) => d !== null && d >= w.from && d <= w.to,
    )
  );
}
export function claimCalendarObservationWindowUnderLease(
  file: string,
  b: HealthCollectorBinding,
  w: CalendarObservationWindow,
) {
  const now = Date.now();
  if (!validBinding(b) || !validWindow(w, now)) return false;
  return write(file, (db) => {
    if (!currentHealthCollectorBinding(db, b)) return false;
    retireCalendarScanBindings(db, b.sourceId, b.activationId);
    return (
      db
        .prepare(
          `INSERT INTO arr_calendar_scan_state VALUES(?,?,?,?,'claimed',?,NULL)
      ON CONFLICT(instance_id,activation_id,window_kind) DO UPDATE SET slot=excluded.slot,status='claimed',observed_at_ms=excluded.observed_at_ms,row_count=NULL
      WHERE excluded.slot>arr_calendar_scan_state.slot`,
        )
        .run(b.sourceId, b.activationId, w.kind, w.slot, now).changes === 1
    );
  });
}
type Transition = {
  code: CalendarNotificationCode;
  dateKind: CalendarDateKind | null;
  previousDate: string | null;
  currentDate: string | null;
};
function changes(old: Record<string, unknown>, r: CalendarNativeObservation) {
  const result: Transition[] = [];
  for (const [dateKind, before, after] of [
    ["air", old.air_at, r.airAt],
    ["cinema", old.cinema_date, r.cinemaDate],
    ["digital", old.digital_date, r.digitalDate],
    ["physical", old.physical_date, r.physicalDate],
  ] as const) {
    if (typeof before === "string" && after !== null && before !== after)
      result.push({
        code: "calendar-date-changed",
        dateKind,
        previousDate: before,
        currentDate: after,
      });
    else if (dateKind === "digital" && before === null && after !== null)
      result.push({
        code: "digital-date-declared",
        dateKind,
        previousDate: null,
        currentDate: after,
      });
  }
  if (old.file_state === 0 && r.fileState === true)
    result.push({
      code:
        r.mediaKind === "episode"
          ? "episode-file-available"
          : "movie-file-available",
      dateKind: null,
      previousDate: null,
      currentDate: null,
    });
  if (
    r.mediaKind === "episode" &&
    r.seasonNumber !== 0 &&
    (r.finaleType === "series" || r.finaleType === "season") &&
    old.finale_type !== r.finaleType
  )
    result.push({
      code: "finale-declared",
      dateKind: "air",
      previousDate: null,
      currentDate: r.airAt,
    });
  return result;
}
function event(
  db: DatabaseSync,
  b: HealthCollectorBinding,
  r: CalendarNativeObservation,
  subject: string,
  at: number,
  t: Transition,
) {
  const key =
    "cal:" +
    hash(
      JSON.stringify([
        b.sourceId,
        b.activationId,
        subject,
        at,
        t.code,
        t.dateKind,
        t.previousDate,
        t.currentDate,
      ]),
    );
  if (
    db
      .prepare("SELECT 1 FROM arr_notification_events WHERE dedup_key=?")
      .get(key)
  )
    return true;
  if (
    Number(
      db.prepare("SELECT count(*) AS n FROM arr_notification_events").get()?.n,
    ) >= maxEvents
  )
    return false;
  const id = randomUUID();
  db.prepare(
    "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,'available','info',?,NULL)",
  ).run(id, key, b.sourceId, b.activationId, "calendar", t.code, at);
  db.prepare(
    "INSERT INTO arr_calendar_notification_details VALUES(?,?,?,?,?,?,?,?,?,?)",
  ).run(
    id,
    r.mediaKind,
    r.nativeId,
    r.seriesId,
    r.seasonNumber,
    r.episodeNumber,
    r.label,
    t.dateKind,
    t.previousDate,
    t.currentDate,
  );
  return true;
}
/** Commit only native evidence for a claimed window and the same currently
 * authorized activation. A failed/incomplete response cannot imply absence,
 * deletion or broadcast. First observation establishes a quiet baseline. */
export function recordCalendarObservationUnderLease(
  file: string,
  b: HealthCollectorBinding,
  w: CalendarObservationWindow,
  at: number,
  rows: readonly CalendarNativeObservation[] | null,
): CalendarObservationStatus | "denied" {
  const now = Date.now();
  if (
    !validBinding(b) ||
    !validWindow(w, now, true) ||
    !Number.isSafeInteger(at) ||
    at > now ||
    at < now - 15000 ||
    at < 1 ||
    (rows !== null &&
      (!Array.isArray(rows) ||
        rows.length > 512 ||
        !rows.every((r) => validRow(r, b, w)) ||
        new Set(rows.map((r) => r.nativeId)).size !== rows.length))
  )
    return "denied";
  return write(file, (db) => {
    if (!currentHealthCollectorBinding(db, b)) return "denied";
    const claim = db
      .prepare(
        "SELECT slot,status,observed_at_ms FROM arr_calendar_scan_state WHERE instance_id=? AND activation_id=? AND window_kind=?",
      )
      .get(b.sourceId, b.activationId, w.kind);
    if (
      claim?.slot !== w.slot ||
      claim.status !== "claimed" ||
      typeof claim.observed_at_ms !== "number" ||
      claim.observed_at_ms > at
    )
      return "denied";
    let status: CalendarObservationStatus =
      rows === null ? "unavailable" : "observed";
    let count = 0;
    if (rows !== null) {
      pruneLocalNotifications(db, now);
      db.prepare(
        "DELETE FROM arr_calendar_observations WHERE observed_at_ms<?",
      ).run(now - 366 * day);
      for (const r of rows) {
        const id = identity(r);
        const old = db
          .prepare(
            "SELECT * FROM arr_calendar_observations WHERE instance_id=? AND activation_id=? AND identity_digest=?",
          )
          .get(b.sourceId, b.activationId, id);
        if (
          old &&
          typeof old.observed_at_ms === "number" &&
          old.observed_at_ms >= at
        )
          continue;
        if (
          !old &&
          Number(
            db
              .prepare("SELECT count(*) AS n FROM arr_calendar_observations")
              .get()?.n,
          ) >= maxObservations
        ) {
          status = "partial";
          continue;
        }
        const transitions = old ? changes(old, r) : [];
        // No partially committed transition set when capacity runs out.
        if (
          Number(
            db
              .prepare("SELECT count(*) AS n FROM arr_notification_events")
              .get()?.n,
          ) +
            transitions.length >
          maxEvents
        ) {
          status = "partial";
          continue;
        }
        if (!transitions.every((t) => event(db, b, r, id, at, t))) {
          status = "partial";
          continue;
        }
        db.prepare(
          `INSERT INTO arr_calendar_observations VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(instance_id,activation_id,identity_digest) DO UPDATE SET
          observed_at_ms=excluded.observed_at_ms,air_at=coalesce(excluded.air_at,arr_calendar_observations.air_at),
          cinema_date=coalesce(excluded.cinema_date,arr_calendar_observations.cinema_date),
          digital_date=coalesce(excluded.digital_date,arr_calendar_observations.digital_date),
          physical_date=coalesce(excluded.physical_date,arr_calendar_observations.physical_date),
          file_state=coalesce(excluded.file_state,arr_calendar_observations.file_state),
          finale_type=coalesce(excluded.finale_type,arr_calendar_observations.finale_type)`,
        ).run(
          b.sourceId,
          b.activationId,
          id,
          r.mediaKind,
          at,
          r.airAt,
          r.cinemaDate,
          r.digitalDate,
          r.physicalDate,
          r.fileState === null ? null : Number(r.fileState),
          r.finaleType,
        );
        count++;
      }
    }
    db.prepare(
      "UPDATE arr_calendar_scan_state SET status=?,observed_at_ms=?,row_count=? WHERE instance_id=? AND activation_id=? AND window_kind=? AND slot=? AND status='claimed'",
    ).run(
      status,
      at,
      rows === null ? null : count,
      b.sourceId,
      b.activationId,
      w.kind,
      w.slot,
    );
    return status;
  });
}
export function readCalendarObservationStatusUnderLease(
  file: string,
  b: HealthCollectorBinding,
) {
  if (!validBinding(b)) return null;
  return read(file, (db) =>
    currentHealthCollectorBinding(db, b)
      ? db
          .prepare(
            "SELECT window_kind,slot,status,observed_at_ms,row_count FROM arr_calendar_scan_state WHERE instance_id=? AND activation_id=? ORDER BY window_kind",
          )
          .all(b.sourceId, b.activationId)
      : null,
  );
}
