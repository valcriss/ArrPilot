import { URL } from "node:url";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createDurableOAuthProviderState } from "../src/durable-oauth-provider-state.mjs";

const migration = readFileSync(
  new URL(
    "../prisma/migrations/20261229220000_oauth_provider_state/migration.sql",
    import.meta.url,
  ),
  "utf8",
);
const indexKey = createSecretKey(Buffer.alloc(32, 1));
const encryptionKey = createSecretKey(Buffer.alloc(32, 2));
const issuer = "https://service.example.test";
function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), "arrpilot-oauth-persist-"));
  const file = join(folder, "state.sqlite");
  let time = 1700000000000;
  let db = new DatabaseSync(file);
  db.exec(migration);
  db.close();
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const config = { indexKey, encryptionKey, issuer, clock: () => time };
  return {
    file,
    time(value) {
      time = value;
    },
    create(overrides = {}) {
      return createDurableOAuthProviderState(file, { ...config, ...overrides });
    },
    sql(callback) {
      db = new DatabaseSync(file);
      try {
        return callback(db);
      } finally {
        db.close();
      }
    },
  };
}

test("actual SQLite records survive restart with encrypted payload, scoped indexes and detached returned objects", async (t) => {
  const f = fixture(t);
  const a = f.create();
  const tokens = a.adapter("AccessToken");
  const payload = {
    uid: "synthetic-uid",
    grantId: "synthetic-grant",
    accountId: "private-account",
    custom: { secret: "private-reusable-value" },
  };
  await tokens.upsert("private-token", payload, 30);
  payload.custom.secret = "mutated";
  assert.equal(
    (await tokens.find("private-token")).custom.secret,
    "private-reusable-value",
  );
  a.close();
  await assert.rejects(tokens.find("private-token"), /unavailable/);
  const b = f.create();
  const found = await b.adapter("AccessToken").findByUid("synthetic-uid");
  assert.equal(found.accountId, "private-account");
  assert.equal(found.custom.secret, "private-reusable-value");
  found.custom.secret = "tampered return";
  assert.equal(
    (await b.adapter("AccessToken").find("private-token")).custom.secret,
    "private-reusable-value",
  );
  assert.equal(
    await b.adapter("AuthorizationCode").find("private-token"),
    undefined,
  );
  const dbBytes = readFileSync(f.file);
  for (const secret of [
    "private-token",
    "synthetic-uid",
    "synthetic-grant",
    "private-account",
    "private-reusable-value",
  ])
    assert.equal(dbBytes.includes(Buffer.from(secret)), false, secret);
  const row = f.sql((db) =>
    db.prepare("SELECT * FROM oauth_provider_state").get(),
  );
  assert.match(row.id_digest, /^[a-f0-9]{64}$/u);
  assert.match(row.uid_digest, /^[a-f0-9]{64}$/u);
  assert.match(row.grant_digest, /^[a-f0-9]{64}$/u);
  assert.notEqual(row.id_digest, row.uid_digest);
  b.close();
});

test("consumption is durable and exactly once, upsert preserves marker and deadline", async (t) => {
  const f = fixture(t);
  const a = f.create(),
    b = f.create();
  const x = a.adapter("AuthorizationCode"),
    y = b.adapter("AuthorizationCode");
  await x.upsert("one-time-code", { grantId: "grant-a" }, 10);
  const results = await Promise.allSettled([
    x.consume("one-time-code"),
    y.consume("one-time-code"),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  a.close();
  assert.equal((await y.find("one-time-code")).consumed, 1700000000);
  await y.upsert("one-time-code", { grantId: "grant-a" }, 900);
  await assert.rejects(y.consume("one-time-code"));
  f.time(1700000010000);
  assert.equal(await y.find("one-time-code"), undefined);
  f.time(1700000000000);
  b.close();
  const c = f.create();
  assert.equal(
    await c.adapter("AuthorizationCode").find("one-time-code"),
    undefined,
  );
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT high_water_ms FROM oauth_provider_binding").get()
          .high_water_ms,
    ),
    1700000010000,
  );
});

test("grant revocation removes only matching credential records across models", async (t) => {
  const f = fixture(t);
  const a = f.create();
  for (const model of [
    "AccessToken",
    "RefreshToken",
    "AuthorizationCode",
    "Session",
  ])
    for (const grant of ["grant-a", "grant-b"])
      await a.adapter(model).upsert("id-" + grant, { grantId: grant }, 60);
  await a.adapter("AccessToken").revokeByGrantId("grant-a");
  for (const model of ["AccessToken", "RefreshToken", "AuthorizationCode"]) {
    assert.equal(await a.adapter(model).find("id-grant-a"), undefined);
    assert.deepEqual(await a.adapter(model).find("id-grant-b"), {
      grantId: "grant-b",
    });
  }
  assert.deepEqual(await a.adapter("Session").find("id-grant-a"), {
    grantId: "grant-a",
  });
  await a.adapter("Session").destroy("id-grant-a");
  assert.equal(await a.adapter("Session").find("id-grant-a"), undefined);
});

