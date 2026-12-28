import { endTransferConditionObservation } from "./arr-transfer-condition-episodes.js";
import { endDownloadSourceObservation } from "./arr-download-incidents.js";
import { recordHealthNotification } from "./local-notifications.js";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  HealthAlertCode,
  HealthAlertSummary,
  HealthAlertEvidence,
} from "./arr-health-types.js";
import type { HealthIncidentTracker, HealthSample } from "./observed-health.js";
const day = 86400000;
export const healthAlertCodes = [
  "source-incident",
  "native-health-warning",
  "native-health-error",
  "storage-warning",
  "storage-critical",
  "latency-warning",
] as const;
function openAlert(
  db: DatabaseSync,
  source: string,
  activation: string,
  code: HealthAlertCode,
  now: number,
) {
  const update = db
    .prepare(
      "UPDATE arr_health_alerts SET last_seen_ms=? WHERE instance_id=? AND activation_id=? AND code=? AND closed_at_ms IS NULL AND last_seen_ms<=?",
    )
    .run(now, source, activation, code, now);
  if (update.changes === 1) return;
  const id = randomUUID();
  db.prepare(
    "INSERT INTO arr_health_alerts(id,instance_id,activation_id,code,opened_at_ms,last_seen_ms) VALUES(?,?,?,?,?,?)",
  ).run(id, source, activation, code, now, now);
  db.prepare(
    "INSERT INTO arr_health_alert_events(alert_id,observed_at_ms,kind) VALUES(?,?,'opened')",
  ).run(id, now);
  recordHealthNotification(db, source, activation, id, code, "opened", now);
}
function closeAlert(
  db: DatabaseSync,
  source: string,
  activation: string,
  code: HealthAlertCode,
  now: number,
  resolution: "observed-recovery" | "observed-severity-change",
) {
  const row = db
    .prepare(
      "SELECT id FROM arr_health_alerts WHERE instance_id=? AND activation_id=? AND code=? AND closed_at_ms IS NULL AND last_seen_ms<=?",
    )
    .get(source, activation, code, now);
  if (!row || typeof row.id !== "string") return;
  db.prepare(
    "UPDATE arr_health_alerts SET closed_at_ms=?,resolution=? WHERE id=? AND closed_at_ms IS NULL",
  ).run(now, resolution, row.id);
  db.prepare(
    "INSERT INTO arr_health_alert_events(alert_id,observed_at_ms,kind) VALUES(?,?,'closed')",
  ).run(row.id, now);
  recordHealthNotification(db, source, activation, row.id, code, "closed", now);
}
export function closeOtherHealthActivationAlerts(
  db: DatabaseSync,
  source: string,
  activation: string,
  now: number,
) {
  db.prepare(
    `INSERT INTO arr_health_alert_events(alert_id,observed_at_ms,kind)
    SELECT id,?,'interrupted' FROM arr_health_alerts WHERE instance_id=? AND activation_id<>? AND closed_at_ms IS NULL AND last_seen_ms<=?`,
  ).run(now, source, activation, now);
  db.prepare(
    "UPDATE arr_health_alerts SET closed_at_ms=?,resolution='activation-ended' WHERE instance_id=? AND activation_id<>? AND closed_at_ms IS NULL AND last_seen_ms<=?",
  ).run(now, source, activation, now);
}
export function validHealthAlertEvidence(
  value: unknown,
): value is HealthAlertEvidence {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const e = value as HealthAlertEvidence;
  return (
    Object.keys(e).length === 3 &&
    ["normal", "warning", "critical", "unknown"].includes(e.nativeHealth) &&
    ["normal", "warning", "critical", "unknown"].includes(e.storage) &&
    ["normal", "warning", "unknown"].includes(e.latency)
  );
}
/** Only independently observed evidence changes an alert. Missing evidence,
 * maintenance and an unconfirmed connectivity failure cannot clear an alert.
 * The unique open code and same transaction event make repeating checks idempotent. */
