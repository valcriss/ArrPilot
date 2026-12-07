import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createBootstrapToken, hashPassword } from "@arrpilot/security";
import { commitFirstAdministrator } from "../dist/first-admin.js";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const expiry = 2_000_000_000_000;
const now = () => expiry - 1;

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-first-admin-"));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const withDb = (work) => {
    const db = new DatabaseSync(file);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };

  const { token, digest } = createBootstrapToken();
  withDb((db) =>
    db
      .prepare(
        "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = ? WHERE id = 1",
      )
      .run(digest, expiry),
  );
  const input = {
    token,
    emailNormalized: "admin@example.invalid",
    passwordHash: await hashPassword("Fictitious fixture phrase"),
  };
  const state = () =>
    withDb((db) => ({
      ...db
        .prepare(
          "SELECT token_digest AS digest, expires_at_ms AS expires, completed_at_ms AS completed FROM bootstrap_state WHERE id = 1",
        )
        .get(),
    }));
  const accounts = () =>
    withDb((db) =>
      db
        .prepare(
          "SELECT id, email_normalized AS email, is_active AS active, role_key AS role FROM user_accounts",
        )
        .all()
        .map((row) => ({ ...row })),
    );
  const credentials = () =>
    withDb((db) =>
      db
        .prepare(
          "SELECT user_id AS id, password_hash AS hash FROM account_password_credentials",
        )
        .all()
        .map((row) => ({ ...row })),
    );
  return { file, withDb, input, digest, state, accounts, credentials };
}

test("first admin is written once; concurrent attempts and replay cannot add a second account", async (t) => {
  const { file, input, state, accounts, credentials } = await fixture(t);
  const results = await Promise.allSettled([
    commitFirstAdministrator(file, input, now),
    commitFirstAdministrator(file, input, now),
  ]);
  const winners = results.filter(
    (r) => r.status === "fulfilled" && r.value !== null,
  );
  assert.equal(winners.length, 1);
  const { id } = winners[0].value;
  for (const result of results) {
    if (result.status === "rejected") {
      assert.equal(result.reason.code, "DATABASE_MAINTENANCE_LOCKED");
    }
  }
  assert.deepEqual(accounts(), [
    { id, email: input.emailNormalized, active: 1, role: "administrator" },
  ]);
  assert.deepEqual(credentials(), [{ id, hash: input.passwordHash }]);
  assert.deepEqual(state(), { digest: null, expires: null, completed: now() });
  assert.equal(await commitFirstAdministrator(file, input, now), null);
  assert.equal(accounts().length, 1);
});

test("wrong token, exact expiration and a preexisting account leave the pending token intact", async (t) => {
  const { file, withDb, input, digest, state, accounts, credentials } =
    await fixture(t);
  const pending = { digest, expires: expiry, completed: null };
  assert.equal(
    await commitFirstAdministrator(
      file,
      { ...input, token: createBootstrapToken().token },
      now,
    ),
    null,
  );
  assert.equal(await commitFirstAdministrator(file, input, () => expiry), null);
  assert.deepEqual(state(), pending);
  assert.deepEqual(accounts(), []);
  assert.deepEqual(credentials(), []);

  withDb((db) =>
    db.exec(
      "INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at) VALUES ('fixture-user', 'user@example.invalid', 1, 'user', CURRENT_TIMESTAMP)",
    ),
  );
  assert.equal(await commitFirstAdministrator(file, input, now), null);
  assert.equal(accounts().length, 1);
  assert.deepEqual(state(), pending);
  assert.deepEqual(credentials(), []);
});

test("credential failure rolls back both the account and token consumption", async (t) => {
  const { file, input, digest, state, accounts, credentials } =
    await fixture(t);
  await assert.rejects(
    commitFirstAdministrator(file, { ...input, passwordHash: "invalid" }, now),
    {
      code: "DATABASE_FIRST_ADMIN_TRANSACTION_FAILED",
      message: "DATABASE_FIRST_ADMIN_TRANSACTION_FAILED",
    },
  );
  assert.deepEqual(state(), { digest, expires: expiry, completed: null });
  assert.deepEqual(accounts(), []);
  assert.deepEqual(credentials(), []);
  assert.ok(await commitFirstAdministrator(file, input, now));
});
