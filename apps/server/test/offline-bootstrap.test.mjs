import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createBootstrapToken, verifyPassword } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { applyMigrations } from "../../../packages/database/test/prisma-fixture.mjs";
import { buildApp } from "../dist/app.js";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-composition-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const withDb = (work) => {
    const db = new DatabaseSync(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };

  const { token, digest } = createBootstrapToken();
  withDb((db) => {
    db.prepare(
      "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ? WHERE id = 1",
    ).run(digest, Date.now() + 300_000);
  });
  const input = {
    email: "  Fixture.Admin@Exämple.invalid  ",
    password: "An explicitly fictitious passphrase",
    token,
  };
  return { file, input, digest, withDb };
}

test("offline composition commits only the normalized administrator and hash", async (t) => {
  const { file, input, digest, withDb } = await fixture(t);
  const wrong = await initializeOfflineAdministrator(file, {
    ...input,
    token: createBootstrapToken().token,
  });
  assert.deepEqual(wrong, { kind: "rejected" });
  withDb((db) => {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      0,
    );
    assert.equal(
      db.prepare("SELECT token_digest AS digest FROM bootstrap_state").get()
        .digest,
      digest,
    );
  });

  const result = await initializeOfflineAdministrator(file, input);
  assert.equal(result.kind, "created");
  const persisted = withDb((db) => {
    const rows = db
      .prepare(
        "SELECT email_normalized AS email, is_active AS active, role_key AS role, password_hash AS hash FROM user_accounts JOIN account_password_credentials ON user_accounts.id = user_id WHERE user_accounts.id = ?",
      )
      .all(result.id);
    assert.equal(rows.length, 1);
    const state = db
      .prepare(
        "SELECT token_digest AS digest, expires_at_ms AS expires, completed_at_ms AS completed FROM bootstrap_state",
      )
      .get();
    assert.equal(state.digest, null);
    assert.equal(state.expires, null);
    assert.ok(state.completed > 0);
    return rows[0];
  });
  assert.equal(persisted.email, "fixture.admin@xn--exmple-cua.invalid");
  assert.equal(persisted.role, "administrator");
  assert.equal(persisted.active, 1);
  assert.notEqual(persisted.hash, input.password);
  assert.equal(await verifyPassword(input.password, persisted.hash), true);
  assert.deepEqual(await initializeOfflineAdministrator(file, input), {
    kind: "rejected",
  });
});

test("offline bootstrap cannot write through a running server lease", async (t) => {
  const { file, input, digest, withDb } = await fixture(t);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.deepEqual(await initializeOfflineAdministrator(file, input), {
      kind: "unavailable",
    });
    withDb((db) => {
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
        0,
      );
      assert.equal(
        db.prepare("SELECT token_digest AS digest FROM bootstrap_state").get()
          .digest,
        digest,
      );
    });
  } finally {
    await lease.release();
  }
  assert.equal(
    (await initializeOfflineAdministrator(file, input)).kind,
    "created",
  );
});

test("the running app bootstraps privately with its existing database lease", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const checks = [];
  const app = buildApp({
    databaseFile: file,
    onDatabaseCheck: (result) => checks.push(result),
  });
  const installation = app.getDecorator("arrpilotInstallation");
  assert.equal(installation.initializeAdministrator, null);
  let initialize;
  try {
    await app.ready();
    assert.deepEqual(checks, [{ status: "verified", settings: null }]);
    initialize = installation.initializeAdministrator;
    assert.equal(typeof initialize, "function");
    assert.deepEqual(
      await initialize({ ...input, token: createBootstrapToken().token }),
      { kind: "rejected" },
    );
    const started = initialize(input);
    assert.deepEqual(await initialize(input), { kind: "unavailable" });
    const result = await started;
    assert.equal(result.kind, "created");
    const persisted = withDb((db) =>
      db
        .prepare(
          `
        SELECT a.role_key AS role, c.password_hash AS hash
        FROM user_accounts a JOIN account_password_credentials c ON c.user_id = a.id
        WHERE a.id = ?
      `,
        )
        .get(result.id),
    );
    assert.equal(persisted.role, "administrator");
    assert.equal(await verifyPassword(input.password, persisted.hash), true);
    assert.deepEqual(await initialize(input), { kind: "rejected" });
    assert.equal((await app.inject("/health/ready")).statusCode, 503);
    assert.equal(
      (await app.inject({ method: "POST", url: "/api/v1/bootstrap" }))
        .statusCode,
      404,
    );
  } finally {
    await app.close();
  }
  assert.equal(installation.initializeAdministrator, null);
  assert.deepEqual(await initialize(input), { kind: "unavailable" });
});
