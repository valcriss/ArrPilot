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
  planLocalUpgradeSpace,
  rehearseLocalUpgrade,
  verifyLocalUpgradeSnapshot,
} from "../src/local-upgrade-rehearsal.mjs";
import { deployPinnedPrismaMigrations } from "../src/pinned-prisma-deploy.mjs";
import {
  estimateUpgradeSpace,
  logicalSqliteBytes,
} from "../src/local-upgrade-space.mjs";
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

test("checks an explicitly selected historical prefix after a successful rehearsal without leaving a rollback target", async (t) => {
  const f = await precedingDatabase(t);
  const bytes = await readFile(f.database);
  await assert.rejects(
    rehearseLocalUpgrade({ ...f, rollbackTo: names[0], migrate: assert.fail }),
    { code: "RECOVERY_ROLLBACK_MIGRATION_MISMATCH" },
  );
  assert.deepEqual(await readdir(f.archives), []);
  let saved;
  const result = await rehearseLocalUpgrade({
    ...f,
    rollbackTo: names[f.applied - 1],
    async migrate(file) {
      saved = await readFile(f.snapshot);
      deployPinnedPrismaMigrations(file);
      const db = new DatabaseSync(file);
      try {
        db.prepare("UPDATE installation_settings SET locale = 'en'").run();
      } finally {
        db.close();
      }
    },
  });
  assert.deepEqual(result.rollback, {
    status: "historical-copy-verified",
    lastMigration: names[f.applied - 1],
  });
  assert.deepEqual(await readFile(f.database), bytes);
  assert.deepEqual(await readFile(f.snapshot), saved);
  assert.deepEqual(await readdir(f.archives), ["pre-upgrade.sqlite"]);
  checkLocale(f.snapshot);
});

