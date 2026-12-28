import { pruneTransferConditionEpisodes } from "./arr-transfer-condition-episodes.js";
import { pruneScheduledDiagnostics } from "./arr-scheduled-diagnostic-retention.js";
import { pruneDownloadIncidents } from "./arr-download-incidents.js";
import { pruneLocalNotifications } from "./local-notifications.js";
import { pruneServiceVersions } from "./arr-service-versions.js";
import type { DatabaseSync } from "node:sqlite";
import { withArrConnectionWrite as write } from "./arr-active-connection.js";
import {
  addHealthRollups,
  buildHealthRollup,
  emptyHealthRollup,
  healthHourMs as hour,
  healthDayMs as day,
  summarizeHealthRollup,
  validHealthRollup,
  type HealthRollup,
} from "./health-rollup.js";
import {
  aggregateObservedHealth,
  type HealthSample,
  type ObservedHealthState,
} from "./observed-health.js";
const minute = 60000,
  maxBatch = 32;
function decode(value: unknown, span: number): HealthRollup {
  if (typeof value !== "string" || value.length > 16000)
    throw Error("HEALTH_ROLLUP_PAYLOAD");
  const parsed: unknown = JSON.parse(value);
  if (!validHealthRollup(parsed, span)) throw Error("HEALTH_ROLLUP_INVALID");
  return parsed;
}
export function readHealthSamples(
  db: DatabaseSync,
  source: string,
  activation: string,
  from: number,
  to: number,
): HealthSample[] {
  const rows = db
    .prepare(
      `SELECT state,observed_at_ms,latency_ms FROM arr_health_observations
    WHERE instance_id=? AND activation_id=? AND slot>=? AND slot<=? AND observed_at_ms>=? AND observed_at_ms<? ORDER BY slot LIMIT 10100`,
    )
    .all(
      source,
      activation,
      Math.floor((from - minute) / minute),
      Math.floor(to / minute),
      from - minute,
      to,
    );
  return rows.map((r) => ({
    state: r.state as ObservedHealthState,
    observedAtMs: Number(r.observed_at_ms),
    latencyMs: r.latency_ms === null ? null : Number(r.latency_ms),
  }));
}
/** Finalize a bounded number of closed UTC hours from stored observations.
 * Only actual sample-bearing hours (including a possibly clipped predecessor)
 * are materialized. An hour and its daily contribution commit atomically.
 * The one-minute lag protects against a late in-flight observation. */
export function maintainHealthRollupsUnderLease(
  file: string,
  limit = maxBatch,
) {
  const now = Date.now();
  if (
    !Number.isSafeInteger(now) ||
    now < day ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > maxBatch
  )
    return null;
  const closedThrough = Math.floor((now - minute) / hour) * hour;
  return write(file, (db) => {
    pruneServiceVersions(db, now);
    pruneLocalNotifications(db, now);
    pruneDownloadIncidents(db, now);
    pruneTransferConditionEpisodes(db, now);
    pruneScheduledDiagnostics(db, now);
    const candidates = db
      .prepare(
        `WITH slots AS (
      SELECT instance_id,activation_id,(observed_at_ms/3600000)*3600000 AS bucket FROM arr_health_observations WHERE observed_at_ms<?
      UNION
      SELECT instance_id,activation_id,((observed_at_ms+59999)/3600000)*3600000 AS bucket FROM arr_health_observations WHERE observed_at_ms<?
    )
    SELECT s.instance_id,s.activation_id,s.bucket FROM slots s
    LEFT JOIN arr_health_rollups r ON r.instance_id=s.instance_id AND r.activation_id=s.activation_id AND r.period='hour' AND r.bucket_start_ms=s.bucket
    WHERE s.bucket+3600000<=? AND s.bucket>0 AND r.instance_id IS NULL ORDER BY s.bucket,s.instance_id,s.activation_id LIMIT ?`,
      )
      .all(closedThrough, closedThrough, closedThrough, limit);
    const insertHour = db.prepare(
      "INSERT INTO arr_health_rollups(instance_id,activation_id,period,bucket_start_ms,payload_json) VALUES(?,?,'hour',?,?)",
    );
    const getDay = db.prepare(
      "SELECT payload_json FROM arr_health_rollups WHERE instance_id=? AND activation_id=? AND period='day' AND bucket_start_ms=?",
    );
    const setDay =
      db.prepare(`INSERT INTO arr_health_rollups(instance_id,activation_id,period,bucket_start_ms,payload_json) VALUES(?,?,'day',?,?)
      ON CONFLICT(instance_id,activation_id,period,bucket_start_ms) DO UPDATE SET payload_json=excluded.payload_json`);
    for (const c of candidates) {
      const source = String(c.instance_id),
        activation = String(c.activation_id),
        from = Number(c.bucket),
        to = from + hour;
      const bucket = buildHealthRollup(
        readHealthSamples(db, source, activation, from, to),
        from,
        to,
      );
      if (!bucket) throw Error("HEALTH_HOUR_UNVERIFIED");
      const dayStart = Math.floor(from / day) * day,
        last = getDay.get(source, activation, dayStart);
      const daily = addHealthRollups(
        last ? decode(last.payload_json, day) : emptyHealthRollup(),
        bucket,
      );
      if (!validHealthRollup(daily, day)) throw Error("HEALTH_DAY_UNVERIFIED");
      if (
        insertHour.run(source, activation, from, JSON.stringify(bucket))
          .changes !== 1
      )
        throw Error("HEALTH_HOUR_INSERT");
      setDay.run(source, activation, dayStart, JSON.stringify(daily));
    }
    // Never discard raw evidence that has not contributed to both possible
    // hours. This also handles a long monitor outage or a disabled source.
    const rawDeleted = db
      .prepare(
        `DELETE FROM arr_health_observations AS o WHERE o.observed_at_ms<? AND
      EXISTS(SELECT 1 FROM arr_health_rollups r WHERE r.instance_id=o.instance_id AND r.activation_id=o.activation_id AND r.period='hour' AND r.bucket_start_ms=(o.observed_at_ms/3600000)*3600000)
      AND EXISTS(SELECT 1 FROM arr_health_rollups r WHERE r.instance_id=o.instance_id AND r.activation_id=o.activation_id AND r.period='hour' AND r.bucket_start_ms=((o.observed_at_ms+59999)/3600000)*3600000)`,
      )
      .run(now - 7 * day).changes;
    // Keep an old hour while any raw observation can still contribute to it;
    // otherwise a repeated maintenance run could add the same day twice.
    const hoursDeleted = db
      .prepare(
        `DELETE FROM arr_health_rollups AS r WHERE r.period='hour' AND r.bucket_start_ms<? AND
      NOT EXISTS(SELECT 1 FROM arr_health_observations o WHERE o.instance_id=r.instance_id AND o.activation_id=r.activation_id
      AND o.slot>=r.bucket_start_ms/60000-1 AND o.slot<(r.bucket_start_ms+3600000)/60000
      AND o.observed_at_ms+59999>=r.bucket_start_ms AND o.observed_at_ms<r.bucket_start_ms+3600000)`,
      )
      .run(Math.floor((now - 90 * day) / hour) * hour).changes;
    const date = new Date(now),
      lastTargetDay = new Date(
        Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 23, 0),
      ).getUTCDate(),
      dailyCutoff = Date.UTC(
        date.getUTCFullYear(),
        date.getUTCMonth() - 24,
        Math.min(date.getUTCDate(), lastTargetDay),
      );
    const daysDeleted = db
      .prepare(
        "DELETE FROM arr_health_rollups WHERE period='day' AND bucket_start_ms<?",
      )
      .run(dailyCutoff).changes;
    return {
      hoursFinalized: candidates.length,
      rawDeleted,
      hoursDeleted,
      daysDeleted,
    };
  });
}
/** Longer histories use completed calendar days, plus the recent detailed
 * tail. The ranges do not overlap; a missing day contributes zero evidence,
 * not zero latency or 100% uptime. */
