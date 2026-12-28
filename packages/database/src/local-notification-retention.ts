import {
  expiredLibraryDailyObservations,
  pruneLibraryDailyObservations,
} from "./arr-library-daily-retention.js";
import {
  expiredTransferConditionEpisodes,
  pruneTransferConditionEpisodes,
} from "./arr-transfer-condition-episodes.js";
import {
  hasExpiredScheduledDiagnostics,
  pruneScheduledDiagnostics,
} from "./arr-scheduled-diagnostic-retention.js";
import type { DatabaseSync } from "node:sqlite";
import {
  withArrConnectionRead as read,
  withArrConnectionWrite as write,
} from "./arr-active-connection.js";

const retentionMs = 366 * 86400000;
const staleCalendarBinding = `NOT EXISTS (
  SELECT 1 FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
  WHERE c.instance_id=arr_calendar_scan_state.instance_id
  AND c.activation_id=arr_calendar_scan_state.activation_id AND i.is_enabled=1
)`;
const predicates = [
  ["arr_notification_events", "observed_at_ms<?"],
  ["arr_security_notifications", "observed_at_ms<?"],
  ["arr_account_security_notifications", "observed_at_ms<?"],
  ["arr_calendar_observations", "observed_at_ms<?"],
] as const;

/** Retire only old coverage cursors. Observation history has a separate
 * retention, and a live activation keeps its claim even after a long pause. */
export function retireCalendarScanBindings(
  db: DatabaseSync,
  source: string,
  activation: string,
) {
  db.prepare(
    "DELETE FROM arr_calendar_scan_state WHERE instance_id=? AND activation_id<>?",
  ).run(source, activation);
}

/** Runs even if collectors and delivery are disabled. The clean case opens
 * no write transaction; the predicates are rechecked under the WAL lease. */
export function maintainNotificationRetentionUnderLease(file: string) {
  const now = Date.now();
  if (!Number.isSafeInteger(now) || now < retentionMs) return null;
  const cutoff = now - retentionMs;
  const pending = read(
    file,
    (db) =>
      hasExpiredScheduledDiagnostics(db, now) ||
      expiredLibraryDailyObservations(db, now) ||
      expiredTransferConditionEpisodes(db, now) ||
      predicates.some(([table, predicate]) =>
        db
          .prepare(`SELECT 1 FROM ${table} WHERE ${predicate} LIMIT 1`)
          .get(cutoff),
      ) ||
      !!db
        .prepare(
          `SELECT 1 FROM arr_calendar_scan_state WHERE ${staleCalendarBinding} LIMIT 1`,
        )
        .get(),
  );
  if (!pending) return 0;
  return write(file, (db) => {
    let removed =
      pruneScheduledDiagnostics(db, now) +
      pruneLibraryDailyObservations(db, now) +
      pruneTransferConditionEpisodes(db, now);
    for (const [table, predicate] of predicates)
      removed += Number(
        db.prepare(`DELETE FROM ${table} WHERE ${predicate}`).run(cutoff)
          .changes,
      );
    removed += Number(
      db
        .prepare(
          `DELETE FROM arr_calendar_scan_state WHERE ${staleCalendarBinding}`,
        )
        .run().changes,
    );
    return removed;
  });
}
