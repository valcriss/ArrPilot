import type { DatabaseSync } from "node:sqlite";
import {
  fixtureRehearsedFilm,
  maxFixtureRehearsedFilms,
  type FixtureRehearsalCatalogue,
  type FixtureRehearsedFilm,
} from "../application/fixture-rehearsal-catalogue.js";

const maxStoredFilms = 256;
const maxPayloadSize = 4096;
const namespacePattern = /^[a-f0-9]{64}$/u;

/** Use a disposable harness database, never the installation database. */
export function createSqliteFixtureRehearsalCatalogue(
  db: DatabaseSync,
): FixtureRehearsalCatalogue {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rehearsal_films (
      scope TEXT NOT NULL CHECK (length(scope) = 64),
      tmdb_id INTEGER NOT NULL CHECK (tmdb_id BETWEEN 1 AND 2147483647),
      json TEXT NOT NULL CHECK (length(CAST(json AS BLOB)) <= ${maxPayloadSize}),
      PRIMARY KEY (scope, tmdb_id)
    ) STRICT, WITHOUT ROWID;
  `);
  const select = db.prepare(`
    SELECT tmdb_id, json FROM rehearsal_films WHERE scope = ?
    ORDER BY tmdb_id LIMIT ?
  `);
  const count = db.prepare("SELECT count(*) AS total FROM rehearsal_films");
  const insert = db.prepare(`
    INSERT INTO rehearsal_films (scope, tmdb_id, json) VALUES (?, ?, ?)
  `);
  function read(namespace: string): FixtureRehearsedFilm[] | null {
    if (!namespacePattern.test(namespace)) return null;
    const records = select.all(namespace, maxFixtureRehearsedFilms + 1);
    if (records.length > maxFixtureRehearsedFilms) return null;
    const films: FixtureRehearsedFilm[] = [];
    for (const { tmdb_id, json } of records) {
      if (typeof json !== "string" || Buffer.byteLength(json) > maxPayloadSize)
        return null;
      const row = fixtureRehearsedFilm.safeParse(JSON.parse(json));
      if (!row.success || row.data.tmdbId !== tmdb_id) return null;
      films.push(row.data);
    }
    return films;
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
        rows.length > maxFixtureRehearsedFilms
      )
        return "unavailable";
      const parsed = rows.map((row) => fixtureRehearsedFilm.safeParse(row));
      if (parsed.some((row) => !row.success)) return "unavailable";
      const films = parsed.flatMap((row) => (row.success ? [row.data] : []));
      if (new Set(films.map(({ tmdbId }) => tmdbId)).size !== films.length)
        return "duplicate";
      let begun = false;
      try {
        db.exec("BEGIN IMMEDIATE");
        begun = true;
        const existing = read(namespace);
        if (!existing) return "unavailable";
        const observed = new Set(existing.map(({ tmdbId }) => tmdbId));
        if (films.some(({ tmdbId }) => observed.has(tmdbId)))
          return "duplicate";
        const total = count.get()?.total;
        if (
          typeof total !== "number" ||
          total + films.length > maxStoredFilms ||
          existing.length + films.length > maxFixtureRehearsedFilms
        )
          return "unavailable";
        for (const row of films)
          insert.run(namespace, row.tmdbId, JSON.stringify(row));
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
