import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { migrateWithVerifiedSnapshot } from "../src/snapshots.mjs";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-read-grants-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  t.after(() => db.close());
  const user = db.prepare(
    "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)",
  );
  for (const [id, active, role] of [
    ["admin", 1, "administrator"],
    ["observer", 1, "observer"],
    ["member", 1, "user"],
    ["inactive", 0, "observer"],
  ])
    user.run(id, id + "@example.invalid", active, role);
  db.exec("INSERT INTO roles (key,is_builtin) VALUES ('custom',0)");
  user.run("custom", "custom@example.invalid", 1, "custom");
  const source = db.prepare(
    "INSERT INTO arr_instances (id,kind,name,is_enabled) VALUES (?,?,?,?)",
  );
  source.run("east-series", "sonarr", "Séries Est", 1);
  source.run("west-films", "radarr", "Films Ouest", 1);
  source.run("inactive-host", "sonarr", "Inactive", 0);
  const grant = db.prepare(
    "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES (?,?,?)",
  );
  for (const [id, target, level] of [
    ["observer", "east-series", "read"],
    ["observer", "inactive-host", "read"],
    ["member", "west-films", "write"],
    ["member", "east-series", "read"],
    ["inactive", "east-series", "read"],
    ["custom", "east-series", "read"],
  ])
    grant.run(id, target, level);
  return { file, db, source, grant };
}

test("restricts grant rows to registered accounts and instances, and removes orphan rights", async (t) => {
  const { file, db, source, grant } = await setup(t);
  assertDatabaseSchema(file);
  assert.throws(
    () => grant.run("absent", "east-series", "read"),
    /FOREIGN KEY/,
  );
  assert.throws(() => grant.run("observer", "absent", "read"), /FOREIGN KEY/);
  assert.throws(
    () => grant.run("admin", "east-series", "administrator"),
    /CHECK/,
  );
  assert.throws(() => grant.run("observer", "east-series", "read"), /UNIQUE/);
  assert.throws(
    () => source.run("Invalid source", "sonarr", "Invalid", 1),
    /CHECK/,
  );
  assert.throws(() => source.run("test", "unknown", "Invalid", 1), /CHECK/);
  assert.throws(() => source.run("test", "sonarr", " ", 1), /CHECK/);
  db.exec(
    "DELETE FROM arr_instances WHERE id = 'west-films'; DELETE FROM user_accounts WHERE id = 'observer'",
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS count FROM arr_instance_grants WHERE instance_id = 'west-films' OR user_id = 'observer'",
      )
      .get().count,
    0,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("loads fresh scope across committed, rolled-back and removed rights", async (t) => {
  const { file, db, grant } = await setup(t);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  t.after(() => lease.release());
  for (const id of ["unknown", "inactive", "custom", "", null, "x".repeat(129)])
    assert.equal(await lease.readArrReadScope(id), null);
  assert.deepEqual(await lease.readArrReadScope("admin"), []);
  assert.deepEqual(await lease.readArrReadScope("observer"), ["east-series"]);
  assert.deepEqual(await lease.readArrReadScope("member"), [
    "east-series",
    "west-films",
  ]);
  db.exec("BEGIN IMMEDIATE");
  try {
    grant.run("observer", "west-films", "read");
    assert.deepEqual(await lease.readArrReadScope("observer"), ["east-series"]);
  } finally {
    db.exec("ROLLBACK");
  }
  assert.deepEqual(await lease.readArrReadScope("observer"), ["east-series"]);
  db.exec("BEGIN IMMEDIATE");
  grant.run("observer", "west-films", "read");
  db.exec(
    "DELETE FROM arr_instance_grants WHERE user_id = 'observer' AND instance_id = 'east-series'; COMMIT",
  );
  assert.deepEqual(await lease.readArrReadScope("observer"), ["west-films"]);
  await lease.release();
  assert.equal(await lease.readArrReadScope("observer"), null);

  const reopened = await acquireStartupDatabase(file);
  assert.equal(reopened.status, "verified");
  try {
    assert.deepEqual(await reopened.readArrReadScope("observer"), [
      "west-films",
    ]);
    db.exec("UPDATE user_accounts SET is_active = 0 WHERE id = 'observer'");
    assert.equal(await reopened.readArrReadScope("observer"), null);
    db.exec("UPDATE arr_instances SET is_enabled = 0 WHERE id = 'west-films'");
    assert.deepEqual(await reopened.readArrReadScope("member"), [
      "east-series",
    ]);
  } finally {
    await reopened.release();
  }
});

test("upgrading from the pre-grant schema preserves accounts and defaults to no access", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-upgrade-grants-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  const snapshot = join(dir, "before.db");
  await cp(
    new URL("../prisma/migrations/", import.meta.url),
    join(dir, "previous"),
    {
      recursive: true,
      filter: (source) =>
        !source
          .split(/[\\/]/u)
          .some((part) => /^\d{14}_/u.test(part) && part >= "20261209021500_"),
    },
  );
  const config = join(dir, "previous.config.mjs");
  await writeFile(
    join(dir, "previous.prisma"),
    'datasource db {\n  provider = "sqlite"\n}\n',
  );
  await writeFile(
    config,
    'export default { schema: "previous.prisma", migrations: { path: "previous" }, datasource: { url: process.env.ARRPILOT_MIGRATION_DATABASE_URL } };\n',
  );
  applyMigrations(file, config);
  const old = new DatabaseSync(file);
  old.exec(
    "INSERT INTO user_accounts VALUES ('previous','previous@example.invalid',1,'administrator',CURRENT_TIMESTAMP)",
  );
  const accounts = old.prepare("SELECT * FROM user_accounts").all();
  old.close();
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_MIGRATION_MISSING",
  });
  await migrateWithVerifiedSnapshot({
    database: file,
    snapshot,
    migrate: (lockedFile) => applyMigrations(lockedFile),
  });
  const saved = new DatabaseSync(snapshot, { readOnly: true });
  const upgraded = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual(
      upgraded.prepare("SELECT * FROM user_accounts").all(),
      accounts,
    );
    assert.deepEqual(
      saved.prepare("SELECT * FROM user_accounts").all(),
      accounts,
    );
    assert.equal(
      saved
        .prepare("SELECT name FROM sqlite_schema WHERE name = 'arr_instances'")
        .get(),
      undefined,
    );
    assert.equal(
      upgraded
        .prepare("SELECT count(*) AS count FROM arr_instance_grants")
        .get().count,
      0,
    );
  } finally {
    saved.close();
    upgraded.close();
  }
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.deepEqual(await lease.readArrReadScope("previous"), []);
  } finally {
    await lease.release();
  }
});
