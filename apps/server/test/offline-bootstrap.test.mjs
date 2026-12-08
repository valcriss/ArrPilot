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
import {
  localBootstrapPath,
  startLocalBootstrapEndpoint,
} from "../dist/http/local-bootstrap-endpoint.js";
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

async function postBootstrap(origin, input, overrides = {}) {
  const {
    path = localBootstrapPath,
    requestOrigin = origin,
    contentType = "application/json",
  } = overrides;
  const response = await globalThis.fetch(origin + path, {
    method: "POST",
    headers: {
      "Content-Type": contentType,
      Origin: requestOrigin,
    },
    body: JSON.stringify(input),
    signal: globalThis.AbortSignal.timeout(3_000),
  });
  return {
    status: response.status,
    body: await response.text(),
    cache: response.headers.get("cache-control"),
  };
}

test("the dedicated local endpoint creates exactly one fictitious administrator", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const host = "127.0.0.1";
  const app = buildApp({ databaseFile: file });
  let local;
  try {
    const primary = await app.listen({ host, port: 0 });
    const initialize = app.getDecorator(
      "arrpilotInstallation",
    ).initializeAdministrator;
    assert.equal(typeof initialize, "function");
    assert.equal(
      await startLocalBootstrapEndpoint(undefined, initialize),
      null,
    );
    local = await startLocalBootstrapEndpoint({ host, port: 0 }, initialize);
    assert.ok(local);
    const origin = `http://${host}:${local.port}`;
    const empty = (status) => ({ status, body: "", cache: "no-store" });

    assert.equal((await postBootstrap(primary, input)).status, 404);
    assert.deepEqual(
      await postBootstrap(origin, input, { requestOrigin: "http://localhost" }),
      empty(403),
    );
    assert.deepEqual(
      await postBootstrap(origin, input, {
        path: localBootstrapPath + "?fixture=1",
      }),
      empty(404),
    );
    assert.deepEqual(
      await postBootstrap(origin, input, { contentType: "text/plain" }),
      empty(415),
    );
    assert.deepEqual(
      await postBootstrap(origin, {
        ...input,
        token: createBootstrapToken().token,
      }),
      empty(400),
    );
    assert.deepEqual(await postBootstrap(origin, input), empty(204));
    assert.deepEqual(await postBootstrap(origin, input), empty(400));

    const rows = withDb((db) =>
      db
        .prepare(
          `
      SELECT a.email_normalized AS email, a.role_key AS role, c.password_hash AS hash
      FROM user_accounts a JOIN account_password_credentials c ON c.user_id = a.id
    `,
        )
        .all(),
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].email, "fixture.admin@xn--exmple-cua.invalid");
    assert.equal(rows[0].role, "administrator");
    assert.equal(await verifyPassword(input.password, rows[0].hash), true);
    assert.equal((await app.inject("/health/ready")).statusCode, 503);
  } finally {
    await local?.close();
    await app.close();
  }
});

test("local installations never return internal diagnostics", async () => {
  const host = "127.0.0.1";
  const local = await startLocalBootstrapEndpoint(
    { host, port: 0 },
    async () => {
      throw new Error("Fictitious sensitive diagnostic");
    },
  );
  assert.ok(local);
  try {
    const origin = `http://${host}:${local.port}`;
    const result = await postBootstrap(origin, {
      email: "fixture@example.invalid",
      password: "A fictitious passphrase",
      token: "fixture-local-token",
    });
    assert.deepEqual(result, { status: 503, body: "", cache: "no-store" });
  } finally {
    await local.close();
  }
});