test("wrong key, wrong issuer and corrupted ciphertext or metadata fail closed", async (t) => {
  const f = fixture(t);
  const a = f.create();
  await a
    .adapter("AccessToken")
    .upsert("secret-id", { grantId: "exact-grant" }, 30);
  for (const config of [
    { issuer: "https://another.example.test" },
    { indexKey: createSecretKey(Buffer.alloc(32, 3)) },
    { encryptionKey: createSecretKey(Buffer.alloc(32, 4)) },
  ])
    await assert.rejects(
      f.create(config).adapter("AccessToken").find("secret-id"),
      /unavailable/,
    );
  assert.throws(() => f.create({ encryptionKey: indexKey }), /unavailable/);
  assert.throws(
    () => f.create({ issuer: "http://service.example.test" }),
    /unavailable/,
  );
  assert.deepEqual(await a.adapter("AccessToken").find("secret-id"), {
    grantId: "exact-grant",
  });
  f.sql((db) =>
    db.exec("UPDATE oauth_provider_state SET expires_at_ms=expires_at_ms+1"),
  );
  await assert.rejects(
    a.adapter("AccessToken").find("secret-id"),
    /unavailable/,
  );
  f.sql((db) =>
    db.exec("UPDATE oauth_provider_state SET expires_at_ms=expires_at_ms-1"),
  );
  f.sql((db) => db.exec("UPDATE oauth_provider_state SET envelope='a.b.c'"));
  await assert.rejects(
    a.adapter("AccessToken").find("secret-id"),
    /unavailable/,
  );
});

test("duplicate UID, malformed inputs and oversized payload are refused without partial data or clock rollback", async (t) => {
  const f = fixture(t);
  const a = f.create();
  const x = a.adapter("Interaction");
  await x.upsert("one", { uid: "unique" }, 10);
  await assert.rejects(x.upsert("two", { uid: "unique" }, 10));
  assert.equal(await x.find("two"), undefined);
  assert.deepEqual(await x.findByUid("unique"), { uid: "unique" });
  for (const payload of [
    { uid: "" },
    { grantId: "contains spaces" },
    { consumed: 3 },
    { large: "a".repeat(32769) },
  ])
    await assert.rejects(x.upsert("invalid", payload, 5));
  await assert.rejects(x.upsert("invalid", {}, 90 * 86400 + 1));
  assert.throws(() => a.adapter("UnexpectedModel"));
  f.time(1700000011000);
  await assert.rejects(x.consume("one"));
  f.time(1700000000000);
  assert.equal(await x.find("one"), undefined);
  const rowCount = f.sql(
    (db) =>
      db.prepare("SELECT count(*) AS n FROM oauth_provider_state").get().n,
  );
  assert.equal(rowCount, 0);
});

test("orphaned records cannot establish a fresh binding", async (t) => {
  const f = fixture(t);
  const a = f.create();
  await a.adapter("Session").upsert("session-one", {}, 60);
  f.sql((db) => db.exec("DELETE FROM oauth_provider_binding"));
  await assert.rejects(f.create().adapter("Session").find("session-one"));
});

test("canonical migrated schema verifies and restoration clears all OAuth provider records and binding", async (t) => {
  const { applyMigrations } = await import("./prisma-fixture.mjs");
  const { assertDatabaseSchema } = await import("../src/schema-check.mjs");
  const { resetRestoredAccess, previewRestoreImpact } =
    await import("../src/local-recovery-impact.mjs");
  const folder = mkdtempSync(join(tmpdir(), "arrpilot-oauth-restored-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "restored.sqlite");
  applyMigrations(file);
  assertDatabaseSchema(file);
  const a = createDurableOAuthProviderState(file, {
    indexKey,
    encryptionKey,
    issuer,
  });
  await a
    .adapter("AccessToken")
    .upsert("old-bearer", { grantId: "old-grant" }, 60);
  await a
    .adapter("RefreshToken")
    .upsert("old-refresh", { grantId: "old-grant" }, 90 * 86400);
  await a
    .adapter("Client")
    .upsert(
      "old-client",
      { redirectUris: ["https://client.test/callback"] },
      60,
    );
  a.close();
  assertDatabaseSchema(file);
  const preview = previewRestoreImpact(file, "fixture", "sqlite", "verified");
  assert.equal(preview.reset.oauthProviderRecordsInvalidated, 3);
  resetRestoredAccess(file);
  assertDatabaseSchema(file);
  const db = new DatabaseSync(file);
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM oauth_provider_state").get().n,
      0,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM oauth_provider_binding").get().n,
      0,
    );
  } finally {
    db.close();
  }
  const b = createDurableOAuthProviderState(file, {
    indexKey,
    encryptionKey,
    issuer,
  });
  assert.equal(await b.adapter("AccessToken").find("old-bearer"), undefined);
  assert.equal(await b.adapter("RefreshToken").find("old-refresh"), undefined);
  assert.equal(await b.adapter("Client").find("old-client"), undefined);
  b.close();
});

