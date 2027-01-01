import assert from "node:assert/strict";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import {
  checkWebPasswordUnderStartupLease,
  createAdminEnrollmentProofs,
  createWebLoginPasswordProofs,
} from "../../../packages/database/dist/web-password-factor.js";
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

const enrollmentEmail = "fixture.admin@xn--exmple-cua.invalid";

test("the local proof is opaque and bound to the exact ceremony and lease", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const ceremony = Object.freeze({});
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  let proof;
  try {
    assert.equal(
      await lease.issueAdminEnrollmentPasswordProof(
        ceremony,
        enrollmentEmail,
        "Wrong fixture passphrase",
      ),
      null,
    );
    assert.equal(
      await lease.issueAdminEnrollmentPasswordProof(
        true,
        enrollmentEmail,
        input.password,
      ),
      null,
    );
    proof = await lease.issueAdminEnrollmentPasswordProof(
      ceremony,
      enrollmentEmail,
      input.password,
    );
    assert.ok(proof);
    assert.equal(JSON.stringify(proof), "{}");
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof({}, proof),
      null,
    );
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(
        ceremony,
        JSON.parse(JSON.stringify(proof)),
      ),
      null,
    );
    assert.deepEqual(
      await lease.recheckAdminEnrollmentPasswordProof(ceremony, proof),
      { userId: admin.id },
    );
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      ),
      0,
    );
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM totp_factors").get().n,
      ),
      0,
    );
    withDb((db) => db.exec("UPDATE user_accounts SET role_key = 'observer'"));
    assert.equal(
      await lease.issueAdminEnrollmentPasswordProof(
        ceremony,
        enrollmentEmail,
        input.password,
      ),
      null,
    );
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(ceremony, proof),
      null,
    );
    withDb((db) =>
      db.exec("UPDATE user_accounts SET role_key = 'administrator'"),
    );
    proof = await lease.issueAdminEnrollmentPasswordProof(
      ceremony,
      enrollmentEmail,
      input.password,
    );
    assert.ok(proof);
  } finally {
    await lease.release();
  }
  assert.equal(
    await lease.recheckAdminEnrollmentPasswordProof(ceremony, proof),
    null,
  );
  const second = await acquireStartupDatabase(file);
  assert.equal(second.status, "verified");
  try {
    assert.equal(
      await second.recheckAdminEnrollmentPasswordProof(ceremony, proof),
      null,
    );
  } finally {
    await second.release();
  }
});

test("a local proof expires at two minutes, including time queued for SQLite", async (t) => {
  const { file, input } = await fixture(t);
  const created = await initializeOfflineAdministrator(file, input);
  assert.equal(created.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  try {
    let now = 10;
    const early = Object.freeze({});
    const proofs = createAdminEnrollmentProofs(
      file,
      (read) => read(),
      () => now,
    );
    const proof = await proofs.issue(early, enrollmentEmail, input.password);
    assert.ok(proof);
    now = 120_009;
    assert.deepEqual(await proofs.recheck(early, proof), {
      userId: created.id,
    });
    now = 120_010;
    assert.equal(await proofs.recheck(early, proof), null);

    let advanceOnRead = false;
    const queued = createAdminEnrollmentProofs(
      file,
      (read) => {
        if (advanceOnRead) now += 1;
        return read();
      },
      () => now,
    );
    const next = Object.freeze({});
    now = 10;
    const later = await queued.issue(next, enrollmentEmail, input.password);
    assert.ok(later);
    now = 120_009;
    advanceOnRead = true;
    assert.equal(await queued.recheck(next, later), null);
  } finally {
    await lease.release();
  }
});

test("credential changes or account deactivation invalidate a previous local proof", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const ceremony = Object.freeze({});
  const issue = () =>
    lease.issueAdminEnrollmentPasswordProof(
      ceremony,
      enrollmentEmail,
      input.password,
    );
  try {
    const beforeEpoch = await issue();
    assert.ok(beforeEpoch);
    withDb((db) =>
      db.exec(
        "UPDATE account_password_credentials SET updated_at_ms = updated_at_ms + 1",
      ),
    );
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(ceremony, beforeEpoch),
      null,
    );

    const beforeDisable = await issue();
    assert.ok(beforeDisable);
    withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0"));
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(ceremony, beforeDisable),
      null,
    );
    assert.equal(await issue(), null);
  } finally {
    await lease.release();
  }
});

test("failed or stale local authentication never produces a usable proof", async (t) => {
  const { file, input } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const ceremony = Object.freeze({});
  const read = (op) => op();
  try {
    let now = Number.NaN;
    const proofs = createAdminEnrollmentProofs(file, read, () => now);
    assert.equal(
      await proofs.issue(ceremony, enrollmentEmail, input.password),
      null,
    );
    now = -1;
    assert.equal(
      await proofs.issue(ceremony, enrollmentEmail, input.password),
      null,
    );

    now = 1;
    assert.equal(
      await proofs.issue(null, enrollmentEmail, input.password),
      null,
    );
    assert.equal(await proofs.issue(ceremony, null, input.password), null);
    assert.equal(
      await proofs.issue(ceremony, "x".repeat(255), input.password),
      null,
    );
    assert.equal(await proofs.issue(ceremony, enrollmentEmail, "short"), null);

    const missingDb = createAdminEnrollmentProofs(file + ".missing", read);
    assert.equal(
      await missingDb.issue(ceremony, enrollmentEmail, input.password),
      null,
    );

    let reads = 0;
    const slow = createAdminEnrollmentProofs(
      file,
      (op) => {
        if (++reads === 2) now += 120_000;
        return op();
      },
      () => now,
    );
    assert.equal(
      await slow.issue(ceremony, enrollmentEmail, input.password),
      null,
    );
    assert.equal(reads, 2);

    const proof = await proofs.issue(ceremony, enrollmentEmail, input.password);
    assert.ok(proof);
    now -= 1;
    assert.equal(await proofs.recheck(ceremony, proof), null);
  } finally {
    await lease.release();
  }
});

