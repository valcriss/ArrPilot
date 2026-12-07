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
