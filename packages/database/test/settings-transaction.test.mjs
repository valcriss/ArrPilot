import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { runSettingsTransaction } from "../dist/settings-transaction.js";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("Prisma commits atomically in WAL and rolls back a partially applied settings change", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-tx-"));
  const file = join(dir, "fixture.db");
  t.after(() => rm(dir, { recursive: true, force: true }));

  const neverCalled = async () => assert.fail("transaction must not start");
  await assert.rejects(runSettingsTransaction(file, neverCalled), {
    code: "DATABASE_SCHEMA_FILE_UNAVAILABLE",
  });
  assert.deepEqual(await readdir(dir), []);
  applyMigrations(file);

  const rollbackMode = new DatabaseSync(file);
  try {
    assert.equal(
      rollbackMode.prepare("PRAGMA journal_mode = DELETE").get().journal_mode,
      "delete",
    );
  } finally {
    rollbackMode.close();
  }
  await assert.rejects(runSettingsTransaction(file, neverCalled), {
    code: "DATABASE_WAL_REQUIRED",
  });
  await enableDatabaseWal(file);
  await withDatabaseMaintenance(file, async () => {
    await assert.rejects(runSettingsTransaction(file, neverCalled), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });

  const reader = new DatabaseSync(file, { readOnly: true });
  const read = () => {
    const row = reader
      .prepare(
        "SELECT locale, timeZone FROM installation_settings WHERE id = 1",
      )
      .get();
    return row === undefined ? undefined : { ...row };
  };
  try {
    const committed = await runSettingsTransaction(
      file,
      async ({ installationSettings }) => {
        await installationSettings.create({
          data: { id: 1, locale: "fr", timeZone: "UTC" },
        });
        assert.equal(read(), undefined);
        return installationSettings.update({
          where: { id: 1 },
          data: { timeZone: "Europe/Paris" },
          select: { locale: true, timeZone: true },
        });
      },
    );
    assert.deepEqual(committed, { locale: "fr", timeZone: "Europe/Paris" });
    assert.deepEqual(read(), committed);

    let reachedViolation = false;
    await assert.rejects(
      runSettingsTransaction(file, async ({ installationSettings }) => {
        await installationSettings.update({
          where: { id: 1 },
          data: { locale: "en", timeZone: "UTC" },
        });
        assert.deepEqual(read(), committed);
        reachedViolation = true;
        await installationSettings.create({
          data: { id: 1, locale: "en", timeZone: "UTC" },
        });
      }),
      {
        code: "DATABASE_SETTINGS_TRANSACTION_FAILED",
        message: "DATABASE_SETTINGS_TRANSACTION_FAILED",
      },
    );
    assert.equal(reachedViolation, true);
    assert.deepEqual(read(), committed);
  } finally {
    reader.close();
  }
  assert.ok(
    !(await readdir(dir)).includes("fixture.db.arrpilot-maintenance.lock"),
  );
});
