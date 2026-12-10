import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { createSqliteDemoDigestOccurrenceStore } from "./demo-digest-occurrence-sqlite.js";

const at = (index: number) =>
  new Date(Date.UTC(2026, 11, 14, 6, 45, index)).toISOString();

test("an isolated store retains only unique per-owner occurrence identities across reopen", () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-digest-test-"));
  const file = join(directory, "fixture.sqlite");
  try {
    {
      using db = new DatabaseSync(file);
      using concurrent = new DatabaseSync(file);
      const store = createSqliteDemoDigestOccurrenceStore(db);
      const second = createSqliteDemoDigestOccurrenceStore(concurrent);
      expect(store.claim("admin", at(0))).toBe("created");
      expect(second.claim("admin", at(0))).toBe("already-simulated");
      db.exec("BEGIN IMMEDIATE");
      expect(second.claim("observer", at(0))).toBe("unavailable");
      expect(db.isTransaction).toBe(true);
      db.exec("ROLLBACK");
    }
    {
      using db = new DatabaseSync(file);
      const store = createSqliteDemoDigestOccurrenceStore(db);
      expect(store.claim("admin", at(0))).toBe("already-simulated");
      expect(store.claim("observer", at(0))).toBe("created");
      expect(store.claim("", at(0))).toBe("unavailable");
      expect(store.claim("admin", "2026-02-31T06:45:00.000Z")).toBe(
        "unavailable",
      );
      expect(
        db
          .prepare("SELECT * FROM demo_digest_occurrences ORDER BY owner")
          .all(),
      ).toEqual([
        { owner: "admin", at: at(0) },
        { owner: "observer", at: at(0) },
      ]);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("capacity does not evict prior claims and an unavailable connection never reports success", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const store = createSqliteDemoDigestOccurrenceStore(db);
    for (let index = 0; index < 32; index++)
      expect(store.claim("first", at(index))).toBe("created");
    expect(store.claim("first", at(32))).toBe("unavailable");
    expect(store.claim("first", at(0))).toBe("already-simulated");
    for (let index = 0; index < 7; index++)
      expect(store.claim("other-" + index, at(0))).toBe("created");
    expect(store.claim("ninth", at(0))).toBe("unavailable");
    expect(store.claim("other-0", at(1))).toBe("created");
    expect(store.claim("other-0", at(0))).toBe("already-simulated");
  } finally {
    db.close();
  }
  expect(createClaimOnClosedConnection()).toBe("unavailable");
});

function createClaimOnClosedConnection() {
  const db = new DatabaseSync(":memory:");
  const store = createSqliteDemoDigestOccurrenceStore(db);
  db.close();
  return store.claim("first", at(0));
}
