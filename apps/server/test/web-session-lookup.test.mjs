import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import {
  createBootstrapToken,
  createWebSessionToken,
} from "@arrpilot/security";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import { fixture } from "./bootstrap-fixture.mjs";

const now = 2_000_000_000_000;
const day = 86_400_000;

test("the verified SQLite lease resolves only active session owners without changing rows", async (t) => {
  const { file, withDb } = await fixture(t);
  const proof = createWebSessionToken();
  const activeUntilClose = createWebSessionToken();
  withDb((db) => {
    db.prepare(
      `
      INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at)
      VALUES ('fixture-owner', 'owner@example.invalid', 1, 'administrator', CURRENT_TIMESTAMP)
    `,
    ).run();
    seedFictionalConfirmedMfa(db, "fixture-owner", now - 60000);
    db.prepare(
      `
      INSERT INTO web_sessions (
        id, user_id, token_digest, created_at_ms, last_activity_at_ms, absolute_expires_at_ms
      ) VALUES ('fixture-session', 'fixture-owner', ?, ?, ?, ?)
    `,
    ).run(proof.digest, now, now, now + 2 * day);
    recordFictionalMfaSession(db, "fixture-owner", "fixture-session");
  });

  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  const checkAt = (time) =>
    resolveWebSession(proof.token, lease.readWebSession, () => time);
  try {
    assert.equal(await lease.readWebSession(proof.token), null);
    assert.deepEqual(await lease.readWebSession(proof.digest), {
      userId: "fixture-owner",
      accountActive: true,
      createdAtMs: BigInt(now),
      lastActivityAtMs: BigInt(now),
      absoluteExpiresAtMs: BigInt(now + 2 * day),
      revokedAtMs: null,
    });
    const copied = new Uint8Array(proof.digest);
    const lookup = lease.readWebSession(copied);
    copied.fill(0);
    assert.equal(await lease.readWebSession(proof.digest), null);
    assert.equal((await lookup).userId, "fixture-owner");
    assert.deepEqual(await checkAt(now + day - 1), { userId: "fixture-owner" });
    assert.equal(await checkAt(now + day), null);
    assert.equal(await checkAt(now - 1), null);
    assert.equal(
      await resolveWebSession(
        createWebSessionToken().token,
        lease.readWebSession,
        () => now,
      ),
      null,
    );
    assert.equal(
      await resolveWebSession(
        createBootstrapToken().token,
        lease.readWebSession,
        () => now,
      ),
      null,
    );
    assert.equal(
      withDb(
        (db) =>
          db
            .prepare("SELECT last_activity_at_ms AS value FROM web_sessions")
            .get().value,
      ),
      now,
    );

    withDb((db) => db.exec("UPDATE user_accounts SET is_active = 0"));
    assert.equal(await checkAt(now), null);
    withDb((db) => {
      db.exec("UPDATE user_accounts SET is_active = 1");
      db.prepare("UPDATE web_sessions SET revoked_at_ms = ?").run(now);
    });
    assert.equal(await checkAt(now), null);
    assert.equal(await lease.readWebSession(proof.digest), null);
    withDb((db) => {
      db.prepare(
        `
        INSERT INTO web_sessions (
          id, user_id, token_digest, created_at_ms, last_activity_at_ms, absolute_expires_at_ms
        ) VALUES ('fixture-other-session', 'fixture-owner', ?, ?, ?, ?)
      `,
      ).run(activeUntilClose.digest, now, now, now + 2 * day);
      recordFictionalMfaSession(db, "fixture-owner", "fixture-other-session");
    });
    assert.equal(
      (await lease.readWebSession(activeUntilClose.digest)).userId,
      "fixture-owner",
    );
  } finally {
    await lease.release();
  }
  assert.equal(await checkAt(now), null);
  assert.equal(await lease.readWebSession(activeUntilClose.digest), null);
});

test("session resolution fails closed if time or SQLite cannot be read", async () => {
  const { token } = createWebSessionToken();
  let observed;
  const silent = async (digest) => {
    observed = digest;
    throw new Error("Fictitious repository detail");
  };
  assert.equal(await resolveWebSession(token, silent), null);
  assert.equal(observed.length, 32);
  assert.ok(observed.every((byte) => byte === 0));
  const read = async () => ({
    userId: "fixture-owner",
    accountActive: true,
    createdAtMs: BigInt(now),
    lastActivityAtMs: BigInt(now),
    absoluteExpiresAtMs: BigInt(now + day),
    revokedAtMs: null,
  });
  assert.equal(await resolveWebSession(token, read, () => Number.NaN), null);
});
