import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("explicit WAL activation persists across connections and leaves settings unchanged", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-wal-"));
  const baseline = join(dir, "baseline.db");
  const file = join(dir, "fixture #wal.db");
  t.after(() => rm(dir, { recursive: true, force: true }));

  applyMigrations(baseline);
  await copyFile(baseline, file);
  await rm(baseline);
  const writer = new DatabaseSync(file);
  try {
    assert.equal(
      writer.prepare("PRAGMA journal_mode = DELETE").get().journal_mode,
      "delete",
    );
    writer
      .prepare("INSERT INTO installation_settings VALUES (1, ?, ?)")
      .run("fr", "Europe/Paris");
  } finally {
    writer.close();
  }

  await withDatabaseMaintenance(file, async () => {
    await assert.rejects(enableDatabaseWal(file), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });

  // Even when a separate SQLite connection does not cooperate with the ArrPilot
  // lock, SQLite itself refuses the mode change while a read transaction holds it.
  const reader = new DatabaseSync(file, { readOnly: true });
  try {
    reader.exec("BEGIN");
    reader.prepare("SELECT * FROM installation_settings").get();
    await assert.rejects(enableDatabaseWal(file), {
      code: "DATABASE_WAL_UNAVAILABLE",
    });
  } finally {
    reader.close();
  }
  assert.deepEqual(await readdir(dir), ["fixture #wal.db"]);

  assert.deepEqual(await enableDatabaseWal(file), { changed: true });
  assertDatabaseSchema(file);
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(
      reopened.prepare("PRAGMA journal_mode").get().journal_mode,
      "wal",
    );
    const row = reopened
      .prepare("SELECT locale, timeZone FROM installation_settings")
      .get();
    assert.deepEqual({ ...row }, { locale: "fr", timeZone: "Europe/Paris" });
  } finally {
    reopened.close();
  }
  assert.deepEqual(await enableDatabaseWal(file), { changed: false });
});

test("does not create a missing database or enable WAL on an unrecognized one", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-wal-reject-"));
  const file = join(dir, "fixture.db");
  t.after(() => rm(dir, { recursive: true, force: true }));

  await assert.rejects(enableDatabaseWal(file), {
    code: "DATABASE_SCHEMA_FILE_UNAVAILABLE",
  });
  assert.deepEqual(await readdir(dir), []);
  const db = new DatabaseSync(file);
  try {
    db.exec("CREATE TABLE unrelated (id INTEGER)");
  } finally {
    db.close();
  }
  const bytes = await readFile(file);
  await assert.rejects(enableDatabaseWal(file), {
    code: "DATABASE_SCHEMA_LEDGER_MISSING",
  });
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(await readdir(dir), ["fixture.db"]);
});
