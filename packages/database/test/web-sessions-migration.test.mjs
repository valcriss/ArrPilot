import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { migrateWithVerifiedSnapshot } from "../src/snapshots.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const added = "20261208044500_web_sessions";
const migrationRoot = new URL("../prisma/migrations/", import.meta.url);
const creation = 2_000_000_000_000;
const maxAge = 30 * 24 * 60 * 60 * 1000;
const fixtureOwner = "fixture-admin";
const fixtureEmail = "fixture-admin@example.invalid";

async function previousConfig(dir) {
  const name = "before-web-sessions";
  const previous = join(dir, name);
  await mkdir(previous);
  for (const entry of await readdir(migrationRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name >= added) continue;
    const target = join(previous, entry.name);
    await mkdir(target);
    await copyFile(
      new URL(entry.name + "/migration.sql", migrationRoot),
      join(target, "migration.sql"),
    );
  }
  await copyFile(
    new URL("migration_lock.toml", migrationRoot),
    join(previous, "migration_lock.toml"),
  );
  await writeFile(
    join(dir, "previous.prisma"),
    'datasource db {\n  provider = "sqlite"\n}\n',
  );
  const config = join(dir, "previous.config.mjs");
  await writeFile(
    config,
    'export default { schema: "previous.prisma", migrations: { path: "before-web-sessions" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  return config;
}

function populateAccount(db) {
  db.prepare(
    "INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at) VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)",
  ).run(fixtureOwner, fixtureEmail);
}

test("upgrading a previous installation with an administrator adds no sessions and preserves the snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-web-sessions-upgrade-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  const snapshot = join(dir, "before.db");
  applyMigrations(file, await previousConfig(dir));
  const baseline = new DatabaseSync(file);
  try {
    populateAccount(baseline);
    baseline
      .prepare(
        "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ? WHERE id = 1",
      )
      .run("a".repeat(64), creation + 1_000);
    baseline
      .prepare(
        "UPDATE bootstrap_state SET token_digest = NULL, expires_at_ms = NULL, completed_at_ms = ? WHERE id = 1",
      )
      .run(creation);
    baseline
      .prepare(
        "INSERT INTO account_password_credentials (user_id, password_hash, updated_at_ms) VALUES (?, ?, ?)",
      )
      .run(
        fixtureOwner,
        "$argon2id$v=19$m=65536,t=3,p=1$" +
          "A".repeat(22) +
          "$" +
          "A".repeat(43),
        creation,
      );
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
    assert.equal(
      old
        .prepare("SELECT name FROM sqlite_schema WHERE name = 'web_sessions'")
        .get(),
      undefined,
    );
    assert.equal(
      updated.prepare("SELECT count(*) AS total FROM web_sessions").get().total,
      0,
    );
    for (const sql of [
      "SELECT * FROM user_accounts",
      "SELECT * FROM account_password_credentials",
      "SELECT * FROM bootstrap_state",
      "SELECT * FROM installation_settings",
    ]) {
      assert.deepEqual(updated.prepare(sql).all(), old.prepare(sql).all());
    }
  } finally {
    updated.close();
    old.close();
  }
});

test("web session storage requires a unique binary digest, a real owner and ordered bounded timestamps", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-web-sessions-schema-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  assertDatabaseSchema(file);
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  try {
    const count = db.prepare("SELECT count(*) AS total FROM web_sessions");
    assert.equal(count.get().total, 0);
    populateAccount(db);
    const insert = db.prepare(`
      INSERT INTO web_sessions (
        id, user_id, token_digest, created_at_ms, last_activity_at_ms,
        absolute_expires_at_ms, revoked_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const digest = Buffer.alloc(32, 0x71); // Artificial digest, not a credential.
    const expiry = creation + maxAge;
    const input = [
      "fixture-session",
      fixtureOwner,
      digest,
      creation,
      creation,
      expiry,
      null,
    ];
    const withChange = (index, value) =>
      input.map((item, i) => (i === index ? value : item));
    for (const [index, value] of [
      [0, ""],
      [2, "c".repeat(32)],
      [2, Buffer.alloc(31)],
      [3, 0],
      [3, creation + 0.5],
      [4, creation - 1],
      [4, expiry],
      [5, creation],
      [5, expiry + 1],
      [6, creation - 1],
    ]) {
      assert.throws(
        () => insert.run(...withChange(index, value)),
        /CHECK constraint/,
      );
    }
    assert.throws(() => insert.run(...withChange(1, "unknown")), /FOREIGN KEY/);
    insert.run(...input);
    assert.throws(
      () => insert.run(...withChange(0, "another-session")),
      /UNIQUE constraint/,
    );
    assert.equal(count.get().total, 1);
    const update = db.prepare(
      "UPDATE web_sessions SET revoked_at_ms = ? WHERE id = ?",
    );
    assert.throws(
      () => update.run(creation - 1, "fixture-session"),
      /CHECK constraint/,
    );
    update.run(creation + 5, "fixture-session");
    const revoked = db
      .prepare("SELECT revoked_at_ms AS value FROM web_sessions")
      .get();
    assert.equal(revoked.value, creation + 5);
    db.prepare("DELETE FROM user_accounts WHERE id = ?").run(fixtureOwner);
    assert.equal(count.get().total, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    db.exec("DROP INDEX web_sessions_token_digest_key");
    assert.throws(() => assertDatabaseSchema(file), {
      code: "DATABASE_SCHEMA_LAYOUT",
    });
  } finally {
    db.close();
  }
});