test("web password proof is internal, single-issue, and distinct from local enrollment", async (t) => {
  const { file, input, withDb } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const email = "fixture.admin@xn--exmple-cua.invalid";
  const attempt = {};
  try {
    const pending = lease.issueWebLoginPasswordProof(
      attempt,
      email,
      input.password,
    );
    assert.equal(
      await lease.issueWebLoginPasswordProof(attempt, email, input.password),
      null,
    );
    const proof = await pending;
    assert.ok(proof);
    assert.equal(Object.getPrototypeOf(proof), null);
    assert.deepEqual(Object.keys(proof), []);
    assert.deepEqual(await lease.recheckWebLoginPasswordProof(attempt, proof), {
      userId: admin.id,
      roleKey: "administrator",
    });
    assert.equal(await lease.recheckWebLoginPasswordProof({}, proof), null);
    assert.equal(
      await lease.recheckAdminEnrollmentPasswordProof(attempt, proof),
      null,
    );
    const enrollment = await lease.issueAdminEnrollmentPasswordProof(
      attempt,
      email,
      input.password,
    );
    assert.ok(enrollment);
    assert.equal(
      await lease.recheckWebLoginPasswordProof(attempt, enrollment),
      null,
    );
    await lease.cancelWebLoginPasswordProof(attempt);
    assert.equal(
      await lease.recheckWebLoginPasswordProof(attempt, proof),
      null,
    );
    assert.equal(
      await lease.issueWebLoginPasswordProof(attempt, email, input.password),
      null,
    );
    assert.equal(
      withDb(
        (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
      ),
      0,
    );
  } finally {
    await lease.release();
  }
});

test("web password proof expires at two minutes and does not survive account changes", async (t) => {
  const { file, input, withDb } = await fixture(t);
  assert.equal(
    (await initializeOfflineAdministrator(file, input)).kind,
    "created",
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const email = "fixture.admin@xn--exmple-cua.invalid";
  let now = 0;
  const registry = createWebLoginPasswordProofs(
    file,
    (read) => read(),
    () => now,
  );
  try {
    const expiring = {};
    const expiringProof = await registry.issue(expiring, email, input.password);
    assert.ok(expiringProof);
    now = 119_999;
    assert.ok(await registry.recheck(expiring, expiringProof));
    now = 120_000;
    assert.equal(await registry.recheck(expiring, expiringProof), null);
    for (const [change, restore] of [
      [
        "UPDATE user_accounts SET role_key = 'observer'",
        "UPDATE user_accounts SET role_key = 'administrator'",
      ],
      [
        "UPDATE user_accounts SET is_active = 0",
        "UPDATE user_accounts SET is_active = 1",
      ],
      [
        "UPDATE account_password_credentials SET updated_at_ms = updated_at_ms + 1",
        null,
      ],
    ]) {
      const attempt = {};
      const proof = await registry.issue(attempt, email, input.password);
      assert.ok(proof);
      withDb((db) => db.exec(change));
      assert.equal(await registry.recheck(attempt, proof), null);
      if (restore) withDb((db) => db.exec(restore));
      assert.equal(await registry.recheck(attempt, proof), null);
    }
    const last = {};
    const proof = await lease.issueWebLoginPasswordProof(
      last,
      email,
      input.password,
    );
    assert.ok(proof);
    await lease.release();
    assert.equal(await lease.recheckWebLoginPasswordProof(last, proof), null);
  } finally {
    await lease.release();
  }
});

test("cancelled or expired web verification cannot issue a proof after SQLite work", async (t) => {
  const { file, input } = await fixture(t);
  assert.equal(
    (await initializeOfflineAdministrator(file, input)).kind,
    "created",
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const email = "fixture.admin@xn--exmple-cua.invalid";
  try {
    const attempt = {};
    let clock = 0;
    let reads = 0;
    const registry = createWebLoginPasswordProofs(
      file,
      async (read) => {
        reads += 1;
        // The atomic login snapshot now reads credentials, role and assignment
        // together. Advance at the second (post-password) SQLite snapshot, not
        // a superseded third role-only query.
        if (reads === 2) clock = 120_000;
        return read();
      },
      () => clock,
    );
    assert.equal(await registry.issue(attempt, email, input.password), null);
    assert.equal(reads, 2);
    const cancelled = {};
    const result = registry.issue(cancelled, email, input.password);
    registry.cancel(cancelled);
    assert.equal(await result, null);
    assert.equal(await registry.issue(null, email, input.password), null);
    const invalidClock = createWebLoginPasswordProofs(
      file,
      (read) => read(),
      () => -1,
    );
    assert.equal(await invalidClock.issue({}, email, input.password), null);
  } finally {
    await lease.release();
  }
});
