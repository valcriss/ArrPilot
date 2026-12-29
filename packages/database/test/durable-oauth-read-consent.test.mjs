import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { URL } from "node:url";
import { createDurableOAuthReadConsent } from "../src/durable-oauth-read-consent.mjs";

const sourceA = "arr-00000000-0000-0000-0000-000000000001";
const sourceB = "arr-00000000-0000-0000-0000-000000000002";
const sourceC = "arr-00000000-0000-0000-0000-000000000003";
const issuer = "https://arrpilot.example.test:8443";
const clientId = "fixture-oauth-client-unique";
const key = createSecretKey(Buffer.alloc(32, 54));
const digestA = Buffer.alloc(32, 10),
  digestB = Buffer.alloc(32, 11),
  digestOther = Buffer.alloc(32, 12);
const start = 1700000000000;
const migrations = [
  "20261207164000_accounts_roles",
  "20261208044500_web_sessions",
  "20261209021500_arr_read_grants",
  "20261209024500_arr_instance_drafts",
  "20261222125000_arr_active_connections",
  "20261229224500_oauth_read_consents",
];
async function fixture(t, allMigrations = false) {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-durable-consent-"));
  const file = join(dir, "consent.sqlite");
  let time = start;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (allMigrations) {
    const { applyMigrations } = await import("./prisma-fixture.mjs");
    applyMigrations(file);
  } else {
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      for (const migration of migrations)
        db.exec(
          readFileSync(
            new URL(
              "../prisma/migrations/" + migration + "/migration.sql",
              import.meta.url,
            ),
            "utf8",
          ),
        );
    } finally {
      db.close();
    }
  }
  function sql(callback) {
    const db = new DatabaseSync(file, { allowExtension: false });
    try {
      db.exec("PRAGMA foreign_keys=ON");
      return callback(db);
    } finally {
      db.close();
    }
  }
  sql((db) => {
    for (const [actor, role] of [
      ["owner", "user"],
      ["other", "observer"],
    ])
      db.prepare(
        "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, actor + "@fixture.invalid", role);
    for (const [session, actor, d] of [
      ["session-a", "owner", digestA],
      ["session-b", "owner", digestB],
      ["session-other", "other", digestOther],
    ])
      db.prepare("INSERT INTO web_sessions VALUES (?,?,?,?,?,?,NULL)").run(
        session,
        actor,
        d,
        start - 1000,
        start - 500,
        start + 86400000,
      );
    for (const [id, kind] of [
      [sourceA, "sonarr"],
      [sourceB, "radarr"],
      [sourceC, "sonarr"],
    ]) {
      db.prepare("INSERT INTO arr_instances VALUES (?,?,?,1)").run(
        id,
        kind,
        "Synthetic",
      );
      db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,?)").run(
        "owner",
        id,
        "read",
      );
    }
    db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,?)").run(
      "other",
      sourceA,
      "read",
    );
  });
  const create = (overrides = {}) =>
    createDurableOAuthReadConsent(file, {
      issuer,
      clientId,
      consentKey: key,
      clock: () => time,
      ...overrides,
    });
  const activate = (
    store,
    grantId = "grant-1",
    sources = [sourceA, sourceB],
    sessionDigest = digestA,
    accountId = "owner",
  ) => store.activate({ grantId, accountId, sources, sessionDigest });
  return {
    file,
    sql,
    create,
    activate,
    setTime(value) {
      time = value;
    },
  };
}

test("actual SQLite consent persists exactly selected sources, never expands to another granted source or client", async (t) => {
  const f = await fixture(t);
  const a = f.create();
  assert.equal(await f.activate(a, "opaque-provider-grant-one"), true);
  assert.equal(
    await f.activate(a, "opaque-provider-grant-one", [sourceC]),
    false,
  );
  assert.equal(await f.activate(a, "foreign", [sourceA], digestOther), false);
  assert.equal(await f.activate(a, "duplicate", [sourceA, sourceA]), false);
  assert.equal(
    await f.activate(a, "ungranted", [sourceB], digestOther, "other"),
    false,
  );
  assert.equal(
    await f.activate(a, "invalid-session", [sourceA], Buffer.alloc(32, 55)),
    false,
  );
  a.close();
  await assert.rejects(a.read("opaque-provider-grant-one"), /unavailable/);
  const reopened = f.create();
  assert.deepEqual(await reopened.read("opaque-provider-grant-one"), {
    id: "opaque-provider-grant-one",
    accountId: "owner",
    clientId,
    sources: [sourceA, sourceB],
  });
  for (const other of [
    f.create({ clientId: "another-fixture-client" }),
    f.create({ issuer: "https://another.example.test:8443" }),
    f.create({ consentKey: createSecretKey(Buffer.alloc(32, 67)) }),
  ])
    assert.equal(await other.read("opaque-provider-grant-one"), null);
  assert.throws(() => f.create({ issuer: "https://actual.example.com" }));
  const bytes = readFileSync(f.file);
  for (const raw of ["opaque-provider-grant-one", issuer, clientId])
    assert.equal(bytes.includes(Buffer.from(raw)), false);
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM oauth_read_consent_sources").get()
          .n,
    ),
    2,
  );
});

