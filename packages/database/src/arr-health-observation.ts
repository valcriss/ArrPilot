import { readCustomSourceProofUnderSnapshot } from "./web-business-role.js";
import type { CustomSourceReadAuthorization } from "./web-business-role-contract.mjs";
import { readCurrentCustomObservationAuthority } from "./custom-role-authority.mjs";
import type { BusinessPermission } from "@arrpilot/security";
import {
  readSourceNotifications,
  readSourceDigest,
  pruneLocalNotifications,
} from "./local-notifications.js";
import {
  validServiceVersionEvidence,
  recordServiceVersionEvidence,
  readServiceVersionSummary,
  serviceUpdateDue,
  pruneServiceVersions,
} from "./arr-service-versions.js";
import {
  updateHealthAlerts,
  validHealthAlertEvidence,
  readActiveHealthAlerts,
  pruneHealthAlerts,
} from "./arr-health-alerts.js";
import {
  readHealthSamples,
  readLongHealthHistory,
  readHealthTrend,
} from "./arr-health-rollup-store.js";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
} from "./arr-active-connection.js";
import {
  aggregateObservedHealth,
  healthObservationIntervalMs as minute,
  trackHealthIncident,
  initialHealthIncident,
  type HealthIncidentTracker,
  type ObservedHealthState,
} from "./observed-health.js";
const rawLimitPerActivation = 10800,
  rawGlobalLimit = 200000;
const day = 86400000;
const sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const activationPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const stateValues = [
  "operational",
  "degraded",
  "unavailable",
  "auth-rejected",
  "incompatible",
  "unknown",
  "maintenance",
] as const;
import type {
  HealthCollectorBinding,
  HealthHistory,
  HealthIncident,
  HealthRecordResult,
  HealthHistoryDays,
  HealthObservationInput,
} from "./arr-health-types.js";
function sourceBinding(
  db: DatabaseSync,
  source: string,
  actor?: string,
): HealthCollectorBinding | null {
  // A single, deterministic, currently authorized administrator is the
  // collector principal. This is not a Web session or an OAuth grant.
  const row = db
    .prepare(
      `SELECT i.id AS sourceId,c.activation_id AS activationId,u.id AS actorId,i.kind,c.version
    FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
    JOIN arr_instance_grants g ON g.instance_id=i.id
    JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
    JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
    WHERE i.id=? AND i.is_enabled=1 AND u.is_active=1 AND r.key='administrator' AND g.level IN ('read','write')
    AND i.kind IN ('radarr','sonarr') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
    AND (? IS NULL OR u.id=?)
    ORDER BY u.id LIMIT 1`,
    )
    .get(source, actor ?? null, actor ?? null);
  if (
    !row ||
    row.sourceId !== source ||
    typeof row.activationId !== "string" ||
    !activationPattern.test(row.activationId) ||
    typeof row.actorId !== "string" ||
    (row.kind !== "sonarr" && row.kind !== "radarr") ||
    typeof row.version !== "string" ||
    !/^(?:\d{1,5}\.){3}\d{1,5}$/u.test(row.version)
  )
    return null;
  return {
    sourceId: source,
    activationId: row.activationId,
    actorId: row.actorId,
    kind: row.kind,
    version: row.version,
  };
}
export function activeMaintenance(db: DatabaseSync, id: string, at: number) {
  return !!db
    .prepare(
      `SELECT 1 FROM arr_scheduler_maintenance_windows
    WHERE instance_id=? AND starts_at_ms<=? AND ends_at_ms>? AND (cancelled_at_ms IS NULL OR cancelled_at_ms>?)
    AND CASE WHEN repeat_ms=0 THEN ?-starts_at_ms<duration_ms
      ELSE (?-starts_at_ms)%repeat_ms<duration_ms END LIMIT 1`,
    )
    .get(id, at, at, at, at, at);
}
export function readHealthCollectorBindingUnderLease(
  file: string,
  source: string,
): HealthCollectorBinding | null {
  if (typeof source !== "string" || !sourcePattern.test(source)) return null;
  return read(file, (db) => sourceBinding(db, source));
}
export function listHealthCollectorSourcesUnderLease(
  file: string,
): readonly string[] {
  return read(file, (db) =>
    db
      .prepare(
        `SELECT DISTINCT i.id FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
    WHERE i.is_enabled=1 AND i.kind IN ('radarr','sonarr') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
    ORDER BY i.id LIMIT 101`,
      )
      .all()
      .flatMap((r) =>
        typeof r.id === "string" &&
        sourcePattern.test(r.id) &&
        sourceBinding(db, r.id)
          ? [r.id]
          : [],
      ),
  );
}
export function currentHealthCollectorBinding(
  db: DatabaseSync,
  b: HealthCollectorBinding,
) {
  const cur = sourceBinding(db, b.sourceId, b.actorId);
  return (
    cur &&
    cur.activationId === b.activationId &&
    cur.version === b.version &&
    cur.kind === b.kind
  );
}
function readTracker(
  db: DatabaseSync,
  source: string,
  activation: string,
): HealthIncidentTracker {
  const r = db
    .prepare(
      "SELECT last_observation_ms,consecutive_failures,suspected_since_ms,incident_since_ms FROM arr_health_trackers WHERE instance_id=? AND activation_id=?",
    )
    .get(source, activation);
  if (!r) return initialHealthIncident;
  return {
    lastObservationMs: Number(r.last_observation_ms),
    consecutiveFailures: Number(r.consecutive_failures),
    suspectedSinceMs:
      r.suspected_since_ms === null ? null : Number(r.suspected_since_ms),
    incidentSinceMs:
      r.incident_since_ms === null ? null : Number(r.incident_since_ms),
  };
}
/** Record at most one sample per UTC minute and current activation. The
 * administrative maintenance condition is read inside this write transaction.
 * A late/revoked snapshot cannot make history or recover an open incident. */
