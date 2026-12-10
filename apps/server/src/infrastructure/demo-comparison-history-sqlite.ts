import type { DatabaseSync } from "node:sqlite";
import {
  demoComparisonHistoryLimit,
  maxDemoSources,
  readDemoComparisonHistory,
} from "@arrpilot/core";
import type { DemoComparisonHistoryStore } from "../application/demo-comparison-history.js";

// A row is one complete comparison. Each source uses under 128 ASCII bytes.
const maxSourceSummarySize = maxDemoSources * 128 + 2;

/** Opt-in fixture only. No account data, titles, or raw observations. */
export function createSqliteDemoComparisonHistoryStore(
  database: DatabaseSync,
): DemoComparisonHistoryStore {
  database.exec(`
    CREATE TABLE IF NOT EXISTS demo_comparison_history (
      generation INTEGER PRIMARY KEY CHECK (generation > 0),
      checked_at TEXT NOT NULL CHECK (length(checked_at) <= 32),
      sources TEXT NOT NULL CHECK (length(sources) <= ${maxSourceSummarySize})
    ) STRICT, WITHOUT ROWID;
  `);
  const select = database.prepare(`
    SELECT generation, checked_at, sources FROM demo_comparison_history
    ORDER BY generation DESC LIMIT ?
  `);
  const insert = database.prepare(`
    INSERT INTO demo_comparison_history (generation, checked_at, sources)
    VALUES (?, ?, ?)
  `);
  const prune = database.prepare(`
    DELETE FROM demo_comparison_history WHERE generation IN (
      SELECT generation FROM demo_comparison_history
      ORDER BY generation DESC LIMIT -1 OFFSET ?
    )
  `);
  function read() {
    const rows = select.all(demoComparisonHistoryLimit + 1);
    if (rows.length > demoComparisonHistoryLimit) return null;
    return readDemoComparisonHistory(
      rows.map(({ generation, checked_at, sources }) => {
        if (
          typeof sources !== "string" ||
          sources.length > maxSourceSummarySize
        )
          throw new Error("Invalid demo comparison summary");
        return {
          generation,
          checkedAt: checked_at,
          sources: JSON.parse(sources) as unknown,
        };
      }),
    );
  }
  return {
    read() {
      try {
        return read();
      } catch {
        return null;
      }
    },
    record(entry) {
      const row = readDemoComparisonHistory([entry])?.[0];
      if (row === undefined) return false;
      let begun = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        begun = true;
        const current = read();
        if (current === null || (current[0]?.generation ?? 0) >= row.generation)
          return false;
        insert.run(row.generation, row.checkedAt, JSON.stringify(row.sources));
        prune.run(demoComparisonHistoryLimit);
        database.exec("COMMIT");
        begun = false;
        return true;
      } catch {
        return false;
      } finally {
        if (begun) {
          try {
            database.exec("ROLLBACK");
          } catch {
            // An unavailable database never reports a successful write.
          }
        }
      }
    },
  };
}