test("source removal or changed level, disable/re-enable, draft or new activation never silently resumes consent", async (t) => {
  const f = await fixture(t);
  const a = f.create();
  assert.equal(await f.activate(a, "grant-ab"), true);
  assert.equal(await f.activate(a, "grant-c", [sourceC]), true);
  f.sql((db) => {
    db.prepare(
      "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
    ).run(sourceA);
    db.prepare("INSERT INTO arr_instance_grants VALUES ('owner',?,'read')").run(
      sourceA,
    );
  });
  assert.deepEqual((await a.read("grant-ab")).sources, [sourceB]);
  f.sql((db) => {
    db.prepare(
      "UPDATE arr_instance_grants SET level='write' WHERE user_id='owner' AND instance_id=?",
    ).run(sourceB);
    db.prepare(
      "UPDATE arr_instance_grants SET level='read' WHERE user_id='owner' AND instance_id=?",
    ).run(sourceB);
  });
  assert.equal(await a.read("grant-ab"), null);
  assert.equal(await f.activate(a, "grant-ab", [sourceA]), false);
  assert.deepEqual((await a.read("grant-c")).sources, [sourceC]);
  f.sql((db) => {
    db.prepare("UPDATE arr_instances SET is_enabled=0 WHERE id=?").run(sourceC);
    db.prepare("UPDATE arr_instances SET is_enabled=1 WHERE id=?").run(sourceC);
  });
  assert.equal(await a.read("grant-c"), null);
  assert.equal(await f.activate(a, "grant-draft", [sourceA]), true);
  f.sql((db) => {
    db.prepare(
      "INSERT INTO arr_instance_drafts(instance_id,base_url,api_key_envelope) VALUES (?,NULL,NULL)",
    ).run(sourceA);
    db.prepare("DELETE FROM arr_instance_drafts WHERE instance_id=?").run(
      sourceA,
    );
  });
  assert.equal(await a.read("grant-draft"), null);
  assert.equal(await f.activate(a, "grant-new-connection", [sourceA]), true);
  f.sql((db) =>
    db
      .prepare("INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)")
      .run(
        sourceA,
        "https://synthetic.invalid/",
        "fixture",
        "127.0.0.1",
        "7.0.3.10918",
        start,
        "11111111-1111-4111-8111-111111111111",
      ),
  );
  assert.equal(await a.read("grant-new-connection"), null);
});

test("session-specific logout and explicit partial or whole-grant revocation do not affect a different session or client", async (t) => {
  const f = await fixture(t);
  const a = f.create();
  const b = f.create({ clientId: "different-client" });
  assert.equal(await f.activate(a, "a"), true);
  assert.equal(await f.activate(a, "b", [sourceB], digestB), true);
  assert.equal(await f.activate(b, "c", [sourceA], digestB), true);
  assert.equal(await a.revokeSource("other", "a", sourceA), false);
  assert.equal(await a.revokeSource("owner", "a", sourceA), true);
  assert.deepEqual((await a.read("a")).sources, [sourceB]);
  assert.equal(await a.revokeSource("owner", "a", sourceA), false);
  f.sql((db) =>
    db
      .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id='session-a'")
      .run(start),
  );
  assert.equal(await a.read("a"), null);
  assert.deepEqual((await a.read("b")).sources, [sourceB]);
  assert.deepEqual((await b.read("c")).sources, [sourceA]);
  assert.equal(await a.revokeGrant("owner", "c"), false);
  assert.equal(await b.revokeGrant("owner", "c"), true);
  assert.equal(await b.read("c"), null);
  assert.deepEqual((await a.read("b")).sources, [sourceB]);
  f.sql((db) => {
    db.exec("UPDATE user_accounts SET role_key='observer' WHERE id='owner'");
    db.exec("UPDATE user_accounts SET role_key='user' WHERE id='owner'");
  });
  assert.equal(await a.read("b"), null);
});

