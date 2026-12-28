import type { DatabaseSync } from "node:sqlite";
const day = 86400000;
const tableExists = (db: DatabaseSync) =>
  !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_scheduled_diagnostics' AND type='table'",
    )
    .get();
const expired =
  "(period='hour' AND captured_at_ms<?) OR (period='day' AND captured_at_ms<?)";
export function hasExpiredScheduledDiagnostics(db: DatabaseSync, now: number) {
  return (
    tableExists(db) &&
    !!db
      .prepare(
        "SELECT 1 FROM arr_scheduled_diagnostics WHERE " + expired + " LIMIT 1",
      )
      .get(now - 90 * day, now - 730 * day)
  );
}
export function pruneScheduledDiagnostics(db: DatabaseSync, now: number) {
  if (!tableExists(db)) return 0;
  return Number(
    db
      .prepare("DELETE FROM arr_scheduled_diagnostics WHERE " + expired)
      .run(now - 90 * day, now - 730 * day).changes,
  );
}
