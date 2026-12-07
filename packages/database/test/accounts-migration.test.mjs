import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { migrateWithVerifiedSnapshot } from "../src/snapshots.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const migrationRoot = new URL("../prisma/migrations/", import.meta.url);

async function baselineConfig(dir) {
  const name = "20261207114500_installation_settings";
  const migrations = join(dir, "baseline-only");
  await mkdir(join(migrations, name), { recursive: true });
  await copyFile(
    new URL(name + "/migration.sql", migrationRoot),
    join(migrations, name, "migration.sql"),
  );
  await copyFile(
    new URL("migration_lock.toml", migrationRoot),
    join(migrations, "migration_lock.toml"),
  );
  await writeFile(
    join(dir, "baseline.prisma"),
    'datasource db {\n  provider = "sqlite"\n}\n',
  );
  const config = join(dir, "baseline.config.mjs");
  await writeFile(
    config,
    'export default { schema: "baseline.prisma", migrations: { path: "baseline-only" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  return config;
}

function readSettings(db) {
  const row = db
    .prepare("SELECT locale, timeZone FROM installation_settings WHERE id = 1")
    .get();
  return row ? { ...row } : undefined;
}

function assertEmptyAccounts(db) {
  assert.equal(
    db.prepare("SELECT count(*) AS count FROM user_accounts").get().count,
    0,
  );
  assert.deepEqual(
    db
      .prepare("SELECT key, is_builtin FROM roles ORDER BY key")
      .all()
      .map((row) => [row.key, row.is_builtin]),
    [
      ["administrator", 1],
      ["observer", 1],
      ["user", 1],
    ],
  );
}

test("fresh installs contain role definitions but no accounts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-accounts-empty-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  assertDatabaseSchema(file);

  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  try {
    assertEmptyAccounts(db);
    const insert = db.prepare(
      "INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)",
    );
    assert.throws(
      () => insert.run("bad-role", "other@example.invalid", 1, "unknown"),
      /FOREIGN KEY/,
    );
    assert.throws(
      () => insert.run("bad-email", "UPPER@example.invalid", 1, "user"),
      /CHECK constraint/,
    );
    assert.throws(
      () => insert.run("bad-active", "other@example.invalid", 2, "user"),
      /CHECK constraint/,
    );
    insert.run("fixture-1", "reader@example.invalid", 0, "observer");
    assert.throws(
      () => insert.run("duplicate", "reader@example.invalid", 1, "user"),
      /UNIQUE constraint/,
    );
    db.prepare("INSERT INTO roles (key, is_builtin) VALUES (?, ?)").run(
      "fixture-custom",
      0,
    );
    insert.run("fixture-2", "member@example.invalid", 1, "fixture-custom");
    assert.throws(
      () => db.exec("DELETE FROM roles WHERE key = 'fixture-custom'"),
      /FOREIGN KEY/,
    );
    assert.throws(
      () =>
        db.exec("UPDATE roles SET is_builtin = 0 WHERE key = 'administrator'"),
      /CHECK constraint/,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});

test("a real upgrade from the settings-only migration retains data and a pre-upgrade snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-accounts-upgrade-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  const snapshot = join(dir, "before.db");
  applyMigrations(file, await baselineConfig(dir));
  const baseline = new DatabaseSync(file);
  try {
    baseline
      .prepare("INSERT INTO installation_settings VALUES (1, ?, ?)")
      .run("fr", "Europe/Paris");
  } finally {
    baseline.close();
  }
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_MIGRATION_MISSING",
  });

  await migrateWithVerifiedSnapshot({
    database: file,
    snapshot,
    migrate: (lockedFile) => applyMigrations(lockedFile),
  });
  assertDatabaseSchema(file);
  const old = new DatabaseSync(snapshot, { readOnly: true });
  const updated = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual(readSettings(updated), {
      locale: "fr",
      timeZone: "Europe/Paris",
    });
    assert.deepEqual(readSettings(old), readSettings(updated));
    assert.deepEqual(
      old
        .prepare(
          "SELECT name FROM sqlite_schema WHERE name IN ('roles', 'user_accounts')",
        )
        .all(),
      [],
    );
    assertEmptyAccounts(updated);
  } finally {
    old.close();
    updated.close();
  }
});
