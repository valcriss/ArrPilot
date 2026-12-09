import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { createSecretEnvelope } from "@arrpilot/security";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { migrateWithVerifiedSnapshot } from "../src/snapshots.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const added = "20261208104500_totp_factors";
const migrationRoot = new URL("../prisma/migrations/", import.meta.url);
const fixtureOwner = "fixture-admin";
const factorId = "fixture-factor";
const creation = 2_000_000_000_000;

async function previousConfig(dir) {
  const name = "before-totp";
  await cp(migrationRoot, join(dir, name), {
    recursive: true,
    filter: (source) =>
      !source
        .split(/[\\/]/u)
        .some((entry) => /^\d{14}_/.test(entry) && entry >= added),
  });
  await writeFile(
    join(dir, "previous.prisma"),
    'datasource db {\n  provider = "sqlite"\n}\n',
  );
  const config = join(dir, "previous.config.mjs");
  await writeFile(
    config,
    'export default { schema: "previous.prisma", migrations: { path: "before-totp" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  return config;
}

function populateAccount(db) {
  db.prepare(
    "INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at) VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)",
  ).run(fixtureOwner, "fixture-admin@example.invalid");
}

test("upgrading a previous installation keeps its account and session, without enrolling a factor", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-totp-upgrade-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  const snapshot = join(dir, "before.db");
  applyMigrations(file, await previousConfig(dir));
  const baseline = new DatabaseSync(file);
  try {
    populateAccount(baseline);
    baseline
      .prepare("INSERT INTO installation_settings VALUES (1, ?, ?)")
      .run("fr", "Europe/Paris");
    baseline
      .prepare(
        `INSERT INTO web_sessions (
      id, user_id, token_digest, created_at_ms, last_activity_at_ms, absolute_expires_at_ms
    ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "fixture-session",
        fixtureOwner,
        Buffer.alloc(32, 113),
        creation,
        creation,
        creation + 60_000,
      );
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
        .prepare("SELECT name FROM sqlite_schema WHERE name = 'totp_factors'")
        .get(),
      undefined,
    );
    assert.equal(
      updated.prepare("SELECT count(*) AS total FROM totp_factors").get().total,
      0,
    );
    for (const sql of [
      "SELECT * FROM user_accounts",
      "SELECT * FROM web_sessions",
      "SELECT * FROM account_password_credentials",
      "SELECT * FROM installation_settings",
      "SELECT * FROM bootstrap_state",
    ]) {
      assert.deepEqual(updated.prepare(sql).all(), old.prepare(sql).all());
    }
  } finally {
    updated.close();
    old.close();
  }
});

test("TOTP storage requires an envelope, a real owner, and an atomic confirmation state", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-totp-schema-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  assertDatabaseSchema(file);
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  try {
    const count = db.prepare("SELECT count(*) AS total FROM totp_factors");
    assert.equal(count.get().total, 0);
    populateAccount(db);
    const insert = db.prepare(`INSERT INTO totp_factors (
      id, user_id, secret_envelope, created_at_ms, confirmed_at_ms, last_accepted_step
    ) VALUES (?, ?, ?, ?, ?, ?)`);
    const vault = createSecretEnvelope(
      "fixture-key",
      new Map([["fixture-key", Buffer.alloc(32, 83)]]),
    );
    const fixtureSeed = Buffer.alloc(20, 98);
    const encrypted = vault.seal(fixtureSeed, {
      purpose: "totp",
      ownerId: fixtureOwner,
      recordId: factorId,
    });
    const input = [factorId, fixtureOwner, encrypted, creation, null, null];
    const changed = (index, value) =>
      input.map((item, i) => (i === index ? value : item));
    for (const [index, value] of [
      [0, ""],
      [0, "actor/record"],
      [2, fixtureSeed],
      [2, fixtureSeed.toString("base64url")],
      [2, encrypted + ".extra"],
      [2, encrypted + "\0"],
      [2, encrypted.replace(/^v1/u, "v2")],
      [3, 0],
      [3, creation + 0.5],
      [4, creation - 1],
      [4, creation],
      [5, 1],
    ]) {
      assert.throws(
        () => insert.run(...changed(index, value)),
        /CHECK constraint/,
      );
    }
    assert.throws(() => insert.run(...changed(1, "unknown")), /FOREIGN KEY/);
    insert.run(...input);
    assert.throws(
      () => insert.run(...changed(0, "other-factor")),
      /UNIQUE constraint/,
    );
    assert.equal(
      db.prepare("SELECT secret_envelope AS value FROM totp_factors").get()
        .value,
      encrypted,
    );

    const update = db.prepare(
      "UPDATE totp_factors SET confirmed_at_ms = ?, last_accepted_step = ? WHERE id = ?",
    );
    const acceptedStep = Math.floor(creation / 30_000);
    assert.throws(() => update.run(creation, -1, factorId), /CHECK constraint/);
    update.run(creation, acceptedStep, factorId);
    assert.equal(
      db.prepare("SELECT last_accepted_step AS value FROM totp_factors").get()
        .value,
      acceptedStep,
    );
    db.prepare("DELETE FROM user_accounts WHERE id = ?").run(fixtureOwner);
    assert.equal(count.get().total, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    db.exec("DROP INDEX totp_factors_user_id_key");
    assert.throws(() => assertDatabaseSchema(file), {
      code: "DATABASE_SCHEMA_LAYOUT",
    });
  } finally {
    db.close();
  }
});
