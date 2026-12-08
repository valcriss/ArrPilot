import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createBootstrapToken, verifyPassword } from "@arrpilot/security";
import { buildApp } from "../dist/app.js";
import {
  localBootstrapPath,
  startLocalBootstrapEndpoint,
} from "../dist/http/local-bootstrap-endpoint.js";
import { startLocalBootstrapSession } from "../dist/infrastructure/local-bootstrap-session.js";
import { fixture } from "./bootstrap-fixture.mjs";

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

const temporaryListener = { host: "127.0.0.1", port: 0 };
const temporaryOrigin = (session) =>
  `http://${temporaryListener.host}:${session.port}`;

test("temporary setup refuses a busy database, and no longer holds the lease after explicit close", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const session = await startLocalBootstrapSession(file, temporaryListener);
  assert.equal(session.kind, "listening");
  try {
    assert.deepEqual(
      await startLocalBootstrapSession(file, temporaryListener),
      {
        kind: "unavailable",
      },
    );
    assert.equal(
      (
        await postBootstrap(temporaryOrigin(session), {
          ...input,
          token: createBootstrapToken().token,
        })
      ).status,
      400,
    );
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      ),
      0,
    );
  } finally {
    await session.close();
  }
  assert.equal(session.close(), session.done);
  await assert.rejects(postBootstrap(temporaryOrigin(session), input));
  const reopened = await startLocalBootstrapSession(file, temporaryListener);
  assert.equal(reopened.kind, "listening");
  await reopened.close();
});

test("temporary setup uses the existing deadline, closes, and leaves the token untouched", async (t) => {
  const { file, input, expiresAt, digest, withDb } = await fixture(t);
  let now = expiresAt - 100;
  let expire;
  let canceled = false;
  const session = await startLocalBootstrapSession(file, temporaryListener, {
    now: () => now,
    schedule(callback, delayMs) {
      assert.equal(delayMs, 100);
      expire = callback;
      return () => {
        canceled = true;
      };
    },
  });
  assert.equal(session.kind, "listening");
  try {
    now = expiresAt;
    // Even if timer dispatch is delayed, the service no longer accepts input.
    assert.equal(
      (await postBootstrap(temporaryOrigin(session), input)).status,
      503,
    );
    expire();
    await session.done;
    assert.equal(canceled, true);
    await assert.rejects(postBootstrap(temporaryOrigin(session), input));
    const lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    await lease.release();
    const row = withDb((db) =>
      db
        .prepare(
          "SELECT token_digest AS digest, expires_at_ms AS expires FROM bootstrap_state",
        )
        .get(),
    );
    assert.equal(row.digest, digest);
    assert.equal(row.expires, expiresAt);
  } finally {
    await session.close();
  }
});

test("temporary setup refuses both absent and expired token state, and releases on bind failure", async (t) => {
  const { file, digest, expiresAt, withDb } = await fixture(t);
  const put = (proof, expires) =>
    withDb((db) =>
      db
        .prepare(
          "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ? WHERE id = 1",
        )
        .run(proof, expires),
    );
  for (const [proof, expires] of [
    [null, null],
    [digest, Date.now() - 1],
  ]) {
    put(proof, expires);
    assert.deepEqual(
      await startLocalBootstrapSession(file, temporaryListener),
      {
        kind: "not_pending",
      },
    );
  }
  put(digest, expiresAt);
  let beforeBind = true;
  assert.deepEqual(
    await startLocalBootstrapSession(file, temporaryListener, {
      now() {
        if (!beforeBind) return expiresAt;
        beforeBind = false;
        return expiresAt - 1;
      },
      schedule() {
        assert.fail("expired after binding");
      },
    }),
    { kind: "not_pending" },
  );
  const occupied = createServer();
  const ready = once(occupied, "listening");
  occupied.listen({ host: temporaryListener.host, port: 0 });
  await ready;
  try {
    assert.deepEqual(
      await startLocalBootstrapSession(file, {
        host: temporaryListener.host,
        port: occupied.address().port,
      }),
      { kind: "unavailable" },
    );
    const lease = await acquireStartupDatabase(file);
    assert.equal(lease.status, "verified");
    await lease.release();
  } finally {
    await new Promise((resolve) => occupied.close(resolve));
  }
});

test("temporary setup delivers the success response, stops, and cannot restart after creation", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const session = await startLocalBootstrapSession(file, temporaryListener);
  assert.equal(session.kind, "listening");
  try {
    const origin = temporaryOrigin(session);
    assert.deepEqual(await postBootstrap(origin, input), {
      status: 204,
      body: "",
      cache: "no-store",
    });
    await session.done;
    await assert.rejects(postBootstrap(origin, input));
    assert.deepEqual(
      await startLocalBootstrapSession(file, temporaryListener),
      {
        kind: "not_pending",
      },
    );
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM user_accounts").get().n,
      ),
      1,
    );
  } finally {
    await session.close();
  }
});

test("only the exact local navigation serves the uncached installation document", async (t) => {
  const { file } = await fixture(t);
  const session = await startLocalBootstrapSession(file, temporaryListener);
  assert.equal(session.kind, "listening");
  try {
    const origin = temporaryOrigin(session);
    const fr = await globalThis.fetch(origin, {
      headers: { "Accept-Language": "fr-FR" },
    });
    assert.equal(fr.status, 200);
    assert.equal(fr.headers.get("cache-control"), "no-store");
    assert.equal(fr.headers.get("content-language"), "fr");
    assert.match(
      fr.headers.get("content-security-policy"),
      /frame-ancestors 'none'; form-action 'none'/,
    );
    assert.match(await fr.text(), /Créer le premier administrateur/);
    const en = await globalThis.fetch(origin, {
      headers: { "Accept-Language": "en-US" },
    });
    assert.equal(en.headers.get("content-language"), "en");
    assert.match(await en.text(), /Create the first administrator/);
    assert.equal(
      (await globalThis.fetch(origin + "/?unexpected=1")).status,
      404,
    );
    assert.equal(
      (
        await globalThis.fetch(origin, {
          headers: { "X-Forwarded-Host": "local.invalid" },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await globalThis.fetch(origin, {
          headers: { Origin: "http://unrelated.invalid" },
        })
      ).status,
      403,
    );
  } finally {
    await session.close();
  }
});
