import { pruneScheduledDiagnostics } from "./arr-scheduled-diagnostic-retention.js";
import type { DatabaseSync } from "node:sqlite";
import { withArrConnectionWrite as write } from "./arr-active-connection.js";
import {
  currentHealthCollectorBinding,
  readHealthHistorySnapshot,
  readVisibleActivation,
} from "./arr-health-observation.js";
import { readDownloadObservationsSnapshot } from "./arr-download-observation.js";
import { readSourceIncidentsSnapshot } from "./arr-incident-centre.js";
import type { HealthCollectorBinding } from "./arr-health-types.js";
import type {
  Period,
  Summary,
  ScheduledDiagnostics,
} from "./arr-scheduled-diagnostics-types.js";

const hour = 3600000,
  day = 86400000,
  minute = 60000;
const states = [
  "operational",
  "degraded",
  "unavailable",
  "auth-rejected",
  "incompatible",
  "maintenance",
  "unknown",
] as const;
function span(p: Period) {
  return p === "hour" ? hour : day;
}
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const rate = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
function decode(
  value: unknown,
  period: Period,
  slot: number,
  captured: number,
): Summary {
  if (typeof value !== "string" || value.length > 4096)
    throw Error("DIAGNOSTIC_PAYLOAD");
  const p = JSON.parse(value) as Summary;
  if (
    !p ||
    typeof p !== "object" ||
    Object.keys(p).length !== 6 ||
    !states.includes(p.healthState) ||
    !count(p.healthObservedAtMs) ||
    p.healthObservedAtMs < slot ||
    p.healthObservedAtMs > captured ||
    captured - p.healthObservedAtMs > minute ||
    !["observed", "partial", "unavailable", "maintenance", "unknown"].includes(
      p.downloadState,
    ) ||
    !(
      p.downloadObservedAtMs === null ||
      (count(p.downloadObservedAtMs) && p.downloadObservedAtMs <= captured)
    ) ||
    (p.downloadState === "unknown") !== (p.downloadObservedAtMs === null) ||
    (p.downloadObservedAtMs !== null &&
      captured - p.downloadObservedAtMs > 120000) ||
    !count(p.openIncidents) ||
    (period === "hour"
      ? p.coverage !== null
      : !p.coverage ||
        Object.keys(p.coverage).length !== 6 ||
        !rate(p.coverage.healthRatio) ||
        !(
          p.coverage.availableRatio === null || rate(p.coverage.availableRatio)
        ) ||
        !count(p.coverage.downloadSlots) ||
        p.coverage.downloadSlots > 1440 ||
        !count(p.coverage.queueCompleteSlots) ||
        p.coverage.queueCompleteSlots > p.coverage.downloadSlots ||
        !count(p.coverage.historyCompleteSlots) ||
        p.coverage.historyCompleteSlots > p.coverage.downloadSlots ||
        !count(p.coverage.incidentEpisodes) ||
        p.openIncidents > p.coverage.incidentEpisodes)
  )
    throw Error("DIAGNOSTIC_INVALID");
  // Select exact allowed fields, never return unrecognized JSON.
  return {
    healthState: p.healthState,
    healthObservedAtMs: p.healthObservedAtMs,
    downloadState: p.downloadState,
    downloadObservedAtMs: p.downloadObservedAtMs,
    openIncidents: p.openIncidents,
    coverage:
      p.coverage === null
        ? null
        : {
            healthRatio: p.coverage.healthRatio,
            availableRatio: p.coverage.availableRatio,
            downloadSlots: p.coverage.downloadSlots,
            queueCompleteSlots: p.coverage.queueCompleteSlots,
            historyCompleteSlots: p.coverage.historyCompleteSlots,
            incidentEpisodes: p.coverage.incidentEpisodes,
          },
  };
}
/** Capture current due slots only, under the same activation and collector
 * authorization. No native refresh, historical backfill, or notification. */
