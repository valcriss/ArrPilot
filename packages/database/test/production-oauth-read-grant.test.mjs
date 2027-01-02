import { recordFictionalMfaSession } from "./fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, createSecretKey } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  createProductionOAuthReadGrantStore,
  productionOAuthGrantLifetimeMs as lifetime,
} from "../src/production-oauth-read-grant.mjs";
import { createSecretEnvelope } from "@arrpilot/security";
const issuer = "https://arrpilot.example.com",
  chatgpt = "https://chatgpt.com/oauth/client.json",
  registered = "aprod-abcdefghijklmnop",
  manual = "arrpilot-manual-12345678";
const start = 1700000000000,
  day = 86400000;
const key = createSecretKey(Buffer.alloc(32, 54));
const sourceA = "arr-00000000-0000-0000-0000-000000000001",
  sourceB = "arr-00000000-0000-0000-0000-000000000002",
  sourceC = "arr-00000000-0000-0000-0000-000000000003";
const digestA = Buffer.alloc(32, 10),
  digestB = Buffer.alloc(32, 11),
  digestOther = Buffer.alloc(32, 12);
async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-production-grants-")),
    file = join(dir, "grants.sqlite");
  let time = start;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sql = (work) => {
    const db = new DatabaseSync(file, { allowExtension: false });
    try {
      db.exec("PRAGMA foreign_keys=ON");
      return work(db);
    } finally {
      db.close();
    }
  };
  const { applyMigrations } = await import("./prisma-fixture.mjs");
  applyMigrations(file);
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 33)]]),
  );
  sql((db) => {
    db.exec("PRAGMA journal_mode=WAL");
    for (const [actor, role] of [
      ["owner", "administrator"],
      ["other", "user"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, actor + "@fixture.invalid", role);
      db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
        actor,
        "$argon2id$v=19$m=65536,t=3,p=1$" +
          "a".repeat(22) +
          "$" +
          "b".repeat(43),
        start - 2000,
      );
      const id = "factor-" + actor;
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,0)").run(
        id,
        actor,
        envelope.seal(Buffer.alloc(20, 33), {
          purpose: "totp",
          ownerId: actor,
          recordId: id,
        }),
        start - 2000,
        start - 1500,
      );
    }
    for (const [id, actor, digest] of [
      ["session-a", "owner", digestA],
      ["session-b", "owner", digestB],
      ["session-other", "other", digestOther],
    ]) {
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        id,
        actor,
        digest,
        start - 1000,
        start - 500,
        start + day,
      );
      recordFictionalMfaSession(db, actor, id);
    }
    for (const [id, kind, index] of [
      [sourceA, "sonarr", 1],
      [sourceB, "radarr", 2],
      [sourceC, "sonarr", 3],
    ]) {
      db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
        id,
        kind,
        "Fixture",
      );
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
        "owner",
        id,
        "read",
      );
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        id,
        "https://synthetic.invalid/",
        "fixture-envelope",
        "192.168.244.1",
        "7.0.3.10918",
        start,
        "11111111-1111-4111-8111-11111111111" + index,
      );
    }
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
      "other",
      sourceA,
      "read",
    );
  });
  const create = (options = {}) =>
    createProductionOAuthReadGrantStore(file, {
      issuer,
      grantKey: key,
      clock: () => time,
      ...options,
    });
  const activate = (
    store,
    grantId = "grant-a",
    clientId = chatgpt,
    sources = [sourceA, sourceB],
    sessionDigest = digestA,
    accountId = "owner",
    scope = "library:read",
  ) =>
    store.activate({
      clientId,
      grantId,
      accountId,
      sessionDigest,
      scope,
      sources,
      revisions: Object.fromEntries(
        sources.map((id) => [
          id,
          sql((db) => {
            const row = db
              .prepare(
                "SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id WHERE i.id=?",
              )
              .get(id);
            return row
              ? createHash("sha256")
                  .update(
                    JSON.stringify([
                      id,
                      row.kind,
                      row.baseUrl,
                      row.envelope,
                      row.address,
                      String(row.activated),
                      row.version,
                      row.activationId,
                    ]),
                  )
                  .digest("hex")
              : "0".repeat(64);
          }),
        ]),
      ),
    });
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
test("production grant admission requires exact client, a live MFA browser session, and active granted source subset", async (t) => {
  const f = await fixture(t);
  const store = f.create();
  for (const origin of [
    "http://arrpilot.example.com",
    "https://127.0.0.1",
    "https://arrpilot.example.test",
    "https://localhost",
    "https://arrpilot.example.com/?other=1",
  ])
    assert.throws(() => f.create({ issuer: origin }), /unavailable/);
  for (const client of [
    "https://other.invalid/client.json",
    "Claude",
    "aprod-short",
    chatgpt + "?x=1",
  ])
    assert.equal(await f.activate(store, "denied", client), false);
  assert.equal(
    await f.activate(store, "wrong-owner", chatgpt, [sourceA], digestOther),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "unknown-session",
      chatgpt,
      [sourceA],
      Buffer.alloc(32),
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "ungranted",
      chatgpt,
      [sourceB],
      digestOther,
      "other",
    ),
    false,
  );
  assert.equal(
    await f.activate(store, "duplicate", chatgpt, [sourceA, sourceA]),
    false,
  );
  f.sql((db) =>
    db.prepare("DELETE FROM totp_factors WHERE user_id='other'").run(),
  );
  assert.equal(
    await f.activate(store, "no-mfa", manual, [sourceA], digestOther, "other"),
    false,
  );
  assert.equal(await f.activate(store, "grant-a"), true);
  assert.equal(await f.activate(store, "grant-a", chatgpt, [sourceC]), false);
  assert.equal(
    await f.activate(store, "grant-a", registered, [sourceC], digestB),
    true,
  );
  assert.deepEqual((await store.read(chatgpt, "grant-a")).sources, [
    sourceA,
    sourceB,
  ]);
  assert.deepEqual((await store.read(registered, "grant-a")).sources, [
    sourceC,
  ]);
  assert.equal(await store.read(manual, "grant-a"), null);
  assert.equal(
    await f
      .create({ issuer: "https://other.example.com" })
      .read(chatgpt, "grant-a"),
    null,
  );
  const list = await store.list("owner");
  assert.equal(list.items.length, 2);
  assert.deepEqual(
    new Set(list.items.map((x) => x.clientKind)),
    new Set(["chatgpt-metadata", "registered-client"]),
  );
  assert.ok(!JSON.stringify(list).includes(chatgpt));
  assert.ok(!JSON.stringify(list).includes("grant-a"));
  assert.deepEqual((await store.list("other")).items, []);
  assert.equal(
    await store.revokeReference("other", list.items[0].id, digestOther),
    false,
  );
  assert.equal(
    await store.revokeReference("owner", list.items[0].id, digestA),
    true,
  );
  assert.equal((await store.list("owner")).items.length, 1);
  store.close();
  await assert.rejects(store.read(chatgpt, "grant-a"), /unavailable/);
});
test("rolling refresh is independent of passive Web expiry but explicit logout and expiry are permanent", async (t) => {
  const f = await fixture(t);
  const store = f.create();
  assert.equal(
    await f.activate(store, "persistent", chatgpt, [sourceA], digestA),
    true,
  );
  assert.equal(
    await f.activate(store, "logout", registered, [sourceB], digestB),
    true,
  );
  f.sql((db) =>
    db
      .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id='session-b'")
      .run(start),
  );
  assert.equal(await store.read(registered, "logout"), null);
  assert.equal(
    await store.renewVerifiedRefresh(registered, "logout", "owner"),
    false,
  );
  f.setTime(start + 2 * day);
  assert.equal(await f.activate(store, "new-expired"), false);
  f.sql((db) =>
    db.prepare("DELETE FROM web_sessions WHERE id='session-a'").run(),
  );
  assert.equal(
    (await store.read(chatgpt, "persistent")).expiresAtMs,
    start + lifetime,
  );
  f.setTime(start + 89 * day);
  assert.equal(
    (await store.read(chatgpt, "persistent")).expiresAtMs,
    start + lifetime,
  );
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "persistent", "other"),
    false,
  );
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "persistent", "owner"),
    true,
  );
  const expected = start + 89 * day + lifetime;
  assert.equal((await store.read(chatgpt, "persistent")).expiresAtMs, expected);
  f.setTime(start + 1);
  assert.equal((await store.read(chatgpt, "persistent")).expiresAtMs, expected);
  f.setTime(expected);
  assert.equal(await store.read(chatgpt, "persistent"), null);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "persistent", "owner"),
    false,
  );
  f.setTime(start + 1000);
  assert.equal(await store.read(chatgpt, "persistent"), null);
});
test("source and account changes revoke affected authority without silent re-grant", async (t) => {
  const f = await fixture(t);
  const store = f.create();
  assert.equal(await f.activate(store, "partial"), true);
  assert.equal(
    await f.activate(store, "unaffected", manual, [sourceC], digestB),
    true,
  );
  f.sql((db) => {
    db.prepare(
      "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
    ).run(sourceA);
    db.prepare("INSERT INTO arr_instance_grants VALUES('owner',?,'read')").run(
      sourceA,
    );
  });
  assert.deepEqual((await store.read(chatgpt, "partial")).sources, [sourceB]);
  f.sql((db) => {
    db.prepare(
      "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
    ).run("22222222-2222-4222-8222-222222222222", sourceB);
  });
  assert.equal(await store.read(chatgpt, "partial"), null);
  assert.deepEqual((await store.read(manual, "unaffected")).sources, [sourceC]);
  assert.equal(
    await f.activate(
      store,
      "source-revoke",
      registered,
      [sourceA, sourceB],
      digestB,
    ),
    true,
  );
  assert.equal(
    await store.revokeSource(registered, "source-revoke", "other", sourceA),
    false,
  );
  assert.equal(
    await store.revokeSource(registered, "source-revoke", "owner", sourceA),
    true,
  );
  assert.deepEqual((await store.read(registered, "source-revoke")).sources, [
    sourceB,
  ]);
  f.sql((db) =>
    db.prepare("UPDATE user_accounts SET is_active=0 WHERE id='owner'").run(),
  );
  f.sql((db) =>
    db.prepare("UPDATE user_accounts SET is_active=1 WHERE id='owner'").run(),
  );
  assert.equal(await store.read(manual, "unaffected"), null);
  assert.equal(await store.read(registered, "source-revoke"), null);
});
test("canonical migrated schema verifies exact trigger bodies and backup restore clears production grants", async (t) => {
  const f = await fixture(t);
  const { assertDatabaseSchema } = await import("../src/schema-check.mjs");
  const { resetRestoredAccess, previewRestoreImpact } =
    await import("../src/local-recovery-impact.mjs");
  assertDatabaseSchema(f.file);
  const store = f.create();
  assert.equal(await f.activate(store, "restored"), true);
  assert.equal(
    previewRestoreImpact(f.file, "fixture", "sqlite", "verified").reset
      .oauthReadConsentRecordsInvalidated,
    1,
  );
  store.close();
  resetRestoredAccess(f.file);
  assertDatabaseSchema(f.file);
  assert.equal(await f.create().read(chatgpt, "restored"), null);
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM oauth_production_read_grants")
          .get().n,
    ),
    0,
  );
  f.sql((db) =>
    db.exec("DROP TRIGGER oauth_production_read_connection_changed"),
  );
  assert.throws(() => assertDatabaseSchema(f.file), {
    code: "DATABASE_SCHEMA_LAYOUT",
  });
});

