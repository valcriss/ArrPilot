import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireStartupDatabase } from "../dist/startup-check.mjs";
import { readInstallationSettings } from "../dist/settings-repository.js";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("reads only the singleton through Prisma without changing a temporary database", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-settings-"));
  const file = join(dir, "fixture with spaces.db");
  t.after(() => rm(dir, { recursive: true, force: true }));

  await assert.rejects(readInstallationSettings(file), {
    code: "DATABASE_SCHEMA_FILE_UNAVAILABLE",
  });
  assert.deepEqual(await readdir(dir), []);

  const baseline = join(dir, "baseline.db");
  applyMigrations(baseline);
  await copyFile(baseline, file);
  await rm(baseline);
  assert.equal(await readInstallationSettings(file), null);

  const writer = new DatabaseSync(file);
  try {
    writer
      .prepare("INSERT INTO installation_settings VALUES (1, ?, ?)")
      .run("fr", "Europe/Paris");
  } finally {
    writer.close();
  }

  const bytes = await readFile(file);
  const active = await acquireStartupDatabase(file);
  assert.equal(active.status, "verified");
  assert.deepEqual(active.settings, { locale: "fr", timeZone: "Europe/Paris" });
  try {
    await assert.rejects(readInstallationSettings(file), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  } finally {
    await active.release();
  }
  await withDatabaseMaintenance(file, async () => {
    // An old release cannot remove a newer holder's lock.
    await active.release();
    assert.deepEqual(await acquireStartupDatabase(file), {
      status: "blocked",
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });

  assert.deepEqual(await readInstallationSettings(file), {
    locale: "fr",
    timeZone: "Europe/Paris",
  });
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(await readdir(dir), ["fixture with spaces.db"]);

  await withDatabaseMaintenance(file, async () => {
    await assert.rejects(readInstallationSettings(file), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });
});

test("Prisma read failures are distinct from an absent settings row and release the lock", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-settings-failure-"));
  const file = join(dir, "fixture.db");
  t.after(() => rm(dir, { recursive: true, force: true }));
  applyMigrations(file);

  const empty = await acquireStartupDatabase(file);
  assert.equal(empty.status, "verified");
  try {
    assert.equal(empty.settings, null);
  } finally {
    await empty.release();
  }

  // Test-only schema drift: the ledger and columns exist, but the
  // SQLite driver can return NULL despite Prisma's non-nullable type.
  const writer = new DatabaseSync(file);
  try {
    writer.exec("DROP TABLE installation_settings");
    writer.exec(
      "CREATE TABLE installation_settings (id INTEGER PRIMARY KEY, locale TEXT, timeZone TEXT)",
    );
    writer.exec("INSERT INTO installation_settings VALUES (1, NULL, 'UTC')");
  } finally {
    writer.close();
  }

  const bytes = await readFile(file);
  assert.deepEqual(await acquireStartupDatabase(file), {
    status: "blocked",
    code: "DATABASE_SETTINGS_UNAVAILABLE",
  });
  assert.deepEqual(await readdir(dir), ["fixture.db"]);
  assert.deepEqual(await readFile(file), bytes);
});
