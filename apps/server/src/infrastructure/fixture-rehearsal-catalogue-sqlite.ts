import type { DatabaseSync } from "node:sqlite";
import type { z } from "zod";
import {
  fixtureRehearsedFilm,
  fixtureRehearsedSeries,
  maxFixtureRehearsedRows,
  type FixtureRehearsalCatalogue,
  type FixtureRehearsalReplayStore,
} from "../application/fixture-rehearsal-catalogue.js";

const maxStoredRows = 256;
const maxPayloadSize = 4096;
const maxReceiptSize = 96 * 1024;
const namespacePattern = /^[a-f0-9]{64}$/u;

/** Use a disposable harness database, never the installation database. */
export function createSqliteFixtureRehearsalCatalogue(
  db: DatabaseSync,
): FixtureRehearsalCatalogue &
  Required<
    Pick<
      FixtureRehearsalCatalogue,
      "series" | "recordCollection" | "replayCollection"
    >
  > {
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
  replayCollection(
    namespace: string,
    operation: string,
  ): import("../application/fixture-rehearsal-catalogue.js").FixtureRehearsalReplay<unknown>;
  recordCollection(
    namespace: string,
    operation: string,
    rows: readonly Row[],
    receipt: unknown,
  ): "recorded" | "duplicate" | "unavailable";
} & FixtureRehearsalReplayStore<Row> {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${table} (
      scope TEXT NOT NULL CHECK (length(scope) = 64),
      ${column} INTEGER NOT NULL CHECK (${column} BETWEEN 1 AND 2147483647),
      json TEXT NOT NULL CHECK (length(CAST(json AS BLOB)) <= ${maxPayloadSize}),
      PRIMARY KEY (scope, ${column})
    ) STRICT, WITHOUT ROWID;
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${table}_operations (
      scope TEXT NOT NULL CHECK (length(scope) = 64),
      operation TEXT NOT NULL CHECK (length(operation) = 64),
      item_id INTEGER NOT NULL,
      PRIMARY KEY (scope, operation),
      UNIQUE (scope, item_id),
      FOREIGN KEY (scope, item_id) REFERENCES ${table}(scope, ${column})
    ) STRICT, WITHOUT ROWID;
  `);
  const selectOperation = db.prepare(`
    SELECT o.item_id AS id, r.json FROM ${table}_operations o
    LEFT JOIN ${table} r ON r.scope = o.scope AND r.${column} = o.item_id
    WHERE o.scope = ? AND o.operation = ?
  `);
  const insertOperation = db.prepare(`
    INSERT INTO ${table}_operations (scope, operation, item_id) VALUES (?, ?, ?)
  `);
  if (table === "rehearsal_films")
    db.exec(`
    CREATE TABLE IF NOT EXISTS rehearsal_collection_receipts (
      scope TEXT NOT NULL CHECK (length(scope) = 64),
      operation TEXT NOT NULL CHECK (length(operation) = 64),
      json TEXT NOT NULL CHECK (length(CAST(json AS BLOB)) <= ${maxReceiptSize}),
      PRIMARY KEY (scope, operation)
    ) STRICT, WITHOUT ROWID;
  `);
  const selectReceipt =
    table === "rehearsal_films" &&
    db.prepare(`
    SELECT json FROM rehearsal_collection_receipts WHERE scope = ? AND operation = ?
  `);
  const insertReceipt =
    table === "rehearsal_films" &&
    db.prepare(`
    INSERT INTO rehearsal_collection_receipts (scope, operation, json) VALUES (?, ?, ?)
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
  function record(
    namespace: string,
    rows: readonly Row[],
    operation?: string,
    receipt?: { operation: string; json: string },
  ): "recorded" | "duplicate" | "unavailable" {
    if (
      !namespacePattern.test(namespace) ||
      rows.length < 1 ||
      rows.length > maxFixtureRehearsedRows ||
      (operation !== undefined &&
        (!namespacePattern.test(operation) || rows.length !== 1))
    )
      return "unavailable";
    const parsed = rows.map((row) => schema.safeParse(row));
    if (parsed.some((row) => !row.success)) return "unavailable";
    const items = parsed.flatMap((row) => (row.success ? [row.data] : []));
    if (new Set(items.map(identity)).size !== items.length) return "duplicate";
    let begun = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      begun = true;
      if (operation !== undefined) {
        const previous = selectOperation.get(namespace, operation);
        if (previous) {
          if (
            previous.id !== identity(items[0] as Row) ||
            previous.json !== JSON.stringify(items[0])
          )
            return "unavailable";
          return "recorded";
        }
      }
      if (receipt) {
        if (!selectReceipt || !insertReceipt) return "unavailable";
        const previous = selectReceipt.get(namespace, receipt.operation);
        if (previous)
          return previous.json === receipt.json ? "recorded" : "unavailable";
      }
      const existing = read(namespace);
      if (!existing) return "unavailable";
      const observed = new Set(existing.map(identity));
      if (items.some((row) => observed.has(identity(row)))) return "duplicate";
      const total = count.get()?.total;
      if (
        typeof total !== "number" ||
        total + items.length > maxStoredRows ||
        existing.length + items.length > maxFixtureRehearsedRows
      )
        return "unavailable";
      for (const row of items)
        insert.run(namespace, identity(row), JSON.stringify(row));
      if (operation !== undefined)
        insertOperation.run(namespace, operation, identity(items[0] as Row));
      if (receipt && insertReceipt)
        insertReceipt.run(namespace, receipt.operation, receipt.json);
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
  }
  return {
    read(namespace) {
      try {
        return read(namespace);
      } catch {
        return null;
      }
    },
    record,
    recordOnce(namespace, operation, row) {
      return record(namespace, [row], operation);
    },
    recordCollection(namespace, operation, rows, receipt) {
      if (!namespacePattern.test(operation)) return "unavailable";
      try {
        const json = JSON.stringify(receipt);
        if (!json || Buffer.byteLength(json) > maxReceiptSize)
          return "unavailable";
        return record(namespace, rows, undefined, { operation, json });
      } catch {
        return "unavailable";
      }
    },
    replayCollection(namespace, operation) {
      if (
        !selectReceipt ||
        !namespacePattern.test(namespace) ||
        !namespacePattern.test(operation)
      )
        return { state: "unavailable" };
      try {
        const previous = selectReceipt.get(namespace, operation);
        if (!previous) return { state: "absent" };
        if (
          typeof previous.json !== "string" ||
          Buffer.byteLength(previous.json) > maxReceiptSize
        )
          return { state: "unavailable" };
        return { state: "recorded", row: JSON.parse(previous.json) as unknown };
      } catch {
        return { state: "unavailable" };
      }
    },
    replay(namespace, operation) {
      if (
        !namespacePattern.test(namespace) ||
        !namespacePattern.test(operation)
      )
        return { state: "unavailable" };
      try {
        const previous = selectOperation.get(namespace, operation);
        if (!previous) return { state: "absent" };
        if (
          typeof previous.json !== "string" ||
          Buffer.byteLength(previous.json) > maxPayloadSize
        )
          return { state: "unavailable" };
        const row = schema.safeParse(JSON.parse(previous.json));
        if (!row.success || identity(row.data) !== previous.id)
          return { state: "unavailable" };
        return { state: "recorded", row: row.data };
      } catch {
        return { state: "unavailable" };
      }
    },
  };
}