test("refresh replay records one private security notice in the same revocation transaction", async (t) => {
  const f = await fixture(t);
  const store = f.create();
  assert.equal(await f.activate(store, "replayed", chatgpt, [sourceA]), true);
  assert.equal(
    await f.activate(store, "independent", registered, [sourceB], digestB),
    true,
  );
  assert.equal(await store.revokeReplay(chatgpt, "replayed", "other"), false);
  assert.equal(await store.revokeReplay(chatgpt, "replayed", "owner"), true);
  assert.equal(await store.revokeReplay(chatgpt, "replayed", "owner"), false);
  assert.equal(await store.read(chatgpt, "replayed"), null);
  assert.deepEqual((await store.read(registered, "independent")).sources, [
    sourceB,
  ]);
  const events = f.sql((db) =>
    db
      .prepare(
        "SELECT user_id,code FROM arr_account_security_notifications WHERE code='oauth-refresh-replay'",
      )
      .all(),
  );
  assert.deepEqual(
    events.map((x) => ({ ...x })),
    [{ user_id: "owner", code: "oauth-refresh-replay" }],
  );
});

test("additional read scopes are explicit, immutable, MAC-bound and never added to an older grant", async (t) => {
  const f = await fixture(t),
    store = f.create();
  assert.equal(await f.activate(store, "old", chatgpt, [sourceA]), true);
  assert.equal((await store.read(chatgpt, "old")).additionalScopes, undefined);
  assert.equal(
    await f.activate(
      store,
      "no-write",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      "library:read downloads:write",
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "old",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      "library:read preferences:read",
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "new",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      "diagnostics:read library:read calendar:read preferences:read media:search supervision:read quality:read releases:search",
    ),
    true,
  );
  assert.deepEqual((await store.read(chatgpt, "new")).additionalScopes, [
    "calendar:read",
    "diagnostics:read",
    "preferences:read",
    "media:search",
    "supervision:read",
    "quality:read",
    "releases:search",
  ]);
  assert.equal(await store.renewVerifiedRefresh(chatgpt, "new", "owner"), true);
  assert.deepEqual((await store.read(chatgpt, "new")).additionalScopes, [
    "calendar:read",
    "diagnostics:read",
    "preferences:read",
    "media:search",
    "supervision:read",
    "quality:read",
    "releases:search",
  ]);
  assert.equal((await store.read(chatgpt, "old")).additionalScopes, undefined);
  const newRef = (await store.list("owner")).items.find(
    (row) => row.additionalScopes,
  )?.id;
  assert.ok(newRef);
  f.sql((db) => {
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_scope_sets SET scope_set='library:read health:read' WHERE grant_digest=?",
          )
          .run(newRef),
      /OAUTH_SCOPE_CONSENT_IMMUTABLE/,
    );
    db.prepare("DELETE FROM oauth_prod_scope_sets WHERE grant_digest=?").run(
      newRef,
    );
    db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
      newRef,
      "library:read health:read",
      "a".repeat(64),
    );
  });
  assert.equal(await store.read(chatgpt, "new"), null);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "new", "owner"),
    false,
  );
  assert.equal((await store.read(chatgpt, "old")).additionalScopes, undefined);
});

