import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { backup, DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js");
const packageRoot = fileURLToPath(new URL("../", import.meta.url));

function applyMigrations(databaseFile) {
  execFileSync(process.execPath, [prisma, "migrate", "deploy"], {
    cwd: packageRoot,
    env: {
      ...process.env,
      ARRPILOT_MIGRATION_DATABASE_URL: pathToFileURL(databaseFile).href,
      CHECKPOINT_DISABLE: "1",
      PRISMA_HIDE_UPDATE_MESSAGE: "1",
    },
    stdio: "pipe",
    timeout: 90_000,
  });
}

function readSettings(db) {
  const row = db
    .prepare("SELECT locale, timeZone FROM installation_settings WHERE id = 1")
    .get();
  return row ? { ...row } : undefined;
}

test("applies the baseline to a new file, reruns safely and backs up committed WAL data", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "arrpilot-sqlite-test-"));
  const file = join(sandbox, "fixture.db");
  const snapshot = join(sandbox, "snapshot.db");

  try {
    applyMigrations(file);
    const writer = new DatabaseSync(file);
    try {
      assert.equal(readSettings(writer), undefined);
      assert.equal(
        writer.prepare("PRAGMA journal_mode = WAL").get().journal_mode,
        "wal",
      );
      writer.exec("PRAGMA wal_autocheckpoint = 0");
      writer
        .prepare(
          "INSERT INTO installation_settings (id, locale, timeZone) VALUES (?, ?, ?)",
        )
        .run(1, "fr", "Europe/Paris");
      assert.throws(
        () =>
          writer.exec(
            "INSERT INTO installation_settings VALUES (2, 'en', 'UTC')",
          ),
        /CHECK constraint failed/,
      );
      assert.ok((await stat(file + "-wal")).size > 32);
      await backup(writer, snapshot);

      writer.exec(
        "UPDATE installation_settings SET locale = 'en' WHERE id = 1",
      );
      assert.equal(readSettings(writer).locale, "en");
      const copy = new DatabaseSync(snapshot, { readOnly: true });
      try {
        assert.equal(
          copy.prepare("PRAGMA integrity_check").get().integrity_check,
          "ok",
        );
        assert.deepEqual(readSettings(copy), {
          locale: "fr",
          timeZone: "Europe/Paris",
        });
      } finally {
        copy.close();
      }
    } finally {
      writer.close();
    }

    applyMigrations(file);
    const rerun = new DatabaseSync(file, { readOnly: true });
    try {
      const ledger = rerun
        .prepare(
          "SELECT count(*) AS count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
        )
        .get();
      assert.equal(ledger.count, 1);
      assert.deepEqual(readSettings(rerun), {
        locale: "en",
        timeZone: "Europe/Paris",
      });
    } finally {
      rerun.close();
    }
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});