test("expiry and inactivity are fail closed even after clock rollback or a subsequent activity update", async (t) => {
  const f = await fixture(t);
  const a = f.create();
  assert.equal(await f.activate(a, "expired"), true);
  f.setTime(start + 300001);
  assert.equal(await a.read("expired"), null);
  f.setTime(start);
  assert.equal(await a.read("expired"), null);
  assert.equal(await f.activate(a, "expired"), false);
  // A stale exact session cannot approve a new grant even if another works.
  f.sql((db) =>
    db
      .prepare(
        "UPDATE web_sessions SET last_activity_at_ms=?,created_at_ms=? WHERE id='session-a'",
      )
      .run(start - 86400000, start - 86400001),
  );
  assert.equal(await f.activate(a, "stale", [sourceA]), false);
  assert.equal(await f.activate(a, "fresh", [sourceA], digestB), true);
  f.sql((db) =>
    db
      .prepare(
        "UPDATE web_sessions SET last_activity_at_ms=?,created_at_ms=? WHERE id='session-b'",
      )
      .run(start - 86400000, start - 86400001),
  );
  assert.equal(await a.read("fresh"), null);
  f.sql((db) =>
    db
      .prepare(
        "UPDATE web_sessions SET last_activity_at_ms=? WHERE id='session-b'",
      )
      .run(start),
  );
  assert.equal(await a.read("fresh"), null);
});

test("canonical migrated schema checks consent FKs/indexes/triggers and restoration purges all consent", async (t) => {
  const f = await fixture(t, true);
  const { assertDatabaseSchema } = await import("../src/schema-check.mjs");
  const { resetRestoredAccess, previewRestoreImpact } =
    await import("../src/local-recovery-impact.mjs");
  assertDatabaseSchema(f.file);
  const a = f.create();
  assert.equal(await f.activate(a, "restored"), true);
  assert.equal(
    previewRestoreImpact(f.file, "fixture", "sqlite", "verified").reset
      .oauthReadConsentRecordsInvalidated,
    1,
  );
  a.close();
  resetRestoredAccess(f.file);
  assertDatabaseSchema(f.file);
  assert.equal(await f.create().read("restored"), null);
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM oauth_read_consents").get().n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM oauth_read_consent_sources").get()
          .n,
    ),
    0,
  );
  f.sql((db) => db.exec("DROP TRIGGER oauth_read_consent_grant_deleted"));
  assert.throws(() => assertDatabaseSchema(f.file), {
    code: "DATABASE_SCHEMA_LAYOUT",
  });
});

test("fictional canonical CIMD URL has its own exact consent HMAC domain without relaxing account or grant IDs", async (t) => {
  const f = await fixture(t);
  const document = "https://client.example.test:8443/metadata.json";
  const a = f.create({ clientId: document });
  assert.equal(await f.activate(a, "cimd-grant", [sourceA]), true);
  assert.deepEqual(await a.read("cimd-grant"), {
    id: "cimd-grant",
    accountId: "owner",
    clientId: document,
    sources: [sourceA],
  });
  for (const other of [
    f.create(),
    f.create({ clientId: "https://other.example.test:8443/metadata.json" }),
    f.create({ clientId: "https://client.example.test:8443/other.json" }),
  ]) {
    assert.equal(await other.read("cimd-grant"), null);
    other.close();
  }
  for (const invalid of [
    "https://actual.example.com:8443/metadata.json",
    document + "?x=1",
    document + "#x",
    "https://client.example.test:8443//metadata.json",
    "https://client.example.test/metadata.json",
  ])
    assert.throws(() => f.create({ clientId: invalid }));
  assert.equal(await f.activate(a, document, [sourceA]), false);
  assert.equal(readFileSync(f.file).includes(Buffer.from(document)), false);
  a.close();
  const reopened = f.create({ clientId: document });
  assert.equal((await reopened.read("cimd-grant")).clientId, document);
});