test("production grant for a custom role can never exceed its exact persisted scope, source or revision", async (t) => {
  const f = await fixture(t),
    store = f.create({ enablePreferenceWrite: true }),
    role = "custom:family",
    customDigest = Buffer.alloc(32, 99);
  const {
    insertCustomRoleDefinitionWithinWriter,
    updateCustomRoleDefinitionWithinWriter,
  } = await import("../src/custom-role-store.mjs");
  const { insertSessionAssuranceWithinWriter } =
    await import("../src/mfa-policy-store.mjs");
  f.sql((db) => {
    db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      db,
      role,
      [
        "library:read",
        "calendar:read",
        "preferences:read",
        "preferences:write",
      ],
      start - 1500,
    );
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id='other'").run(
      role,
    );
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      "session-custom",
      "other",
      customDigest,
      start - 1000,
      start - 500,
      start + day,
    );
    assert.equal(
      insertSessionAssuranceWithinWriter(
        db,
        "session-custom",
        "other",
        "mfa",
        1,
      ),
      true,
    );
    db.exec("COMMIT");
  });
  const revision = (id, rev = 1) =>
    f.sql((db) => {
      const r = db
        .prepare(
          "SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id WHERE i.id=?",
        )
        .get(id);
      return createHash("sha256")
        .update(
          JSON.stringify([
            id,
            r.kind,
            r.baseUrl,
            r.envelope,
            r.address,
            String(r.activated),
            r.version,
            r.activationId,
            role,
            rev,
            2,
            db
              .prepare(
                "SELECT revision FROM custom_source_grant_revisions WHERE user_id='other' AND instance_id=?",
              )
              .get(id)?.revision ?? null,
          ]),
        )
        .digest("hex");
    });
  const activate = (id, source, scope, stamp = revision(source)) =>
    store.activate({
      clientId: registered,
      grantId: id,
      accountId: "other",
      sessionDigest: customDigest,
      scope,
      sources: [source],
      revisions: { [source]: stamp },
    });
  assert.equal(
    await activate("custom-overbroad", sourceA, "library:read downloads:read"),
    false,
  );
  assert.equal(
    await activate("custom-foreign", sourceB, "library:read"),
    false,
  );
  assert.equal(
    await activate(
      "custom-stale",
      sourceA,
      "library:read",
      revision(sourceA, 2),
    ),
    false,
  );
  assert.equal(
    await activate(
      "custom-write",
      sourceA,
      "library:read preferences:read preferences:write",
    ),
    false,
  );
  assert.equal(
    await activate("custom-ok", sourceA, "library:read calendar:read"),
    true,
  );
  const grant = await store.read(registered, "custom-ok");
  assert.deepEqual(grant?.sources, [sourceA]);
  assert.deepEqual(grant?.additionalScopes, ["calendar:read"]);
  f.sql((db) => {
    db.exec("BEGIN IMMEDIATE");
    updateCustomRoleDefinitionWithinWriter(
      db,
      role,
      1,
      ["library:read"],
      start,
    );
    db.exec("COMMIT");
  });
  assert.equal(await store.read(registered, "custom-ok"), null);
  assert.equal(
    await store.renewVerifiedRefresh(registered, "custom-ok", "other"),
    false,
  );
  assert.equal(
    await activate(
      "custom-after-revocation",
      sourceA,
      "library:read",
      revision(sourceA, 2),
    ),
    false,
  );
  assert.equal((await store.list("owner"))?.items.length, 0);
  store.close();
});

