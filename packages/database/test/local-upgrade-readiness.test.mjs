import assert from "node:assert/strict";
import {
  copyFile,
  cp,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { inspectLocalUpgradeReadiness } from "../src/local-upgrade-readiness.mjs";
import { acquireDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import {
  assertDatabaseSchema,
  expectedMigrations,
} from "../src/schema-check.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const migrations = [...expectedMigrations().keys()];

async function precedingRelease(dir, limit) {
  const name = "preceding-migrations";
  await cp(new URL("../prisma/migrations/", import.meta.url), join(dir, name), {
    recursive: true,
    filter: (source) =>
      !source
        .split(/[\\/]/u)
        .some(
          (entry) =>
            /^\d{14}_/.test(entry) &&
            !migrations.slice(0, limit).includes(entry),
        ),
  });
  await writeFile(
    join(dir, "previous.prisma"),
    'datasource db {\n  provider = "sqlite"\n}\n',
  );
  const config = join(dir, "previous.config.mjs");
  await writeFile(
    config,
    'export default { schema: "previous.prisma", migrations: { path: "preceding-migrations" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  return config;
}

function mutate(file, sql) {
  const db = new DatabaseSync(file);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

async function diagnoseUnchanged(file, dir, check) {
  const bytes = await readFile(file);
  const files = await readdir(dir);
  await check();
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(await readdir(dir), files);
}

test("classifies real Prisma installations, without modifying either schema or records", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-upgrade-check-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const former = join(dir, "former.db");
  const current = join(dir, "current.db");
  const count = 5;
  applyMigrations(former, await precedingRelease(dir, count));
  applyMigrations(current);
  for (const [file, expected] of [
    [
      former,
      {
        status: "migration-required",
        applied: count,
        pending: migrations.slice(count),
      },
    ],
    [current, { status: "ready", applied: migrations.length, pending: [] }],
  ]) {
    mutate(
      file,
      "INSERT INTO installation_settings VALUES (1, 'fr', 'Europe/Paris')",
    );
    await diagnoseUnchanged(file, dir, async () => {
      assert.deepEqual(await inspectLocalUpgradeReadiness(file), expected);
    });
  }
  assert.throws(() => assertDatabaseSchema(former), {
    code: "DATABASE_SCHEMA_MIGRATION_MISSING",
  });
  assertDatabaseSchema(current);
  mutate(current, "PRAGMA journal_mode = WAL");
  const before = await readFile(current);
  assert.equal((await inspectLocalUpgradeReadiness(current)).status, "ready");
  assert.deepEqual(await readFile(current), before);
});

test("rejects ambiguous migration, altered layout and unavailable databases", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-upgrade-refusal-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const baseline = join(dir, "baseline.db");
  const candidate = join(dir, "candidate.db");
  await assert.rejects(inspectLocalUpgradeReadiness(candidate), {
    code: "DATABASE_SCHEMA_FILE_UNAVAILABLE",
  });
  assert.deepEqual(await readdir(dir), []);
  await writeFile(candidate, "Not SQLite");
  await diagnoseUnchanged(candidate, dir, () =>
    assert.rejects(inspectLocalUpgradeReadiness(candidate), {
      code: "DATABASE_SCHEMA_UNREADABLE",
    }),
  );
  applyMigrations(baseline);
  const fixtures = [
    [
      "gap",
      "DELETE FROM _prisma_migrations WHERE rowid = 2",
      "MIGRATION_SEQUENCE",
    ],
    [
      "unknown/newer",
      "UPDATE _prisma_migrations SET migration_name = '20991231235959_future' WHERE rowid = (SELECT max(rowid) FROM _prisma_migrations)",
      "MIGRATION_UNKNOWN",
    ],
    [
      "unfinished",
      "UPDATE _prisma_migrations SET finished_at = NULL WHERE rowid = 3",
      "MIGRATION_UNFINISHED",
    ],
    [
      "rolled back",
      "UPDATE _prisma_migrations SET rolled_back_at = finished_at WHERE rowid = 3",
      "MIGRATION_UNFINISHED",
    ],
    [
      "marked resolved, not executed",
      "UPDATE _prisma_migrations SET applied_steps_count = 0 WHERE rowid = 3",
      "MIGRATION_UNFINISHED",
    ],
    [
      "checksum",
      "UPDATE _prisma_migrations SET checksum = 'changed' WHERE rowid = 3",
      "MIGRATION_CHECKSUM",
    ],
    [
      "start after finish",
      "UPDATE _prisma_migrations SET finished_at = started_at - 1 WHERE rowid = 3",
      "MIGRATION_SEQUENCE",
    ],
    [
      "reordered ledger",
      "UPDATE _prisma_migrations SET started_at = 1, finished_at = 1 WHERE rowid = 3",
      "MIGRATION_SEQUENCE",
    ],
    [
      "chronologically plausible timestamps cannot hide a reordered ledger",
      "UPDATE _prisma_migrations SET rowid = -1 WHERE rowid = 3",
      "MIGRATION_SEQUENCE",
    ],
    [
      "orphan credential",
      "PRAGMA foreign_keys = OFF; INSERT INTO account_password_credentials VALUES ('missing-user', '$argon2id$v=19$m=1$t$' || hex(zeroblob(40)), 1)",
      "INTEGRITY_FAILED",
    ],
    [
      "duplicate",
      "INSERT INTO _prisma_migrations SELECT 'duplicate', checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count FROM _prisma_migrations WHERE rowid = 1",
      "MIGRATION_DUPLICATE",
    ],
    ["missing ledger", "DROP TABLE _prisma_migrations", "LEDGER_MISSING"],
    ["empty ledger", "DELETE FROM _prisma_migrations", "MIGRATION_MISSING"],
    [
      "truncated believable prefix",
      "DELETE FROM _prisma_migrations WHERE rowid > 4",
      "LAYOUT",
    ],
    [
      "unexpected migration ledger trigger",
      "CREATE TRIGGER extra_ledger_trigger BEFORE INSERT ON _prisma_migrations BEGIN SELECT 1; END",
      "LAYOUT",
    ],
    [
      "unexpected schema",
      "ALTER TABLE installation_settings ADD COLUMN drift TEXT",
      "LAYOUT",
    ],
    [
      "missing bootstrap trigger",
      "DROP TRIGGER bootstrap_state_guard_update",
      "LAYOUT",
    ],
    [
      "missing built-in role",
      "DELETE FROM roles WHERE key = 'observer'",
      "LAYOUT",
    ],
  ];
  for (const [label, sql, code] of fixtures) {
    await t.test(label, async () => {
      await copyFile(baseline, candidate);
      mutate(candidate, sql);
      await diagnoseUnchanged(candidate, dir, () =>
        assert.rejects(inspectLocalUpgradeReadiness(candidate), {
          code: "DATABASE_SCHEMA_" + code,
        }),
      );
    });
  }
  await t.test("SQLite does not follow a linked sidecar", async () => {
    const unrelated = join(dir, "unrelated");
    await writeFile(unrelated, "unrelated fixture");
    await symlink(unrelated, baseline + "-shm");
    try {
      await diagnoseUnchanged(baseline, dir, () =>
        assert.rejects(inspectLocalUpgradeReadiness(baseline), {
          code: "DATABASE_SCHEMA_UNSAFE_COMPANION",
        }),
      );
      assert.equal(await readFile(unrelated, "utf8"), "unrelated fixture");
    } finally {
      await rm(baseline + "-shm");
    }
  });
  await t.test("exclusive cooperative lease", async () => {
    const lease = await acquireDatabaseMaintenance(baseline);
    try {
      await assert.rejects(inspectLocalUpgradeReadiness(baseline), {
        code: "DATABASE_MAINTENANCE_LOCKED",
      });
    } finally {
      await lease.release();
    }
    assert.equal(
      (await inspectLocalUpgradeReadiness(baseline)).status,
      "ready",
    );
  });
});
