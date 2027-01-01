import type { CustomSourceReadAuthorization } from "./web-business-role-contract.mjs";
import { hasTransferConditionEpisodes } from "./arr-transfer-condition-episodes.js";
import { downloadIncidentCodes } from "./arr-download-incidents.js";
import type { DownloadIncidentCode } from "./arr-incident-centre-types.js";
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
  SourceIncidentFilter,
} from "./arr-incident-centre-types.js";
const day = 86400000,
  sourcePattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u,
  uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const time = (x: unknown): x is number =>
  typeof x === "number" &&
  Number.isSafeInteger(x) &&
  x > 0 &&
  x <= 8640000000000000;
const validCode = (x: unknown): x is HealthAlertCode | DownloadIncidentCode =>
  typeof x === "string" &&
  (healthAlertCodes.includes(x as HealthAlertCode) ||
    downloadIncidentCodes.includes(x as DownloadIncidentCode));
const statuses = [
  "open",
  "acknowledged",
  "resolved",
  "severity-changed",
  "interrupted",
  "condition-ended",
];
function validFilter(f: unknown): f is SourceIncidentFilter | undefined {
  if (f === undefined) return true;
  if (!f || typeof f !== "object" || Array.isArray(f)) return false;
  const r = f as Record<string, unknown>;
  return (
    Object.keys(r).every((k) =>
      ["code", "severity", "status", "scope"].includes(k),
    ) &&
    (r.code === undefined || validCode(r.code)) &&
    (r.severity === undefined ||
      (typeof r.severity === "string" &&
        ["warning", "critical"].includes(r.severity))) &&
    (r.status === undefined ||
      (typeof r.status === "string" && statuses.includes(r.status))) &&
    (r.scope === undefined || r.scope === "source" || r.scope === "transfer")
  );
}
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
    last_observed_count: lastCount,
    incident_scope: scope,
  } = r;
  const download =
    typeof code === "string" &&
    downloadIncidentCodes.includes(code as DownloadIncidentCode);
  if (
    typeof id !== "string" ||
    !uuid.test(id) ||
    !validCode(code) ||
    (scope !== "source" && scope !== "transfer") ||
    (scope === "transfer" && (!download || lastCount !== 1)) ||
    (download
      ? !(
          typeof lastCount === "number" &&
          Number.isInteger(lastCount) &&
          lastCount >= 1 &&
          lastCount <= 25
        )
      : lastCount !== null) ||
    !time(opened) ||
    !time(last) ||
    last < opened ||
    last > now ||
    !(ack === null || (time(ack) && ack >= opened && ack <= now)) ||
    !(closed === null || (time(closed) && closed >= last && closed <= now)) ||
    (closed === null
      ? resolution !== null
      : !(
          download
            ? ["condition-not-observed", "activation-ended", "restored"]
            : [
                "observed-recovery",
                "observed-severity-change",
                "activation-ended",
                "restored",
              ]
        ).includes(String(resolution)))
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
    ...(download ? { lastObservedCount: lastCount as number } : {}),
    ...(scope === "transfer" ? { scope: "transfer" as const } : {}),
    closedAtMs: closed,
    resolution: resolution as SourceIncident["resolution"],
    status:
      closed === null
        ? ack === null
          ? "open"
          : "acknowledged"
        : resolution === "condition-not-observed"
          ? "condition-ended"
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
  filter?: SourceIncidentFilter,
  customRead?: CustomSourceReadAuthorization,
): SourceIncidentReport | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    ![1, 7, 30, 365].includes(days) ||
    !validFilter(filter)
  )
    return null;
  return read(file, (db) =>
    readSourceIncidentsSnapshot(
      db,
      actor,
      source,
      days,
      Date.now(),
      filter,
      customRead,
    ),
  );
}
/** Read in the caller's existing snapshot. */
export function readSourceIncidentsSnapshot(
  db: DatabaseSync,
  actor: string,
  source: string,
  days: 1 | 7 | 30 | 365,
  now: number,
  filter?: SourceIncidentFilter,
  customRead?: CustomSourceReadAuthorization,
): SourceIncidentReport | null {
  if (
    typeof actor !== "string" ||
    typeof source !== "string" ||
    !sourcePattern.test(source) ||
    ![1, 7, 30, 365].includes(days) ||
    !time(now) ||
    !validFilter(filter)
  )
    return null;
  const activation = readVisibleActivation(
      db,
      actor,
      source,
      ["diagnostics:read", "health:read", "downloads:read", "history:read"],
      customRead,
    ),
    from = now - days * day;
  if (!activation || !time(now) || from <= 0) return null;
  const where =
    "a.instance_id=? AND a.activation_id=? AND a.opened_at_ms<=? AND (a.closed_at_ms IS NULL OR a.closed_at_ms>=?)";
  const transfer = hasTransferConditionEpisodes(db);
  const union = `WITH raw_episodes AS (
    SELECT a.id,a.code,a.opened_at_ms,a.last_seen_ms,a.closed_at_ms,a.resolution,k.acknowledged_at_ms,NULL AS last_observed_count,'source' AS incident_scope
      FROM arr_health_alerts a LEFT JOIN arr_health_alert_acknowledgements k ON k.alert_id=a.id WHERE ${where}
    UNION ALL
    SELECT a.id,a.code,a.opened_at_ms,a.last_seen_ms,a.closed_at_ms,a.resolution,a.acknowledged_at_ms,a.last_observed_count,'source' AS incident_scope
      FROM arr_download_incidents a WHERE ${where}
    ${transfer ? `UNION ALL SELECT a.id,a.code,a.opened_at_ms,a.last_seen_ms,a.closed_at_ms,a.resolution,a.acknowledged_at_ms,1 AS last_observed_count,'transfer' AS incident_scope FROM arr_transfer_condition_episodes a WHERE ${where}` : ""}
  ), episodes AS (
    SELECT * FROM raw_episodes WHERE (? IS NULL OR incident_scope=?) AND (? IS NULL OR code=?) AND
    (? IS NULL OR CASE WHEN code IN ('source-incident','native-health-error','storage-critical') THEN 'critical' ELSE 'warning' END=?) AND
    (? IS NULL OR CASE WHEN closed_at_ms IS NULL THEN CASE WHEN acknowledged_at_ms IS NULL THEN 'open' ELSE 'acknowledged' END
      WHEN resolution='condition-not-observed' THEN 'condition-ended' WHEN resolution='observed-recovery' THEN 'resolved'
      WHEN resolution='observed-severity-change' THEN 'severity-changed' ELSE 'interrupted' END=?)
  )`;
  const args = [
    source,
    activation,
    now,
    from,
    source,
    activation,
    now,
    from,
    ...(transfer ? [source, activation, now, from] : []),
    filter?.scope ?? null,
    filter?.scope ?? null,
    filter?.code ?? null,
    filter?.code ?? null,
    filter?.severity ?? null,
    filter?.severity ?? null,
    filter?.status ?? null,
    filter?.status ?? null,
  ] as const;
  const rows = db
    .prepare(
      union +
        " SELECT * FROM episodes ORDER BY (closed_at_ms IS NULL) DESC,opened_at_ms DESC,id LIMIT 100",
    )
    .all(...args);
  const incidents = rows.map((r) => project(r, now));
  if (
    incidents.some((r) => r === null) ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    return null;
  const groups = db
    .prepare(
      union +
        " SELECT code,count(*) AS episodes,coalesce(sum(closed_at_ms IS NULL),0) AS open,coalesce(sum(closed_at_ms IS NULL AND acknowledged_at_ms IS NOT NULL),0) AS acknowledgedOpen FROM episodes GROUP BY code ORDER BY code",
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
    ...(filter !== undefined ? { filter } : {}),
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
    const rows = db
      .prepare(
        `SELECT opened_at_ms,last_seen_ms,'health' AS type FROM arr_health_alerts WHERE id=? AND instance_id=? AND activation_id=? AND closed_at_ms IS NULL
      UNION ALL SELECT opened_at_ms,last_seen_ms,'download' AS type FROM arr_download_incidents WHERE id=? AND instance_id=? AND activation_id=? AND closed_at_ms IS NULL
      ${hasTransferConditionEpisodes(db) ? "UNION ALL SELECT opened_at_ms,last_seen_ms,'transfer' AS type FROM arr_transfer_condition_episodes WHERE id=? AND instance_id=? AND activation_id=? AND closed_at_ms IS NULL" : ""}`,
      )
      .all(
        id,
        source,
        activation,
        id,
        source,
        activation,
        ...(hasTransferConditionEpisodes(db) ? [id, source, activation] : []),
      );
    if (rows.length !== 1) return false;
    const row = rows[0];
    if (
      !row ||
      !time(row.opened_at_ms) ||
      !time(row.last_seen_ms) ||
      row.opened_at_ms > row.last_seen_ms ||
      row.last_seen_ms > now
    )
      return false;
    if (row.type === "transfer") {
      db.prepare(
        "UPDATE arr_transfer_condition_episodes SET acknowledged_at_ms=?,actor_id=? WHERE id=? AND acknowledged_at_ms IS NULL AND closed_at_ms IS NULL",
      ).run(now, actor, id);
    } else if (row.type === "download") {
      db.prepare(
        "UPDATE arr_download_incidents SET acknowledged_at_ms=?,actor_id=? WHERE id=? AND acknowledged_at_ms IS NULL AND closed_at_ms IS NULL",
      ).run(now, actor, id);
    } else {
      db.prepare(
        "INSERT INTO arr_health_alert_acknowledgements(alert_id,actor_id,acknowledged_at_ms) VALUES(?,?,?) ON CONFLICT(alert_id) DO NOTHING",
      ).run(id, actor, now);
    }
    const stored =
      row.type === "transfer"
        ? db
            .prepare(
              "SELECT acknowledged_at_ms FROM arr_transfer_condition_episodes WHERE id=?",
            )
            .get(id)
        : row.type === "download"
          ? db
              .prepare(
                "SELECT acknowledged_at_ms FROM arr_download_incidents WHERE id=?",
              )
              .get(id)
          : db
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