test("explicit production preference write consent binds exact actor, client, source revision, expiry and cancellation; read grants do not authorize mutation", async (t) => {
  const f = await fixture(t);
  const disabled = f.create();
  const store = f.create({ enablePreferenceWrite: true });
  const scopes = "library:read preferences:read preferences:write";
  const signal = new globalThis.AbortController();
  const expiry = Math.floor(start / 1000) + 60;
  assert.equal(
    await f.activate(
      disabled,
      "disallowed",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scopes,
    ),
    false,
  );
  f.sql((db) => {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      sourceC,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      sourceC,
      "http://synthetic.invalid/",
      "fixture-envelope",
      "192.168.244.1",
      "7.0.3.10918",
      start,
      "33333333-3333-4333-8333-333333333333",
    );
    db.exec("COMMIT");
  });
  assert.equal(
    await f.activate(
      store,
      "http-denied",
      chatgpt,
      [sourceC],
      digestA,
      "owner",
      scopes,
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "http-read",
      chatgpt,
      [sourceC],
      digestA,
      "owner",
      "library:read preferences:read",
    ),
    true,
  );
  assert.equal(
    await f.activate(
      store,
      "read-only",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      "library:read preferences:read",
    ),
    true,
  );
  assert.equal(
    await f.activate(
      store,
      "write-grant",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scopes,
    ),
    true,
  );
  const row = f.sql((db) =>
    db.prepare("SELECT * FROM oauth_prod_preference_write_bindings").get(),
  );
  assert.equal(row.source_id, sourceA);
  const rev = row.binding_revision;
  const check = (
    client = chatgpt,
    id = "write-grant",
    actor = "owner",
    source = sourceA,
    revision = rev,
    expires = expiry,
    abort = signal.signal,
  ) =>
    store.preferenceWriteAllowed(
      client,
      id,
      actor,
      source,
      revision,
      expires,
      abort,
    );
  assert.equal(await check(), true);
  assert.equal(await check(chatgpt, "read-only"), false);
  assert.equal(await check(manual), false);
  assert.equal(await check(chatgpt, "write-grant", "other"), false);
  assert.equal(await check(chatgpt, "write-grant", "owner", sourceB), false);
  assert.equal(
    await check(chatgpt, "write-grant", "owner", sourceA, "a".repeat(64)),
    false,
  );
  assert.equal(
    await check(
      chatgpt,
      "write-grant",
      "owner",
      sourceA,
      rev,
      Math.floor(start / 1000),
    ),
    false,
  );
  const aborted = globalThis.AbortSignal.abort();
  assert.equal(
    await check(chatgpt, "write-grant", "owner", sourceA, rev, expiry, aborted),
    false,
  );
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "UPDATE oauth_prod_preference_write_bindings SET binding_revision=?",
          )
          .run("a".repeat(64)),
      ),
    /IMMUTABLE/,
  );
  f.sql((db) => {
    db.prepare("DELETE FROM oauth_prod_preference_write_bindings").run();
    db.prepare(
      "INSERT INTO oauth_prod_preference_write_bindings VALUES (?,?,?,?)",
    ).run(row.grant_digest, sourceA, rev, "b".repeat(64));
  });
  assert.equal(await check(), false);
  f.sql((db) => {
    db.prepare("DELETE FROM oauth_prod_preference_write_bindings").run();
    db.prepare(
      "INSERT INTO oauth_prod_preference_write_bindings VALUES (?,?,?,?)",
    ).run(row.grant_digest, sourceA, rev, row.binding_mac);
  });
  assert.equal(await check(), true);
  f.sql((db) =>
    db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run("22222222-2222-4222-8222-222222222222", sourceA),
  );
  assert.equal(await check(), false);
  assert.equal(await store.revokeGrant(chatgpt, "write-grant", "owner"), true);
  assert.equal(await check(), false);
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM oauth_prod_preference_write_bindings",
          )
          .get().n,
    ),
    0,
  );
  f.sql((db) =>
    db
      .prepare("UPDATE user_accounts SET role_key='observer' WHERE id='other'")
      .run(),
  );
  assert.equal(
    await f.activate(
      store,
      "observer",
      chatgpt,
      [sourceA],
      digestOther,
      "other",
      scopes,
    ),
    false,
  );
  signal.abort();
  assert.equal(await check(), false);
  assert.equal(
    await f.activate(
      store,
      "disabled-after-consent",
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      scopes,
    ),
    true,
  );
  assert.ok(await store.read(chatgpt, "disabled-after-consent"));
  assert.equal(await disabled.read(chatgpt, "disabled-after-consent"), null);
  assert.equal(await store.read(chatgpt, "disabled-after-consent"), null);
});
