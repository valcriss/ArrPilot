import type { DatabaseSync } from "node:sqlite";
export const libraryDayMs = 86400000;
export const libraryDayStart = (at: number) =>
  Math.floor(at / libraryDayMs) * libraryDayMs;

/** UTC calendar months, clamped to the last calendar day (including leap day). */
export function libraryMonthsBefore(at: number, months: number): number {
  const d = new Date(libraryDayStart(at));
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const end = new Date(d.getTime());
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(day, end.getUTCDate()));
  return d.getTime();
}
const exists = (db: DatabaseSync) =>
  !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE name='arr_library_daily_observations' AND type='table'",
    )
    .get();
export function expiredLibraryDailyObservations(
  db: DatabaseSync,
  now: number,
): boolean {
  return (
    exists(db) &&
    !!db
      .prepare(
        "SELECT 1 FROM arr_library_daily_observations WHERE day_start_ms<? LIMIT 1",
      )
      .get(libraryMonthsBefore(now, 24))
  );
}
export function pruneLibraryDailyObservations(
  db: DatabaseSync,
  now: number,
): number {
  if (!exists(db)) return 0;
  return Number(
    db
      .prepare(
        "DELETE FROM arr_library_daily_observations WHERE day_start_ms<?",
      )
      .run(libraryMonthsBefore(now, 24)).changes,
  );
}
