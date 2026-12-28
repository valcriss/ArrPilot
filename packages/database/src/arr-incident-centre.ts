import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
  signedInAdministrator,
} from "./arr-active-connection.js";
import { readVisibleActivation } from "./arr-health-observation.js";
import { healthAlertCodes } from "./arr-health-alerts.js";
import type { HealthAlertCode } from "./arr-health-types.js";
import type {
  SourceIncident,
  SourceIncidentReport,
} from "./arr-incident-centre-types.js";
const day = 86400000,
  sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u,
  uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const time = (x: unknown): x is number =>
  typeof x === "number" &&
  Number.isSafeInteger(x) &&
  x > 0 &&
  x <= 8640000000000000;
const validCode = (x: unknown): x is HealthAlertCode =>
  typeof x === "string" && healthAlertCodes.includes(x as HealthAlertCode);
function project(
  r: Record<string, unknown>,
  now: number,
): SourceIncident | null {
  const {
    id,
    code,
    opened_at_ms: opened,
    last_seen_ms: last,
    acknowledged_at_ms: ack,
    closed_at_ms: closed,
    resolution,
  } = r;
  if (
    typeof id !== "string" ||
    !uuid.test(id) ||
    !validCode(code) ||
    !time(opened) ||
    !time(last) ||
    last < opened ||
    last > now ||
    !(ack === null || (time(ack) && ack >= opened && ack <= now)) ||
    !(closed === null || (time(closed) && closed >= last && closed <= now)) ||
    (closed === null
      ? resolution !== null
      : ![
          "observed-recovery",
          "observed-severity-change",
          "activation-ended",
          "restored",
        ].includes(String(resolution)))
  )
    return null;
  return {
    id,
    code,
    severity:
      code === "source-incident" ||
      code === "native-health-error" ||
      code === "storage-critical"
        ? "critical"
        : "warning",
    openedAtMs: opened,
    lastSeenMs: last,
    acknowledgedAtMs: ack,
    closedAtMs: closed,
    resolution: resolution as SourceIncident["resolution"],
    status:
      closed === null
        ? ack === null
          ? "open"
          : "acknowledged"
        : resolution === "observed-recovery"
          ? "resolved"
          : resolution === "observed-severity-change"
            ? "severity-changed"
            : "interrupted",
    stale: closed === null && now - last > 120000,
  };
}
/** Current activation only. Recurrence remains distinct episodes grouped by
 * code; a historical acknowledgement does not acknowledge the next episode. */
export function readSourceIncidentsUnderLease(
  file: string,
  actor: string,
  source: string,
  days: 1 | 7 | 30 | 365,
): SourceIncidentReport | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    ![1, 7, 30, 365].includes(days)
  )
    return null;
  return read(file, (db) =>
    readSourceIncidentsSnapshot(db, actor, source, days, Date.now()),
  );
}
/** Read in the caller's existing snapshot. */
export function readSourceIncidentsSnapshot(
  db: DatabaseSync,
  actor: string,
  source: string,
  days: 1 | 7 | 30 | 365,
  now: number,
): SourceIncidentReport | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    ![1, 7, 30, 365].includes(days) ||
    !time(now)
  )
    return null;
  const activation = readVisibleActivation(db, actor, source),
    from = now - days * day;
  if (!activation || !time(now) || from <= 0) return null;
  const where =
    "a.instance_id=? AND a.activation_id=? AND a.opened_at_ms<=? AND (a.closed_at_ms IS NULL OR a.closed_at_ms>=?)";
  const args = [source, activation, now, from] as const;
  const rows = db
    .prepare(
      `SELECT a.id,a.code,a.opened_at_ms,a.last_seen_ms,a.closed_at_ms,a.resolution,k.acknowledged_at_ms FROM arr_health_alerts a LEFT JOIN arr_health_alert_acknowledgements k ON k.alert_id=a.id WHERE ${where} ORDER BY (a.closed_at_ms IS NULL) DESC,a.opened_at_ms DESC,a.id LIMIT 100`,
    )
    .all(...args);
  const incidents = rows.map((r) => project(r, now));
  if (incidents.some((r) => r === null)) return null;
  const groups = db
    .prepare(
      `SELECT a.code,count(*) AS episodes,coalesce(sum(a.closed_at_ms IS NULL),0) AS open,coalesce(sum(a.closed_at_ms IS NULL AND k.alert_id IS NOT NULL),0) AS acknowledgedOpen FROM arr_health_alerts a LEFT JOIN arr_health_alert_acknowledgements k ON k.alert_id=a.id WHERE ${where} GROUP BY a.code ORDER BY a.code`,
    )
    .all(...args);
  const validGroups: SourceIncidentReport["groups"][number][] = [];
  for (const g of groups) {
    if (
      !validCode(g.code) ||
      typeof g.episodes !== "number" ||
      !Number.isSafeInteger(g.episodes) ||
      g.episodes < 1 ||
      typeof g.open !== "number" ||
      !Number.isSafeInteger(g.open) ||
      g.open < 0 ||
      g.open > g.episodes ||
      typeof g.acknowledgedOpen !== "number" ||
      !Number.isSafeInteger(g.acknowledgedOpen) ||
      g.acknowledgedOpen < 0 ||
      g.acknowledgedOpen > g.open
    )
      return null;
    validGroups.push({
      code: g.code,
      episodes: g.episodes,
      open: g.open,
      acknowledgedOpen: g.acknowledgedOpen,
    });
  }
  const total = validGroups.reduce((n, g) => n + g.episodes, 0);
  if (!Number.isSafeInteger(total) || rows.length !== Math.min(total, 100))
    return null;
  return {
    source,
    observedAtMs: now,
    days,
    fromMs: from,
    total,
    truncated: total > rows.length,
    incidents: incidents as SourceIncident[],
    groups: validGroups,
    basis: "retained-alert-episodes-current-activation",
  };
}
/** Acknowledge one still-open exact incident; no alert state, notification,
 * source configuration or native operation is modified. An administrator
 * must have a current MFA browser session and a current source grant. */
export function acknowledgeSourceIncidentUnderLease(
  file: string,
  actor: string,
  source: string,
  id: string,
  digest: Uint8Array,
): boolean {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    typeof id !== "string" ||
    !uuid.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  return write(file, (db) => {
    const now = Date.now();
    if (!time(now) || !signedInAdministrator(db, actor, digest, now))
      return false;
    const activation = readVisibleActivation(db, actor, source);
    if (!activation) return false;
    const row = db
      .prepare(
        "SELECT opened_at_ms,last_seen_ms FROM arr_health_alerts WHERE id=? AND instance_id=? AND activation_id=? AND closed_at_ms IS NULL",
      )
      .get(id, source, activation);
    if (
      !row ||
      !time(row.opened_at_ms) ||
      !time(row.last_seen_ms) ||
      row.opened_at_ms > row.last_seen_ms ||
      row.last_seen_ms > now
    )
      return false;
    db.prepare(
      "INSERT INTO arr_health_alert_acknowledgements(alert_id,actor_id,acknowledged_at_ms) VALUES(?,?,?) ON CONFLICT(alert_id) DO NOTHING",
    ).run(id, actor, now);
    const stored = db
      .prepare(
        "SELECT acknowledged_at_ms FROM arr_health_alert_acknowledgements WHERE alert_id=?",
      )
      .get(id);
    return (
      time(stored?.acknowledged_at_ms) &&
      stored.acknowledged_at_ms >= row.opened_at_ms &&
      stored.acknowledged_at_ms <= now
    );
  });
}
