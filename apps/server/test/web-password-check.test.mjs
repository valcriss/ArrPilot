import assert from "node:assert/strict";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { checkWebPasswordUnderStartupLease } from "../../../packages/database/dist/web-password-factor.js";
import { createGuardedWebPasswordCheck } from "../dist/application/guarded-web-password.js";
import { verifyWebPasswordFactor } from "../dist/application/verify-web-password-factor.js";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import { fixture } from "./bootstrap-fixture.mjs";

test("the password from bootstrap verifies privately without granting a session", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const created = await initializeOfflineAdministrator(file, input);
  assert.equal(created.kind, "created");

  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const check = (changed = {}) =>
    verifyWebPasswordFactor(
      { ...input, ...changed },
      lease.checkWebPasswordFactor,
    );
  try {
    assert.deepEqual(await check(), {
      kind: "password_verified",
      userId: created.id,
    });
    assert.equal(
      await check({ password: "An explicitly wrong fixture passphrase" }),
      null,
    );
    assert.equal(await check({ email: "absent@example.invalid" }), null);
    assert.equal(await check({ email: "incomplete" }), null);
    assert.equal(await check({ password: "short" }), null);

    withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0"));
    assert.equal(await check(), null);
    assert.equal(
      await lease.checkWebPasswordFactor(
        "fixture.admin@xn--exmple-cua.invalid",
        input.password,
      ),
      null,
    );
    withDb((db) => {
      db.exec("UPDATE user_accounts SET is_active = 1");
      // A deliberately noncanonical fixture envelope that passes SQLite's
      // coarse shape check but not the bounded Argon2 parser.
      db.prepare(
        "UPDATE account_password_credentials SET password_hash = ?",
      ).run(
        "$argon2id$v=19$m=1,t=3,p=1$" + "A".repeat(22) + "$" + "A".repeat(43),
      );
    });
    assert.equal(await check(), null);
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      ),
      0,
    );
  } finally {
    await lease.release();
  }
  assert.equal(await check(), null);
});

test("a stopped lease cannot verify even an otherwise correct password", async (t) => {
  const { file, input } = await fixture(t);
  assert.equal(
    (await initializeOfflineAdministrator(file, input)).kind,
    "created",
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    assert.equal(
      (await verifyWebPasswordFactor(input, lease.checkWebPasswordFactor)).kind,
      "password_verified",
    );
    const result = verifyWebPasswordFactor(input, lease.checkWebPasswordFactor);
    await lease.release();
    assert.equal(await result, null);
  } finally {
    await lease.release();
  }
});

test("an account disabled between password evaluation and confirmation cannot verify", async (t) => {
  const { file, input, withDb } = await fixture(t);
  assert.equal(
    (await initializeOfflineAdministrator(file, input)).kind,
    "created",
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  let reads = 0;
  try {
    const confirmed = await checkWebPasswordUnderStartupLease(
      file,
      async (read) => {
        reads += 1;
        if (reads === 2)
          withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0"));
        return read();
      },
      "fixture.admin@xn--exmple-cua.invalid",
      input.password,
    );
    assert.equal(reads, 2);
    assert.equal(confirmed, null);
  } finally {
    await lease.release();
  }
});

test("the guarded password factor stops before SQLite verification and reopens after its window", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const created = await initializeOfflineAdministrator(file, input);
  assert.equal(created.kind, "created");

  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  let reads = 0;
  let now = 0;
  const verify = createGuardedWebPasswordCheck(
    (email, password) => {
      reads += 1;
      return lease.checkWebPasswordFactor(email, password);
    },
    { now: () => now },
  );
  const first = { ...input, peerIp: "192.0.2.10" };
  const incorrect = {
    ...first,
    password: "An explicitly wrong fixture passphrase",
  };
  try {
    assert.equal(
      await verify({ ...first, email: "unknown@example.invalid" }),
      null,
    );
    for (let i = 0; i < 4; i += 1) assert.equal(await verify(incorrect), null);
    assert.equal(reads, 5);

    now = 899_999;
    assert.equal(await verify(first), null);
    assert.equal(await verify({ ...first, peerIp: "::ffff:192.0.2.10" }), null);
    assert.equal(reads, 5, "blocked requests never call the credential store");

    now = 900_000;
    assert.deepEqual(await verify(first), {
      kind: "password_verified",
      userId: created.id,
    });
    assert.equal(reads, 6);
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      ),
      0,
    );
  } finally {
    await lease.release();
  }
  assert.equal(await verify(first), null);
});
