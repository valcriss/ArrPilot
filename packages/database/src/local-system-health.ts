import { readDeliveryStatistics } from "./local-notification-delivery.js";
import { readGlobalNotificationSummary } from "./local-notifications.js";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  signedInAdministrator,
} from "./arr-active-connection.js";
import type { LocalDatabaseHealth } from "./local-system-health-types.js";
/** Minimal local readiness proof. A failed native source or optional
 * notification/scheduler/backup does not make SQLite unreachable. */
export function readLocalReadinessUnderLease(file: string): boolean {
  return read(
    file,
    (db) =>
      db.prepare("PRAGMA journal_mode").get()?.journal_mode === "wal" &&
      db
        .prepare("SELECT 1 AS present FROM installation_settings WHERE id=1")
        .get()?.present === 1,
  );
}
/** Global aggregate is administrator-only, bound to the exact current MFA
 * browser session. No file paths, source names, keys or account records leave
 * the lease. A live read is evidence of SQLite accessibility, not a new
 * full integrity scan. */
export function readLocalSystemHealthUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
): LocalDatabaseHealth | null {
  if (
    typeof actor !== "string" ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(file, (db) => {
    const now = Date.now();
    if (!signedInAdministrator(db, actor, digest, now)) return null;
    return readAuthorizedLocalSystemHealth(db, actor, now);
  });
}
/** Internal projection only. Callers must establish the exact administrator MFA
 * authority inside the same SQLite transaction before invoking this helper. */
export function readAuthorizedLocalSystemHealth(
  db: DatabaseSync,
  actor: string,
  now: number,
): LocalDatabaseHealth | null {
  const aggregate = readAggregate(db, now);
  return aggregate
    ? {
        ...aggregate,
        notifications: readGlobalNotificationSummary(db, actor, now),
        notificationDelivery: readDeliveryStatistics(db),
      }
    : null;
}
function readAggregate(
  db: DatabaseSync,
  now: number,
): LocalDatabaseHealth | null {
  const pageSize = Number(db.prepare("PRAGMA page_size").get()?.page_size),
    pages = Number(db.prepare("PRAGMA page_count").get()?.page_count),
    free = Number(db.prepare("PRAGMA freelist_count").get()?.freelist_count);
  const count = (query: string) => Number(db.prepare(query).get()?.n);
  const allocatedBytes = pages * pageSize,
    reusableBytes = free * pageSize;
  if (
    ![allocatedBytes, reusableBytes].every(
      (v) => Number.isSafeInteger(v) && v >= 0,
    ) ||
    reusableBytes > allocatedBytes
  )
    return null;
  const draftCount = count("SELECT count(*) AS n FROM arr_instance_drafts");
  const rows = db
    .prepare(
      `SELECT i.id,latest.state,latest.observed_at_ms
     FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
     LEFT JOIN arr_health_observations latest ON latest.instance_id=i.id AND latest.activation_id=c.activation_id
       AND latest.slot=(SELECT max(o.slot) FROM arr_health_observations o WHERE o.instance_id=i.id AND o.activation_id=c.activation_id)
     WHERE i.is_enabled=1 AND i.kind IN ('radarr','sonarr') ORDER BY i.id LIMIT 101`,
    )
    .all();
  if (rows.length > 100) return null;
  const sources = {
    enabled: rows.length,
    drafts: draftCount,
    operational: 0,
    degraded: 0,
    unavailable: 0,
    maintenance: 0,
    unknown: 0,
  };
  for (const r of rows) {
    const state =
      typeof r.observed_at_ms === "number" &&
      now - r.observed_at_ms >= 0 &&
      now - r.observed_at_ms <= 60000
        ? r.state
        : "unknown";
    if (
      state === "operational" ||
      state === "degraded" ||
      state === "maintenance"
    )
      sources[state]++;
    else if (
      state === "unavailable" ||
      state === "auth-rejected" ||
      state === "incompatible"
    )
      sources.unavailable++;
    else sources.unknown++;
  }
  const activeAlerts =
    count(`SELECT count(*) AS n FROM arr_health_alerts a JOIN arr_instances i ON i.id=a.instance_id
     JOIN arr_instance_connections c ON c.instance_id=i.id AND c.activation_id=a.activation_id WHERE i.is_enabled=1 AND a.closed_at_ms IS NULL`);
  return {
    observedAtMs: now,
    database: {
      journalMode:
        db.prepare("PRAGMA journal_mode").get()?.journal_mode === "wal"
          ? "wal"
          : "other",
      allocatedBytes,
      reusableBytes,
      schemaMigrations: count(
        "SELECT count(*) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
      ),
    },
    sources,
    scheduler: {
      enabledRules: count(
        "SELECT count(*) AS n FROM arr_scheduled_search_rules WHERE status='enabled'",
      ),
      suspendedRules: count(
        "SELECT count(*) AS n FROM arr_scheduled_search_rules WHERE status='suspended'",
      ),
      claimedRuns: count(
        "SELECT count(*) AS n FROM arr_scheduled_search_runs WHERE state='claimed'",
      ),
    },
    activeAlerts,
    unresolvedCommands: count(
      "SELECT count(*) AS n FROM arr_command_intents WHERE state IN ('dispatching','outcome-unknown')",
    ),
  };
}
/** Internal operator metrics only. The caller must enforce the separate,
 * opt-in admitted transport and bearer authorization. No per-user/source identity leaves
 * this snapshot. This does not create or simulate a browser session. */
export function readLocalMetricsAggregateUnderLease(
  file: string,
  mode?: "production",
) {
  const statisticsTable =
    mode === "production"
      ? "arr_production_mcp_daily_statistics"
      : "arr_mcp_daily_statistics";
  return read(file, (db) => {
    const now = Date.now(),
      system = readAggregate(db, now);
    if (!system) return null;
    const day = Math.floor(now / 86400000) * 86400000;
    const stats = db
      .prepare(
        `SELECT coalesce(sum(calls),0) AS calls,coalesce(sum(errors),0) AS errors,coalesce(sum(latency_total_ms),0) AS latency FROM ${statisticsTable} WHERE day_start_ms=?`,
      )
      .get(day);
    const calls = Number(stats?.calls),
      errors = Number(stats?.errors),
      latency = Number(stats?.latency);
    if (
      ![calls, errors, latency].every(
        (v) => Number.isSafeInteger(v) && v >= 0,
      ) ||
      errors > calls
    )
      return null;
    return {
      system,
      mcpCallbacksToday: calls,
      mcpErrorsToday: errors,
      mcpMeanLatencyMsToday: calls ? latency / calls : null,
    };
  });
}
