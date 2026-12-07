import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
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
