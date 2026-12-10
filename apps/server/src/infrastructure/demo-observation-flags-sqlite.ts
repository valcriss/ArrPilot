import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import {
  demoObservationFlagLimit,
  demoObservationIdPattern,
  demoObservationOwnerLimit,
  nextDemoObservationFlags,
  type DemoObservationFlagStore,
  type DemoObservationFlags,
} from "../application/demo-observation-flags.js";

function decode(row: Record<string, SQLOutputValue>): DemoObservationFlags {
  const { generation, ids } = row;
  if (
    typeof generation !== "number" ||
    !Number.isSafeInteger(generation) ||
    generation < 0 ||
    typeof ids !== "string" ||
    ids.length > 46 * demoObservationFlagLimit + 2
  )
    throw new Error("Invalid demo observation flags");
  const parsed: unknown = JSON.parse(ids);
  if (
    !Array.isArray(parsed) ||
    parsed.length > demoObservationFlagLimit ||
    parsed.some(
      (id: unknown) =>
        typeof id !== "string" || !demoObservationIdPattern.test(id),
    ) ||
    new Set(parsed).size !== parsed.length
  )
    throw new Error("Invalid demo observation flag ids");
  return { generation, read: new Set<string>(parsed) };
}

/** For an explicitly provided disposable fixture database, never the main store. */
export function createSqliteDemoObservationFlagStore(
  database: DatabaseSync,
): DemoObservationFlagStore {
  database.exec(`
    CREATE TABLE IF NOT EXISTS demo_observation_flags (
      owner TEXT PRIMARY KEY NOT NULL,
      generation INTEGER NOT NULL CHECK (generation >= 0),
      ids TEXT NOT NULL
    ) STRICT, WITHOUT ROWID;
  `);
  const select = database.prepare(
    "SELECT generation, ids FROM demo_observation_flags WHERE owner = ?",
  );
  const count = database.prepare(
    "SELECT COUNT(*) AS count FROM demo_observation_flags",
  );
  const write = database.prepare(`
    INSERT INTO demo_observation_flags (owner, generation, ids) VALUES (?, ?, ?)
    ON CONFLICT (owner) DO UPDATE SET generation = excluded.generation, ids = excluded.ids
  `);
  function read(owner: string) {
    const row = select.get(owner);
    return row === undefined ? undefined : decode(row);
  }
  return {
    load(owner) {
      try {
        return read(owner);
      } catch {
        return null;
      }
    },
    mark(owner, generation, ids) {
      let begun = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        begun = true;
        const current = read(owner);
        const size = current === undefined ? count.get()?.count : 0;
        const next =
          typeof size === "number" && size < demoObservationOwnerLimit
            ? nextDemoObservationFlags(current, generation, ids)
            : null;
        if (next !== null)
          write.run(owner, generation, JSON.stringify([...next.read]));
        database.exec("COMMIT");
        return next !== null;
      } catch {
        if (begun) {
          try {
            database.exec("ROLLBACK");
          } catch {
            // Unavailable storage is never reported as a successful mark.
          }
        }
        return false;
      }
    },
  };
}