export function recordHealthObservationUnderLease(
  file: string,
  b: HealthCollectorBinding,
  sample: HealthObservationInput,
): HealthRecordResult {
  const now = Date.now();
  if (
    !b ||
    !sourcePattern.test(b.sourceId) ||
    !activationPattern.test(b.activationId) ||
    typeof b.actorId !== "string" ||
    !Number.isSafeInteger(now) ||
    !sample ||
    !Number.isSafeInteger(sample.observedAtMs) ||
    sample.observedAtMs > now ||
    sample.observedAtMs < now - 10000 ||
    sample.observedAtMs <= 0 ||
    !stateValues.includes(sample.state) ||
    sample.state === "maintenance" ||
    (sample.versionEvidence !== undefined &&
      (!validServiceVersionEvidence(
        sample.observedAtMs,
        sample.versionEvidence,
      ) ||
        sample.state === "unavailable" ||
        sample.state === "auth-rejected" ||
        (sample.versionEvidence.status.version !== b.version &&
          sample.state !== "incompatible") ||
        (sample.versionEvidence.update !== undefined &&
          sample.versionEvidence.status.version !== b.version))) ||
    (sample.alertEvidence !== undefined &&
      !validHealthAlertEvidence(sample.alertEvidence)) ||
    !(
      sample.latencyMs === null ||
      (Number.isSafeInteger(sample.latencyMs) &&
        sample.latencyMs >= 0 &&
        sample.latencyMs <= 60000)
    )
  )
    return "denied";
  return write(file, (db) => {
    if (!currentHealthCollectorBinding(db, b)) return "denied";
    const at = sample.observedAtMs;
    const tracker = readTracker(db, b.sourceId, b.activationId);
    if (tracker.lastObservationMs !== null && tracker.lastObservationMs >= at)
      return "duplicate";
    // Bounded backpressure if rollup maintenance is delayed or fails. Never
    // manufacture coverage by silently dropping older raw observations.
    const perActivation = Number(
      db
        .prepare(
          "SELECT count(*) AS n FROM arr_health_observations WHERE instance_id=? AND activation_id=?",
        )
        .get(b.sourceId, b.activationId)?.n,
    );
    const globalCount = Number(
      db.prepare("SELECT count(*) AS n FROM arr_health_observations").get()?.n,
    );
    if (perActivation >= rawLimitPerActivation || globalCount >= rawGlobalLimit)
      return "denied";
    const checked = {
      ...sample,
      state:
        activeMaintenance(db, b.sourceId, at) ||
        activeMaintenance(db, b.sourceId, now)
          ? ("maintenance" as const)
          : sample.state,
    };
    const updated = trackHealthIncident(tracker, checked);
    if (!updated) return "denied";
    if (
      db
        .prepare(
          `INSERT OR IGNORE INTO arr_health_observations(instance_id,activation_id,observed_at_ms,slot,state,latency_ms)
      VALUES(?,?,?,?,?,?)`,
        )
        .run(
          b.sourceId,
          b.activationId,
          at,
          Math.floor(at / minute),
          checked.state,
          checked.latencyMs,
        ).changes !== 1
    )
      return "duplicate";
    // A replacement activation is not a verified recovery of the old one.
    db.prepare(
      `UPDATE arr_health_incidents SET closed_at_ms=?,resolution='activation-ended'
      WHERE instance_id=? AND activation_id<>? AND closed_at_ms IS NULL AND opened_at_ms<=?`,
    ).run(at, b.sourceId, b.activationId, at);
    db.prepare(
      "DELETE FROM arr_health_trackers WHERE instance_id=? AND activation_id<>?",
    ).run(b.sourceId, b.activationId);
    const t = updated.tracker;
    db.prepare(
      `INSERT INTO arr_health_trackers(instance_id,activation_id,last_observation_ms,consecutive_failures,suspected_since_ms,incident_since_ms)
      VALUES(?,?,?,?,?,?) ON CONFLICT(instance_id,activation_id) DO UPDATE SET last_observation_ms=excluded.last_observation_ms,consecutive_failures=excluded.consecutive_failures,suspected_since_ms=excluded.suspected_since_ms,incident_since_ms=excluded.incident_since_ms`,
    ).run(
      b.sourceId,
      b.activationId,
      at,
      t.consecutiveFailures,
      t.suspectedSinceMs,
      t.incidentSinceMs,
    );
    if (updated.transition === "opened")
      db.prepare(
        `INSERT INTO arr_health_incidents(id,instance_id,activation_id,suspected_at_ms,opened_at_ms,reason)
      VALUES(?,?,?,?,?,?)`,
      ).run(
        randomUUID(),
        b.sourceId,
        b.activationId,
        t.incidentSinceMs!,
        at,
        checked.state,
      );
    else if (updated.transition === "recovered") {
      const changed = db
        .prepare(
          `UPDATE arr_health_incidents SET closed_at_ms=?,resolution='observed-recovery'
        WHERE instance_id=? AND activation_id=? AND closed_at_ms IS NULL`,
        )
        .run(at, b.sourceId, b.activationId);
      if (changed.changes !== 1)
        throw Error("HEALTH_INCIDENT_TRACKER_MISMATCH");
    }
    updateHealthAlerts(
      db,
      b.sourceId,
      b.activationId,
      checked,
      t,
      sample.alertEvidence,
    );
    pruneHealthAlerts(db, now);
    pruneServiceVersions(db, now);
    pruneLocalNotifications(db, now);
    if (sample.versionEvidence)
      recordServiceVersionEvidence(db, b, at, sample.versionEvidence);
    // Raw retention is coordinated by the rollup maintenance transaction.
    // Never delete an observation before its complete-hour contribution.
    db.prepare(
      "DELETE FROM arr_health_incidents WHERE closed_at_ms IS NOT NULL AND closed_at_ms<?",
    ).run(now - 366 * day);
    return "recorded";
  });
}
export function readServiceUpdateDueUnderLease(
  file: string,
  b: HealthCollectorBinding,
): boolean {
  const now = Date.now();
  if (
    !b ||
    !sourcePattern.test(b.sourceId) ||
    !activationPattern.test(b.activationId) ||
    typeof b.actorId !== "string" ||
    !Number.isSafeInteger(now)
  )
    return false;
  return read(
    file,
    (db) =>
      !!currentHealthCollectorBinding(db, b) && serviceUpdateDue(db, b, now),
  );
}
export function readVisibleActivation(
  db: DatabaseSync,
  actor: string,
  source: string,
  businessPermissions?: readonly BusinessPermission[],
  customRead?: CustomSourceReadAuthorization,
) {
  if (customRead) {
    if (!businessPermissions) return null;
    const proof = readCustomSourceProofUnderSnapshot(
      db,
      actor,
      source,
      customRead,
      ["library:read", ...businessPermissions],
    );
    return typeof proof?.authority.activationId === "string" &&
      activationPattern.test(proof.authority.activationId)
      ? proof.authority.activationId
      : null;
  }
  const r = db
    .prepare(
      `SELECT c.activation_id AS activationId
    FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
    JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id
    JOIN roles r ON r.key=u.role_key AND r.is_builtin=1
    WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND i.kind IN ('radarr','sonarr') AND g.level IN ('read','write')
    AND r.key IN ('administrator','user','observer')
    AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
    )
    .get(source, actor);
  if (
    typeof r?.activationId === "string" &&
    activationPattern.test(r.activationId)
  )
    return r.activationId;
  if (!businessPermissions) return null;
  const custom = readCurrentCustomObservationAuthority(
    db,
    actor,
    source,
    businessPermissions,
  );
  return typeof custom?.activationId === "string" &&
    activationPattern.test(custom.activationId)
    ? custom.activationId
    : null;
}
export function readHealthHistoryUnderLease(
  file: string,
  actor: string,
  source: string,
  days: HealthHistoryDays,
  trendPage?: number,
  customRead?: CustomSourceReadAuthorization,
): HealthHistory | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    (days !== 1 && days !== 7 && days !== 30 && days !== 365) ||
    (trendPage !== undefined &&
      (!Number.isSafeInteger(trendPage) || trendPage < 1 || trendPage > 13))
  )
    return null;
  return read(file, (db) =>
    readHealthHistorySnapshot(
      db,
      actor,
      source,
      days,
      Date.now(),
      trendPage,
      customRead,
    ),
  );
}
/** Internal read-only projection in the caller's SQLite snapshot. */
export function readHealthHistorySnapshot(
  db: DatabaseSync,
  actor: string,
  source: string,
  days: HealthHistoryDays,
  now: number,
  trendPage?: number,
  customRead?: CustomSourceReadAuthorization,
): HealthHistory | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    (days !== 1 && days !== 7 && days !== 30 && days !== 365) ||
    (trendPage !== undefined &&
      (!Number.isSafeInteger(trendPage) || trendPage < 1 || trendPage > 13))
  )
    return null;
  const activation = readVisibleActivation(
    db,
    actor,
    source,
    ["health:read"],
    customRead,
  );
  if (!activation) return null;
  const long = days === 30 || days === 365;
  const statistics = long
    ? readLongHealthHistory(db, source, activation, days, now)
    : aggregateObservedHealth(
        readHealthSamples(db, source, activation, now - days * day, now),
        now - days * day,
        now,
      );
  if (!statistics) return null;
  const from = statistics.fromMs;
  const incidentRows = db
    .prepare(
      `SELECT id,suspected_at_ms,opened_at_ms,closed_at_ms,reason,resolution FROM arr_health_incidents
      WHERE instance_id=? AND activation_id=? AND (closed_at_ms IS NULL OR closed_at_ms>=?) ORDER BY opened_at_ms DESC,id LIMIT 101`,
    )
    .all(source, activation, from);
  const incidents: HealthIncident[] = incidentRows
    .slice(0, 100)
    .flatMap((row) => {
      if (
        typeof row.id !== "string" ||
        !activationPattern.test(row.id) ||
        typeof row.suspected_at_ms !== "number" ||
        typeof row.opened_at_ms !== "number" ||
        !(row.closed_at_ms === null || typeof row.closed_at_ms === "number") ||
        (row.reason !== "unavailable" &&
          row.reason !== "auth-rejected" &&
          row.reason !== "incompatible") ||
        (row.resolution !== null &&
          row.resolution !== "observed-recovery" &&
          row.resolution !== "activation-ended" &&
          row.resolution !== "restored")
      )
        return [];
      return [
        {
          id: row.id,
          suspectedAtMs: row.suspected_at_ms,
          openedAtMs: row.opened_at_ms,
          closedAtMs: row.closed_at_ms,
          reason: row.reason,
          resolution: row.resolution,
        },
      ];
    });
  const trend =
    trendPage === undefined
      ? undefined
      : readHealthTrend(db, source, activation, days, from, now, trendPage);
  if (trendPage !== undefined && !trend) return null;
  const sums = db
    .prepare(
      `SELECT count(*) AS count,
      coalesce(sum(CASE WHEN closed_at_ms IS NULL THEN 1 ELSE 0 END),0) AS open,
      coalesce(sum(CASE WHEN resolution='observed-recovery' THEN 1 ELSE 0 END),0) AS recovered,
      coalesce(sum(CASE WHEN resolution IN ('activation-ended','restored') THEN 1 ELSE 0 END),0) AS interrupted,
      coalesce(sum(max(0,min(coalesce(closed_at_ms,?),?)-max(suspected_at_ms,?))),0) AS elapsed,
      max(max(0,min(coalesce(closed_at_ms,?),?)-max(suspected_at_ms,?))) AS longest,
      max(opened_at_ms) AS lastOpened
      FROM arr_health_incidents WHERE instance_id=? AND activation_id=? AND opened_at_ms<=? AND (closed_at_ms IS NULL OR closed_at_ms>=?)`,
    )
    .get(now, now, from, now, now, from, source, activation, now, from);
  const incidentCount = Number(sums?.count ?? 0),
    elapsed = Number(sums?.elapsed ?? 0);
  const incidentTotals = {
    count: incidentCount,
    open: Number(sums?.open ?? 0),
    observedRecoveries: Number(sums?.recovered ?? 0),
    interrupted: Number(sums?.interrupted ?? 0),
    elapsedMs: elapsed,
    meanElapsedMs: incidentCount === 0 ? null : elapsed / incidentCount,
    maxElapsedMs:
      sums?.longest === null || sums?.longest === undefined
        ? null
        : Number(sums.longest),
    lastOpenedAtMs:
      sums?.lastOpened === null || sums?.lastOpened === undefined
        ? null
        : Number(sums.lastOpened),
    observedUnavailableMs:
      statistics.duration.unavailable +
      statistics.duration["auth-rejected"] +
      statistics.duration.incompatible,
  };
  const latest = db
    .prepare(
      "SELECT state,observed_at_ms,latency_ms FROM arr_health_observations WHERE instance_id=? AND activation_id=? ORDER BY slot DESC LIMIT 1",
    )
    .get(source, activation);
  const versions = readServiceVersionSummary(
    db,
    source,
    activation,
    now,
    latest ? Number(latest.observed_at_ms) : null,
  );
  const notifications = readSourceNotifications(db, actor, {
    source,
    days,
    page: 1,
    unreadOnly: false,
  });
  const calendarChanges = readSourceNotifications(db, actor, {
    source,
    days,
    page: 1,
    unreadOnly: false,
    category: "calendar",
    code: "calendar-date-changed",
  });
  const dailyDigest = readSourceDigest(db, actor, source, "daily");
  const weeklyDigest = readSourceDigest(db, actor, source, "weekly");
  return {
    source,
    observedAtMs: now,
    ...(versions ? { versions } : {}),
    ...(notifications ? { notifications } : {}),
    ...(calendarChanges ? { calendarChanges } : {}),
    ...(dailyDigest ? { dailyDigest } : {}),
    ...(weeklyDigest ? { weeklyDigest } : {}),
    days,
    ...(long
      ? {
          windowBasis: "utc-calendar-days" as const,
          quantilePrecisionMs: 100 as const,
        }
      : {}),
    statistics,
    incidents,
    incidentsTruncated: incidentRows.length > 100,
    incidentTotals,
    alerts: readActiveHealthAlerts(db, source, activation, now),
    ...(trend ? { trend } : {}),
    latest: latest
      ? {
          state: latest.state as ObservedHealthState,
          observedAtMs: Number(latest.observed_at_ms),
          latencyMs:
            latest.latency_ms === null ? null : Number(latest.latency_ms),
          stale: now - Number(latest.observed_at_ms) > minute,
        }
      : null,
  };
}
