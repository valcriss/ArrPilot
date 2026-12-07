import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("password credentials are not seeded and are unique to an existing account", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-credentials-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "fixture.db");
  applyMigrations(file);
  assertDatabaseSchema(file);

  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  try {
    const count = db.prepare(
      "SELECT count(*) AS count FROM account_password_credentials",
    );
    const put = db.prepare(
      "INSERT INTO account_password_credentials (user_id, password_hash, updated_at_ms) VALUES (?, ?, ?)",
    );
    // Fake envelope for storage tests only; it is not derived from any password.
    const envelope =
      "$argon2id$v=19$m=65536,t=3,p=1$" + "A".repeat(22) + "$" + "A".repeat(43);
    assert.equal(count.get().count, 0);
    assert.throws(
      () => put.run("missing", envelope, 2_000_000_000_000),
      /FOREIGN KEY/,
    );

    db.prepare(
      "INSERT INTO user_accounts (id, email_normalized, is_active, role_key, created_at) VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run("fixture-admin", "admin@example.invalid");
    assert.throws(
      () => put.run("fixture-admin", "not-a-hash", 2_000_000_000_000),
      /CHECK constraint/,
    );
    assert.throws(
      () => put.run("fixture-admin", envelope + "\0", 2_000_000_000_000),
      /CHECK constraint/,
    );
    assert.throws(
      () => put.run("fixture-admin", envelope, 0),
      /CHECK constraint/,
    );

    put.run("fixture-admin", envelope, 2_000_000_000_000);
    assert.throws(
      () => put.run("fixture-admin", envelope, 2_000_000_000_001),
      /UNIQUE constraint/,
    );
    assert.equal(count.get().count, 1);
    db.exec("DELETE FROM user_accounts WHERE id = 'fixture-admin'");
    assert.equal(count.get().count, 0);
  } finally {
    db.close();
  }
});