export function readLongHealthHistory(
  db: DatabaseSync,
  source: string,
  activation: string,
  days: 30 | 365,
  now: number,
) {
  const today = Math.floor(now / day) * day,
    from = today - (days - 1) * day,
    detailedFrom = Math.max(from, today - 6 * day);
  const rows = db
    .prepare(
      `SELECT bucket_start_ms,payload_json FROM arr_health_rollups
    WHERE instance_id=? AND activation_id=? AND period='day' AND bucket_start_ms>=? AND bucket_start_ms<? ORDER BY bucket_start_ms LIMIT 366`,
    )
    .all(source, activation, from, detailedFrom);
  let aggregate = emptyHealthRollup();
  for (const row of rows)
    aggregate = addHealthRollups(aggregate, decode(row.payload_json, day));
  const tail = buildHealthRollup(
    readHealthSamples(db, source, activation, detailedFrom, now),
    detailedFrom,
    now,
  );
  if (!tail) return null;
  return summarizeHealthRollup(addHealthRollups(aggregate, tail), from, now);
}

/** Recent-to-oldest fixed UTC hour/day trend pages. Detailed intervals use
 * original samples; older days use exact accumulated counts/durations and
 * explicitly quantized latency ranks. Missing rows are unknown intervals. */
export function readHealthTrend(
  db: DatabaseSync,
  source: string,
  activation: string,
  days: 1 | 7 | 30 | 365,
  from: number,
  to: number,
  page: number,
) {
  const step = days === 1 ? hour : day,
    pageSize = 31;
  const starts: number[] = [];
  for (
    let bucket = Math.floor((to - 1) / step) * step;
    bucket + step > from;
    bucket -= step
  )
    starts.push(bucket);
  const total = starts.length;
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > Math.max(1, Math.ceil(total / pageSize))
  )
    return null;
  const detailedFrom = Math.floor(to / day) * day - 6 * day;
  const getDay = db.prepare(
    "SELECT payload_json FROM arr_health_rollups WHERE instance_id=? AND activation_id=? AND period='day' AND bucket_start_ms=?",
  );
  const buckets = starts
    .slice((page - 1) * pageSize, page * pageSize)
    .map((bucket) => {
      const start = Math.max(from, bucket),
        end = Math.min(to, bucket + step);
      const long = days > 7 && start < detailedFrom;
      const row = long ? getDay.get(source, activation, bucket) : undefined;
      const summary = long
        ? summarizeHealthRollup(
            row ? decode(row.payload_json, day) : emptyHealthRollup(),
            start,
            end,
          )
        : aggregateObservedHealth(
            readHealthSamples(db, source, activation, start, end),
            start,
            end,
          );
      if (!summary) throw Error("HEALTH_TREND_UNVERIFIED");
      return {
        fromMs: start,
        toMs: end,
        duration: summary.duration,
        coverageRatio: summary.coverageRatio,
        availableRatio: summary.availableRatio,
        observedChecks: summary.observedChecks,
        errorRatio: summary.errorRatio,
        latency: summary.latency,
        quantilePrecisionMs: long ? (100 as const) : (0 as const),
      };
    });
  return {
    page,
    total,
    nextPage: page * pageSize < total ? page + 1 : null,
    granularity: step === hour ? ("hour" as const) : ("day" as const),
    buckets,
  };
}
