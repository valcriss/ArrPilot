import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const fixtureDigest = createHash("sha256")
  .update("synthetic bootstrap state fixture")
  .digest("hex");
const expiresAt = 2_000_000_000_000;

test("stores only a pending digest and makes completion durable", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-state-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  assertDatabaseSchema(file);

  const db = new DatabaseSync(file);
  try {
    const read = db.prepare(
      "SELECT id, token_digest, expires_at_ms, completed_at_ms FROM bootstrap_state",
    );
    const store = db.prepare(
      "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ? WHERE id = 1",
    );
    const complete = db.prepare(
      "UPDATE bootstrap_state SET token_digest = NULL, expires_at_ms = NULL, completed_at_ms = ? WHERE id = 1",
    );

    assert.deepEqual(
      { ...read.get() },
      {
        id: 1,
        token_digest: null,
        expires_at_ms: null,
        completed_at_ms: null,
      },
    );
    assert.throws(() => complete.run(expiresAt - 1), /TRANSITION_FORBIDDEN/);
    assert.throws(() => store.run(fixtureDigest, null), /CHECK constraint/);
    assert.throws(() => store.run(null, expiresAt), /CHECK constraint/);
    assert.throws(
      () => store.run("g".repeat(64), expiresAt),
      /CHECK constraint/,
    );
    assert.throws(
      () => store.run(fixtureDigest, expiresAt + 0.5),
      /CHECK constraint/,
    );
    assert.throws(() => store.run(fixtureDigest, 0), /CHECK constraint/);
    store.run(fixtureDigest, expiresAt);
    assert.throws(() => complete.run(expiresAt), /TRANSITION_FORBIDDEN/);

    db.exec("BEGIN IMMEDIATE");
    complete.run(expiresAt - 1);
    db.exec("ROLLBACK");
    assert.equal(read.get().token_digest, fixtureDigest);
    complete.run(expiresAt - 1);
    assert.deepEqual(
      { ...read.get() },
      {
        id: 1,
        token_digest: null,
        expires_at_ms: null,
        completed_at_ms: expiresAt - 1,
      },
    );
    assert.throws(
      () => store.run(fixtureDigest, expiresAt),
      /TRANSITION_FORBIDDEN/,
    );
    assert.throws(
      () => db.exec("DELETE FROM bootstrap_state"),
      /DELETION_FORBIDDEN/,
    );
    db.exec("PRAGMA recursive_triggers = OFF");
    assert.throws(
      () => db.exec("INSERT OR REPLACE INTO bootstrap_state (id) VALUES (1)"),
      /REPLACEMENT_FORBIDDEN/,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS count FROM user_accounts").get().count,
      0,
    );
  } finally {
    db.close();
  }
  assertDatabaseSchema(file);
});

test("startup refuses a schema that lost a bootstrap guard", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-guard-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  const db = new DatabaseSync(file);
  try {
    db.exec("DROP TRIGGER bootstrap_state_guard_update");
  } finally {
    db.close();
  }
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_LAYOUT",
  });
});
