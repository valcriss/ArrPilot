import type { CustomSourceReadAuthorization } from "./web-business-role-contract.mjs";
import {
  updateTransferConditionEpisodes,
  validTransferTracking,
} from "./arr-transfer-condition-episodes.js";
import { updateDownloadIncidents } from "./arr-download-incidents.js";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
} from "./arr-active-connection.js";
import {
  activeMaintenance,
  currentHealthCollectorBinding as currentBinding,
  readVisibleActivation,
} from "./arr-health-observation.js";
import type {
  HealthCollectorBinding,
  HealthRecordResult,
} from "./arr-health-types.js";
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const activationPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const minute = 60000,
  day = 86400000;
import {
  advanceStagnation,
  validStagnationInput,
  validStagnationSummary,
} from "./arr-download-stagnation.js";
import {
  queueCountKeys,
  historyCountKeys,
  type DownloadQueueSnapshot,
  type DownloadHistorySnapshot,
  type DownloadObservationSample,
  type StoredDownloadSample,
  type DownloadObservationReport,
} from "./arr-download-types.js";
function exactKeys(
  v: unknown,
  keys: readonly string[],
): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k))
  );
}
function integer(v: unknown, max = Number.MAX_SAFE_INTEGER): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
}
function page(v: Record<string, unknown>) {
  return (
    integer(v.total, 2147483647) &&
    integer(v.rows, 25) &&
    v.rows === Math.min(v.total, 25)
  );
}
function counts(v: Record<string, unknown>, keys: readonly string[]) {
  return (
    keys.every((k) => integer(v[k], 25)) &&
    keys.reduce((sum, k) => sum + Number(v[k]), 0) === v.rows
  );
}
function bytes(known: unknown, size: unknown, rows: unknown) {
  return (
    integer(known, 25) &&
    integer(rows, 25) &&
    known <= rows &&
    (known === 0 ? size === null : size === null || integer(size))
  );
}
export function validDownloadQueueSnapshot(
  v: unknown,
): v is DownloadQueueSnapshot {
  return (
    exactKeys(v, [
      "total",
      "rows",
      ...queueCountKeys,
      "sizeKnown",
      "sizeBytes",
      "remainingKnown",
      "remainingBytes",
      ...(v && typeof v === "object" && Object.hasOwn(v, "stagnation")
        ? ["stagnation"]
        : []),
    ]) &&
    page(v) &&
    counts(v, queueCountKeys) &&
    bytes(v.sizeKnown, v.sizeBytes, v.rows) &&
    bytes(v.remainingKnown, v.remainingBytes, v.rows) &&
    (v.stagnation === undefined ||
      (v.rows === v.total &&
        validStagnationSummary(v.stagnation, Number(v.downloading))))
  );
}
export function validDownloadHistorySnapshot(
  v: unknown,
): v is DownloadHistorySnapshot {
  return (
    exactKeys(v, ["total", "rows", ...historyCountKeys, "dated"]) &&
    page(v) &&
    counts(v, historyCountKeys) &&
    integer(v.dated, Number(v.rows))
  );
}
function validSample(v: unknown): v is DownloadObservationSample {
  return (
    exactKeys(v, ["observedAtMs", "queue", "history"]) &&
    integer(v.observedAtMs, 8640000000000000) &&
    v.observedAtMs > 0 &&
    (v.queue === null || validDownloadQueueSnapshot(v.queue)) &&
    (v.history === null || validDownloadHistorySnapshot(v.history))
  );
}
/** Only the trusted collector and its current activation may record a
 * bounded aggregate. Maintenance masks samples; no native rows are stored. */