export function updateHealthAlerts(
  db: DatabaseSync,
  source: string,
  activation: string,
  observation: HealthSample,
  tracker: HealthIncidentTracker,
  evidence?: HealthAlertEvidence,
) {
  const at = observation.observedAtMs;
  closeOtherHealthActivationAlerts(db, source, activation, at);
  if (observation.state === "maintenance") return;
  if (observation.state === "operational" || observation.state === "degraded") {
    closeAlert(
      db,
      source,
      activation,
      "source-incident",
      at,
      "observed-recovery",
    );
  } else if (
    tracker.incidentSinceMs !== null &&
    ["unavailable", "auth-rejected", "incompatible"].includes(observation.state)
  ) {
    openAlert(db, source, activation, "source-incident", at);
  }
  if (!evidence) return;
  function family(
    observed: HealthAlertEvidence["nativeHealth"],
    warning: HealthAlertCode,
    critical: HealthAlertCode,
  ) {
    if (observed === "unknown") return;
    if (observed === "normal") {
      closeAlert(db, source, activation, warning, at, "observed-recovery");
      closeAlert(db, source, activation, critical, at, "observed-recovery");
    } else if (observed === "warning") {
      closeAlert(
        db,
        source,
        activation,
        critical,
        at,
        "observed-severity-change",
      );
      openAlert(db, source, activation, warning, at);
    } else {
      closeAlert(
        db,
        source,
        activation,
        warning,
        at,
        "observed-severity-change",
      );
      openAlert(db, source, activation, critical, at);
    }
  }
  family(evidence.nativeHealth, "native-health-warning", "native-health-error");
  family(evidence.storage, "storage-warning", "storage-critical");
  if (evidence.latency === "warning")
    openAlert(db, source, activation, "latency-warning", at);
  else if (evidence.latency === "normal")
    closeAlert(
      db,
      source,
      activation,
      "latency-warning",
      at,
      "observed-recovery",
    );
}
export function pruneHealthAlerts(db: DatabaseSync, now: number) {
  return db
    .prepare(
      "DELETE FROM arr_health_alerts WHERE closed_at_ms IS NOT NULL AND closed_at_ms<?",
    )
    .run(now - 366 * day).changes;
}
export function readActiveHealthAlerts(
  db: DatabaseSync,
  source: string,
  activation: string,
  now: number,
): readonly HealthAlertSummary[] {
  return db
    .prepare(
      "SELECT id,code,opened_at_ms,last_seen_ms FROM arr_health_alerts WHERE instance_id=? AND activation_id=? AND closed_at_ms IS NULL ORDER BY opened_at_ms,id LIMIT 6",
    )
    .all(source, activation)
    .flatMap((r) => {
      const code = r.code as HealthAlertCode;
      if (
        typeof r.id !== "string" ||
        !healthAlertCodes.includes(code) ||
        typeof r.opened_at_ms !== "number" ||
        typeof r.last_seen_ms !== "number"
      )
        return [];
      return [
        {
          id: r.id,
          code,
          severity:
            code === "source-incident" ||
            code === "native-health-error" ||
            code === "storage-critical"
              ? ("critical" as const)
              : ("warning" as const),
          openedAtMs: r.opened_at_ms,
          lastSeenMs: r.last_seen_ms,
          stale: now - r.last_seen_ms > 120000,
        },
      ];
    });
}

/** Called inside the explicit source disable transaction. Access loss is an
 * interruption of observation, not a recovery of the native service. */
export function endHealthSourceObservation(
  db: DatabaseSync,
  source: string,
  now: number,
) {
  const has = (name: string) =>
    !!db
      .prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'")
      .get(name);
  if (has("arr_download_incidents"))
    endDownloadSourceObservation(db, source, now);
  endTransferConditionObservation(db, source, now);
  if (has("arr_health_trackers")) {
    db.prepare(
      "UPDATE arr_health_incidents SET closed_at_ms=max(opened_at_ms,?),resolution='activation-ended' WHERE instance_id=? AND closed_at_ms IS NULL",
    ).run(now, source);
    db.prepare("DELETE FROM arr_health_trackers WHERE instance_id=?").run(
      source,
    );
  }
  if (has("arr_health_alerts")) {
    db.prepare(
      `INSERT INTO arr_health_alert_events(alert_id,observed_at_ms,kind)
      SELECT id,max(last_seen_ms,?),'interrupted' FROM arr_health_alerts WHERE instance_id=? AND closed_at_ms IS NULL`,
    ).run(now, source);
    db.prepare(
      "UPDATE arr_health_alerts SET closed_at_ms=max(last_seen_ms,?),resolution='activation-ended' WHERE instance_id=? AND closed_at_ms IS NULL",
    ).run(now, source);
  }
}