export function recordScheduledDiagnosticUnderLease(
  file: string,
  binding: HealthCollectorBinding,
  cycleStartedAt: number,
) {
  const now = Date.now();
  if (
    !binding ||
    !count(cycleStartedAt) ||
    cycleStartedAt > now ||
    now - cycleStartedAt > minute ||
    now <= day
  )
    return null;
  return write(file, (db) => {
    if (!currentHealthCollectorBinding(db, binding)) return null;
    const {
      sourceId: source,
      activationId: activation,
      actorId: actor,
    } = binding;
    pruneScheduledDiagnostics(db, now);
    const periods = (["hour", "day"] as const).filter(
      (period) =>
        !db
          .prepare(
            "SELECT 1 FROM arr_scheduled_diagnostics WHERE instance_id=? AND activation_id=? AND period=? AND slot_start_ms=?",
          )
          .get(
            source,
            activation,
            period,
            Math.floor(now / span(period)) * span(period),
          ),
    );
    if (!periods.length) return 0;
    const health = readHealthHistorySnapshot(db, actor, source, 1, now);
    const downloads = readDownloadObservationsSnapshot(
      db,
      actor,
      source,
      1,
      now,
    );
    const incidents = readSourceIncidentsSnapshot(db, actor, source, 1, now);
    const h = health?.latest,
      d = downloads?.latest;
    if (
      !health ||
      !downloads ||
      !incidents ||
      !h ||
      h.observedAtMs < cycleStartedAt ||
      h.observedAtMs > now ||
      now - h.observedAtMs > minute
    )
      return 0;
    const usable =
      d &&
      !downloads.latestStale &&
      d.observedAtMs <= now &&
      now - d.observedAtMs <= 120000
        ? d
        : null;
    const downloadState = usable
      ? usable.state === "maintenance"
        ? "maintenance"
        : usable.state === "unavailable"
          ? "unavailable"
          : usable.queue &&
              usable.history &&
              usable.queue.total === usable.queue.rows &&
              usable.history.total === usable.history.rows
            ? "observed"
            : "partial"
      : "unknown";
    let recorded = 0;
    for (const period of periods) {
      const slot = Math.floor(now / span(period)) * span(period);
      if (h.observedAtMs < slot) continue;
      const p: Summary = {
        healthState: h.state,
        healthObservedAtMs: h.observedAtMs,
        downloadState,
        downloadObservedAtMs: usable?.observedAtMs ?? null,
        openIncidents: incidents.groups.reduce((n, g) => n + g.open, 0),
        coverage:
          period === "hour"
            ? null
            : {
                healthRatio: health.statistics.coverageRatio,
                availableRatio: health.statistics.availableRatio,
                downloadSlots: downloads.recordedSlots,
                queueCompleteSlots: downloads.queue.complete,
                historyCompleteSlots: downloads.history.complete,
                incidentEpisodes: incidents.total,
              },
      };
      const json = JSON.stringify(p);
      decode(json, period, slot, now);
      // Hard global bound in addition to time-based retention.
      if (
        Number(
          db
            .prepare("SELECT count(*) AS n FROM arr_scheduled_diagnostics")
            .get()?.n,
        ) >= 200000
      )
        break;
      recorded += Number(
        db
          .prepare(
            "INSERT OR IGNORE INTO arr_scheduled_diagnostics VALUES(?,?,?,?,?,?)",
          )
          .run(source, activation, period, slot, now, json).changes,
      );
    }
    return recorded;
  });
}
export function readScheduledDiagnosticsSnapshot(
  db: DatabaseSync,
  actor: string,
  source: string,
  now: number,
): ScheduledDiagnostics | null {
  const activation = readVisibleActivation(db, actor, source, [
    "diagnostics:read",
    "health:read",
    "downloads:read",
    "history:read",
    "supervision:read",
  ]);
  if (!activation) return null;
  const result = {
    hour: [],
    day: [],
    basis: "captured-utc-slots-no-backfill",
  } as ScheduledDiagnostics;
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE name='arr_scheduled_diagnostics' AND type='table'",
      )
      .get()
  )
    return result;
  for (const period of ["hour", "day"] as const) {
    const rows = db
      .prepare(
        "SELECT slot_start_ms,captured_at_ms,payload_json FROM arr_scheduled_diagnostics WHERE instance_id=? AND activation_id=? AND period=? AND captured_at_ms<=? AND captured_at_ms>=? ORDER BY slot_start_ms DESC LIMIT ?",
      )
      .all(
        source,
        activation,
        period,
        now,
        now - (period === "hour" ? 90 : 730) * day,
        period === "hour" ? 24 : 7,
      );
    result[period] = rows.map((r) => {
      const slot = Number(r.slot_start_ms),
        captured = Number(r.captured_at_ms);
      if (
        !count(slot) ||
        slot <= 0 ||
        slot % span(period) !== 0 ||
        !count(captured) ||
        captured < slot ||
        captured >= slot + span(period) ||
        captured > now
      )
        throw Error("DIAGNOSTIC_SLOT");
      return {
        period,
        slotStartMs: slot,
        capturedAtMs: captured,
        ...decode(r.payload_json, period, slot, captured),
      };
    });
  }
  return result;
}
