import type { DatabaseSync } from "node:sqlite";
import type { z } from "zod";
import {
  fixtureRehearsedFilm,
  fixtureRehearsedSeries,
  maxFixtureRehearsedRows,
  type FixtureRehearsalCatalogue,
} from "../application/fixture-rehearsal-catalogue.js";

const maxStoredRows = 256;
const maxPayloadSize = 4096;
const namespacePattern = /^[a-f0-9]{64}$/u;

/** Use a disposable harness database, never the installation database. */
export function createSqliteFixtureRehearsalCatalogue(
  db: DatabaseSync,
): Required<FixtureRehearsalCatalogue> {
  return {
    ...createStore(
      db,
      "rehearsal_films",
      "tmdb_id",
      fixtureRehearsedFilm,
      (row) => row.tmdbId,
    ),
    series: createStore(
      db,
      "rehearsal_series",
      "tvdb_id",
      fixtureRehearsedSeries,
      (row) => row.tvdbId,
    ),
  };
}

function createStore<Row>(
  db: DatabaseSync,
  table: "rehearsal_films" | "rehearsal_series",
  column: "tmdb_id" | "tvdb_id",
  schema: z.ZodType<Row>,
  identity: (row: Row) => number,
): {
  read(namespace: string): Row[] | null;
  record(
    namespace: string,
    rows: readonly Row[],
  ): "recorded" | "duplicate" | "unavailable";
} {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${table} (
      scope TEXT NOT NULL CHECK (length(scope) = 64),
      ${column} INTEGER NOT NULL CHECK (${column} BETWEEN 1 AND 2147483647),
      json TEXT NOT NULL CHECK (length(CAST(json AS BLOB)) <= ${maxPayloadSize}),
      PRIMARY KEY (scope, ${column})
    ) STRICT, WITHOUT ROWID;
  `);
  const select = db.prepare(`
    SELECT ${column} AS id, json FROM ${table} WHERE scope = ?
    ORDER BY ${column} LIMIT ?
  `);
  const count = db.prepare(`SELECT count(*) AS total FROM ${table}`);
  const insert = db.prepare(`
    INSERT INTO ${table} (scope, ${column}, json) VALUES (?, ?, ?)
  `);
  function read(namespace: string): Row[] | null {
    if (!namespacePattern.test(namespace)) return null;
    const records = select.all(namespace, maxFixtureRehearsedRows + 1);
    if (records.length > maxFixtureRehearsedRows) return null;
    const items: Row[] = [];
    for (const { id, json } of records) {
      if (typeof json !== "string" || Buffer.byteLength(json) > maxPayloadSize)
        return null;
      const row = schema.safeParse(JSON.parse(json));
      if (!row.success || identity(row.data) !== id) return null;
      items.push(row.data);
    }
    return items;
  }
  return {
    read(namespace) {
      try {
        return read(namespace);
      } catch {
        return null;
      }
    },
    record(namespace, rows) {
      if (
        !namespacePattern.test(namespace) ||
        rows.length < 1 ||
        rows.length > maxFixtureRehearsedRows
      )
        return "unavailable";
      const parsed = rows.map((row) => schema.safeParse(row));
      if (parsed.some((row) => !row.success)) return "unavailable";
      const items = parsed.flatMap((row) => (row.success ? [row.data] : []));
      if (new Set(items.map(identity)).size !== items.length)
        return "duplicate";
      let begun = false;
      try {
        db.exec("BEGIN IMMEDIATE");
        begun = true;
        const existing = read(namespace);
        if (!existing) return "unavailable";
        const observed = new Set(existing.map(identity));
        if (items.some((row) => observed.has(identity(row))))
          return "duplicate";
        const total = count.get()?.total;
        if (
          typeof total !== "number" ||
          total + items.length > maxStoredRows ||
          existing.length + items.length > maxFixtureRehearsedRows
        )
          return "unavailable";
        for (const row of items)
          insert.run(namespace, identity(row), JSON.stringify(row));
        db.exec("COMMIT");
        begun = false;
        return "recorded";
      } catch {
        return "unavailable";
      } finally {
        if (begun) {
          try {
            db.exec("ROLLBACK");
          } catch {
            // No partial result is ever reported as a successful receipt.
          }
        }
      }
    },
  };
}