export function recordDownloadObservationUnderLease(
  file: string,
  b: HealthCollectorBinding,
  sample: unknown,
  tracking?: unknown,
  transferTracking?: unknown,
): HealthRecordResult {
  const now = Date.now();
  if (
    !b ||
    !sourcePattern.test(b.sourceId) ||
    !activationPattern.test(b.activationId) ||
    typeof b.actorId !== "string" ||
    !validSample(sample) ||
    sample.queue?.stagnation !== undefined ||
    (tracking !== undefined &&
      (!validStagnationInput(tracking) ||
        sample.queue === null ||
        sample.queue.rows !== sample.queue.total ||
        tracking.candidates.length > sample.queue.downloading)) ||
    (transferTracking !== undefined &&
      (!sample.queue ||
        !validTransferTracking(
          transferTracking,
          sample.queue,
          validStagnationInput(tracking) ? tracking : undefined,
        ))) ||
    !integer(now, 8640000000000000) ||
    sample.observedAtMs > now ||
    sample.observedAtMs < now - 10000
  )
    return "denied";
  return write(file, (db) => {
    if (!currentBinding(db, b)) return "denied";
    const at = sample.observedAtMs,
      maintenance =
        activeMaintenance(db, b.sourceId, at) ||
        activeMaintenance(db, b.sourceId, now);
    // Do not advance private continuity on a duplicate or backwards sample.
    const prior = db
      .prepare(
        "SELECT observed_at_ms FROM arr_download_observations WHERE instance_id=? AND activation_id=? ORDER BY slot DESC LIMIT 1",
      )
      .get(b.sourceId, b.activationId);
    if (
      prior &&
      Number(prior.observed_at_ms) >= Math.floor(at / minute) * minute
    ) {
      if (maintenance || Number(prior.observed_at_ms) > at)
        db.prepare(
          "DELETE FROM arr_download_stagnation WHERE instance_id=?",
        ).run(b.sourceId);
      return "duplicate";
    }
    const queue = maintenance ? null : sample.queue,
      history = maintenance ? null : sample.history;
    const state = maintenance
      ? "maintenance"
      : queue !== null || history !== null
        ? "observed"
        : "unavailable";
    const stagnationEvidence = advanceStagnation(
      db,
      b.sourceId,
      b.activationId,
      at,
      maintenance || queue === null ? undefined : tracking,
    );
    const stagnation = stagnationEvidence?.summary;
    const n = db
      .prepare(
        "INSERT OR IGNORE INTO arr_download_observations(instance_id,activation_id,observed_at_ms,slot,state,queue_json,history_json) VALUES(?,?,?,?,?,?,?)",
      )
      .run(
        b.sourceId,
        b.activationId,
        at,
        Math.floor(at / minute),
        state,
        queue === null
          ? null
          : JSON.stringify({
              total: queue.total,
              rows: queue.rows,
              waiting: queue.waiting,
              downloading: queue.downloading,
              paused: queue.paused,
              importing: queue.importing,
              blocked: queue.blocked,
              failed: queue.failed,
              other: queue.other,
              sizeKnown: queue.sizeKnown,
              sizeBytes: queue.sizeBytes,
              remainingKnown: queue.remainingKnown,
              remainingBytes: queue.remainingBytes,
              ...(stagnation ? { stagnation } : {}),
            }),
        history === null
          ? null
          : JSON.stringify({
              total: history.total,
              rows: history.rows,
              grabs: history.grabs,
              imports: history.imports,
              failures: history.failures,
              other: history.other,
              dated: history.dated,
            }),
      ).changes;
    if (n === 1) {
      updateDownloadIncidents(
        db,
        b.sourceId,
        b.activationId,
        at,
        queue,
        stagnation,
      );
      updateTransferConditionEpisodes(
        db,
        b.sourceId,
        b.activationId,
        at,
        queue,
        queue &&
          validTransferTracking(
            transferTracking,
            queue,
            validStagnationInput(tracking) ? tracking : undefined,
          )
          ? transferTracking
          : undefined,
        stagnationEvidence,
      );
    }
    db.prepare(
      "DELETE FROM arr_download_stagnation WHERE observed_at_ms<?",
    ).run(now - 120000);
    db.prepare(
      "DELETE FROM arr_download_observations WHERE observed_at_ms<?",
    ).run(now - 7 * day);
    return n === 1 ? "recorded" : "duplicate";
  });
}
function parseRow(r: Record<string, unknown>): StoredDownloadSample | null {
  try {
    const sample = {
      observedAtMs: r.observed_at_ms,
      queue: r.queue_json === null ? null : JSON.parse(String(r.queue_json)),
      history:
        r.history_json === null ? null : JSON.parse(String(r.history_json)),
    };
    const state = r.state;
    if (
      !validSample(sample) ||
      r.slot !== Math.floor(sample.observedAtMs / minute) ||
      (state !== "observed" &&
        state !== "unavailable" &&
        state !== "maintenance") ||
      (state === "observed") !==
        (sample.queue !== null || sample.history !== null)
    )
      return null;
    return { ...sample, state };
  } catch {
    return null;
  }
}
/** Closed UTC minute slots only in the denominator; partial pages are not
 * extrapolated, and samples of the same history page are not summed. */
