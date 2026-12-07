import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import {
  migrateWithVerifiedSnapshot,
  restoreSnapshotToNewFile,
} from "../src/snapshots.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function sandbox(testContext) {
  const dir = await realpath(
    await mkdtemp(join(tmpdir(), "arrpilot-snapshot-test-")),
  );
  testContext.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function readFixture(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const note = db.prepare("SELECT note FROM fixture_notes").get().note;
    const migrated = Boolean(
      db
        .prepare(
          "SELECT name FROM sqlite_schema WHERE name = 'fixture_upgrade'",
        )
        .get(),
    );
    return { note, migrated };
  } finally {
    db.close();
  }
}

function openFixture(file) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
  db.exec("CREATE TABLE fixture_notes (note TEXT NOT NULL)");
  db.prepare("INSERT INTO fixture_notes VALUES (?)").run("before");
  return db;
}

async function makeUpgradeConfig(directory) {
  const prismaDir = join(directory, "fixture-prisma");
  await cp(new URL("../prisma/", import.meta.url), prismaDir, {
    recursive: true,
  });
  const next = join(prismaDir, "migrations", "20990101000000_fixture_upgrade");
  await mkdir(next);
  await writeFile(
    join(next, "migration.sql"),
    "CREATE TABLE fixture_upgrade (id INTEGER PRIMARY KEY);",
  );
  const config = join(directory, "prisma.config.mjs");
  await writeFile(
    config,
    `import process from "node:process";
export default {
  schema: "fixture-prisma/schema.prisma",
  migrations: { path: "fixture-prisma/migrations" },
  datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL },
};
`,
  );
  return config;
}

test("snapshots an existing WAL database before real Prisma migration, then restores to a second file", async (t) => {
  const dir = await sandbox(t);
  const source = join(dir, "source.db");
  const snapshot = join(dir, "before.db");
  const restored = join(dir, "restored.db");

  applyMigrations(source);
  const config = await makeUpgradeConfig(dir);
  const writer = openFixture(source);
  let writerClosed = false;
  try {
    const result = await migrateWithVerifiedSnapshot({
      database: source,
      snapshot,
      migrate(lockedDatabase) {
        assert.equal(lockedDatabase, source);
        assert.deepEqual(readFixture(snapshot), {
          note: "before",
          migrated: false,
        });
        writer.close();
        writerClosed = true;
        applyMigrations(lockedDatabase, config);
      },
    });
    assert.equal(result, snapshot);
    const updated = new DatabaseSync(source);
    try {
      updated.prepare("UPDATE fixture_notes SET note = ?").run("after");
    } finally {
      updated.close();
    }
    assert.equal(await restoreSnapshotToNewFile(snapshot, restored), restored);
    assert.deepEqual(readFixture(source), { note: "after", migrated: true });
    assert.deepEqual(readFixture(restored), {
      note: "before",
      migrated: false,
    });
    assert.deepEqual(readFixture(snapshot), {
      note: "before",
      migrated: false,
    });
    await assert.rejects(restoreSnapshotToNewFile(snapshot, source), {
      code: "EEXIST",
    });
    assert.deepEqual(readFixture(source), { note: "after", migrated: true });
  } finally {
    if (!writerClosed) writer.close();
  }
});

test("never runs the migration when a snapshot would overwrite an existing file", async (t) => {
  const dir = await sandbox(t);
  const source = join(dir, "source.db");
  const snapshot = join(dir, "existing.db");
  openFixture(source).close();
  await writeFile(snapshot, "preserve this file");
  let ran = false;
  await assert.rejects(
    migrateWithVerifiedSnapshot({
      database: source,
      snapshot,
      migrate() {
        ran = true;
      },
    }),
    { code: "EEXIST" },
  );
  assert.equal(ran, false);
  assert.deepEqual(readFixture(source), { note: "before", migrated: false });
  assert.equal(await readFile(snapshot, "utf8"), "preserve this file");
  assert.ok(
    !(await readdir(dir)).some((name) =>
      name.startsWith(".arrpilot-snapshot-"),
    ),
  );
});

test("rejects a damaged snapshot without creating the restoration target", async (t) => {
  const dir = await sandbox(t);
  const snapshot = join(dir, "damaged.db");
  const restored = join(dir, "restored.db");
  await writeFile(snapshot, "not a SQLite database");
  await assert.rejects(restoreSnapshotToNewFile(snapshot, restored));
  assert.deepEqual(await readdir(dir), ["damaged.db"]);
});

test("keeps the verified snapshot if the migration callback fails", async (t) => {
  const dir = await sandbox(t);
  const source = join(dir, "source.db");
  const snapshot = join(dir, "before.db");
  openFixture(source).close();
  await assert.rejects(
    migrateWithVerifiedSnapshot({
      database: source,
      snapshot,
      migrate() {
        throw new Error("Fixture migration failed");
      },
    }),
    /Fixture migration failed/,
  );
  assert.deepEqual(readFixture(snapshot), { note: "before", migrated: false });
});

test("holds the same maintenance lock during the entire migration callback", async (t) => {
  const dir = await sandbox(t);
  const source = join(dir, "source.db");
  const snapshot = join(dir, "before.db");
  openFixture(source).close();
  await migrateWithVerifiedSnapshot({
    database: source,
    snapshot,
    async migrate(lockedDatabase) {
      await assert.rejects(restoreSnapshotToNewFile(snapshot, lockedDatabase), {
        code: "DATABASE_MAINTENANCE_LOCKED",
      });
      await assert.rejects(
        withDatabaseMaintenance(lockedDatabase, assert.fail),
        {
          code: "DATABASE_MAINTENANCE_LOCKED",
        },
      );
      assert.deepEqual(readFixture(snapshot), {
        note: "before",
        migrated: false,
      });
    },
  });
  assert.equal(
    await withDatabaseMaintenance(source, async () => "available"),
    "available",
  );
});
