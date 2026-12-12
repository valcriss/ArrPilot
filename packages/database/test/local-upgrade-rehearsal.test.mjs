import assert from "node:assert/strict";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { acquireDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { inspectLocalUpgradeReadiness } from "../src/local-upgrade-readiness.mjs";
import {
  rehearseLocalUpgrade,
  verifyLocalUpgradeSnapshot,
} from "../src/local-upgrade-rehearsal.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";
import {
  assertDatabaseSchema,
  expectedMigrations,
} from "../src/schema-check.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const names = [...expectedMigrations().keys()];

async function precedingDatabase(t) {
  const root = await mkdtemp(join(tmpdir(), "arrpilot-upgrade-rehearsal-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const migrations = join(root, "former");
  const source = join(root, "source");
  const archives = join(root, "archives");
  for (const dir of [source, archives, migrations])
    await mkdir(dir, { mode: 0o700 });
  const start = "20261208044500_web_sessions";
  const applied = names.indexOf(start) + 1;
  assert.ok(applied > 0 && applied < names.length);
  const shipped = new URL("../prisma/migrations/", import.meta.url);
  for (const name of names.slice(0, applied))
    await cp(new URL(name + "/", shipped), join(migrations, name), {
      recursive: true,
    });
  await copyFile(
    new URL("migration_lock.toml", shipped),
    join(migrations, "migration_lock.toml"),
  );
  await writeFile(
    join(root, "former.prisma"),
    'datasource db {\n provider = "sqlite"\n}\n',
  );
  const config = join(root, "former.config.mjs");
  await writeFile(
    config,
    'export default { schema: "former.prisma", migrations: { path: "former" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  const database = join(source, "source.sqlite");
  const snapshot = join(archives, "pre-upgrade.sqlite");
  applyMigrations(database, config);
  const db = new DatabaseSync(database);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
  } finally {
    db.close();
  }
  return { database, snapshot, source, archives, applied };
}

function checkLocale(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(
      db.prepare("SELECT locale FROM installation_settings WHERE id = 1").get()
        ?.locale,
      "fr",
    );
  } finally {
    db.close();
  }
}

test("rehearses using the pinned updater, never migrates the source, and preserves a verifiable older snapshot", async (t) => {
  const f = await precedingDatabase(t);
  const sourceBytes = await readFile(f.database);
  let candidate;
  let backupBytes;
  const report = await rehearseLocalUpgrade({
    ...f,
    async migrate(file) {
      candidate = file;
      assert.notEqual(dirname(file), f.archives);
      assert.notEqual(file, f.database);
      assert.notEqual(file, f.snapshot);
      assert.throws(() => assertDatabaseSchema(file), {
        code: "DATABASE_SCHEMA_MIGRATION_MISSING",
      });
      backupBytes = await readFile(f.snapshot);
      deployPinnedPrismaMigrations(file);
      assertDatabaseSchema(file);
      checkLocale(file);
    },
  });
  assert.deepEqual(report, {
    status: "rehearsed",
    applied: names.length,
    upgraded: names.slice(f.applied),
  });
  assert.deepEqual(await readFile(f.database), sourceBytes);
  assert.throws(() => assertDatabaseSchema(f.database), {
    code: "DATABASE_SCHEMA_MIGRATION_MISSING",
  });
  assert.deepEqual(await readFile(f.snapshot), backupBytes);
  assert.equal((await stat(f.snapshot)).mode & 0o077, 0);
  assert.deepEqual(await verifyLocalUpgradeSnapshot(f.snapshot), {
    status: "migration-required",
    applied: f.applied,
    pending: names.slice(f.applied),
  });
  assert.deepEqual(await readdir(f.archives), ["pre-upgrade.sqlite"]);
  await assert.rejects(stat(candidate), { code: "ENOENT" });
  await assert.rejects(rehearseLocalUpgrade({ ...f, migrate: assert.fail }), {
    code: "RECOVERY_TARGET_EXISTS",
  });
  assert.deepEqual(await readFile(f.snapshot), backupBytes);
});

test("cleans a failing scratch migration but keeps an unchanged private backup", async (t) => {
  const f = await precedingDatabase(t);
  const sourceBytes = await readFile(f.database);
  let backupBytes;
  await assert.rejects(
    rehearseLocalUpgrade({
      ...f,
      async migrate(file) {
        backupBytes = await readFile(f.snapshot);
        const db = new DatabaseSync(file);
        try {
          db.exec("ALTER TABLE installation_settings ADD COLUMN broken TEXT");
        } finally {
          db.close();
        }
        throw new Error("fixture-only failure");
      },
    }),
    {
      code: "DATABASE_UPGRADE_REHEARSAL_MIGRATION_FAILED",
      message: "DATABASE_UPGRADE_REHEARSAL_MIGRATION_FAILED",
    },
  );
  assert.deepEqual(await readFile(f.database), sourceBytes);
  assert.deepEqual(await readFile(f.snapshot), backupBytes);
  assert.equal(
    (await verifyLocalUpgradeSnapshot(f.snapshot)).status,
    "migration-required",
  );
  assert.deepEqual(await readdir(f.archives), ["pre-upgrade.sqlite"]);
});

test("a successful exit without applying all migrations never reports a successful rehearsal", async (t) => {
  const f = await precedingDatabase(t);
  await assert.rejects(
    rehearseLocalUpgrade({ ...f, migrate: () => undefined }),
    {
      code: "DATABASE_SCHEMA_MIGRATION_MISSING",
    },
  );
  assert.equal(
    (await verifyLocalUpgradeSnapshot(f.snapshot)).applied,
    f.applied,
  );
  assert.deepEqual(await readdir(f.archives), ["pre-upgrade.sqlite"]);
});

test("does not create a backup for a busy database, path collision or already-current schema", async (t) => {
  const f = await precedingDatabase(t);
  const safe = { ...f, migrate: assert.fail };
  await assert.rejects(
    rehearseLocalUpgrade({
      ...safe,
      snapshot: join(f.source, "different.sqlite"),
    }),
    {
      code: "RECOVERY_UPGRADE_SAME_DIRECTORY",
    },
  );
  await writeFile(f.snapshot + "-wal", "fixture");
  await assert.rejects(rehearseLocalUpgrade(safe), {
    code: "RECOVERY_UPGRADE_COMPANION_PRESENT",
  });
  await rm(f.snapshot + "-wal");

  const lease = await acquireDatabaseMaintenance(f.database);
  try {
    await assert.rejects(rehearseLocalUpgrade(safe), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  } finally {
    await lease.release();
  }
  assert.deepEqual(await readdir(f.archives), []);
  applyMigrations(f.database);
  assert.equal(
    (await inspectLocalUpgradeReadiness(f.database)).status,
    "ready",
  );
  await assert.rejects(rehearseLocalUpgrade(safe), {
    code: "DATABASE_UPGRADE_NOT_REQUIRED",
  });
  assert.deepEqual(await readdir(f.archives), []);
});
