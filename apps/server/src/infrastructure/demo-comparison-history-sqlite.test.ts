import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DemoComparison } from "@arrpilot/core";
import { expect, test } from "vitest";
import { createSqliteDemoComparisonHistoryStore } from "./demo-comparison-history-sqlite.js";

const summary = (generation: number): DemoComparison => ({
  generation,
  checkedAt: "2026-12-10T09:00:00.000Z",
  sources: [
    { id: "sonarr-east", counts: { changes: 0, files: generation } },
    { id: "radarr-west", counts: null },
  ],
});

test("rotates complete aggregate rows and reopens without account or media data", () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-history-test-"));
  const file = join(directory, "fixture.sqlite");
  try {
    {
      using db = new DatabaseSync(file);
      using concurrent = new DatabaseSync(file);
      const store = createSqliteDemoComparisonHistoryStore(db);
      const second = createSqliteDemoComparisonHistoryStore(concurrent);
      expect(store.read()).toEqual([]);
      for (let generation = 1; generation <= 6; generation++)
        expect(store.record(summary(generation))).toBe(true);
      expect(
        second.record({ ...summary(6), sources: summary(1).sources }),
      ).toBe(false);
      expect(second.record(summary(1))).toBe(false);
      db.exec("BEGIN EXCLUSIVE");
      expect(second.read()).toBeNull();
      expect(second.record(summary(7))).toBe(false);
      expect(db.isTransaction).toBe(true);
      db.exec("ROLLBACK");
    }
    {
      using db = new DatabaseSync(file);
      const store = createSqliteDemoComparisonHistoryStore(db);
      expect(store.read()).toEqual([6, 5, 4, 3, 2].map(summary));
      const rows = db
        .prepare(
          "SELECT * FROM demo_comparison_history ORDER BY generation DESC",
        )
        .all();
      expect(rows).toEqual(
        [6, 5, 4, 3, 2].map((generation) => ({
          generation,
          checked_at: summary(generation).checkedAt,
          sources: JSON.stringify(summary(generation).sources),
        })),
      );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("invalid or closed storage fails closed without a partial write", () => {
  const db = new DatabaseSync(":memory:");
  const store = createSqliteDemoComparisonHistoryStore(db);
  try {
    expect(store.record(summary(1))).toBe(true);
    expect(store.record({ ...summary(2), sources: [] })).toBe(false);
    expect(store.read()).toEqual([summary(1)]);
    db.exec("UPDATE demo_comparison_history SET sources = '[]'");
    expect(store.read()).toBeNull();
    expect(store.record(summary(2))).toBe(false);
    expect(db.isTransaction).toBe(false);
    expect(
      db.prepare("SELECT generation FROM demo_comparison_history").all(),
    ).toEqual([{ generation: 1 }]);
  } finally {
    db.close();
  }
  expect(store.read()).toBeNull();
  expect(store.record(summary(3))).toBe(false);
});
