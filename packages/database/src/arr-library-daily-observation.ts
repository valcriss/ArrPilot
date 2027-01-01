import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
} from "./arr-active-connection.js";
import {
  activeMaintenance,
  currentHealthCollectorBinding,
  readVisibleActivation,
} from "./arr-health-observation.js";
import type {
  HealthCollectorBinding,
  HealthRecordResult,
} from "./arr-health-types.js";
import {
  libraryDayMs as day,
  libraryDayStart,
  libraryMonthsBefore,
  pruneLibraryDailyObservations,
} from "./arr-library-daily-retention.js";

const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const activationPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const count = (n: unknown, max = 10_000): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;
const timestamp = (n: unknown): n is number =>
  count(n, 8640000000000000) && n > day;
import {
  libraryGrowthMonthsAllowed as monthsAllowed,
  type LibraryGrowthMonths,
  type LibraryDailySample,
  type LibraryDailyGrowth,
} from "./arr-library-daily-types.js";
function validBinding(b: HealthCollectorBinding): boolean {
  return (
    !!b &&
    sourcePattern.test(b.sourceId) &&
    activationPattern.test(b.activationId) &&
    typeof b.actorId === "string" &&
    (b.kind === "radarr" || b.kind === "sonarr")
  );
}
const keys = [
  "capturedAtMs",
  "kind",
  "titles",
  "monitored",
  "reported",
  "noFile",
  "unknownFile",
  "metricKnown",
  "metricUnknown",
  "declaredTotal",
] as const;
export function validLibraryDailySample(
  value: unknown,
): value is LibraryDailySample {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    return false;
  const v = value as Record<string, unknown>;
  if (
    !timestamp(v.capturedAtMs) ||
    !count(v.titles) ||
    !count(v.monitored, v.titles) ||
    !count(v.reported, v.titles) ||
    !count(v.noFile, v.titles) ||
    !count(v.unknownFile, v.titles) ||
    !count(v.metricKnown, v.titles) ||
    !count(v.metricUnknown, v.titles) ||
    v.reported + v.noFile + v.unknownFile !== v.titles ||
    (v.declaredTotal !== null &&
      (typeof v.declaredTotal !== "string" ||
        !/^(0|[1-9][0-9]{0,20})$/u.test(v.declaredTotal)))
  )
    return false;
  if (v.metricKnown === 0) {
    if (v.declaredTotal !== (v.metricUnknown > 0 ? null : "0")) return false;
  } else if (v.declaredTotal === null) return false;
  if (v.kind === "radarr")
    return (
      v.unknownFile === 0 &&
      v.metricKnown + v.metricUnknown === v.reported &&
      (v.metricKnown === 0 || v.declaredTotal !== "0")
    );
  if (v.kind === "sonarr")
    return (
      v.metricKnown === v.reported + v.noFile &&
      v.metricUnknown === v.unknownFile &&
      (v.reported === 0 || v.declaredTotal !== "0")
    );
  return false;
}
function existing(db: DatabaseSync, b: HealthCollectorBinding, floor: number) {
  return !!db
    .prepare(
      "SELECT 1 FROM arr_library_daily_observations WHERE instance_id=? AND activation_id=? AND day_start_ms=?",
    )
    .get(b.sourceId, b.activationId, floor);
}
/** Check before any native catalogue read; undefined or denied is not due. */
export function libraryDailyObservationDueUnderLease(
  file: string,
  b: HealthCollectorBinding,
): boolean {
  const now = Date.now();
  if (!validBinding(b) || !timestamp(now)) return false;
  return (
    read(
      file,
      (db) =>
        currentHealthCollectorBinding(db, b) &&
        !activeMaintenance(db, b.sourceId, now) &&
        !db
          .prepare(
            "SELECT 1 FROM arr_library_daily_observations WHERE instance_id=? AND activation_id=? AND day_start_ms>=? LIMIT 1",
          )
          .get(b.sourceId, b.activationId, libraryDayStart(now)),
    ) ?? false
  );
}
/** Only record a completed fresh full source observation in its current UTC day. */
export function recordLibraryDailyObservationUnderLease(
  file: string,
  b: HealthCollectorBinding,
  sample: unknown,
): HealthRecordResult {
  const now = Date.now();
  if (
    !validBinding(b) ||
    !timestamp(now) ||
    !validLibraryDailySample(sample) ||
    b.kind !== sample.kind ||
    sample.capturedAtMs > now ||
    now - sample.capturedAtMs > 10_000 ||
    libraryDayStart(sample.capturedAtMs) !== libraryDayStart(now)
  )
    return "denied";
  return (
    write(file, (db) => {
      if (
        !currentHealthCollectorBinding(db, b) ||
        activeMaintenance(db, b.sourceId, now) ||
        activeMaintenance(db, b.sourceId, sample.capturedAtMs)
      )
        return "denied";
      pruneLibraryDailyObservations(db, now);
      const floor = libraryDayStart(now);
      if (existing(db, b, floor)) return "duplicate";
      // Never fabricate a replacement after a clock rollback.
      if (
        db
          .prepare(
            "SELECT 1 FROM arr_library_daily_observations WHERE instance_id=? AND activation_id=? AND day_start_ms>? LIMIT 1",
          )
          .get(b.sourceId, b.activationId, floor)
      )
        return "denied";
      const total = Number(
        db
          .prepare("SELECT count(*) AS n FROM arr_library_daily_observations")
          .get()?.n,
      );
      if (!count(total, 200000) || total >= 200000) return "denied";
      const change = db
        .prepare(
          "INSERT OR IGNORE INTO arr_library_daily_observations(instance_id,activation_id,day_start_ms,captured_at_ms,kind,titles,monitored,reported,no_file,unknown_file,metric_known,metric_unknown,declared_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          b.sourceId,
          b.activationId,
          floor,
          sample.capturedAtMs,
          sample.kind,
          sample.titles,
          sample.monitored,
          sample.reported,
          sample.noFile,
          sample.unknownFile,
          sample.metricKnown,
          sample.metricUnknown,
          sample.declaredTotal,
        );
      return change.changes === 1 ? "recorded" : "duplicate";
    }) ?? "denied"
  );
}
/** Only actual stored days, never synthetic zeros or previous activation data. */
export function readLibraryDailyGrowthUnderLease(
  file: string,
  actor: string,
  source: string,
  months: LibraryGrowthMonths,
  page: number,
): LibraryDailyGrowth | null {
  const now = Date.now();
  if (
    typeof actor !== "string" ||
    !actor ||
    !sourcePattern.test(source) ||
    !monthsAllowed.includes(months) ||
    !count(page, 37) ||
    page < 1 ||
    !timestamp(now)
  )
    return null;
  return read(file, (db) => {
    const activation = readVisibleActivation(db, actor, source, [
      "statistics:read",
    ]);
    if (!activation) return null;
    const through = libraryDayStart(now),
      from = libraryMonthsBefore(now, months);
    if (!timestamp(from)) return null;
    const expectedDays = (through - from) / day + 1;
    const raw = db
      .prepare(
        "SELECT day_start_ms AS dayStartMs,captured_at_ms AS capturedAtMs,kind,titles,monitored,reported,no_file AS noFile,unknown_file AS unknownFile,metric_known AS metricKnown,metric_unknown AS metricUnknown,declared_total AS declaredTotal FROM arr_library_daily_observations WHERE instance_id=? AND activation_id=? AND day_start_ms BETWEEN ? AND ? AND captured_at_ms<=? ORDER BY day_start_ms DESC LIMIT 734",
      )
      .all(source, activation, from, through, now);
    if (raw.length > expectedDays) return null;
    const rows: LibraryDailyGrowth["rows"] = [];
    for (const row of raw) {
      const { dayStartMs, ...sample } = row;
      if (
        !validLibraryDailySample(sample) ||
        !timestamp(dayStartMs) ||
        dayStartMs !== libraryDayStart(sample.capturedAtMs)
      )
        return null;
      rows.push({
        ...sample,
        dayStartMs,
        metric:
          sample.kind === "radarr"
            ? "declared-file-bytes"
            : "declared-episode-files",
      });
    }
    const offset = (page - 1) * 20;
    return {
      source,
      scope: "current-activation-source-copies",
      observedAtMs: now,
      months,
      fromDayMs: from,
      throughDayMs: through,
      expectedDays,
      recordedDays: rows.length,
      missingDays: expectedDays - rows.length,
      page,
      total: rows.length,
      nextPage: offset + 20 < rows.length ? page + 1 : null,
      rows: rows.slice(offset, offset + 20),
    };
  });
}