export function readDownloadObservationsUnderLease(
  file: string,
  actor: string,
  source: string,
  days: 1 | 7,
  customRead?: CustomSourceReadAuthorization,
): DownloadObservationReport | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    (days !== 1 && days !== 7)
  )
    return null;
  return read(file, (db) =>
    readDownloadObservationsSnapshot(
      db,
      actor,
      source,
      days,
      Date.now(),
      customRead,
    ),
  );
}
/** Internal read-only projection in the caller's SQLite snapshot. */
export function readDownloadObservationsSnapshot(
  db: DatabaseSync,
  actor: string,
  source: string,
  days: 1 | 7,
  now: number,
  customRead?: CustomSourceReadAuthorization,
): DownloadObservationReport | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    (days !== 1 && days !== 7)
  )
    return null;
  const activation = readVisibleActivation(
    db,
    actor,
    source,
    ["downloads:read", "history:read"],
    customRead,
  );
  if (!activation) return null;
  const to = Math.floor(now / minute) * minute,
    from = to - days * day;
  if (!integer(now, 8640000000000000) || from < 1) return null;
  const records = db
    .prepare(
      "SELECT slot,observed_at_ms,state,queue_json,history_json FROM arr_download_observations WHERE instance_id=? AND activation_id=? AND observed_at_ms>=? AND observed_at_ms<=? ORDER BY observed_at_ms DESC LIMIT 10082",
    )
    .all(source, activation, Math.max(from, now - 7 * day), now);
  const rows: StoredDownloadSample[] = [];
  for (const r of records) {
    const sample = parseRow(r);
    if (!sample) return null;
    rows.push(sample);
  }
  const closed = rows.filter((r) => r.observedAtMs < to),
    expectedSlots = days * 1440;
  if (closed.length > expectedSlots || rows.length > expectedSlots + 1)
    return null;
  const queue = {
    complete: 0,
    partial: 0,
    unavailable: 0,
    peakReportedTotal: null as number | null,
    peakDownloadingInPage: null as number | null,
  };
  const history = { complete: 0, partial: 0, unavailable: 0 };
  let maintenanceSlots = 0;
  for (const sample of closed) {
    if (sample.state === "maintenance") {
      maintenanceSlots++;
      continue;
    }
    if (sample.queue === null) queue.unavailable++;
    else {
      if (sample.queue.rows === sample.queue.total) queue.complete++;
      else queue.partial++;
      queue.peakReportedTotal = Math.max(
        queue.peakReportedTotal ?? 0,
        sample.queue.total,
      );
      queue.peakDownloadingInPage = Math.max(
        queue.peakDownloadingInPage ?? 0,
        sample.queue.downloading,
      );
    }
    if (sample.history === null) history.unavailable++;
    else if (sample.history.rows === sample.history.total) history.complete++;
    else history.partial++;
  }
  const latest = rows[0] ?? null;
  return {
    source,
    observedAtMs: now,
    days,
    intervalMs: 60000,
    fromMs: from,
    toMs: to,
    expectedSlots,
    recordedSlots: closed.length,
    maintenanceSlots,
    missingSlots: expectedSlots - closed.length,
    queue,
    history,
    latest,
    latestStale: latest === null || now - latest.observedAtMs > 120000,
    recent: rows.slice(0, 20),
    basis: "sampled-page-counts-not-transfer-totals",
  };
}