test("canonical schema refuses a missing or weakened OAuth state index", async (t) => {
  const { applyMigrations } = await import("./prisma-fixture.mjs");
  const { assertDatabaseSchema } = await import("../src/schema-check.mjs");
  const folder = mkdtempSync(join(tmpdir(), "arrpilot-oauth-schema-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "schema.sqlite");
  applyMigrations(file);
  assertDatabaseSchema(file);
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "DROP INDEX oauth_provider_state_model_uid_digest_key; CREATE INDEX oauth_provider_state_model_uid_digest_key ON oauth_provider_state(model,uid_digest)",
    );
  } finally {
    db.close();
  }
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_LAYOUT",
  });
});

test("leased provider serializes concurrent operations, refuses busy/closed leases and never bypasses recovery exclusion", async (t) => {
  const { createLeasedDurableOAuthProviderState } =
    await import("../src/durable-oauth-provider-state.mjs");
  const { createStartupLeaseScope } =
    await import("../src/startup-lease-scope.mjs");
  const f = fixture(t);
  let released = 0;
  let entered = 0;
  const scope = createStartupLeaseScope(async () => {
    released++;
  });
  const a = createLeasedDurableOAuthProviderState(
    f.file,
    { indexKey, encryptionKey, issuer },
    (operation) =>
      scope.run(async () => {
        entered++;
        return operation();
      }),
  );
  assert.equal(await a.admit(), true);
  const x = a.adapter("AuthorizationCode");
  await Promise.all([
    x.upsert("first", { uid: "first" }, 60),
    x.upsert("second", { uid: "second" }, 60),
    x.upsert("third", { uid: "third" }, 60),
  ]);
  assert.equal(entered, 4);
  const [one, two] = await Promise.allSettled([
    x.consume("first"),
    x.consume("first"),
  ]);
  assert.equal(one.status, "fulfilled");
  assert.equal(two.status, "rejected");
  assert.equal(typeof (await x.findByUid("first")).consumed, "number");
  let unblock;
  const blocked = scope.run(
    () =>
      new Promise((resolve) => {
        unblock = resolve;
      }),
  );
  await Promise.resolve();
  await assert.rejects(x.upsert("new-code", {}, 60), {
    code: "DATABASE_STARTUP_OPERATION_BUSY",
  });
  unblock();
  await blocked;
  assert.equal(await x.find("new-code"), undefined);
  const releasing = scope.release();
  await assert.rejects(x.find("second"), {
    code: "DATABASE_STARTUP_LEASE_CLOSED",
  });
  await releasing;
  assert.equal(released, 1);
  a.close();
  await assert.rejects(x.destroy("first"));
  const newStore = createDurableOAuthProviderState(f.file, {
    indexKey,
    encryptionKey,
    issuer,
  });
  assert.deepEqual(await newStore.adapter("AuthorizationCode").find("second"), {
    uid: "second",
  });
});

test("admission does not create missing database files", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "arrpilot-missing-oauth-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "missing.sqlite");
  const state = createDurableOAuthProviderState(file, {
    indexKey,
    encryptionKey,
    issuer,
  });
  await assert.rejects(state.admit(), /unavailable/);
  assert.throws(() => readFileSync(file), { code: "ENOENT" });
});

test("create-only durable keyset cannot be silently replaced and capacity never evicts a credential", async (t) => {
  const f = fixture(t);
  const a = f.create();
  const keys = a.adapter("ProviderKeySet");
  await keys.upsert("keyset", { marker: "original" }, 60, true);
  await assert.rejects(keys.upsert("keyset", { marker: "replaced" }, 60, true));
  assert.deepEqual(await keys.find("keyset"), { marker: "original" });
  const x = a.adapter("AuthorizationCode");
  await x.upsert("keep-code", { grantId: "keep" }, 60);
  // Fill the bounded capacity with unrelated test rows, without using or
  // decrypting them. A new credential must be refused, not evict "keep-code".
  f.sql((db) => {
    const insert = db.prepare(
      "INSERT INTO oauth_provider_state (model,id_digest,expires_at_ms,envelope) VALUES ('Session',?,1700000060000,'synthetic')",
    );
    db.exec("BEGIN");
    for (let i = 0; i < 4094; i++) insert.run(i.toString(16).padStart(64, "0"));
    db.exec("COMMIT");
  });
  await assert.rejects(x.upsert("over-limit", {}, 60));
  assert.deepEqual(await x.find("keep-code"), { grantId: "keep" });
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM oauth_provider_state").get().n,
    ),
    4096,
  );
});
