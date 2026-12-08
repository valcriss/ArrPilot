import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { consumeWebTotpUnderStartupLease } from "../../../packages/database/dist/web-totp-factor.js";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";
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