test("rejects a changed snapshot even if its previous schema is still valid", async (t) => {
  const f = await precedingDatabase(t);
  const bytes = await readFile(f.database);
  await assert.rejects(
    rehearseLocalUpgrade({
      ...f,
      rollbackTo: names[f.applied - 1],
      migrate(file) {
        deployPinnedPrismaMigrations(file);
        const snapshot = new DatabaseSync(f.snapshot);
        try {
          snapshot
            .prepare("UPDATE installation_settings SET locale = 'en'")
            .run();
        } finally {
          snapshot.close();
        }
      },
    }),
    { code: "RECOVERY_UPGRADE_SNAPSHOT_CHANGED" },
  );
  assert.deepEqual(await readFile(f.database), bytes);
  assert.equal(
    (await verifyLocalUpgradeSnapshot(f.snapshot)).applied,
    f.applied,
  );
  assert.deepEqual(await readdir(f.archives), ["pre-upgrade.sqlite"]);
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

test("an expired migration reports a bounded timeout and keeps the original and backup", async (t) => {
  const f = await precedingDatabase(t);
  const bytes = await readFile(f.database);
  let backupBytes;
  await assert.rejects(
    rehearseLocalUpgrade({
      ...f,
      async migrate(file) {
        backupBytes = await readFile(f.snapshot);
        await writeFile(file, "partial fixture");
        throw Object.assign(new Error("synthetic child details"), {
          code: "DATABASE_MIGRATION_TIMEOUT",
        });
      },
    }),
    {
      code: "DATABASE_MIGRATION_TIMEOUT",
      message: "DATABASE_MIGRATION_TIMEOUT",
    },
  );
  assert.deepEqual(await readFile(f.database), bytes);
  assert.deepEqual(await readFile(f.snapshot), backupBytes);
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

test("estimates exact boundary space without reserved blocks, transfer-block rounding, or Number rounding", () => {
  const pageSize = 4096n;
  const bytes = logicalSqliteBytes({ page_count: 7n, page_size: pageSize });
  assert.equal(bytes, 7n * pageSize);
  const ceiling = bytes * 3n + 16n * 1024n ** 2n;
  const needed = ceiling / pageSize;
  const stats = {
    frsize: pageSize,
    bsize: 65_536n,
    blocks: needed + 10n,
    bfree: needed + 10n,
    bavail: needed,
  };
  assert.deepEqual(estimateUpgradeSpace(bytes, stats), {
    status: "enough-space",
    databaseBytes: bytes.toString(),
    minimumBytes: ceiling.toString(),
    availableBytes: ceiling.toString(),
  });
  assert.equal(
    estimateUpgradeSpace(bytes, { ...stats, bavail: needed - 1n }).status,
    "insufficient-space",
  );
  const limit = logicalSqliteBytes({
    page_count: 4_294_967_294n,
    page_size: 65_536n,
  });
  const abundant = 2n ** 60n;
  assert.equal(
    estimateUpgradeSpace(limit, {
      frsize: 4096n,
      blocks: abundant,
      bavail: abundant,
    }).availableBytes,
    (4096n * abundant).toString(),
  );
  for (const bad of [
    null,
    { ...stats, frsize: 0n },
    { ...stats, frsize: undefined },
    { ...stats, bavail: -1n },
    { ...stats, bavail: stats.blocks + 1n },
  ]) {
    assert.throws(() => estimateUpgradeSpace(bytes, bad), {
      code: "RECOVERY_UPGRADE_SPACE_UNAVAILABLE",
    });
  }
  for (const [page_count, page_size] of [
    [0n, 4096n],
    [4_294_967_295n, 4096n],
    [2n, 2047n],
    [2n, 131_072n],
  ]) {
    assert.throws(() => logicalSqliteBytes({ page_count, page_size }), {
      code: "RECOVERY_UPGRADE_SPACE_UNAVAILABLE",
    });
  }
});

test("insufficient or indeterminate capacity is detected before any copy or migration", async (t) => {
  const f = await precedingDatabase(t);
  const sourceBytes = await readFile(f.database);
  async function tiny(target, options) {
    assert.equal(target, f.archives);
    assert.deepEqual(options, { bigint: true });
    return { frsize: 4096n, bsize: 65_536n, bavail: 20n, blocks: 100n };
  }
  const plan = await planLocalUpgradeSpace({ ...f, statDestination: tiny });
  assert.equal(plan.status, "insufficient-space");
  assert.equal(plan.availableBytes, String(20 * 4096));
  assert.equal(plan.databaseBytes, String(sourceBytes.length));
  assert.equal(
    BigInt(plan.minimumBytes),
    3n * BigInt(plan.databaseBytes) + 16n * 1024n ** 2n,
  );
  assert.deepEqual(await readdir(f.archives), []);
  await assert.rejects(
    rehearseLocalUpgrade({ ...f, statDestination: tiny, migrate: assert.fail }),
    {
      code: "RECOVERY_UPGRADE_SPACE_INSUFFICIENT",
    },
  );
  const unavailable = () =>
    Promise.reject(new Error("Fixture stats unavailable"));
  await assert.rejects(
    planLocalUpgradeSpace({ ...f, statDestination: unavailable }),
    { code: "RECOVERY_UPGRADE_SPACE_UNAVAILABLE" },
  );
  await assert.rejects(
    rehearseLocalUpgrade({
      ...f,
      statDestination: unavailable,
      migrate: assert.fail,
    }),
    {
      code: "RECOVERY_UPGRADE_SPACE_UNAVAILABLE",
    },
  );
  assert.deepEqual(await readFile(f.database), sourceBytes);
  assert.deepEqual(await readdir(f.archives), []);
});

test("uses committed logical pages in a WAL fixture, not the smaller on-disk main file", async (t) => {
  const f = await precedingDatabase(t);
  const writer = new DatabaseSync(f.database);
  try {
    writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
    // Make existing schema rows bigger without changing the historical layout.
    writer
      .prepare("UPDATE _prisma_migrations SET logs = hex(zeroblob(131072))")
      .run();
    const st = await stat(f.database);
    const report = await planLocalUpgradeSpace({
      ...f,
      statDestination: () => ({
        frsize: 4096n,
        bavail: 20_000n,
        blocks: 30_000n,
      }),
    });
    assert.equal(report.status, "enough-space");
    assert.ok(BigInt(report.databaseBytes) > BigInt(st.size));
    assert.deepEqual(await readdir(f.archives), []);
  } finally {
    writer.close();
  }
});
