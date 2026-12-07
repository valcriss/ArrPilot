import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { hashPassword, matchesBootstrapToken } from "@arrpilot/security";
import { commitFirstAdministrator } from "../dist/first-admin.js";
import { issueOfflineBootstrapToken } from "../dist/issue-bootstrap-token.js";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const epoch = 2_000_000_000_000;
const now = () => epoch;

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bootstrap-issuance-"));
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
  const state = () =>
    withDb((db) => ({
      ...db
        .prepare(
          "SELECT token_digest AS digest, expires_at_ms AS expires, completed_at_ms AS completed FROM bootstrap_state",
        )
        .get(),
    }));
  return { file, state, withDb };
}

test("issue and rotate a short-lived proof without persisting the clear token", async (t) => {
  const { file, state } = await fixture(t);
  const original = await issueOfflineBootstrapToken(file, now);
  assert.equal(original.expiresAtMs, epoch + 900_000);
  const first = state();
  assert.equal(first.expires, original.expiresAtMs);
  assert.equal(first.completed, null);
  assert.notEqual(first.digest, original.token);
  assert.equal(matchesBootstrapToken(original.token, first.digest), true);

  const revised = await issueOfflineBootstrapToken(file, () => epoch + 1);
  assert.equal(revised.expiresAtMs, epoch + 900_001);
  assert.notEqual(revised.token, original.token);
  assert.equal(matchesBootstrapToken(original.token, state().digest), false);
  assert.equal(matchesBootstrapToken(revised.token, state().digest), true);

  const input = {
    emailNormalized: "fixture@example.invalid",
    passwordHash: await hashPassword("Fictitious initialization password"),
  };
  assert.equal(
    await commitFirstAdministrator(
      file,
      { ...input, token: original.token },
      now,
    ),
    null,
  );
  assert.equal(
    await commitFirstAdministrator(
      file,
      { ...input, token: revised.token },
      () => revised.expiresAtMs,
    ),
    null,
  );
  assert.ok(
    await commitFirstAdministrator(
      file,
      { ...input, token: revised.token },
      () => revised.expiresAtMs - 1,
    ),
  );
  assert.equal(await issueOfflineBootstrapToken(file, now), null);
  assert.deepEqual(state(), {
    digest: null,
    expires: null,
    completed: revised.expiresAtMs - 1,
  });
});

test("refuse an existing installation, an unavailable lease, or an invalid clock", async (t) => {
  const { file, state, withDb } = await fixture(t);
  const empty = { digest: null, expires: null, completed: null };
  await withDatabaseMaintenance(file, async () => {
    await assert.rejects(issueOfflineBootstrapToken(file, now), {
      code: "DATABASE_MAINTENANCE_LOCKED",
    });
  });
  await assert.rejects(
    issueOfflineBootstrapToken(file, () => Number.MAX_SAFE_INTEGER),
    { code: "DATABASE_BOOTSTRAP_ISSUE_FAILED" },
  );
  assert.deepEqual(state(), empty);
  withDb((db) => {
    db.exec(
      "INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at) VALUES ('fixture-user', 'user@example.invalid', 1, 'user', CURRENT_TIMESTAMP)",
    );
  });
  assert.equal(await issueOfflineBootstrapToken(file, now), null);
  assert.deepEqual(state(), empty);
});
