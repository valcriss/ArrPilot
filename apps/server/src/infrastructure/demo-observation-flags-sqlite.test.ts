import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { createSqliteDemoObservationFlagStore } from "./demo-observation-flags-sqlite.js";

const flag = (i: number) => i.toString(36).padStart(43, "0");

test("latest flags survive reopening, stay per account and cannot revive an earlier pair", () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-flags-test-"));
  const file = join(directory, "fixture.sqlite");
  try {
    {
      using db = new DatabaseSync(file);
      using concurrent = new DatabaseSync(file);
      const store = createSqliteDemoObservationFlagStore(db);
      const second = createSqliteDemoObservationFlagStore(concurrent);
      expect(store.load("admin")).toBeUndefined();
      expect(store.mark("admin", 3, [flag(0), flag(1)])).toBe(true);
      expect(store.load("observer")).toBeUndefined();
      expect(second.mark("admin", 3, [flag(1), flag(2)])).toBe(true);
      expect(second.mark("observer", 3, [flag(7)])).toBe(true);
      db.exec("BEGIN IMMEDIATE");
      expect(second.mark("admin", 4, [flag(3)])).toBe(false);
      expect(db.isTransaction).toBe(true);
      db.exec("ROLLBACK");
    }
    {
      using db = new DatabaseSync(file);
      const store = createSqliteDemoObservationFlagStore(db);
      expect(store.load("admin")).toEqual({
        generation: 3,
        read: new Set([flag(0), flag(1), flag(2)]),
      });
      expect(store.load("observer")).toEqual({
        generation: 3,
        read: new Set([flag(7)]),
      });
      expect(store.mark("admin", 4, [flag(3)])).toBe(true);
      expect(store.mark("admin", 3, [flag(2)])).toBe(false);
      expect(store.load("admin")).toEqual({
        generation: 4,
        read: new Set([flag(3)]),
      });
      expect(
        db
          .prepare(
            "SELECT owner, generation, ids FROM demo_observation_flags ORDER BY owner",
          )
          .all(),
      ).toEqual([
        { owner: "admin", generation: 4, ids: JSON.stringify([flag(3)]) },
        { owner: "observer", generation: 3, ids: JSON.stringify([flag(7)]) },
      ]);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("capacity, corrupt data and an unavailable connection never leave a partial batch", () => {
  const db = new DatabaseSync(":memory:");
  const store = createSqliteDemoObservationFlagStore(db);
  try {
    const filled = Array.from({ length: 2047 }, (_, index) => flag(index));
    expect(store.mark("admin", 2, filled)).toBe(true);
    expect(store.mark("admin", 2, [flag(2047), flag(2048)])).toBe(false);
    expect(store.load("admin")?.read).toEqual(new Set(filled));
    expect(store.mark("admin", 2, [flag(2047)])).toBe(true);
    for (let index = 0; index < 7; index++)
      expect(store.mark("other-" + index, 2, [flag(0)])).toBe(true);
    expect(store.mark("ninth", 2, [flag(0)])).toBe(false);
    db.prepare(
      "UPDATE demo_observation_flags SET ids = ? WHERE owner = 'admin'",
    ).run("bad-json");
    expect(store.load("admin")).toBeNull();
    expect(store.mark("admin", 3, [flag(0)])).toBe(false);
    expect(db.isTransaction).toBe(false);
  } finally {
    db.close();
  }
  expect(store.load("admin")).toBeNull();
  expect(store.mark("admin", 2, [flag(0)])).toBe(false);
});
