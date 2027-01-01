import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope, readWebSessionDigest } from "@arrpilot/security";
import {
  createAdminEnrollmentProofs,
  createWebLoginPasswordProofs,
} from "../../../packages/database/dist/web-password-factor.js";
import {
  confirmPendingAdminTotpUnderStartupLease,
  consumeWebTotpUnderStartupLease,
  createWebRecoveryCodeSessionUnderStartupLease,
} from "../../../packages/database/dist/web-totp-factor.js";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
import { createPrivateWebLogin } from "../dist/application/private-web-login.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { fixture } from "./bootstrap-fixture.mjs";

const factorId = "fixture-factor";
const seed = Buffer.from("12345678901234567890", "ascii"); // RFC 4226 fixture
const now = () => 60_000;

async function enrolledFixture(t, confirmed = true) {
  const cleanup = [];
  let release;
  t.after(async () => {
    try {
      await release?.();
    } finally {
      for (const dispose of cleanup) await dispose();
    }
  });
  const { file, input, withDb } = await fixture({
    after: (dispose) => cleanup.push(dispose),
  });
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const vault = createSecretEnvelope(
    "fixture-key",
    new Map([["fixture-key", Buffer.alloc(32, 83)]]),
  );
  const context = { purpose: "totp", ownerId: admin.id, recordId: factorId };
  const envelope = vault.seal(seed, context);
  withDb((db) =>
    db
      .prepare(
        `INSERT INTO totp_factors
      (id, user_id, secret_envelope, created_at_ms, confirmed_at_ms, last_accepted_step)
      VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        factorId,
        admin.id,
        envelope,
        1_000,
        confirmed ? 30_000 : null,
        confirmed ? 1 : null,
      ),
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  release = lease.release;
  return {
    file,
    withDb,
    vault,
    lease,
    admin,
    input,
    context,
    step: () =>
      withDb(
        (db) =>
          db
            .prepare("SELECT last_accepted_step AS step FROM totp_factors")
            .get().step,
      ),
  };
}

test("a confirmed TOTP code is accepted only once, without issuing a session", async (t) => {
  const { lease, vault, withDb, admin, step } = await enrolledFixture(t);
  assert.equal(
    await lease.consumeWebTotpFactor(admin.id, "287082", vault.open, now),
    false,
  );
  assert.equal(
    await lease.consumeWebTotpFactor(admin.id, "000000", vault.open, now),
    false,
  );
  assert.equal(step(), 1);
  const pending = [1, 2].map(() =>
    lease.consumeWebTotpFactor(admin.id, "359152", vault.open, now),
  );
  assert.deepEqual((await Promise.all(pending)).sort(), [false, true]);
  assert.equal(step(), 2);
  assert.equal(
    await lease.consumeWebTotpFactor(admin.id, "359152", vault.open, now),
    false,
  );
  assert.equal(
    withDb(
      (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
    ),
    0,
  );
});

test("even two readers with the same prior watermark cannot both advance it", async (t) => {
  const { file, vault, admin, step } = await enrolledFixture(t);
  // Keep the real startup lease held and coordinate the fixture's two database
  // reads so the test exercises the database comparison, not just slot admission.
  const gate = Promise.withResolvers();
  let sent = 0;
  let candidates = 0;
  const attempt = () => {
    let calls = 0;
    return consumeWebTotpUnderStartupLease(
      file,
      async (op) => {
        if (++calls === 1) {
          const snapshot = await op();
          if (++sent === 2) gate.resolve();
          await gate.promise;
          return snapshot;
        }
        candidates += 1;
        return op();
      },
      admin.id,
      "359152",
      vault.open,
      now,
    );
  };
  assert.deepEqual((await Promise.all([attempt(), attempt()])).sort(), [
    false,
    true,
  ]);
  assert.equal(candidates, 2);
  assert.equal(step(), 2);
});

test("a post-read change to the owner or the envelope prevents consumption", async (t) => {
  const { lease, vault, withDb, admin, context, step } =
    await enrolledFixture(t);
  const invalidation = [
    () => withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0")),
    () =>
      withDb((db) => {
        db.exec("UPDATE user_accounts SET is_active = 1");
        db.prepare("UPDATE totp_factors SET secret_envelope = ?").run(
          vault.seal(seed, context),
        );
      }),
  ];
  for (const change of invalidation) {
    withDb((db) => db.exec("UPDATE user_accounts SET is_active = 1"));
    let recovered;
    const verified = await lease.consumeWebTotpFactor(
      admin.id,
      "359152",
      (envelope, aad) => {
        recovered = vault.open(envelope, aad);
        change();
        return recovered;
      },
      now,
    );
    assert.equal(verified, false);
    assert.ok(
      recovered?.every((byte) => byte === 0),
      "the opened seed is cleared",
    );
    assert.equal(step(), 1);
  }
});

test("unconfirmed, damaged, disabled and closed factors do not produce a success", async (t) => {
  const { lease, vault, withDb, admin, step } = await enrolledFixture(t, false);
  const check = () =>
    lease.consumeWebTotpFactor(admin.id, "359152", vault.open, now);
  assert.equal(await check(), false);
  assert.equal(step(), null);
  const mismatchedContext = {
    purpose: "totp",
    ownerId: admin.id,
    recordId: "another-fixture",
  };
  withDb((db) =>
    db
      .prepare(
        `UPDATE totp_factors
      SET confirmed_at_ms = 30000, last_accepted_step = 1, secret_envelope = ?`,
      )
      .run(vault.seal(seed, mismatchedContext)),
  );
  assert.equal(await check(), false);
  withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0"));
  assert.equal(await check(), false);
  await lease.release();
  assert.equal(await check(), false);
  assert.equal(step(), 1);
});

function liveCredential(withDb) {
  return withDb((db) => {
    const row = db
      .prepare(
        "SELECT password_hash AS hash, updated_at_ms AS version FROM account_password_credentials",
      )
      .get();
    return {
      email: enrollmentEmail,
      hash: row.hash,
      updatedAtMs: BigInt(row.version),
    };
  });
}

function materialForFixture(withDb, ownerId, id = factorId) {
  return {
    ownerId,
    factorId: id,
    secretEnvelope: pendingRow(withDb).secret_envelope,
  };
}

test("confirming a pending admin factor also consumes its first code", async (t) => {
  const { file, lease, vault, withDb, admin, step } = await enrolledFixture(
    t,
    false,
  );
  const confirm = (id, code) =>
    confirmPendingAdminTotpUnderStartupLease(
      file,
      (op) => op(),
      materialForFixture(withDb, admin.id, id),
      code,
      vault.open,
      liveCredential(withDb),
      () => true,
      now,
    );

  assert.equal(await confirm("wrong-factor", "359152"), false);
  assert.equal(await confirm(factorId, "000000"), false);
  assert.equal(step(), null);
  assert.equal(await confirm(factorId, "359152"), true);
  assert.equal(step(), 2);
  assert.equal(await confirm(factorId, "359152"), false);
  assert.deepEqual(
    withDb((db) =>
      db
        .prepare(
          "SELECT user_id,code,observed_at_ms FROM arr_account_security_notifications",
        )
        .all(),
    ).map((x) => ({ ...x })),
    [{ user_id: admin.id, code: "mfa-enrolled", observed_at_ms: now() }],
  );
  assert.equal(
    await lease.consumeWebTotpFactor(admin.id, "359152", vault.open, now),
    false,
  );
  assert.equal(
    withDb(
      (db) =>
        db.prepare("SELECT confirmed_at_ms AS ms FROM totp_factors").get().ms,
    ),
    now(),
  );
  assert.equal(
    withDb(
      (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
    ),
    0,
  );
});

function fixtureCodeAt(ms) {
  const moving = Buffer.alloc(8);
  moving.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
  const digest = createHmac("sha1", seed).update(moving).digest();
  return String(
    (digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000,
  ).padStart(6, "0");
}

test("confirmation expires at five minutes and rejects a rolled-back clock", async (t) => {
  const { file, vault, withDb, admin, step } = await enrolledFixture(t, false);
  const confirmAt = (ms, code = fixtureCodeAt(ms)) =>
    confirmPendingAdminTotpUnderStartupLease(
      file,
      (op) => op(),
      materialForFixture(withDb, admin.id),
      code,
      vault.open,
      liveCredential(withDb),
      () => true,
      () => ms,
    );
  assert.equal(await confirmAt(999), false);
  assert.equal(await confirmAt(301_000), false);
  assert.equal(step(), null);
  assert.equal(await confirmAt(300_999), true);
  assert.equal(step(), 10);

  withDb((db) =>
    db.exec(
      "UPDATE totp_factors SET confirmed_at_ms = NULL, last_accepted_step = NULL, created_at_ms = 60000",
    ),
  );
  assert.equal(await confirmAt(60_000, "287082"), false);
  assert.equal(step(), null);
});

test("changes after reading an enrollment prevent its confirmation", async (t) => {
  const { file, vault, withDb, admin, context, step } = await enrolledFixture(
    t,
    false,
  );
  const changes = [
    () => withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0")),
    () =>
      withDb((db) => db.exec("UPDATE user_accounts SET role_key = 'observer'")),
    () =>
      withDb((db) => db.exec("UPDATE totp_factors SET created_at_ms = 2000")),
    () =>
      withDb((db) =>
        db
          .prepare("UPDATE totp_factors SET secret_envelope = ?")
          .run(vault.seal(seed, context)),
      ),
  ];
  for (const change of changes) {
    withDb((db) =>
      db.exec(
        "UPDATE user_accounts SET is_active = 1, role_key = 'administrator'",
      ),
    );
    let recovered;
    assert.equal(
      await confirmPendingAdminTotpUnderStartupLease(
        file,
        (op) => op(),
        materialForFixture(withDb, admin.id),
        "359152",
        (envelope, aad) => {
          recovered = vault.open(envelope, aad);
          change();
          return recovered;
        },
        liveCredential(withDb),
        () => true,
        now,
      ),
      false,
    );
    assert.ok(recovered?.every((byte) => byte === 0));
    assert.equal(step(), null);
  }
});

test("two confirmations of the same snapshot do not replace each other", async (t) => {
  const { file, vault, admin, withDb, step } = await enrolledFixture(t, false);
  const gate = Promise.withResolvers();
  let snapshots = 0;
  let writes = 0;
  const attempt = () => {
    let calls = 0;
    return confirmPendingAdminTotpUnderStartupLease(
      file,
      async (op) => {
        if (++calls === 1) {
          const snapshot = await op();
          if (++snapshots === 2) gate.resolve();
          await gate.promise;
          return snapshot;
        }
        ++writes;
        return op();
      },
      materialForFixture(withDb, admin.id),
      "359152",
      vault.open,
      liveCredential(withDb),
      () => true,
      now,
    );
  };
  assert.deepEqual((await Promise.all([attempt(), attempt()])).sort(), [
    false,
    true,
  ]);
  assert.equal(writes, 2);
  assert.equal(step(), 2);
  assert.equal(
    withDb(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='mfa-enrolled'",
          )
          .get(admin.id).n,
    ),
    1,
  );
});

const enrollmentEmail = "fixture.admin@xn--exmple-cua.invalid";
const pendingRow = (withDb) =>
  withDb((db) => db.prepare("SELECT * FROM totp_factors").get());

function materialFor(vault, ownerId, id, key = seed) {
  return {
    ownerId,
    factorId: id,
    secretEnvelope: vault.seal(key, {
      purpose: "totp",
      ownerId,
      recordId: id,
    }),
  };
}

test("only an exact local password proof stages a factor once", async (t) => {
  const { lease, vault, withDb, admin, input } = await enrolledFixture(
    t,
    false,
  );
  withDb((db) => db.exec("DELETE FROM totp_factors"));
  const ceremony = Object.freeze({});
  const proof = await lease.issueAdminEnrollmentPasswordProof(
    ceremony,
    enrollmentEmail,
    input.password,
  );
  assert.ok(proof);
  const a = materialFor(vault, admin.id, "first-pending");
  const b = materialFor(vault, admin.id, "second-pending");
  const stage = (material) =>
    lease.stageAdminTotpFactor(ceremony, proof, material, vault.open);
  assert.equal(
    await lease.stageAdminTotpFactor({}, proof, a, vault.open),
    false,
  );
  assert.equal(
    await lease.stageAdminTotpFactor(ceremony, {}, a, vault.open),
    false,
  );
  assert.equal(await stage(null), false);
  assert.equal(await stage({ ...a, ownerId: "another-admin" }), false);
  assert.equal(await stage({ ...a, factorId: "other-id" }), false);
  assert.equal(await stage({ ...a, factorId: ".." }), false);
  assert.equal(await stage({ ...a, secretEnvelope: "unsealed" }), false);
  assert.equal(await stage({ ...a, secretEnvelope: "x".repeat(257) }), false);
  assert.equal(
    await stage(materialFor(vault, admin.id, "wrong-length", Buffer.alloc(19))),
    false,
  );
  assert.equal(pendingRow(withDb), undefined);

  let opened;
  const results = await Promise.all([
    lease.stageAdminTotpFactor(ceremony, proof, a, (envelope, ctx) => {
      opened = vault.open(envelope, ctx);
      return opened;
    }),
    stage(b),
  ]);
  assert.deepEqual(results, [true, false]);
  const row = pendingRow(withDb);
  assert.equal(row.id, a.factorId);
  assert.equal(row.secret_envelope, a.secretEnvelope);
  assert.equal(row.confirmed_at_ms, null);
  assert.equal(row.last_accepted_step, null);
  assert.ok(opened?.every((byte) => byte === 0));
  assert.equal(
    withDb(
      (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
    ),
    0,
  );
  const independent = await lease.issueAdminEnrollmentPasswordProof(
    ceremony,
    enrollmentEmail,
    input.password,
  );
  assert.ok(independent);
  assert.equal(
    await lease.stageAdminTotpFactor(ceremony, independent, b, vault.open),
    false,
  );
  assert.equal(pendingRow(withDb).id, a.factorId);
  withDb((db) => db.exec("DELETE FROM totp_factors"));
  assert.equal(await stage(b), false);
  await lease.release();
  assert.equal(await stage(b), false);
});

test("only an expired pending factor can be replaced, at the exact five minute boundary", async (t) => {
  const { file, vault, withDb, admin, input } = await enrolledFixture(t, false);
  let wall = 300_999;
  const registry = createAdminEnrollmentProofs(
    file,
    (op) => op(),
    () => 1,
    () => wall,
  );
  const ceremony = Object.freeze({});
  const proof = await registry.issue(ceremony, enrollmentEmail, input.password);
  assert.ok(proof);
  const next = materialFor(vault, admin.id, "replacement");
  assert.equal(
    await registry.stageTotp(ceremony, proof, next, vault.open),
    false,
  );
  assert.equal(pendingRow(withDb).id, factorId);

  wall = 301_000;
  assert.equal(
    await registry.stageTotp(
      ceremony,
      proof,
      materialFor(vault, admin.id, factorId),
      vault.open,
    ),
    false,
  );
  assert.equal(
    await registry.stageTotp(ceremony, proof, next, vault.open),
    true,
  );
  assert.equal(pendingRow(withDb).created_at_ms, wall);
  assert.equal(pendingRow(withDb).id, next.factorId);

  withDb((db) =>
    db.exec(
      "UPDATE totp_factors SET confirmed_at_ms = 301000, last_accepted_step = 10",
    ),
  );
  const other = await registry.issue(ceremony, enrollmentEmail, input.password);
  assert.ok(other);
  wall = 900_000;
  assert.equal(
    await registry.stageTotp(
      ceremony,
      other,
      materialFor(vault, admin.id, "third"),
      vault.open,
    ),
    false,
  );
  assert.equal(pendingRow(withDb).id, next.factorId);
  assert.equal(pendingRow(withDb).confirmed_at_ms, 301000);
});

test("staging revalidates the live credential in the same statement as the insert", async (t) => {
  const { file, vault, withDb, admin, input } = await enrolledFixture(t, false);
  withDb((db) => db.exec("DELETE FROM totp_factors"));
  let clock = 1;
  let wall = 60_000;
  const ceremony = Object.freeze({});
  const registry = createAdminEnrollmentProofs(
    file,
    (op) => op(),
    () => clock,
    () => wall,
  );
  const material = materialFor(vault, admin.id, "pending");
  const changes = [
    () =>
      withDb((db) =>
        db.exec(
          "UPDATE account_password_credentials SET updated_at_ms = updated_at_ms + 1",
        ),
      ),
    () =>
      withDb((db) => db.exec("UPDATE user_accounts SET role_key = 'observer'")),
    () => withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0")),
    () => {
      clock += 120_000;
    },
    () => {
      wall = 0;
    },
  ];
  for (const change of changes) {
    withDb((db) =>
      db.exec(
        "UPDATE user_accounts SET role_key = 'administrator', is_active = 1",
      ),
    );
    const proof = await registry.issue(
      ceremony,
      enrollmentEmail,
      input.password,
    );
    assert.ok(proof);
    assert.equal(
      await registry.stageTotp(
        ceremony,
        proof,
        material,
        (envelope, context) => {
          const clear = vault.open(envelope, context);
          change();
          return clear;
        },
      ),
      false,
    );
    assert.equal(pendingRow(withDb), undefined);
  }
  wall = 60_000;
  const proof = await registry.issue(ceremony, enrollmentEmail, input.password);
  assert.ok(proof);
  assert.equal(
    await registry.stageTotp(ceremony, proof, material, vault.open),
    true,
  );
});

test("the private lease API confirms only the factor staged by its live local proof", async (t) => {
  const { lease, vault, withDb, admin, input } = await enrolledFixture(
    t,
    false,
  );
  withDb((db) => db.exec("DELETE FROM totp_factors"));
  const ceremony = Object.freeze({});
  const proof = await lease.issueAdminEnrollmentPasswordProof(
    ceremony,
    enrollmentEmail,
    input.password,
  );
  assert.ok(proof);
  const factor = materialFor(vault, admin.id, "pending-confirm");
  const confirm = (code) =>
    lease.confirmPendingAdminTotpFactor(ceremony, proof, code, vault.open);
  assert.equal(await confirm(fixtureCodeAt(Date.now())), false);
  assert.equal(
    await lease.stageAdminTotpFactor(ceremony, proof, factor, vault.open),
    true,
  );
  const checkAnother = await lease.issueAdminEnrollmentPasswordProof(
    ceremony,
    enrollmentEmail,
    input.password,
  );
  assert.ok(checkAnother);
  const code = fixtureCodeAt(Date.now());
  assert.equal(
    await lease.confirmPendingAdminTotpFactor(
      ceremony,
      checkAnother,
      code,
      vault.open,
    ),
    false,
  );
  assert.equal(
    await lease.confirmPendingAdminTotpFactor({}, proof, code, vault.open),
    false,
  );
  assert.deepEqual((await Promise.all([confirm(code), confirm(code)])).sort(), [
    false,
    true,
  ]);
  assert.equal(
    await lease.recheckAdminEnrollmentPasswordProof(ceremony, proof),
    null,
  );
  assert.equal(
    await lease.consumeWebTotpFactor(admin.id, code, vault.open),
    false,
  );
  assert.ok(pendingRow(withDb).confirmed_at_ms !== null);
  await lease.release();
  assert.equal(await confirm(code), false);
});

test("confirmation rechecks exact password version and the two-minute proof after reading", async (t) => {
  const { file, vault, withDb, admin, input } = await enrolledFixture(t, false);
  const ceremony = Object.freeze({});
  let monotonic = 1;
  const wall = 60_000;
  const registry = createAdminEnrollmentProofs(
    file,
    (read) => read(),
    () => monotonic,
    () => wall,
  );
  const factor = materialFor(vault, admin.id, "pending-confirm");
  for (const change of [
    () =>
      withDb((db) =>
        db.exec(
          "UPDATE account_password_credentials SET updated_at_ms = updated_at_ms + 1",
        ),
      ),
    () => {
      monotonic += 120_000;
    },
  ]) {
    withDb((db) => db.exec("DELETE FROM totp_factors"));
    const proof = await registry.issue(
      ceremony,
      enrollmentEmail,
      input.password,
    );
    assert.ok(proof);
    assert.equal(
      await registry.stageTotp(ceremony, proof, factor, vault.open),
      true,
    );
    let recovered;
    assert.equal(
      await registry.confirmTotp(ceremony, proof, "359152", (envelope, ctx) => {
        recovered = vault.open(envelope, ctx);
        change();
        return recovered;
      }),
      false,
    );
    assert.equal(pendingRow(withDb).confirmed_at_ms, null);
    assert.ok(recovered?.every((byte) => byte === 0));
  }
  assert.equal(
    withDb(
      (db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
    ),
    0,
  );
});

test("the attempt budget is shared and the staged envelope cannot be exchanged", async (t) => {
  const { file, vault, withDb, admin, input } = await enrolledFixture(t, false);
  withDb((db) => db.exec("DELETE FROM totp_factors"));
  const ceremony = Object.freeze({});
  const registry = createAdminEnrollmentProofs(
    file,
    (read) => read(),
    () => 1,
    now,
  );
  const proof = await registry.issue(ceremony, enrollmentEmail, input.password);
  assert.ok(proof);
  const pending = materialFor(vault, admin.id, "pending-confirm");
  assert.equal(
    await registry.stageTotp(ceremony, proof, pending, vault.open),
    true,
  );
  const replaced = materialFor(vault, admin.id, pending.factorId);
  let opens = 0;
  const open = (envelope, ctx) => {
    opens += 1;
    return vault.open(envelope, ctx);
  };
  withDb((db) =>
    db
      .prepare("UPDATE totp_factors SET secret_envelope = ?")
      .run(replaced.secretEnvelope),
  );
  assert.equal(
    await registry.confirmTotp(ceremony, proof, "359152", open),
    false,
  );
  assert.equal(opens, 0);
  withDb((db) =>
    db
      .prepare("UPDATE totp_factors SET secret_envelope = ?")
      .run(pending.secretEnvelope),
  );
  const failures = await Promise.all(
    Array.from({ length: 5 }, () =>
      registry.confirmTotp(ceremony, proof, "000000", open),
    ),
  );
  assert.deepEqual(failures, Array(5).fill(false));
  assert.equal(opens, 4, "the rejected replacement also consumed an attempt");
  assert.equal(
    await registry.confirmTotp(ceremony, proof, "359152", open),
    false,
  );
  assert.equal(pendingRow(withDb).confirmed_at_ms, null);
});

const loginEmail = "fixture.admin@xn--exmple-cua.invalid";
const sessionCount = (withDb) =>
  withDb((db) => db.prepare("SELECT count(*) AS n FROM web_sessions").get().n);

test("only the correct live password proof and fresh OTP create a default session", async (t) => {
  const { lease, vault, withDb, admin, input, step } = await enrolledFixture(t);
  const a = {},
    b = {};
  // Startup deliberately refuses overlapping database reads. Prepare the
  // two proofs serially, then compete for session creation using one code.
  const proof = await lease.issueWebLoginPasswordProof(
    a,
    loginEmail,
    input.password,
  );
  const another = await lease.issueWebLoginPasswordProof(
    b,
    loginEmail,
    input.password,
  );
  const code = fixtureCodeAt(Date.now());
  assert.ok(proof && another);
  assert.equal(
    await lease.completeWebLoginTotp(b, proof, code, vault.open),
    null,
  );
  const local = await lease.issueAdminEnrollmentPasswordProof(
    a,
    loginEmail,
    input.password,
  );
  assert.equal(
    await lease.completeWebLoginTotp(a, local, code, vault.open),
    null,
  );
  assert.equal(step(), 1);
  assert.equal(sessionCount(withDb), 0);
  const results = await Promise.all([
    lease.completeWebLoginTotp(a, proof, code, vault.open),
    lease.completeWebLoginTotp(a, proof, code, vault.open),
    lease.completeWebLoginTotp(b, another, code, vault.open),
  ]);
  const successful = results.filter(Boolean);
  assert.equal(successful.length, 1);
  assert.equal(sessionCount(withDb), 1);
  const digest = readWebSessionDigest(successful[0].token);
  assert.ok(digest);
  const session = await lease.readWebSession(digest);
  assert.equal(session.userId, admin.id);
  assert.equal(session.absoluteExpiresAtMs - session.createdAtMs, 86_400_000n);
  assert.equal(session.createdAtMs, session.lastActivityAtMs);
  assert.equal(session.revokedAtMs, null);
  assert.equal(
    await lease.completeWebLoginTotp(a, proof, code, vault.open),
    null,
  );
  assert.equal(
    await lease.completeWebLoginTotp(b, another, code, vault.open),
    null,
  );
});

test("insertion failure rolls back the consumed step; the same code can succeed once", async (t) => {
  const { file, vault, withDb, input, step } = await enrolledFixture(t);
  const registry = createWebLoginPasswordProofs(
    file,
    (op) => op(),
    () => 1,
    now,
  );
  const attempt = {};
  const proof = await registry.issue(attempt, loginEmail, input.password);
  assert.ok(proof);
  withDb((db) =>
    db.exec(`CREATE TRIGGER fixture_fail_session BEFORE INSERT ON web_sessions
  BEGIN SELECT RAISE(ABORT, 'fixture session failure'); END`),
  );
  assert.equal(
    await registry.completeTotp(attempt, proof, "359152", vault.open),
    null,
  );
  assert.equal(step(), 1);
  assert.equal(sessionCount(withDb), 0);
  withDb((db) => db.exec("DROP TRIGGER fixture_fail_session"));
  const result = await registry.completeTotp(
    attempt,
    proof,
    "359152",
    vault.open,
  );
  assert.ok(result?.token);
  assert.equal(step(), 2);
  assert.equal(sessionCount(withDb), 1);
});

test("failed, expired, cancelled or stale login proofs never consume a TOTP step", async (t) => {
  const { file, vault, withDb, input, step } = await enrolledFixture(t);
  let mono = 1;
  let wall = 60_000;
  const registry = createWebLoginPasswordProofs(
    file,
    (op) => op(),
    () => mono,
    () => wall,
  );
  const issue = async () => {
    const attempt = {};
    const proof = await registry.issue(attempt, loginEmail, input.password);
    assert.ok(proof);
    return [attempt, proof];
  };
  const incorrect = await issue();
  assert.equal(
    await registry.completeTotp(...incorrect, "not-a-code", vault.open),
    null,
  );
  for (let i = 0; i < 4; i += 1)
    assert.equal(
      await registry.completeTotp(...incorrect, "000000", vault.open),
      null,
    );
  assert.equal(
    await registry.completeTotp(...incorrect, "359152", vault.open),
    null,
  );
  const expired = await issue();
  mono += 120_000;
  assert.equal(
    await registry.completeTotp(...expired, "359152", vault.open),
    null,
  );
  const cancelled = await issue();
  assert.equal(
    await registry.completeTotp(...cancelled, "359152", (...args) => {
      registry.cancel(cancelled[0]);
      return vault.open(...args);
    }),
    null,
  );
  const unavailable = await issue();
  assert.equal(
    await registry.completeTotp(...unavailable, "359152", () => null),
    null,
  );
  wall = 29_999;
  assert.equal(
    await registry.completeTotp(...unavailable, "359152", vault.open),
    null,
  );
  wall = 60_000;
  const stale = await issue();
  withDb((db) =>
    db.exec(
      "UPDATE account_password_credentials SET updated_at_ms = updated_at_ms + 1",
    ),
  );
  assert.equal(
    await registry.completeTotp(...stale, "359152", vault.open),
    null,
  );
  assert.equal(step(), 1);
  assert.equal(sessionCount(withDb), 0);
});

test("the private web login service verifies both factors on the real startup lease", async (t) => {
  const { lease, vault, withDb, input, admin } = await enrolledFixture(t);
  const service = createPrivateWebLogin(lease, vault.open);
  const credentials = { ...input, peerIp: "192.0.2.10" };
  try {
    assert.equal(
      await service.begin({
        ...credentials,
        password: "Incorrect fixture password",
      }),
      null,
    );
    const challenge = await service.begin(credentials);
    assert.ok(challenge);
    assert.equal(sessionCount(withDb), 0);
    const code = fixtureCodeAt(Date.now());
    const session = await service.complete(credentials.peerIp, challenge, code);
    assert.ok(session?.token);
    assert.equal(
      (await lease.readWebSession(readWebSessionDigest(session.token))).userId,
      admin.id,
    );
    assert.equal(
      await service.complete(credentials.peerIp, challenge, code),
      null,
    );
    assert.equal(sessionCount(withDb), 1);
  } finally {
    await service.close();
  }
});

test("the opt-in local login gates fixture data until password and TOTP complete", async (t) => {
  const { lease, vault, withDb, input } = await enrolledFixture(t);
  const service = createPrivateWebLogin(lease, vault.open);
  let routes;
  let seriesReads = 0;
  const server = createServer(
    (request, response) => void routes(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const { port } = server.address();
    const origin = "http://127.0.0.1:" + port;
    const payload = { series: [{ id: 1, title: "Test series" }] };
    routes = createLocalWebLoginRoutes({
      port,
      login: service,
      resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
      readSeries: () => (seriesReads++, payload),
    });
    const path = "/api/v1/demo/";
    const get = (resource, cookie) =>
      globalThis.fetch(origin + path + resource, {
        headers: cookie ? { Cookie: cookie } : {},
      });
    const call = (step, body, cookie, requestOrigin = origin) =>
      globalThis.fetch(origin + path + "login/" + step, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: requestOrigin,
          ...(cookie === undefined ? {} : { Cookie: cookie }),
        },
        body: JSON.stringify(body),
      });
    const dataForPassword = { email: loginEmail, password: input.password };
    const cookieValue = (response) =>
      response.headers.getSetCookie().at(-1).split(";")[0];
    assert.equal((await get("series")).status, 401);
    assert.equal(
      (
        await call(
          "password",
          dataForPassword,
          undefined,
          "http://fixture.invalid",
        )
      ).status,
      403,
    );
    const started = await call("password", dataForPassword);
    assert.equal(started.status, 204);
    assert.equal(await started.text(), "");
    assert.equal(started.headers.get("cache-control"), "no-store");
    const challenge = cookieValue(started);
    assert.match(challenge, /^arrpilot-dev-challenge=wc1_/);
    assert.equal((await get("series", challenge)).status, 401);
    assert.equal(seriesReads, 0);
    assert.equal(sessionCount(withDb), 0);
    const code = fixtureCodeAt(Date.now());
    const promoted = await call("totp", { code }, challenge);
    assert.equal(promoted.status, 204);
    assert.equal(await promoted.text(), "");
    assert.match(
      promoted.headers.getSetCookie()[0],
      /^arrpilot-dev-challenge=;.*Max-Age=0$/,
    );
    const session = cookieValue(promoted);
    assert.match(session, /^arrpilot-dev-session=ws1_/);
    assert.equal((await get("session", session)).status, 204);
    const result = await get("series", session);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), payload);
    assert.equal(seriesReads, 1);
    assert.equal((await call("totp", { code }, challenge)).status, 401);
    assert.equal(sessionCount(withDb), 1);
  } finally {
    await service.close();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("recovery proof shares the attempt budget and is bound to the existing account", async (t) => {
  const { file, vault, withDb, admin, input, step } = await enrolledFixture(t);
  const { generateRecoveryCodeSet } =
    await import("../../../packages/database/dist/account-recovery-code-token.js");
  const [first, second] = generateRecoveryCodeSet();
  const credential = withDb((db) =>
    db
      .prepare(
        "SELECT password_hash,updated_at_ms FROM account_password_credentials",
      )
      .get(),
  );
  const clock = Date.now();
  withDb((db) => {
    for (const item of [first, second])
      db.prepare(
        "INSERT INTO account_recovery_codes(digest,user_id,role_key,factor_id,credential_at_ms,created_at_ms) VALUES(?,?,?,?,?,?)",
      ).run(
        item.digest,
        admin.id,
        "administrator",
        factorId,
        credential.updated_at_ms,
        clock,
      );
  });
  const remaining = () =>
    withDb(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM account_recovery_codes").get().n,
    );
  let mono = 1,
    wall = clock;
  const registry = createWebLoginPasswordProofs(
    file,
    (op) => op(),
    () => mono,
    () => wall,
  );
  const issue = async () => {
    const attempt = {};
    const proof = await registry.issue(attempt, loginEmail, input.password);
    assert.ok(proof);
    return [attempt, proof];
  };
  const incorrect = await issue();
  assert.equal(
    await registry.completeRecovery({}, incorrect[1], first.code),
    null,
  );
  assert.equal(
    await registry.completeRecovery(incorrect[0], {}, first.code),
    null,
  );
  assert.equal(await registry.completeRecovery(...incorrect, "invalid"), null);
  for (let i = 0; i < 4; i++)
    assert.equal(
      await registry.completeTotp(...incorrect, "not-a-code", vault.open),
      null,
    );
  assert.equal(await registry.completeRecovery(...incorrect, first.code), null);
  const expired = await issue();
  mono += 120000;
  assert.equal(await registry.completeRecovery(...expired, first.code), null);
  const cancelled = await issue();
  registry.cancel(cancelled[0]);
  assert.equal(await registry.completeRecovery(...cancelled, first.code), null);
  const accepted = await issue();
  assert.equal(remaining(), 2);
  assert.equal(step(), 1);
  const results = await Promise.all([
    registry.completeRecovery(...accepted, first.code),
    registry.completeRecovery(...accepted, first.code),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(remaining(), 1);
  assert.equal(sessionCount(withDb), 1);
  assert.equal(step(), 1);
  assert.equal(await registry.completeRecovery(...accepted, second.code), null);
  const fresh = await issue();
  assert.equal(await registry.completeRecovery(...fresh, first.code), null);
  withDb((db) =>
    db.exec(
      "CREATE TRIGGER fixture_fail_recovery_session BEFORE INSERT ON web_sessions BEGIN SELECT RAISE(ABORT,'fixture'); END",
    ),
  );
  assert.equal(await registry.completeRecovery(...fresh, second.code), null);
  assert.equal(remaining(), 1);
  withDb((db) => db.exec("DROP TRIGGER fixture_fail_recovery_session"));
  assert.ok(await registry.completeRecovery(...fresh, second.code));
  assert.equal(remaining(), 0);
  assert.equal(sessionCount(withDb), 2);
});

test("recovery session writer rejects stale account, clocks and cancellation without consuming a code", async (t) => {
  const { file, withDb, admin } = await enrolledFixture(t);
  const { generateRecoveryCodeSet } =
    await import("../../../packages/database/dist/account-recovery-code-token.js");
  const [item] = generateRecoveryCodeSet();
  const row = withDb((db) =>
    db
      .prepare(
        "SELECT password_hash,updated_at_ms FROM account_password_credentials",
      )
      .get(),
  );
  const clock = Date.now();
  const credential = {
    userId: admin.id,
    emailNormalized: loginEmail,
    roleKey: "administrator",
    passwordHash: row.password_hash,
    updatedAtMs: BigInt(row.updated_at_ms),
  };
  withDb((db) =>
    db
      .prepare(
        "INSERT INTO account_recovery_codes(digest,user_id,role_key,factor_id,credential_at_ms,created_at_ms) VALUES(?,?,?,?,?,?)",
      )
      .run(
        item.digest,
        admin.id,
        "administrator",
        factorId,
        row.updated_at_ms,
        clock,
      ),
  );
  const remaining = () =>
    withDb(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM account_recovery_codes").get().n,
    );
  const run = (
    changes = {},
    code = item.code,
    live = () => true,
    wall = () => clock,
    scope = (op) => op(),
  ) =>
    createWebRecoveryCodeSessionUnderStartupLease(
      file,
      scope,
      { ...credential, ...changes },
      code,
      live,
      wall,
    );
  assert.equal(await run({}, "invalid"), null);
  assert.equal(await run({ userId: "" }), null);
  assert.equal(await run({ roleKey: "observer" }), null);
  assert.equal(await run({ updatedAtMs: credential.updatedAtMs + 1n }), null);
  assert.equal(await run({}, item.code, () => false), null);
  for (const time of [NaN, 0, 1, Number.MAX_SAFE_INTEGER, clock - 1])
    assert.equal(
      await run(
        {},
        item.code,
        () => true,
        () => time,
      ),
      null,
    );
  for (const limit of [1, 2, 3]) {
    let calls = 0;
    assert.equal(await run({}, item.code, () => ++calls <= limit), null);
    assert.equal(remaining(), 1);
    assert.equal(sessionCount(withDb), 0);
  }
  assert.equal(
    await run(
      {},
      item.code,
      () => true,
      () => clock,
      () => {
        throw Error("fixture unavailable");
      },
    ),
    null,
  );
  assert.ok(await run());
  assert.equal(remaining(), 0);
  assert.equal(sessionCount(withDb), 1);
});

test("only an explicit password proof option grants a thirty-day Web session with either factor", async (t) => {
  const { file, vault, withDb, admin, input } = await enrolledFixture(t);
  const registry = createWebLoginPasswordProofs(
    file,
    (op) => op(),
    () => 1,
    now,
  );
  const attempt = {};
  assert.equal(
    await registry.issue({}, loginEmail, input.password, "true"),
    null,
  );
  const proof = await registry.issue(attempt, loginEmail, input.password, true);
  assert.ok(proof);
  assert.ok(await registry.completeTotp(attempt, proof, "359152", vault.open));
  const day = 86400000;
  const rows = () =>
    withDb((db) =>
      db
        .prepare(
          "SELECT absolute_expires_at_ms-created_at_ms AS duration FROM web_sessions ORDER BY duration",
        )
        .all()
        .map((row) => row.duration),
    );
  assert.deepEqual(rows(), [30 * day]);
  const { generateRecoveryCodeSet } =
    await import("../../../packages/database/dist/account-recovery-code-token.js");
  const [a, b] = generateRecoveryCodeSet();
  const cred = withDb((db) =>
    db.prepare("SELECT updated_at_ms FROM account_password_credentials").get(),
  );
  withDb((db) => {
    for (const item of [a, b])
      db.prepare(
        "INSERT INTO account_recovery_codes(digest,user_id,role_key,factor_id,credential_at_ms,created_at_ms) VALUES(?,?,?,?,?,?)",
      ).run(
        item.digest,
        admin.id,
        "administrator",
        factorId,
        cred.updated_at_ms,
        60000,
      );
  });
  for (const [item, prolonged] of [
    [a, true],
    [b, false],
  ]) {
    const handle = {},
      p = await registry.issue(handle, loginEmail, input.password, prolonged);
    assert.ok(p);
    assert.ok(await registry.completeRecovery(handle, p, item.code));
  }
  assert.deepEqual(rows(), [day, 30 * day, 30 * day]);
});

test("passkey is a real signed alternative factor bound to the exact password proof, counter and lifetime", async (t) => {
  const { lease, file, withDb, admin, input, vault } = await enrolledFixture(t);
  const { fixtureAuthenticator } =
    await import("../../../packages/database/test/webauthn-test-fixture.mjs");
  const {
    relyingParty,
    newWebAuthnChallenge,
    newWebAuthnUserHandle,
    verifyPasskeyRegistration,
  } = await import("../../../packages/database/dist/webauthn-proof.js");
  const rp = relyingParty("https://arrpilot.example.com"),
    handle = newWebAuthnUserHandle(),
    f = fixtureAuthenticator(rp.origin, rp.rpID),
    reg = newWebAuthnChallenge();
  const key = await verifyPasskeyRegistration(rp, reg, f.registration(reg));
  assert.ok(key);
  const a = {},
    unavailable = await lease.issueWebLoginPasswordProof(
      a,
      loginEmail,
      input.password,
    );
  assert.ok(unavailable);
  assert.equal(await lease.beginWebLoginPasskey(a, unavailable, rp), null);
  assert.equal(await lease.beginWebLoginPasskey(a, unavailable, rp), null);
  const id = "90000000-0000-4000-8000-000000000001",
    clock = Date.now();
  withDb((db) => {
    db.prepare("INSERT INTO account_passkey_handles VALUES(?,?)").run(
      admin.id,
      handle,
    );
    db.prepare(
      "INSERT INTO account_passkey_credentials VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL)",
    ).run(
      id,
      admin.id,
      key.id,
      key.publicKey,
      0,
      key.deviceType,
      0,
      JSON.stringify(key.transports),
      clock - 1000,
    );
  });
  const b = {},
    proof = await lease.issueWebLoginPasswordProof(
      b,
      loginEmail,
      input.password,
      true,
    );
  assert.ok(proof);
  assert.equal(await lease.beginWebLoginPasskey(a, proof, rp), null);
  assert.equal(await lease.completeWebLoginPasskey(a, proof, {}), null);
  assert.equal(await lease.completeWebLoginPasskey(b, proof, {}), null);
  const options = await lease.beginWebLoginPasskey(b, proof, rp);
  assert.ok(options);
  assert.deepEqual(await lease.beginWebLoginPasskey(b, proof, rp), options);
  assert.equal(options.allowCredentials[0].id, key.id);
  const assertion = f.assertion(options.challenge, 1, { handle });
  const results = await Promise.all([
    lease.completeWebLoginPasskey(b, proof, assertion),
    lease.completeWebLoginPasskey(b, proof, assertion),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await lease.completeWebLoginPasskey(b, proof, assertion), null);
  const snapshot = await lease.readWebSession(
    readWebSessionDigest(results.find(Boolean).token),
  );
  assert.equal(
    snapshot.absoluteExpiresAtMs - snapshot.createdAtMs,
    2592000000n,
  );
  assert.equal(snapshot.userId, admin.id);
  const counter = () =>
    withDb(
      (db) =>
        db
          .prepare("SELECT counter FROM account_passkey_credentials WHERE id=?")
          .get(id).counter,
    );
  assert.equal(counter(), 1);
  const registry = createWebLoginPasswordProofs(
    file,
    (op) => op(),
    () => 1,
    Date.now,
  );
  const next = async () => {
    const attempt = {},
      p = await registry.issue(attempt, loginEmail, input.password);
    assert.ok(p);
    return [attempt, p];
  };
  const exhausted = await next();
  for (let i = 0; i < 5; i++)
    assert.equal(
      await registry.completeTotp(...exhausted, "not-a-code", vault.open),
      null,
    );
  assert.equal(await registry.beginPasskey(...exhausted, rp), null);
  assert.equal(await registry.completePasskey(...exhausted, assertion), null);
  const second = await next(),
    opts = await registry.beginPasskey(...second, rp);
  assert.ok(opts);
  assert.equal(
    await registry.completePasskey(
      ...second,
      f.assertion(opts.challenge, 1, { handle }),
    ),
    null,
  );
  assert.equal(counter(), 1);
  const fresh = await registry.beginPasskey(...second, rp);
  assert.ok(fresh);
  withDb((db) =>
    db.exec(
      "CREATE TRIGGER fixture_fail_passkey_session BEFORE INSERT ON web_sessions BEGIN SELECT RAISE(ABORT,'fixture');END",
    ),
  );
  assert.equal(
    await registry.completePasskey(
      ...second,
      f.assertion(fresh.challenge, 2, { handle }),
    ),
    null,
  );
  assert.equal(counter(), 1);
  withDb((db) => db.exec("DROP TRIGGER fixture_fail_passkey_session"));
  const afterRollback = await registry.beginPasskey(...second, rp);
  assert.ok(afterRollback);
  assert.ok(
    await registry.completePasskey(
      ...second,
      f.assertion(afterRollback.challenge, 2, { handle }),
    ),
  );
  assert.equal(counter(), 2);
  const cancelled = await next(),
    cancelOptions = await registry.beginPasskey(...cancelled, rp);
  assert.ok(cancelOptions);
  registry.cancel(cancelled[0]);
  assert.equal(
    await registry.completePasskey(
      ...cancelled,
      f.assertion(cancelOptions.challenge, 3, { handle }),
    ),
    null,
  );
  assert.equal(counter(), 2);
});
test("compiled password-proof registry explicitly admits policy-compliant missing factor and restricts required enrollment", async (t) => {
  const { file, input, withDb, vault, admin } = await enrolledFixture(t);
  const owner = "fixture-mfa-observer",
    email = "observer@fixture.invalid",
    factor = "a0000000-0000-4000-8000-000000000022";
  let at = Date.now(),
    tick = 1;
  withDb((db) => {
    const hash = db
      .prepare(
        "SELECT password_hash FROM account_password_credentials WHERE user_id=?",
      )
      .get(admin.id).password_hash;
    db.prepare(
      "INSERT INTO user_accounts VALUES(?,?,1,'observer',CURRENT_TIMESTAMP)",
    ).run(owner, email);
    db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
      owner,
      hash,
      at - 60000,
    );
  });
  const registry = createWebLoginPasswordProofs(
    file,
    (op) => op(),
    () => tick,
    () => at,
  );
  async function proofFor(address = email) {
    const a = {},
      p = await registry.issue(a, address, input.password);
    assert.ok(p);
    return [a, p];
  }
  const a = await proofFor();
  assert.equal(await registry.passwordOnlyAllowed({}, a[1]), false);
  assert.equal(await registry.firstFactorDisposition({}, a[1]), null);
  assert.equal(await registry.beginFirstFactor({}, a[1]), null);
  assert.equal(await registry.completePasswordOnly({}, a[1]), null);
  assert.equal(await registry.passwordOnlyAllowed(...a), true);
  assert.equal(
    await registry.firstFactorDisposition(...a),
    "password-only-permitted",
  );
  const result = await registry.completePasswordOnly(...a);
  assert.ok(result?.token);
  assert.equal(await registry.completePasswordOnly(...a), null);
  withDb((db) =>
    db
      .prepare("UPDATE installation_mfa_policy SET mode='all',revision=2")
      .run(),
  );
  const b = await proofFor();
  assert.equal(await registry.passwordOnlyAllowed(...b), false);
  assert.equal(
    await registry.firstFactorDisposition(...b),
    "enrollment-required",
  );
  assert.equal(await registry.completePasswordOnly(...b), null);
  const c = await registry.beginFirstFactor(...b);
  assert.ok(c);
  assert.equal(await registry.beginFirstFactor(...b), null);
  assert.equal(await registry.passwordOnlyAllowed(...b), false);
  assert.equal(await registry.completePasswordOnly(...b), null);
  assert.equal(
    await registry.completeTotp(...b, fixtureCodeAt(at), vault.open),
    null,
  );
  const envelope = vault.seal(seed, {
    purpose: "totp",
    ownerId: owner,
    recordId: factor,
  });
  assert.ok(envelope);
  assert.equal(
    await c.stage(
      { ownerId: owner, factorId: factor, secretEnvelope: envelope },
      vault.open,
    ),
    true,
  );
  assert.equal(await c.confirm(fixtureCodeAt(at), vault.open), true);
  assert.equal(await c.confirm(fixtureCodeAt(at), vault.open), false);
  registry.cancel(b[0]);
  assert.equal(
    withDb(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
          )
          .get(owner).n,
    ),
    0,
  );
  at += 30000;
  const fresh = await proofFor();
  assert.equal(await registry.firstFactorDisposition(...fresh), null);
  assert.equal(await registry.passwordOnlyAllowed(...fresh), false);
  assert.ok(
    await registry.completeTotp(...fresh, fixtureCodeAt(at), vault.open),
  );
  const exhausted = await proofFor();
  for (let i = 0; i < 5; i++)
    assert.equal(await registry.completePasswordOnly(...exhausted), null);
  assert.equal(await registry.passwordOnlyAllowed(...exhausted), false);
  assert.equal(await registry.firstFactorDisposition(...exhausted), null);
  assert.equal(await registry.beginFirstFactor(...exhausted), null);
  assert.equal(await registry.completePasswordOnly(...exhausted), null);
  const cancelled = await proofFor();
  registry.cancel(cancelled[0]);
  assert.equal(await registry.firstFactorDisposition(...cancelled), null);
  assert.equal(await registry.beginFirstFactor(...cancelled), null);
  const expired = await proofFor();
  tick += 120000;
  assert.equal(await registry.passwordOnlyAllowed(...expired), false);
  assert.equal(await registry.completePasswordOnly(...expired), null);
});
