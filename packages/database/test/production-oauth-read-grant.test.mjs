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
  productionNativeCommandBinding,
  isProductionNativePolicyAuthority,
  productionNativePolicyStamp,
  checkProductionNativePolicyAuthority,
  nativePolicyLedgerAttribution,
  isProductionNativeCommandAuthority,
  isProductionNativeMonitoringAuthority,
  productionNativeMonitoringStamp,
  isProductionNativeMonitoringGroupAuthority,
  productionNativeMonitoringGroupBinding,
  checkProductionNativeMonitoringAuthority,
  nativeMonitoringLedgerAttribution,
  isProductionNativeAdditionAuthority,
  isProductionNativeAdditionGroupAuthority,
  productionNativeAdditionGroupBinding,
  productionNativeAdditionStamp,
  checkProductionNativeAdditionAuthority,
  nativeAdditionLedgerAttribution,
  productionOAuthGrantLifetimeMs as lifetime,
} from "../src/production-oauth-read-grant.mjs";
import {
  attachNativeMonitoringLedgerCredential,
  matchesNativeMonitoringLedgerCredential,
} from "../src/native-monitoring-ledger-credential.mjs";
import {
  attachNativeAdditionLedgerCredential,
  matchesNativeAdditionLedgerCredential,
} from "../src/native-addition-ledger-credential.mjs";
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
    monitoringRevisions,
    additionRevisions,
    commandRevisions,
    policyRevisions,
  ) =>
    store.activate({
      clientId,
      grantId,
      accountId,
      sessionDigest,
      scope,
      sources,
      ...(monitoringRevisions ? { monitoringRevisions } : {}),
      ...(additionRevisions ? { additionRevisions } : {}),
      ...(commandRevisions ? { commandRevisions } : {}),
      ...(policyRevisions ? { policyRevisions } : {}),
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

test("production native monitoring consent binds exact admin MFA, approved source epoch and opaque grant attribution", async (t) => {
  const f = await fixture(t);
  const disabled = f.create({ enablePreferenceWrite: true });
  const store = f.create({ enableMonitoringWrite: true });
  const scope = "library:read monitoring:write";
  const activation = "11111111-1111-4111-8111-111111111112";
  const firstEpoch = "22222222-2222-4222-8222-222222222222";
  const secondEpoch = "33333333-3333-4333-8333-333333333333";
  const intentId = "44444444-4444-4444-8444-444444444444";
  const signal = new globalThis.AbortController();
  const expiry = Math.floor(start / 1000) + 60;
  const grant = (
    id,
    preview,
    client = chatgpt,
    actor = "owner",
    digest = digestA,
    source = sourceB,
    instance = store,
  ) =>
    f.activate(instance, id, client, [source], digest, actor, scope, {
      [source]: preview,
    });
  const mint = (
    id = "native",
    client = chatgpt,
    actor = "owner",
    source = sourceB,
    operation = "movie-monitoring",
    expires = expiry,
    abort = signal.signal,
  ) =>
    store.nativeMonitoringAuthority(
      client,
      id,
      actor,
      source,
      operation,
      expires,
      abort,
    );
  assert.equal(
    await store.monitoringConsentRevision("owner", sourceB, digestA),
    null,
  );
  assert.equal(
    await disabled.monitoringConsentRevision("owner", sourceB, digestA),
    null,
  );
  assert.equal(
    await grant(
      "disabled",
      "a".repeat(64),
      chatgpt,
      "owner",
      digestA,
      sourceB,
      disabled,
    ),
    false,
  );
  const setEpoch = (epoch) =>
    f.sql((db) => {
      db.prepare(
        "DELETE FROM arr_movie_monitoring_grants WHERE user_id=? AND instance_id=?",
      ).run("owner", sourceB);
      db.prepare(
        "INSERT INTO arr_movie_monitoring_grants VALUES(?,?,?,?,?)",
      ).run("owner", sourceB, activation, epoch, start);
    });
  setEpoch(firstEpoch);
  const oldPreview = await store.monitoringConsentRevision(
    "owner",
    sourceB,
    digestA,
  );
  assert.match(oldPreview, /^[0-9a-f]{64}$/);
  assert.equal(
    await store.monitoringConsentRevision("other", sourceB, digestOther),
    null,
  );
  assert.equal(
    await store.monitoringConsentRevision("owner", sourceA, digestA),
    null,
  );
  assert.equal(
    await f.activate(
      store,
      "missing-review",
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      scope,
    ),
    false,
  );
  setEpoch(secondEpoch);
  assert.equal(await grant("stale-preview", oldPreview), false);
  const preview = await store.monitoringConsentRevision(
    "owner",
    sourceB,
    digestA,
  );
  assert.notEqual(preview, oldPreview);
  assert.equal(
    await grant("wrong-session", preview, chatgpt, "owner", digestB),
    false,
  );
  assert.equal(await grant("native", preview), true);
  assert.deepEqual((await store.read(chatgpt, "native")).additionalScopes, [
    "monitoring:write",
  ]);
  assert.equal(await f.activate(store, "read-only", chatgpt, [sourceB]), true);
  assert.equal(await grant("native-other-client", preview, manual), true);
  const row = f.sql((db) =>
    db
      .prepare(
        "SELECT * FROM oauth_prod_native_monitoring_bindings WHERE source_id=? AND grant_digest=(SELECT grant_digest FROM oauth_production_read_grants WHERE client_kind='chatgpt-metadata' AND grant_digest IN (SELECT grant_digest FROM oauth_prod_native_monitoring_bindings))",
      )
      .get(sourceB),
  );
  assert.equal(row.operation, "movie-monitoring");
  assert.equal(row.activation_id, activation);
  assert.equal(row.write_epoch, secondEpoch);
  const exact = {
    actor: "owner",
    source: sourceB,
    operation: "movie-monitoring",
    revision: row.binding_revision,
    activationId: activation,
    writeEpoch: secondEpoch,
  };
  const authority = mint();
  assert.equal(isProductionNativeMonitoringAuthority(authority), true);
  assert.equal(
    isProductionNativeMonitoringAuthority({
      kind: "production-native-monitoring",
    }),
    false,
  );
  const check = (credential = authority, binding = exact, now = start) =>
    f.sql((db) =>
      checkProductionNativeMonitoringAuthority(credential, db, binding, now),
    );
  assert.equal(check(), true);
  assert.equal(check({ kind: "production-native-monitoring" }), false);
  assert.equal(mint("read-only"), null);
  assert.equal(mint("native", manual), null);
  assert.equal(mint("native", chatgpt, "other"), null);
  assert.equal(mint("native", chatgpt, "owner", sourceA), null);
  assert.equal(
    mint("native", chatgpt, "owner", sourceB, "episode-monitoring"),
    null,
  );
  assert.equal(
    mint(
      "native",
      chatgpt,
      "owner",
      sourceB,
      "movie-monitoring",
      Math.floor(start / 1000),
    ),
    null,
  );
  assert.equal(check(authority, { ...exact, revision: "a".repeat(64) }), false);
  assert.equal(check(authority, { ...exact, writeEpoch: firstEpoch }), false);
  assert.equal(check(authority, exact, expiry * 1000), false);
  const otherAuthority = mint("native-other-client", manual);
  assert.equal(check(otherAuthority), true);
  assert.notEqual(
    productionNativeMonitoringStamp(authority),
    productionNativeMonitoringStamp(otherAuthority),
  );
  assert.notDeepEqual(
    nativeMonitoringLedgerAttribution(authority, exact, intentId),
    nativeMonitoringLedgerAttribution(otherAuthority, exact, intentId),
  );
  assert.equal(
    nativeMonitoringLedgerAttribution(
      authority,
      { ...exact, writeEpoch: firstEpoch },
      intentId,
    ),
    null,
  );
  const reserve = (db, id, channel, nativeId) => {
    db.prepare(
      `INSERT INTO arr_movie_monitoring_intents(id,creator_id,instance_id,activation_id,write_epoch,revision,channel,native_movie_id,tmdb_id,before_monitored,monitored,evidence_digest,expected_observation_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'reserved','confirmed',?,?)`,
    ).run(
      id,
      "owner",
      sourceB,
      activation,
      secondEpoch,
      row.binding_revision,
      channel,
      nativeId,
      nativeId,
      0,
      1,
      "1".repeat(64),
      "2".repeat(64),
      start,
      start,
    );
    return db
      .prepare("SELECT * FROM arr_movie_monitoring_intents WHERE id=?")
      .get(id);
  };
  f.sql((db) => {
    db.exec("BEGIN IMMEDIATE");
    const intent = reserve(db, intentId, "mcp", 1);
    assert.equal(
      attachNativeMonitoringLedgerCredential(
        db,
        authority,
        intent,
        "movie-monitoring",
        start,
      ),
      true,
    );
    assert.equal(
      matchesNativeMonitoringLedgerCredential(
        db,
        authority,
        intent,
        "movie-monitoring",
      ),
      true,
    );
    assert.equal(
      matchesNativeMonitoringLedgerCredential(
        db,
        otherAuthority,
        intent,
        "movie-monitoring",
      ),
      false,
    );
    assert.equal(
      matchesNativeMonitoringLedgerCredential(
        db,
        digestA,
        intent,
        "movie-monitoring",
      ),
      false,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "DELETE FROM oauth_prod_native_monitoring_movie_intents WHERE intent_id=?",
          )
          .run(intentId),
      /IMMUTABLE/,
    );
    const web = reserve(db, "77777777-7777-4777-8777-777777777777", "web", 2);
    assert.equal(
      matchesNativeMonitoringLedgerCredential(
        db,
        digestA,
        web,
        "movie-monitoring",
      ),
      true,
    );
    assert.equal(
      attachNativeMonitoringLedgerCredential(
        db,
        authority,
        web,
        "movie-monitoring",
        start,
      ),
      false,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO oauth_prod_native_monitoring_movie_intents VALUES(?,?,?)",
          )
          .run(web.id, "a".repeat(64), "b".repeat(64)),
      /NOT_RESERVED/,
    );
    db.exec("COMMIT");
  });
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "UPDATE oauth_prod_native_monitoring_bindings SET write_epoch=? WHERE grant_digest=?",
          )
          .run(firstEpoch, row.grant_digest),
      ),
    /IMMUTABLE/,
  );
  f.sql((db) => {
    db.prepare(
      "DELETE FROM oauth_prod_native_monitoring_bindings WHERE grant_digest=?",
    ).run(row.grant_digest);
    db.prepare(
      "INSERT INTO oauth_prod_native_monitoring_bindings VALUES(?,?,?,?,?,?,?)",
    ).run(
      row.grant_digest,
      sourceB,
      row.operation,
      row.binding_revision,
      row.activation_id,
      row.write_epoch,
      "a".repeat(64),
    );
  });
  assert.equal(check(), false);
  assert.equal(mint(), null);
  f.sql((db) => {
    db.prepare(
      "DELETE FROM oauth_prod_native_monitoring_bindings WHERE grant_digest=?",
    ).run(row.grant_digest);
    db.prepare(
      "INSERT INTO oauth_prod_native_monitoring_bindings VALUES(?,?,?,?,?,?,?)",
    ).run(
      row.grant_digest,
      sourceB,
      row.operation,
      row.binding_revision,
      row.activation_id,
      row.write_epoch,
      row.binding_mac,
    );
  });
  assert.equal(check(), true);
  setEpoch(firstEpoch);
  assert.equal(check(), false);
  assert.equal(mint(), null);
  const newPreview = await store.monitoringConsentRevision(
    "owner",
    sourceB,
    digestA,
  );
  assert.equal(await grant("new-epoch", newPreview), true);
  const newAuthority = mint("new-epoch");
  assert.equal(check(newAuthority, { ...exact, writeEpoch: firstEpoch }), true);
  signal.abort();
  assert.equal(
    check(newAuthority, { ...exact, writeEpoch: firstEpoch }),
    false,
  );
  assert.equal(await store.revokeGrant(chatgpt, "native", "owner"), true);
  assert.equal(
    f.sql((db) =>
      db
        .prepare(
          "SELECT 1 FROM oauth_prod_native_monitoring_bindings WHERE grant_digest=?",
        )
        .get(row.grant_digest),
    ),
    undefined,
  );
  assert.equal(
    f.sql((db) =>
      matchesNativeMonitoringLedgerCredential(
        db,
        authority,
        { id: intentId },
        "movie-monitoring",
      ),
    ),
    true,
  );
  // The original immutable attribution is still available for an already
  // admitted intent's conservative settlement, never for a new dispatch.
  assert.ok(nativeMonitoringLedgerAttribution(authority, exact, intentId));
  assert.equal(check(), false);
  store.close();
  disabled.close();
});

test("native monitoring scope allows only independently granted exact Sonarr episode HTTPS bindings and never creates native approval", async (t) => {
  const f = await fixture(t);
  const store = f.create({ enableMonitoringWrite: true });
  const activation = "55555555-5555-4555-8555-555555555555";
  const epoch = "66666666-6666-4666-8666-666666666666";
  const scope = "library:read monitoring:write";
  const revisionFor = (id, url) =>
    f.sql((db) => {
      db.prepare(
        "DELETE FROM arr_instance_connections WHERE instance_id=?",
      ).run(id);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        id,
        url,
        "fixture-envelope",
        "192.168.244.1",
        "4.0.20.3014",
        start,
        activation,
      );
      db.prepare(
        "INSERT INTO arr_episode_monitoring_grants VALUES(?,?,?,?,?)",
      ).run("owner", id, activation, epoch, start);
    });
  revisionFor(sourceA, "https://synthetic.invalid/");
  assert.throws(
    () => revisionFor(sourceC, "http://synthetic.invalid/"),
    /ARR_PRIVATE_HTTP_READ_ONLY/,
  );
  const preview = await store.monitoringConsentRevision(
    "owner",
    sourceA,
    digestA,
  );
  assert.match(preview, /^[0-9a-f]{64}$/);
  assert.equal(
    await store.monitoringConsentRevision("owner", sourceC, digestA),
    null,
  );
  assert.equal(
    await f.activate(
      store,
      "native-episode",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope,
      { [sourceA]: preview },
    ),
    true,
  );
  const row = f.sql((db) =>
    db
      .prepare(
        "SELECT * FROM oauth_prod_native_monitoring_bindings WHERE source_id=?",
      )
      .get(sourceA),
  );
  assert.equal(row.operation, "episode-monitoring");
  assert.equal(row.write_epoch, epoch);
  const signal = new globalThis.AbortController();
  const expiry = Math.floor(start / 1000) + 60;
  const authority = store.nativeMonitoringAuthority(
    chatgpt,
    "native-episode",
    "owner",
    sourceA,
    "episode-monitoring",
    expiry,
    signal.signal,
  );
  assert.ok(authority);
  assert.equal(
    store.nativeMonitoringAuthority(
      chatgpt,
      "native-episode",
      "owner",
      sourceA,
      "movie-monitoring",
      expiry,
      signal.signal,
    ),
    null,
  );
  const exact = {
    actor: "owner",
    source: sourceA,
    operation: "episode-monitoring",
    revision: row.binding_revision,
    activationId: activation,
    writeEpoch: epoch,
  };
  assert.equal(
    f.sql((db) =>
      checkProductionNativeMonitoringAuthority(authority, db, exact, start),
    ),
    true,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM arr_episode_monitoring_grants")
          .get().n,
    ),
    1,
  );
  // Read source permission removal cascades native source approval and OAuth
  // selected binding, and cannot be reversed by recreating one of those rows.
  f.sql((db) =>
    db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      )
      .run("owner", sourceA),
  );
  assert.equal(
    f.sql((db) =>
      checkProductionNativeMonitoringAuthority(authority, db, exact, start),
    ),
    false,
  );
  assert.equal(await store.read(chatgpt, "native-episode"), null);
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM oauth_prod_native_monitoring_bindings",
          )
          .get().n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM arr_episode_monitoring_grants")
          .get().n,
    ),
    0,
  );
  store.close();
});

test("explicit production native addition consent independently binds both exact source kinds, current epoch and actor without mounting any command", async (t) => {
  const f = await fixture(t),
    store = f.create({ enableAdditionWrite: true }),
    disabled = f.create({
      enableMonitoringWrite: true,
      enablePreferenceWrite: true,
    });
  const movieActivation = "11111111-1111-4111-8111-111111111112",
    seriesActivation = "11111111-1111-4111-8111-111111111111",
    firstEpoch = "22222222-2222-4222-8222-222222222222",
    nextEpoch = "33333333-3333-4333-8333-333333333333";
  f.sql((db) => {
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      sourceA,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      sourceA,
      "https://synthetic.invalid/",
      "fixture-envelope",
      "192.168.244.1",
      "4.0.20.3014",
      start,
      seriesActivation,
    );
    db.prepare("INSERT INTO arr_series_addition_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceA,
      seriesActivation,
      firstEpoch,
      start,
    );
    db.prepare("INSERT INTO arr_movie_addition_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      movieActivation,
      firstEpoch,
      start,
    );
  });
  const movieReview = await store.additionConsentRevision(
      "owner",
      sourceB,
      "movie-addition",
      digestA,
    ),
    seriesReview = await store.additionConsentRevision(
      "owner",
      sourceA,
      "series-addition",
      digestA,
    );
  assert.match(movieReview, /^[0-9a-f]{64}$/);
  assert.match(seriesReview, /^[0-9a-f]{64}$/);
  assert.equal(
    await store.additionConsentRevision(
      "owner",
      sourceB,
      "series-addition",
      digestA,
    ),
    null,
  );
  assert.equal(
    await store.additionConsentRevision(
      "other",
      sourceA,
      "series-addition",
      digestOther,
    ),
    null,
  );
  assert.equal(
    await disabled.additionConsentRevision(
      "owner",
      sourceB,
      "movie-addition",
      digestA,
    ),
    null,
  );
  const movie = "library:read media:search media:add",
    series = "library:read media:search series:add",
    both = movie + " series:add";
  const activate = (id, scope, sources, reviews, instance = store) =>
    f.activate(
      instance,
      id,
      chatgpt,
      sources,
      digestA,
      "owner",
      scope,
      undefined,
      reviews,
    );
  assert.equal(
    await activate(
      "disabled",
      movie,
      [sourceB],
      { [sourceB]: movieReview },
      disabled,
    ),
    false,
  );
  assert.equal(
    await activate("wrong-kind", movie, [sourceA], { [sourceA]: seriesReview }),
    false,
  );
  assert.equal(
    await activate("wrong-series-kind", series, [sourceB], {
      [sourceB]: movieReview,
    }),
    false,
  );
  assert.equal(
    await activate("missing-kind", both, [sourceB], { [sourceB]: movieReview }),
    false,
  );
  assert.equal(await activate("no-review", movie, [sourceB], undefined), false);
  assert.equal(
    await activate("both", both, [sourceA, sourceB], {
      [sourceA]: seriesReview,
      [sourceB]: movieReview,
    }),
    true,
  );
  assert.deepEqual((await store.read(chatgpt, "both")).additionalScopes, [
    "media:search",
    "media:add",
    "series:add",
  ]);
  const expiry = Math.floor(start / 1000) + 60,
    signal = new globalThis.AbortController();
  const mint = (source, operation, id = "both", client = chatgpt) =>
    store.nativeAdditionAuthority(
      client,
      id,
      "owner",
      source,
      operation,
      expiry,
      signal.signal,
    );
  const movieAuthority = mint(sourceB, "movie-addition"),
    seriesAuthority = mint(sourceA, "series-addition");
  assert.equal(isProductionNativeAdditionAuthority(movieAuthority), true);
  assert.equal(isProductionNativeAdditionAuthority(seriesAuthority), true);
  assert.equal(isProductionNativeMonitoringAuthority(movieAuthority), false);
  assert.equal(mint(sourceB, "series-addition"), null);
  assert.equal(mint(sourceA, "movie-addition"), null);
  assert.equal(mint(sourceB, "movie-addition", "both", manual), null);
  const rows = f.sql((db) =>
    db
      .prepare(
        "SELECT * FROM oauth_prod_native_addition_bindings ORDER BY source_id",
      )
      .all(),
  );
  assert.equal(rows.length, 2);
  const exact = (row) => ({
    actor: "owner",
    source: row.source_id,
    operation: row.operation,
    revision: row.binding_revision,
    activationId: row.activation_id,
    writeEpoch: row.write_epoch,
  });
  const check = (credential, binding) =>
    f.sql((db) =>
      checkProductionNativeAdditionAuthority(credential, db, binding, start),
    );
  assert.equal(check(movieAuthority, exact(rows[1])), true);
  assert.equal(check(seriesAuthority, exact(rows[0])), true);
  assert.equal(check(movieAuthority, exact(rows[0])), false);
  assert.equal(check(seriesAuthority, exact(rows[1])), false);
  assert.equal(
    nativeAdditionLedgerAttribution(
      movieAuthority,
      exact(rows[0]),
      "44444444-4444-4444-8444-444444444444",
    ),
    null,
  );
  assert.equal(
    await activate("other-client", movie, [sourceB], {
      [sourceB]: movieReview,
    }),
    true,
  );
  const otherAuthority = mint(sourceB, "movie-addition", "other-client");
  const movieId = "44444444-4444-4444-8444-444444444444";
  const seriesId = "55555555-5555-4555-8555-555555555555";
  const getMovie = (db) =>
    db
      .prepare("SELECT * FROM arr_movie_addition_intents WHERE id=?")
      .get(movieId);
  const getSeries = (db) =>
    db
      .prepare("SELECT * FROM arr_series_addition_intents WHERE id=?")
      .get(seriesId);
  f.sql((db) => {
    db.exec("BEGIN IMMEDIATE");
    db.prepare(
      `INSERT INTO arr_movie_addition_intents(id,creator_id,instance_id,activation_id,write_epoch,channel,tmdb_id,profile_id,folder_id,tags_json,minimum_availability,addition_mode,evidence_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,'mcp',1,1,1,'[]','released','unmonitored',?,'reserved','confirmed',?,?)`,
    ).run(
      movieId,
      "owner",
      sourceB,
      movieActivation,
      firstEpoch,
      "1".repeat(64),
      start,
      start,
    );
    db.prepare(
      `INSERT INTO arr_series_addition_intents(id,creator_id,instance_id,activation_id,write_epoch,channel,tvdb_id,profile_id,folder_id,tags_json,series_type,season_folder,revision,addition_mode,evidence_digest,state,reason,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,'mcp',1,1,1,'[]','standard',1,?,'unmonitored',?,'reserved','confirmed',?,?)`,
    ).run(
      seriesId,
      "owner",
      sourceA,
      seriesActivation,
      firstEpoch,
      rows[0].binding_revision,
      "2".repeat(64),
      start,
      start,
    );
    assert.equal(
      attachNativeAdditionLedgerCredential(
        db,
        movieAuthority,
        getMovie(db),
        "movie-addition",
        start,
        rows[1].binding_revision,
      ),
      true,
    );
    assert.equal(
      attachNativeAdditionLedgerCredential(
        db,
        seriesAuthority,
        getSeries(db),
        "series-addition",
        start,
        rows[0].binding_revision,
      ),
      true,
    );
    assert.equal(
      matchesNativeAdditionLedgerCredential(
        db,
        movieAuthority,
        getMovie(db),
        "movie-addition",
      ),
      true,
    );
    assert.equal(
      matchesNativeAdditionLedgerCredential(
        db,
        seriesAuthority,
        getSeries(db),
        "series-addition",
      ),
      true,
    );
    assert.equal(
      matchesNativeAdditionLedgerCredential(
        db,
        otherAuthority,
        getMovie(db),
        "movie-addition",
      ),
      false,
    );
    assert.equal(
      matchesNativeAdditionLedgerCredential(
        db,
        seriesAuthority,
        getMovie(db),
        "movie-addition",
      ),
      false,
    );
    assert.equal(
      matchesNativeAdditionLedgerCredential(
        db,
        digestA,
        getMovie(db),
        "movie-addition",
      ),
      false,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "DELETE FROM oauth_prod_native_addition_movie_intents WHERE intent_id=?",
          )
          .run(movieId),
      /IMMUTABLE/,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "UPDATE oauth_prod_native_addition_series_intents SET binding_revision=? WHERE intent_id=?",
          )
          .run("3".repeat(64), seriesId),
      /IMMUTABLE/,
    );
    db.exec("COMMIT");
  });
  f.sql((db) => {
    db.prepare(
      "DELETE FROM arr_movie_addition_grants WHERE user_id=? AND instance_id=?",
    ).run("owner", sourceB);
    db.prepare("INSERT INTO arr_movie_addition_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      movieActivation,
      nextEpoch,
      start,
    );
  });
  assert.equal(check(movieAuthority, exact(rows[1])), false);
  assert.equal(
    f.sql((db) =>
      matchesNativeAdditionLedgerCredential(
        db,
        movieAuthority,
        getMovie(db),
        "movie-addition",
      ),
    ),
    true,
  );

  assert.equal(check(seriesAuthority, exact(rows[0])), true);
  assert.equal(
    await activate("stale", movie, [sourceB], { [sourceB]: movieReview }),
    false,
  );
  const freshReview = await store.additionConsentRevision(
    "owner",
    sourceB,
    "movie-addition",
    digestA,
  );
  assert.notEqual(freshReview, movieReview);
  assert.equal(
    await activate("new", movie, [sourceB], { [sourceB]: freshReview }),
    true,
  );
  const fresh = mint(sourceB, "movie-addition", "new");
  assert.equal(
    check(fresh, { ...exact(rows[1]), writeEpoch: nextEpoch }),
    true,
  );
  assert.equal(await store.revokeGrant(chatgpt, "both", "owner"), true);
  assert.equal(check(seriesAuthority, exact(rows[0])), false);
  assert.equal(
    check(fresh, { ...exact(rows[1]), writeEpoch: nextEpoch }),
    true,
  );
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM arr_movie_addition_intents").get()
          .n,
    ),
    1,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM arr_series_addition_intents")
          .get().n,
    ),
    1,
  );
  disabled.close();
  store.close();
});

test("native command OAuth grants have independent scopes and immutable singleton ledger attribution", async (t) => {
  const f = await fixture(t);
  t.mock.method(Date, "now", () => start);
  const targetEpoch = "22222222-2222-4222-8222-222222222222",
    releaseEpoch = "33333333-3333-4333-8333-333333333333",
    activation = "11111111-1111-4111-8111-111111111112";
  f.sql((db) => {
    db.prepare(
      "UPDATE arr_instance_grants SET level='write' WHERE user_id='owner' AND instance_id=?",
    ).run(sourceB);
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      targetEpoch,
      start,
    );
    db.prepare("INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      releaseEpoch,
      start,
    );
  });
  const store = f.create({
    enableTargetedSearchWrite: true,
    enableReleaseGrabWrite: true,
  });
  const disabled = f.create();
  const targetReview = await store.commandConsentRevision(
    "owner",
    sourceB,
    "targeted-search",
    digestA,
  );
  const releaseReview = await store.commandConsentRevision(
    "owner",
    sourceB,
    "release-grab",
    digestA,
  );
  assert.match(targetReview, /^[0-9a-f]{64}$/);
  assert.match(releaseReview, /^[0-9a-f]{64}$/);
  assert.notEqual(targetReview, releaseReview);
  assert.equal(
    await disabled.commandConsentRevision(
      "owner",
      sourceB,
      "targeted-search",
      digestA,
    ),
    null,
  );
  assert.equal(
    await store.commandConsentRevision(
      "owner",
      sourceA,
      "targeted-search",
      digestA,
    ),
    null,
  );
  const scope =
    "library:read quality:read downloads:read releases:search preferences:read downloads:write release:grab";
  const reviews = {
    [sourceB]: {
      "targeted-search": targetReview,
      "release-grab": releaseReview,
    },
  };
  const activate = (
    id,
    selected = reviews,
    sources = [sourceB],
    selectedScope = scope,
    who = store,
  ) =>
    f.activate(
      who,
      id,
      chatgpt,
      sources,
      digestA,
      "owner",
      selectedScope,
      undefined,
      undefined,
      selected,
    );
  assert.equal(
    await activate("disabled", reviews, [sourceB], scope, disabled),
    false,
  );
  assert.equal(
    await activate("missing", {
      [sourceB]: { "targeted-search": targetReview },
    }),
    false,
  );
  assert.equal(
    await activate("swapped", {
      [sourceB]: {
        "targeted-search": releaseReview,
        "release-grab": targetReview,
      },
    }),
    false,
  );
  assert.equal(await activate("both"), true);
  assert.equal(await activate("second"), true);
  assert.equal(
    await activate(
      "only-release",
      { [sourceB]: { "release-grab": releaseReview } },
      [sourceB],
      "library:read releases:search release:grab",
    ),
    true,
  );
  assert.equal(
    await activate(
      "wrong-source",
      { ...reviews, [sourceA]: reviews[sourceB] },
      [sourceA, sourceB],
    ),
    false,
  );

  const signal = new globalThis.AbortController();
  const mint = (id, op) =>
    store.nativeCommandAuthority(
      chatgpt,
      id,
      "owner",
      sourceB,
      op,
      Math.floor(start / 1000) + 60,
      signal.signal,
    );
  const targeted = mint("both", "targeted-search"),
    release = mint("both", "release-grab"),
    another = mint("second", "targeted-search");
  assert.equal(isProductionNativeCommandAuthority(targeted), true);
  assert.equal(isProductionNativeAdditionAuthority(targeted), false);
  assert.equal(
    productionNativeCommandBinding(targeted).writeEpoch,
    targetEpoch,
  );
  assert.equal(
    productionNativeCommandBinding(release).writeEpoch,
    releaseEpoch,
  );
  const { parseCommandLedgerRequest, runCommandLedgerUnderLease } =
    await import("../src/arr-command-ledger.mjs");
  const operationId = "44444444-4444-4444-8444-444444444444";
  const reserved = {
    sourceId: sourceB,
    operationId,
    operation: "targeted-search",
    channel: "mcp",
    target: { kind: "film", movieId: 1, tmdbId: 2 },
  };
  const run = (action, value, authority) =>
    runCommandLedgerUnderLease(
      f.file,
      parseCommandLedgerRequest(action, "owner", value),
      undefined,
      authority,
    );
  assert.equal(run("reserve", reserved, release).state, "not-visible");
  assert.equal(
    run("reserve", { ...reserved, channel: "web" }, targeted).state,
    "not-visible",
  );
  assert.equal(run("reserve", reserved, targeted).state, "recorded");
  assert.equal(run("reserve", reserved, another).state, "not-visible");
  const id = { sourceId: sourceB, operationId };
  assert.equal(run("claim", id).state, "not-visible");
  assert.equal(run("claim", id, another).state, "not-visible");
  assert.equal(run("cancel", id, release).state, "not-visible");
  assert.equal(run("read", id, another).state, "not-visible");
  assert.equal(run("read", id).state, "visible");
  const claim = run("claim", id, targeted);
  assert.equal(claim.state, "claimed");
  assert.equal(
    run("admit-dispatch", { ...id, claimId: claim.claimId }, targeted).state,
    "admitted",
  );
  await store.revokeGrant(chatgpt, "both", "owner");
  assert.equal(
    run(
      "settle",
      {
        ...id,
        claimId: claim.claimId,
        outcome: "accepted",
        nativeCommandId: 1,
      },
      another,
    ).state,
    "not-visible",
  );
  assert.equal(
    run(
      "settle",
      {
        ...id,
        claimId: claim.claimId,
        outcome: "accepted",
        nativeCommandId: 1,
      },
      targeted,
    ).state,
    "not-visible",
  );
  assert.equal(run("read", id).receipt.state, "outcome-unknown");
  f.sql((db) =>
    db
      .prepare(
        "DELETE FROM arr_targeted_search_grants WHERE user_id=? AND instance_id=?",
      )
      .run("owner", sourceB),
  );
  assert.equal(mint("second", "targeted-search"), null);
  assert.ok(mint("second", "release-grab"));
  assert.equal(
    run(
      "reserve",
      {
        ...reserved,
        operationId: "77777777-7777-4777-8777-777777777777",
        target: { kind: "film", movieId: 5, tmdbId: 6 },
      },
      another,
    ).state,
    "not-visible",
  );

  const releaseOnly = mint("only-release", "release-grab");
  assert.equal(mint("only-release", "targeted-search"), null);
  const releaseId = "55555555-5555-4555-8555-555555555555";
  const grab = {
    ...reserved,
    operationId: releaseId,
    operation: "release-grab",
    target: { kind: "film", movieId: 3, tmdbId: 4 },
    releaseEvidence: {
      activationId: activation,
      fingerprint: {
        version: 1,
        generation: "1".repeat(64),
        scope: "2".repeat(64),
        reference: "3".repeat(64),
      },
    },
  };
  assert.equal(run("reserve", grab, releaseOnly).state, "recorded");
  assert.equal(
    run("cancel", { sourceId: sourceB, operationId: releaseId }, another).state,
    "not-visible",
  );
  assert.equal(
    run("cancel", { sourceId: sourceB, operationId: releaseId }, releaseOnly)
      .receipt.state,
    "cancelled-before-dispatch",
  );

  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "DELETE FROM oauth_prod_native_command_intents WHERE intent_id=?",
          )
          .run(operationId),
      ),
    /IMMUTABLE/,
  );
});

test("group qualifiers bind native authority to the exact grant, family, parent plan and one child without expanding singleton consent", async (t) => {
  const f = await fixture(t);
  const flags = { enableMonitoringWrite: true, enableAdditionWrite: true },
    store = f.create({
      ...flags,
      enableMonitoringBulk: true,
      enableAdditionBulk: true,
    }),
    disabled = f.create(flags),
    activation = "11111111-1111-4111-8111-111111111112",
    monitoringEpoch = "22222222-2222-4222-8222-222222222222",
    additionEpoch = "33333333-3333-4333-8333-333333333333",
    group = Object.freeze({
      batchRef: "44444444-4444-4444-8444-444444444444",
      planDigest: "a".repeat(64),
      childId: "55555555-5555-4555-8555-555555555555",
    }),
    otherChild = "66666666-6666-4666-8666-666666666666";
  f.sql((db) => {
    db.prepare("INSERT INTO arr_movie_monitoring_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      monitoringEpoch,
      start,
    );
    db.prepare("INSERT INTO arr_movie_addition_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      additionEpoch,
      start,
    );
  });
  const monitoringReview = await store.monitoringConsentRevision(
      "owner",
      sourceB,
      digestA,
    ),
    additionReview = await store.additionConsentRevision(
      "owner",
      sourceB,
      "movie-addition",
      digestA,
    );
  assert.match(monitoringReview, /^[0-9a-f]{64}$/);
  assert.match(additionReview, /^[0-9a-f]{64}$/);
  const singleton = "library:read media:search monitoring:write media:add";
  const activate = (id, scope, instance = store) =>
    f.activate(
      instance,
      id,
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      scope,
      { [sourceB]: monitoringReview },
      { [sourceB]: additionReview },
    );
  assert.equal(await activate("single", singleton), true);
  assert.equal(
    await activate(
      "disabled",
      singleton + " monitoring:bulk media:bulk",
      disabled,
    ),
    false,
  );
  assert.equal(
    await activate("group", singleton + " monitoring:bulk media:bulk"),
    true,
  );
  assert.equal(
    await activate("movie-only-bulk", singleton + " media:bulk"),
    true,
  );
  assert.deepEqual((await store.read(chatgpt, "group")).additionalScopes, [
    "media:search",
    "monitoring:write",
    "media:add",
    "monitoring:bulk",
    "media:bulk",
  ]);
  const expiry = Math.floor(start / 1000) + 60,
    signal = new globalThis.AbortController();
  const monitoring = (id, child, instance = store) =>
    instance.nativeMonitoringAuthority(
      chatgpt,
      id,
      "owner",
      sourceB,
      "movie-monitoring",
      expiry,
      signal.signal,
      child,
    );
  const addition = (id, child, instance = store) =>
    instance.nativeAdditionAuthority(
      chatgpt,
      id,
      "owner",
      sourceB,
      "movie-addition",
      expiry,
      signal.signal,
      child,
    );
  assert.equal(monitoring("single", group), null);
  assert.equal(addition("single", group), null);
  assert.equal(monitoring("group", group, disabled), null);
  assert.equal(addition("group", group, disabled), null);
  assert.equal(monitoring("movie-only-bulk", group), null);
  assert.ok(addition("movie-only-bulk", group));
  for (const invalid of [
    null,
    {},
    { ...group, extra: true },
    { ...group, batchRef: group.childId },
    { ...group, childId: "bad" },
    { ...group, planDigest: "bad" },
  ]) {
    assert.equal(monitoring("group", invalid), null);
    assert.equal(addition("group", invalid), null);
  }
  const m = monitoring("group", group),
    a = addition("group", group),
    mSingle = monitoring("group"),
    aSingle = addition("group");
  assert.ok(m && a && mSingle && aSingle);
  assert.equal(isProductionNativeMonitoringGroupAuthority(m), true);
  assert.equal(isProductionNativeAdditionGroupAuthority(a), true);
  assert.equal(isProductionNativeMonitoringGroupAuthority(mSingle), false);
  assert.equal(isProductionNativeAdditionGroupAuthority(aSingle), false);
  assert.deepEqual(productionNativeMonitoringGroupBinding(m), group);
  assert.deepEqual(productionNativeAdditionGroupBinding(a), group);
  assert.notEqual(
    productionNativeMonitoringStamp(m),
    productionNativeMonitoringStamp(mSingle),
  );
  assert.notEqual(
    productionNativeAdditionStamp(a),
    productionNativeAdditionStamp(aSingle),
  );
  assert.equal(
    productionNativeMonitoringStamp(m),
    productionNativeMonitoringStamp(monitoring("group", group)),
  );
  assert.equal(
    productionNativeAdditionStamp(a),
    productionNativeAdditionStamp(addition("group", group)),
  );
  assert.notEqual(
    productionNativeMonitoringStamp(m),
    productionNativeMonitoringStamp(
      monitoring("group", { ...group, planDigest: "b".repeat(64) }),
    ),
  );
  assert.notEqual(
    productionNativeAdditionStamp(a),
    productionNativeAdditionStamp(
      addition("group", {
        ...group,
        batchRef: "77777777-7777-4777-8777-777777777777",
      }),
    ),
  );
  const binding = (table, operation, epoch) =>
    f.sql((db) => {
      const row = db
        .prepare(
          "SELECT b.binding_revision FROM " +
            table +
            " b JOIN oauth_production_read_grants g ON g.grant_digest=b.grant_digest WHERE b.source_id=? ORDER BY g.grant_digest LIMIT 1",
        )
        .get(sourceB);
      return {
        actor: "owner",
        source: sourceB,
        operation,
        revision: row.binding_revision,
        activationId: activation,
        writeEpoch: epoch,
      };
    });
  const me = binding(
      "oauth_prod_native_monitoring_bindings",
      "movie-monitoring",
      monitoringEpoch,
    ),
    ae = binding(
      "oauth_prod_native_addition_bindings",
      "movie-addition",
      additionEpoch,
    );
  assert.equal(
    f.sql((db) => checkProductionNativeMonitoringAuthority(m, db, me, start)),
    true,
  );
  assert.equal(
    f.sql((db) => checkProductionNativeAdditionAuthority(a, db, ae, start)),
    true,
  );
  assert.ok(nativeMonitoringLedgerAttribution(m, me, group.childId));
  assert.ok(nativeAdditionLedgerAttribution(a, ae, group.childId));
  assert.equal(nativeMonitoringLedgerAttribution(m, me, otherChild), null);
  assert.equal(nativeAdditionLedgerAttribution(a, ae, otherChild), null);
  assert.ok(nativeMonitoringLedgerAttribution(mSingle, me, otherChild));
  assert.ok(nativeAdditionLedgerAttribution(aSingle, ae, otherChild));
  assert.equal(await store.revokeGrant(chatgpt, "group", "owner"), true);
  assert.equal(
    f.sql((db) => checkProductionNativeMonitoringAuthority(m, db, me, start)),
    false,
  );
  assert.equal(
    f.sql((db) => checkProductionNativeAdditionAuthority(a, db, ae, start)),
    false,
  );
  assert.ok(nativeMonitoringLedgerAttribution(m, me, group.childId));
  assert.ok(nativeAdditionLedgerAttribution(a, ae, group.childId));
  assert.equal(monitoring("group", group), null);
  assert.equal(addition("group", group), null);
  disabled.close();
  store.close();
});

test("production policy grants require exact independent native approvals, MFA, client and operation epochs", async (t) => {
  t.mock.method(Date, "now", () => start);
  const f = await fixture(t);
  const store = f.create({ enablePolicyWrite: true }),
    disabled = f.create();
  const activation = "55555555-5555-4555-8555-555555555555";
  const seriesEpoch = "66666666-6666-4666-8666-666666666666",
    seasonEpoch = "77777777-7777-4777-8777-777777777777";
  f.sql((db) => {
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      sourceA,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      sourceA,
      "https://synthetic.invalid/",
      "fixture-envelope",
      "192.168.244.1",
      "4.0.20.3014",
      start,
      activation,
    );
    db.prepare("INSERT INTO arr_series_policy_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceA,
      activation,
      seriesEpoch,
      start,
    );
    db.prepare("INSERT INTO arr_season_policy_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceA,
      activation,
      seasonEpoch,
      start,
    );
  });
  const series = await store.policyConsentRevision(
      "owner",
      sourceA,
      "series-policy",
      digestA,
    ),
    season = await store.policyConsentRevision(
      "owner",
      sourceA,
      "season-policy",
      digestA,
    );
  assert.match(series, /^[a-f0-9]{64}$/u);
  assert.match(season, /^[a-f0-9]{64}$/u);
  assert.notEqual(series, season);
  assert.equal(
    await store.policyConsentRevision(
      "owner",
      sourceB,
      "series-policy",
      digestA,
    ),
    null,
  );
  assert.equal(
    await store.policyConsentRevision(
      "other",
      sourceA,
      "series-policy",
      digestOther,
    ),
    null,
  );
  assert.equal(
    await disabled.policyConsentRevision(
      "owner",
      sourceA,
      "series-policy",
      digestA,
    ),
    null,
  );
  assert.equal(
    await store.policyConsentRevision(
      "owner",
      sourceA,
      "movie-monitoring",
      digestA,
    ),
    null,
  );
  const activate = (id, scope, revisions, client = chatgpt, instance = store) =>
    f.activate(
      instance,
      id,
      client,
      [sourceA],
      digestA,
      "owner",
      scope,
      undefined,
      undefined,
      undefined,
      revisions,
    );
  const seriesScope = "library:read series:policy",
    both = "library:read series:policy season:policy";
  const seriesRevisions = { [sourceA]: { "series-policy": series } },
    bothRevisions = {
      [sourceA]: { "series-policy": series, "season-policy": season },
    };
  assert.equal(await activate("missing", seriesScope, undefined), false);
  assert.equal(
    await activate("wrong", seriesScope, {
      [sourceA]: { "series-policy": season },
    }),
    false,
  );
  assert.equal(await activate("extra", seriesScope, bothRevisions), false);
  assert.equal(
    await activate("disabled", both, bothRevisions, chatgpt, disabled),
    false,
  );
  assert.equal(await activate("series", seriesScope, seriesRevisions), true);
  assert.equal(await activate("both", both, bothRevisions), true);
  assert.equal(
    await activate("foreign", both, bothRevisions, registered),
    true,
  );
  assert.equal(await activate("read", "library:read", undefined), true);
  assert.deepEqual((await store.read(chatgpt, "both")).additionalScopes, [
    "series:policy",
    "season:policy",
  ]);
  f.sql((db) => {
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM arr_episode_monitoring_grants")
        .get().n,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM oauth_prod_native_policy_bindings")
        .get().n,
      5,
    );
  });
  const signal = new globalThis.AbortController(),
    expiry = Math.floor(start / 1000) + 60;
  const authority = (grant, operation, client = chatgpt, source = sourceA) =>
    store.nativePolicyAuthority(
      client,
      grant,
      "owner",
      source,
      operation,
      expiry,
      signal.signal,
    );
  const a = authority("both", "series-policy"),
    b = authority("both", "season-policy"),
    foreign = authority("foreign", "series-policy", registered);
  assert.ok(
    isProductionNativePolicyAuthority(a) &&
      isProductionNativePolicyAuthority(b) &&
      isProductionNativePolicyAuthority(foreign),
  );
  assert.equal(isProductionNativeMonitoringAuthority(a), false);
  assert.equal(isProductionNativeCommandAuthority(a), false);
  assert.equal(authority("series", "season-policy"), null);
  assert.equal(authority("read", "series-policy"), null);
  assert.equal(authority("both", "series-policy", registered), null);
  assert.equal(authority("both", "series-policy", chatgpt, sourceB), null);
  assert.notEqual(
    productionNativePolicyStamp(a),
    productionNativePolicyStamp(b),
  );
  assert.notEqual(
    productionNativePolicyStamp(a),
    productionNativePolicyStamp(foreign),
  );
  const exact = f.sql((db) => {
    const row = db
      .prepare(
        "SELECT binding_revision AS revision FROM oauth_prod_native_policy_bindings WHERE source_id=? AND operation=? LIMIT 1",
      )
      .get(sourceA, "series-policy");
    return {
      actor: "owner",
      source: sourceA,
      operation: "series-policy",
      revision: row.revision,
      activationId: activation,
      writeEpoch: seriesEpoch,
    };
  });
  const intent = "88888888-8888-4888-8888-888888888888";
  const original = nativePolicyLedgerAttribution(a, exact, intent);
  assert.ok(original);
  assert.equal(nativePolicyLedgerAttribution(b, exact, intent), null);
  assert.notDeepEqual(
    nativePolicyLedgerAttribution(foreign, exact, intent),
    original,
  );
  f.sql((db) => {
    assert.equal(
      checkProductionNativePolicyAuthority(a, db, exact, start),
      true,
    );
    assert.equal(
      checkProductionNativePolicyAuthority(b, db, exact, start),
      false,
    );
    assert.equal(
      checkProductionNativePolicyAuthority(
        a,
        db,
        { ...exact, source: sourceB },
        start,
      ),
      false,
    );
  });

  f.sql((db) =>
    db
      .prepare("DELETE FROM arr_series_policy_grants WHERE instance_id=?")
      .run(sourceA),
  );
  assert.equal(authority("both", "series-policy"), null);
  f.sql((db) =>
    assert.equal(
      checkProductionNativePolicyAuthority(a, db, exact, start),
      false,
    ),
  );
  assert.deepEqual(
    nativePolicyLedgerAttribution(a, exact, intent),
    original,
    "original attribution remains only for conservative settlement",
  );
  assert.ok(authority("both", "season-policy"));
  assert.equal(await store.revokeGrant(chatgpt, "both", "owner"), true);
  assert.equal(authority("both", "season-policy"), null);
  signal.abort();
  assert.equal(authority("foreign", "series-policy", registered), null);
  store.close();
  disabled.close();
});

test("mode authority is a separate grant, exact source and deterministic plan/child context", async (t) => {
  const f = await fixture(t);
  const store = f.create({
    enableMonitoringWrite: true,
    enableModeWrite: true,
  });
  const disabled = f.create({ enableMonitoringWrite: true });
  const activation = "55555555-5555-4555-8555-555555555555",
    epoch = "66666666-6666-4666-8666-666666666666";
  f.sql((db) => {
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      sourceA,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      sourceA,
      "https://synthetic.invalid/",
      "fixture-envelope",
      "192.168.244.1",
      "4.0.20.3014",
      start,
      activation,
    );
    db.prepare(
      "INSERT INTO arr_episode_monitoring_grants VALUES(?,?,?,?,?)",
    ).run("owner", sourceA, activation, epoch, start);
  });
  const revision = await store.monitoringConsentRevision(
    "owner",
    sourceA,
    digestA,
  );
  assert.match(revision, /^[0-9a-f]{64}$/u);
  const consent = { [sourceA]: revision };
  const full = "library:read monitoring:write monitoring:mode";
  const activate = (id, scope = full, client = chatgpt, instance = store) =>
    f.activate(
      instance,
      id,
      client,
      [sourceA],
      digestA,
      "owner",
      scope,
      consent,
    );
  assert.equal(await activate("disabled", full, chatgpt, disabled), false);
  assert.equal(await activate("mode"), true);
  assert.equal(await activate("foreign", full, registered), true);
  assert.equal(
    await activate("singleton", "library:read monitoring:write"),
    true,
  );
  const {
    isProductionNativeEpisodeModeAuthority,
    productionNativeEpisodeModeContext,
    productionNativeEpisodeModeStamp,
    checkProductionNativeEpisodeModeAuthority,
    nativeEpisodeModeLedgerAttribution,
  } = await import("../src/production-oauth-read-grant.mjs");
  const signal = new globalThis.AbortController(),
    expiry = Math.floor(start / 1000) + 60;
  const mint = (grant, context, client = chatgpt, source = sourceA) =>
    store.nativeEpisodeModeAuthority(
      client,
      grant,
      "owner",
      source,
      expiry,
      signal.signal,
      context,
    );
  const review = { stage: "review", seriesId: 7, tvdbId: 42000 };
  const principal = mint("mode", review);
  assert.ok(isProductionNativeEpisodeModeAuthority(principal));
  assert.equal(isProductionNativeMonitoringAuthority(principal), false);
  assert.equal(mint("singleton", review), null);
  assert.equal(mint("mode", { ...review, seriesId: 0 }), null);
  assert.equal(mint("mode", { ...review, unexpected: true }), null);
  assert.equal(mint("mode", review, registered), null);
  assert.equal(mint("mode", review, chatgpt, sourceB), null);
  const reviewId = "88888888-8888-4888-8888-888888888888",
    planDigest = "a".repeat(64),
    planHash = "b".repeat(64);
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-sonarr-mode-child-v1",
        reviewId,
        planDigest,
        0,
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.toString("hex"),
    childId =
      h.slice(0, 8) +
      "-" +
      h.slice(8, 12) +
      "-" +
      h.slice(12, 16) +
      "-" +
      h.slice(16, 20) +
      "-" +
      h.slice(20);
  const childContext = {
    stage: "child",
    seriesId: 7,
    tvdbId: 42000,
    reviewId,
    planDigest,
    step: 1,
    childId,
    planHash,
  };
  const receiptContext = { ...childContext, stage: "receipt" };
  delete receiptContext.planHash;
  const child = mint("mode", childContext),
    receipt = mint("mode", receiptContext),
    foreign = mint("foreign", receiptContext, registered);
  assert.ok(child && receipt && foreign);
  assert.deepEqual(productionNativeEpisodeModeContext(child), childContext);
  assert.equal(mint("mode", { ...childContext, childId: reviewId }), null);
  assert.equal(mint("mode", { ...childContext, step: 2 }), null);
  assert.equal(mint("mode", { ...receiptContext, planHash }), null);
  assert.equal(
    productionNativeEpisodeModeStamp(child),
    productionNativeEpisodeModeStamp(receipt),
  );
  assert.notEqual(
    productionNativeEpisodeModeStamp(child),
    productionNativeEpisodeModeStamp(foreign),
  );
  assert.notEqual(
    productionNativeEpisodeModeStamp(child),
    productionNativeEpisodeModeStamp(principal),
  );
  const exact = f.sql((db) => {
    const row = db
      .prepare(
        "SELECT binding_revision AS revision FROM oauth_prod_native_monitoring_bindings WHERE source_id=? LIMIT 1",
      )
      .get(sourceA);
    return {
      actor: "owner",
      source: sourceA,
      operation: "episode-monitoring",
      revision: row.revision,
      activationId: activation,
      writeEpoch: epoch,
    };
  });
  const entry = {
    seriesId: 7,
    tvdbId: 42000,
    intentId: childId,
    reviewId,
    planDigest,
    step: 1,
    planHash,
  };
  const attribution = nativeEpisodeModeLedgerAttribution(child, exact, entry);
  assert.ok(attribution);
  assert.deepEqual(
    nativeEpisodeModeLedgerAttribution(receipt, exact, entry),
    attribution,
  );
  assert.notDeepEqual(
    nativeEpisodeModeLedgerAttribution(foreign, exact, entry),
    attribution,
  );
  assert.equal(
    nativeEpisodeModeLedgerAttribution(principal, exact, entry),
    null,
  );
  assert.equal(
    nativeEpisodeModeLedgerAttribution(child, exact, {
      ...entry,
      planHash: "c".repeat(64),
    }),
    null,
  );
  assert.equal(
    nativeEpisodeModeLedgerAttribution(child, exact, { ...entry, seriesId: 8 }),
    null,
  );
  f.sql((db) => {
    assert.equal(
      checkProductionNativeEpisodeModeAuthority(child, db, exact, start),
      true,
    );
    assert.equal(
      checkProductionNativeEpisodeModeAuthority(
        child,
        db,
        { ...exact, operation: "movie-monitoring" },
        start,
      ),
      false,
    );
  });
  assert.equal(await store.revokeGrant(chatgpt, "mode", "owner"), true);
  assert.equal(mint("mode", review), null);
  f.sql((db) =>
    assert.equal(
      checkProductionNativeEpisodeModeAuthority(child, db, exact, start),
      false,
    ),
  );
  assert.deepEqual(
    nativeEpisodeModeLedgerAttribution(child, exact, entry),
    attribution,
    "conservative settlement identity only after revocation",
  );
  signal.abort();
  assert.equal(mint("foreign", receiptContext, registered), null);
  store.close();
  disabled.close();
});

test("targeted batch credentials require independent consent and exact child order/target, not singleton authority", async (t) => {
  const f = await fixture(t);
  t.mock.method(Date, "now", () => start);
  const epoch = "22222222-2222-4222-8222-222222222222",
    activation = "11111111-1111-4111-8111-111111111112";
  f.sql((db) => {
    db.prepare(
      "UPDATE arr_instance_grants SET level='write' WHERE user_id='owner' AND instance_id=?",
    ).run(sourceB);
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      epoch,
      start,
    );
  });
  const store = f.create({
      enableTargetedSearchWrite: true,
      enableTargetedSearchBulk: true,
    }),
    disabled = f.create({ enableTargetedSearchWrite: true });
  const review = await store.commandConsentRevision(
    "owner",
    sourceB,
    "targeted-search",
    digestA,
  );
  assert.ok(review);
  const scope =
      "library:read quality:read downloads:read releases:search preferences:read downloads:write",
    bulk = scope + " downloads:bulk",
    revisions = { [sourceB]: { "targeted-search": review } };
  const activate = (who, id, sc) =>
    f.activate(
      who,
      id,
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      sc,
      undefined,
      undefined,
      revisions,
    );
  assert.equal(await activate(disabled, "disabled-bulk", bulk), false);
  assert.equal(await activate(store, "single", scope), true);
  assert.equal(await activate(store, "batch", bulk), true);
  assert.equal(await activate(store, "foreign-batch", bulk), true);
  const {
    isProductionNativeTargetedBatchAuthority,
    productionNativeTargetedBatchContext,
    productionNativeTargetedBatchBinding,
    productionNativeTargetedBatchStamp,
    checkProductionNativeTargetedBatchAuthority,
    nativeTargetedBatchLedgerAttribution,
  } = await import("../src/production-oauth-read-grant.mjs");
  const signal = new globalThis.AbortController().signal,
    expires = Math.floor(start / 1000) + 60;
  const mint = (id, context) =>
    store.nativeTargetedBatchAuthority(
      chatgpt,
      id,
      "owner",
      sourceB,
      expires,
      signal,
      context,
    );
  assert.equal(mint("single", { stage: "review" }), null);
  const reviewCredential = mint("batch", { stage: "review" });
  assert.ok(reviewCredential);
  assert.equal(
    isProductionNativeTargetedBatchAuthority(reviewCredential),
    true,
  );
  assert.equal(isProductionNativeCommandAuthority(reviewCredential), false);
  const group = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
    planDigest = "a".repeat(64),
    target = { kind: "film", movieId: 11, tmdbId: 123 },
    position = 1,
    size = 2;
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-targeted-search-batch-v1",
        group,
        sourceB,
        position - 1,
        JSON.stringify(["film", target.movieId, target.tmdbId]),
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.toString("hex"),
    childId = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  const context = {
      stage: "child",
      batchRef: group,
      planDigest,
      childId,
      position,
      size,
      target,
    },
    entry = {
      batchRef: group,
      planDigest,
      intentId: childId,
      position,
      size,
      target,
    };
  const child = mint("batch", context),
    receipt = mint("batch", { ...context, stage: "receipt" }),
    foreign = mint("foreign-batch", { ...context, stage: "receipt" });
  assert.ok(child && receipt && foreign);
  assert.equal(productionNativeTargetedBatchContext(child).position, 1);
  assert.equal(mint("batch", { ...context, childId: group }), null);
  assert.equal(mint("batch", { ...context, position: 2 }), null);
  assert.equal(
    mint("batch", { ...context, target: { ...target, tmdbId: 124 } }),
    null,
  );
  const binding = productionNativeTargetedBatchBinding(child);
  assert.equal(binding.writeEpoch, epoch);
  assert.equal(
    productionNativeTargetedBatchStamp(child),
    productionNativeTargetedBatchStamp(receipt),
  );
  assert.notEqual(
    productionNativeTargetedBatchStamp(child),
    productionNativeTargetedBatchStamp(foreign),
  );
  const attribution = nativeTargetedBatchLedgerAttribution(
    child,
    binding,
    entry,
  );
  assert.ok(attribution);
  assert.deepEqual(
    nativeTargetedBatchLedgerAttribution(receipt, binding, entry),
    attribution,
  );
  assert.equal(
    nativeTargetedBatchLedgerAttribution(reviewCredential, binding, entry),
    null,
  );
  for (const value of [
    { ...entry, size: 3 },
    { ...entry, target: { ...target, tmdbId: 999 } },
    { ...entry, position: 2 },
    { ...entry, planDigest: "b".repeat(64) },
  ])
    assert.equal(
      nativeTargetedBatchLedgerAttribution(child, binding, value),
      null,
    );
  f.sql((db) =>
    assert.equal(
      checkProductionNativeTargetedBatchAuthority(child, db, binding, start),
      true,
    ),
  );
  const { parseCommandLedgerRequest, runCommandLedgerUnderLease } =
    await import("../src/arr-command-ledger.mjs");
  const run = (action, value, authority) =>
    runCommandLedgerUnderLease(
      f.file,
      parseCommandLedgerRequest(action, "owner", value),
      undefined,
      authority,
    );
  const input = {
    sourceId: sourceB,
    operationId: childId,
    operation: "targeted-search",
    channel: "mcp",
    target,
    batch: { reference: group, position, size },
  };
  const id = { sourceId: sourceB, operationId: childId };
  const singleton = store.nativeCommandAuthority(
    chatgpt,
    "batch",
    "owner",
    sourceB,
    "targeted-search",
    expires,
    signal,
  );
  assert.ok(singleton);
  for (const wrong of [reviewCredential, receipt, foreign, singleton])
    assert.equal(run("reserve", input, wrong).state, "not-visible");
  assert.equal(
    run(
      "preflight",
      {
        sourceId: sourceB,
        targets: [target, { kind: "film", movieId: 12, tmdbId: 124 }],
      },
      reviewCredential,
    ).state,
    "preflight",
  );
  assert.equal(
    run(
      "preflight",
      { sourceId: sourceB, targets: [{ ...target, tmdbId: 999 }] },
      child,
    ).state,
    "not-visible",
  );
  assert.equal(
    run("reserve", { ...input, channel: "web" }, child).state,
    "not-visible",
  );
  assert.equal(
    run("reserve", { ...input, target: { ...target, tmdbId: 999 } }, child)
      .state,
    "not-visible",
  );
  assert.equal(run("reserve", input, child).state, "recorded");
  assert.equal(run("read", id, receipt).state, "visible");
  assert.equal(run("read", id).state, "visible");
  for (const wrong of [
    undefined,
    singleton,
    reviewCredential,
    receipt,
    foreign,
  ])
    assert.equal(run("claim", id, wrong).state, "not-visible");
  const secondTarget = { kind: "film", movieId: 12, tmdbId: 124 };
  const secondBytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-targeted-search-batch-v1",
        group,
        sourceB,
        1,
        JSON.stringify(["film", 12, 124]),
      ]),
    )
    .digest()
    .subarray(0, 16);
  secondBytes[6] = (secondBytes[6] & 15) | 64;
  secondBytes[8] = (secondBytes[8] & 63) | 128;
  const h2 = secondBytes.toString("hex"),
    secondId = `${h2.slice(0, 8)}-${h2.slice(8, 12)}-${h2.slice(12, 16)}-${h2.slice(16, 20)}-${h2.slice(20)}`;
  const secondContext = {
    ...context,
    position: 2,
    childId: secondId,
    target: secondTarget,
  };
  const second = {
    ...input,
    operationId: secondId,
    target: secondTarget,
    batch: { reference: group, position: 2, size },
  };
  assert.equal(
    run("reserve", { ...second, channel: "web" }).state,
    "not-visible",
  );
  assert.throws(
    () => run("reserve", second, mint("foreign-batch", secondContext)),
    /COMMAND_LEDGER_NATIVE_ATTRIBUTION/,
  );
  assert.throws(
    () =>
      run(
        "reserve",
        second,
        mint("batch", { ...secondContext, planDigest: "c".repeat(64) }),
      ),
    /COMMAND_LEDGER_NATIVE_ATTRIBUTION/,
  );
  assert.equal(
    run("reserve", second, mint("batch", secondContext)).state,
    "recorded",
  );
  const claim = run("claim", id, child);
  assert.equal(claim.state, "claimed");
  assert.equal(
    run("admit-dispatch", { ...id, claimId: claim.claimId }, child).state,
    "admitted",
  );
  assert.equal(await store.revokeGrant(chatgpt, "batch", "owner"), true);
  assert.equal(
    run(
      "settle",
      {
        ...id,
        claimId: claim.claimId,
        outcome: "accepted",
        nativeCommandId: 1,
      },
      receipt,
    ).state,
    "not-visible",
  );
  assert.equal(run("read", id).receipt.state, "dispatching");
  assert.equal(
    run(
      "settle",
      {
        ...id,
        claimId: claim.claimId,
        outcome: "accepted",
        nativeCommandId: 1,
      },
      child,
    ).state,
    "not-visible",
  );
  assert.equal(run("read", id).receipt.state, "outcome-unknown");
  f.sql((db) =>
    assert.equal(
      checkProductionNativeTargetedBatchAuthority(child, db, binding, start),
      false,
    ),
  );
  assert.deepEqual(
    nativeTargetedBatchLedgerAttribution(receipt, binding, entry),
    attribution,
  );
  assert.equal(mint("batch", context), null);
});

test("release group authority binds original grant, exact opaque selection and immutable release evidence", async (t) => {
  const f = await fixture(t);
  t.mock.method(Date, "now", () => start);
  const epoch = "33333333-3333-4333-8333-333333333333",
    activation = "11111111-1111-4111-8111-111111111112";
  f.sql((db) =>
    db
      .prepare("INSERT INTO arr_release_grab_grants VALUES(?,?,?,?,?)")
      .run("owner", sourceB, activation, epoch, start),
  );
  const store = f.create({
      enableReleaseGrabWrite: true,
      enableReleaseGrabBulk: true,
    }),
    disabled = f.create({ enableReleaseGrabWrite: true });
  const revision = await store.commandConsentRevision(
    "owner",
    sourceB,
    "release-grab",
    digestA,
  );
  assert.ok(revision);
  const base =
      "library:read quality:read downloads:read releases:search preferences:read release:grab",
    bulk = base + " release:bulk",
    revisions = { [sourceB]: { "release-grab": revision } };
  const activate = (who, id, scope) =>
    f.activate(
      who,
      id,
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      scope,
      undefined,
      undefined,
      revisions,
    );
  assert.equal(await activate(disabled, "disabled", bulk), false);
  assert.equal(await activate(store, "single", base), true);
  assert.equal(await activate(store, "group", bulk), true);
  assert.equal(await activate(store, "foreign", bulk), true);
  const {
    isProductionNativeReleaseGroupAuthority,
    productionNativeReleaseGroupContext,
    productionNativeReleaseGroupStamp,
    productionNativeReleaseGroupBinding,
    checkProductionNativeReleaseGroupAuthority,
    nativeReleaseGroupLedgerAttribution,
    isProductionNativeTargetedBatchAuthority,
  } = await import("../src/production-oauth-read-grant.mjs");
  const signal = new globalThis.AbortController().signal,
    expires = Math.floor(start / 1000) + 60;
  const mint = (id, context) =>
    store.nativeReleaseGroupAuthority(
      chatgpt,
      id,
      "owner",
      sourceB,
      expires,
      signal,
      context,
    );
  assert.equal(mint("single", { stage: "review" }), null);
  const review = mint("group", { stage: "review" });
  assert.ok(review);
  assert.equal(isProductionNativeReleaseGroupAuthority(review), true);
  assert.equal(isProductionNativeCommandAuthority(review), false);
  assert.equal(isProductionNativeTargetedBatchAuthority(review), false);
  const groupRef = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
    planDigest = "a".repeat(64),
    size = 2;
  const context = (position, movieId) => {
    const selection = {
      target: { kind: "film", movieId, tmdbId: movieId + 100 },
      sessionId: "bbbbbbbb-bbbb-4ccc-8ddd-00000000000" + position,
      preparationRef: "cccccccc-bbbb-4ccc-8ddd-00000000000" + position,
      rank: 1,
    };
    const bytes = createHash("sha256")
      .update(
        JSON.stringify([
          "arrpilot-native-release-group-child-v1",
          groupRef,
          sourceB,
          position,
          JSON.stringify([
            ["film", movieId, movieId + 100],
            selection.sessionId,
            selection.preparationRef,
            selection.rank,
          ]),
        ]),
      )
      .digest()
      .subarray(0, 16);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const h = bytes.toString("hex"),
      childId =
        h.slice(0, 8) +
        "-" +
        h.slice(8, 12) +
        "-" +
        h.slice(12, 16) +
        "-" +
        h.slice(16, 20) +
        "-" +
        h.slice(20);
    return {
      stage: "child",
      groupRef,
      planDigest,
      childId,
      position,
      size,
      selection,
    };
  };
  const first = context(1, 11),
    second = context(2, 12),
    child = mint("group", first),
    receipt = mint("group", { ...first, stage: "receipt" }),
    other = mint("foreign", { ...first, stage: "receipt" }),
    tail = mint("group", second);
  assert.ok(child && receipt && other && tail);
  assert.deepEqual(
    productionNativeReleaseGroupContext(child).selection,
    first.selection,
  );
  assert.equal(mint("group", { ...first, position: 2 }), null);
  assert.equal(
    mint("group", { ...first, selection: { ...first.selection, rank: 2 } }),
    null,
  );
  assert.equal(
    productionNativeReleaseGroupStamp(child),
    productionNativeReleaseGroupStamp(receipt),
  );
  assert.notEqual(
    productionNativeReleaseGroupStamp(child),
    productionNativeReleaseGroupStamp(other),
  );
  const binding = productionNativeReleaseGroupBinding(child);
  assert.equal(binding.writeEpoch, epoch);
  const fingerprint = {
    version: 1,
    generation: "1".repeat(64),
    scope: "2".repeat(64),
    reference: "3".repeat(64),
  };
  const entry = {
    intentId: first.childId,
    groupRef,
    planDigest,
    position: 1,
    size,
    target: first.selection.target,
    fingerprint,
  };
  const attribution = nativeReleaseGroupLedgerAttribution(
    child,
    binding,
    entry,
  );
  assert.ok(attribution);
  assert.deepEqual(
    nativeReleaseGroupLedgerAttribution(receipt, binding, entry),
    attribution,
  );
  assert.equal(
    nativeReleaseGroupLedgerAttribution(review, binding, entry),
    null,
  );
  assert.equal(
    nativeReleaseGroupLedgerAttribution(child, binding, {
      ...entry,
      position: 2,
    }),
    null,
  );
  assert.equal(
    nativeReleaseGroupLedgerAttribution(child, binding, {
      ...entry,
      fingerprint: null,
    }),
    null,
  );
  assert.notEqual(
    nativeReleaseGroupLedgerAttribution(child, binding, {
      ...entry,
      fingerprint: { ...fingerprint, reference: "4".repeat(64) },
    }).mac,
    attribution.mac,
  );
  f.sql((db) =>
    assert.equal(
      checkProductionNativeReleaseGroupAuthority(child, db, binding, start),
      true,
    ),
  );
  const { parseCommandLedgerRequest, runCommandLedgerUnderLease } =
    await import("../src/arr-command-ledger.mjs");
  const run = (action, value, authority) =>
    runCommandLedgerUnderLease(
      f.file,
      parseCommandLedgerRequest(action, "owner", value),
      undefined,
      authority,
    );
  const grab = (c) => ({
    sourceId: sourceB,
    operationId: c.childId,
    operation: "release-grab",
    channel: "mcp",
    target: c.selection.target,
    releaseEvidence: { activationId: activation, fingerprint },
  });
  const id = { sourceId: sourceB, operationId: first.childId };
  const singleton = store.nativeCommandAuthority(
    chatgpt,
    "group",
    "owner",
    sourceB,
    "release-grab",
    expires,
    signal,
  );
  assert.ok(singleton);
  for (const wrong of [review, receipt, other, tail])
    assert.equal(run("reserve", grab(first), wrong).state, "not-visible");
  assert.equal(run("reserve", grab(first), child).state, "recorded");
  assert.throws(
    () => run("reserve", grab(second), mint("foreign", second)),
    /COMMAND_LEDGER_NATIVE_ATTRIBUTION/,
  );
  assert.throws(
    () =>
      run(
        "reserve",
        grab(second),
        mint("group", { ...second, planDigest: "b".repeat(64) }),
      ),
    /COMMAND_LEDGER_NATIVE_ATTRIBUTION/,
  );
  assert.equal(run("reserve", grab(second), tail).state, "recorded");
  assert.equal(run("reserve", grab(first), child).state, "replayed");
  for (const wrong of [undefined, singleton, other, tail, review]) {
    assert.equal(run("claim", id, wrong).state, "not-visible");
    assert.equal(run("read-release-evidence", id, wrong).state, "not-visible");
  }
  assert.equal(run("claim", id, receipt).state, "not-visible");
  assert.equal(run("read", id, receipt).receipt.state, "reserved");
  const claim = run("claim", id, child);
  assert.equal(claim.state, "claimed");
  assert.equal(
    run("admit-dispatch", { ...id, claimId: claim.claimId }, child).state,
    "admitted",
  );
  const result = run(
    "settle",
    {
      ...id,
      claimId: claim.claimId,
      outcome: "accepted",
    },
    child,
  );
  assert.equal(result.receipt.state, "accepted");
  assert.deepEqual(
    run("read-release-evidence", id, receipt).fingerprint,
    fingerprint,
  );
  assert.equal(
    run("read-release-evidence", id, singleton).state,
    "not-visible",
  );
  f.sql((db) => {
    const persisted = db
      .prepare(
        "SELECT grant_stamp,group_stamp,intent_mac FROM oauth_prod_native_release_group_intents ORDER BY group_position",
      )
      .all();
    assert.equal(persisted.length, 2);
    assert.equal(persisted[0].grant_stamp, persisted[1].grant_stamp);
    assert.equal(persisted[0].group_stamp, persisted[1].group_stamp);
    assert.notEqual(persisted[0].intent_mac, persisted[1].intent_mac);
    assert.equal(
      db
        .prepare("SELECT count(*) AS n FROM oauth_prod_native_command_intents")
        .get().n,
      0,
    );
  });
  const tailId = { sourceId: sourceB, operationId: second.childId };
  const tailClaim = run("claim", tailId, tail);
  assert.equal(tailClaim.state, "claimed");
  assert.equal(
    run("admit-dispatch", { ...tailId, claimId: tailClaim.claimId }, tail)
      .state,
    "admitted",
  );
  assert.equal(await store.revokeGrant(chatgpt, "group", "owner"), true);
  assert.equal(run("read", id, receipt).state, "not-visible");
  assert.equal(
    run(
      "settle",
      { ...tailId, claimId: tailClaim.claimId, outcome: "accepted" },
      tail,
    ).state,
    "not-visible",
  );
  assert.equal(run("read", tailId).receipt.state, "outcome-unknown");
  assert.equal(run("read", id).receipt.state, "accepted");
  f.sql((db) =>
    assert.equal(
      checkProductionNativeReleaseGroupAuthority(child, db, binding, start),
      false,
    ),
  );
  assert.equal(mint("group", first), null);
});

test("global production supervision grants require the exact separately approved administrator MFA authority and live source", async (t) => {
  const f = await fixture(t);
  const scope = "library:read supervision:read supervision:global";
  const store = f.create({ enableGlobalSupervision: true });
  assert.equal(
    await f.activate(
      f.create(),
      "disabled",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope,
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "nonadmin",
      chatgpt,
      [sourceA],
      digestOther,
      "other",
      scope,
    ),
    false,
  );
  assert.equal(
    await f.activate(store, "no-anchor", chatgpt, [], digestA, "owner", scope),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "mixed",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope + " calendar:read",
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "ordinary",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      "library:read supervision:read",
    ),
    true,
  );
  assert.deepEqual((await store.read(chatgpt, "ordinary")).additionalScopes, [
    "supervision:read",
  ]);
  assert.equal(
    await f.activate(
      store,
      "global",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope,
    ),
    true,
  );
  const current = await store.read(chatgpt, "global");
  assert.deepEqual(current.additionalScopes, [
    "supervision:read",
    "supervision:global",
  ]);
  assert.deepEqual(current.sources, [sourceA]);
  assert.equal(await store.read(manual, "global"), null);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "global", "other"),
    false,
  );
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "global", "owner"),
    true,
  );
  // A changed pinned connection invalidates its selected-source row.
  f.sql((db) =>
    db
      .prepare(
        "UPDATE arr_instance_connections SET version=? WHERE instance_id=?",
      )
      .run("7.0.4.0", sourceA),
  );
  assert.equal(await store.read(chatgpt, "global"), null);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "global", "owner"),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "global-2",
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      scope,
    ),
    true,
  );
  f.sql((db) =>
    db
      .prepare("UPDATE user_accounts SET role_key='user' WHERE id='owner'")
      .run(),
  );
  assert.equal(await store.read(chatgpt, "global-2"), null);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "global-2", "owner"),
    false,
  );
});

test("production statistics grant is distinct from global supervision and requires built-in administrator MFA with a live source", async (t) => {
  const f = await fixture(t);
  const scope = "library:read supervision:read supervision:statistics";
  const global = "library:read supervision:read supervision:global";
  const store = f.create({
    enableGlobalSupervision: true,
    enableMcpStatistics: true,
  });
  assert.equal(
    await f.activate(
      f.create({ enableGlobalSupervision: true }),
      "off",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope,
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "nonadmin",
      chatgpt,
      [sourceA],
      digestOther,
      "other",
      scope,
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "mix",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope + " supervision:global",
    ),
    false,
  );
  assert.equal(
    await f.activate(
      store,
      "stats",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      scope,
    ),
    true,
  );
  assert.equal(
    await f.activate(
      store,
      "health",
      chatgpt,
      [sourceA],
      digestA,
      "owner",
      global,
    ),
    true,
  );
  assert.deepEqual((await store.read(chatgpt, "stats")).additionalScopes, [
    "supervision:read",
    "supervision:statistics",
  ]);
  assert.deepEqual((await store.read(chatgpt, "health")).additionalScopes, [
    "supervision:read",
    "supervision:global",
  ]);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "stats", "owner"),
    true,
  );
  assert.equal(await store.read(manual, "stats"), null);
  f.sql((db) =>
    db
      .prepare(
        "UPDATE arr_instance_connections SET version=? WHERE instance_id=?",
      )
      .run("7.0.4.0", sourceA),
  );
  assert.equal(await store.read(chatgpt, "stats"), null);
  assert.equal(
    await store.renewVerifiedRefresh(chatgpt, "stats", "owner"),
    false,
  );
});

test("dedicated goal writes bind an exact HTTPS Radarr source epoch, live MFA, client and bearer expiry", async (t) => {
  const f = await fixture(t);
  const closed = f.create();
  const store = f.create({ enableGoalWrite: true });
  const scope =
    "library:read preferences:read quality:read quality:goals:write";
  const activate = (s, id, stamp, source = sourceB, sessionDigest = digestA) =>
    s.activate({
      clientId: chatgpt,
      grantId: id,
      accountId: "owner",
      sessionDigest,
      sources: [source],
      revisions: { [source]: stamp },
      scope,
    });
  const stamp = await store.qualityGoalConsentRevision(
    "owner",
    sourceB,
    digestA,
  );
  assert.match(stamp, /^[0-9a-f]{64}$/u);
  assert.equal(
    await closed.qualityGoalConsentRevision("owner", sourceB, digestA),
    null,
  );
  assert.equal(
    await store.qualityGoalConsentRevision("owner", sourceA, digestA),
    null,
  );
  assert.equal(
    await store.qualityGoalConsentRevision("owner", sourceB, digestOther),
    null,
  );
  assert.equal(await activate(closed, "off", stamp), false);
  assert.equal(
    await activate(store, "wrong-session", stamp, sourceB, digestB),
    false,
  );
  assert.equal(await activate(store, "wrong-source", stamp, sourceA), false);
  assert.equal(
    await f.activate(
      store,
      "ordinary-read",
      chatgpt,
      [sourceB],
      digestA,
      "owner",
      "library:read preferences:read quality:read",
    ),
    true,
  );
  assert.equal(await activate(store, "goal-write", stamp), true);
  const saved = f.sql((db) =>
    db.prepare("SELECT * FROM oauth_prod_goal_write_bindings").get(),
  );
  assert.equal(saved.source_id, sourceB);
  assert.match(saved.source_grant_revision, /^[0-9a-f]{32}$/u);
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "UPDATE oauth_prod_goal_write_bindings SET binding_revision=?",
          )
          .run("a".repeat(64)),
      ),
    /OAUTH_GOAL_WRITE_BINDING_IMMUTABLE/,
  );
  const abort = new globalThis.AbortController();
  const expiry = Math.floor(start / 1000) + 60;
  const authority = (id = "goal-write", client = chatgpt) =>
    store.qualityGoalWriteAuthority(
      client,
      id,
      "owner",
      sourceB,
      expiry,
      abort.signal,
    );
  const check = (
    a = authority(),
    actor = "owner",
    source = sourceB,
    revision = saved.binding_revision,
    now = start,
  ) => f.sql((db) => a?.(db, actor, source, revision, now) ?? null);
  assert.equal(check()?.length, 32);
  assert.equal(check(authority("ordinary-read")), null);
  assert.equal(check(authority("goal-write", registered)), null);
  assert.equal(check(authority(), "other"), null);
  assert.equal(check(authority(), "owner", sourceA), null);
  assert.equal(check(authority(), "owner", sourceB, "0".repeat(64)), null);
  assert.equal(
    check(authority(), "owner", sourceB, saved.binding_revision, expiry * 1000),
    null,
  );
  assert.equal(
    (await store.read(chatgpt, "goal-write"))?.additionalScopes.includes(
      "quality:goals:write",
    ),
    true,
  );
  f.sql((db) => {
    db.prepare(
      "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
    ).run("owner", sourceB);
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
      "owner",
      sourceB,
      "read",
    );
  });
  assert.equal(check(), null);
  assert.equal(await store.read(chatgpt, "goal-write"), null);
  assert.equal(await activate(store, "stale-consent", stamp), false);
  const current = await store.qualityGoalConsentRevision(
    "owner",
    sourceB,
    digestA,
  );
  assert.notEqual(current, stamp);
  assert.equal(await activate(store, "new-consent", current), true);
  const live = authority("new-consent");
  assert.equal(check(live)?.length, 32);
  abort.abort();
  assert.equal(check(live), null);
  f.sql((db) => {
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      sourceB,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      sourceB,
      "http://synthetic.invalid/",
      "fixture-envelope",
      "192.168.244.1",
      "7.0.3.10918",
      start,
      "44444444-4444-4444-8444-444444444444",
    );
  });
  assert.equal(
    await store.qualityGoalConsentRevision("owner", sourceB, digestA),
    null,
  );
  assert.equal(await store.read(chatgpt, "new-consent"), null);
});

test("upgrade draft consent is separate from target-search execution and invalidates on grant epoch change", async (t) => {
  const f = await fixture(t);
  const scope =
    "library:read quality:read supervision:read quality:rules:write";
  const epoch = "22222222-2222-4222-8222-222222222222",
    activation = "11111111-1111-4111-8111-111111111112";
  const store = f.create({
    enableUpgradeDraft: true,
    enableTargetedSearchWrite: true,
  });
  const disabled = f.create({ enableTargetedSearchWrite: true });
  assert.equal(
    await store.qualityUpgradeDraftConsentRevision("owner", sourceB, digestA),
    null,
  );
  f.sql((db) => {
    db.prepare(
      "UPDATE arr_instance_grants SET level='write' WHERE user_id='owner' AND instance_id=?",
    ).run(sourceB);
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      epoch,
      start,
    );
  });
  const stamp = await store.qualityUpgradeDraftConsentRevision(
    "owner",
    sourceB,
    digestA,
  );
  assert.match(stamp, /^[0-9a-f]{64}$/u);
  const activate = (s, id, review, sessionDigest = digestA) =>
    s.activate({
      clientId: chatgpt,
      grantId: id,
      accountId: "owner",
      sessionDigest,
      sources: [sourceB],
      revisions: { [sourceB]: review },
      scope,
    });
  assert.equal(
    await disabled.qualityUpgradeDraftConsentRevision(
      "owner",
      sourceB,
      digestA,
    ),
    null,
  );
  assert.equal(await activate(disabled, "disabled", stamp), false);
  assert.equal(await activate(store, "wrong-session", stamp, digestB), false);
  assert.equal(await activate(store, "upgrade-draft", stamp), true);
  const abort = new globalThis.AbortController(),
    expiry = Math.floor(start / 1000) + 60;
  const proof = store.qualityUpgradeDraftAuthority(
    chatgpt,
    "upgrade-draft",
    "owner",
    sourceB,
    expiry,
    abort.signal,
  );
  assert.ok(proof);
  const check = (actor = "owner", source = sourceB, now = start) =>
    f.sql((db) => proof(db, actor, source, now));
  const live = check();
  assert.equal(live?.activationId, activation);
  assert.equal(live?.writeEpoch, epoch);
  assert.equal(check("other"), null);
  assert.equal(check("owner", sourceA), null);
  assert.equal(check("owner", sourceB, expiry * 1000), null);
  assert.equal(
    await store.nativeCommandAuthority(
      chatgpt,
      "upgrade-draft",
      "owner",
      sourceB,
      "targeted-search",
      expiry,
      abort.signal,
    ),
    null,
  );
  assert.equal(isProductionNativeCommandAuthority(proof), false);
  const count = f.sql(
    (db) =>
      db
        .prepare("SELECT count(*) AS n FROM oauth_prod_native_command_bindings")
        .get().n,
  );
  assert.equal(count, 0);
  f.sql((db) => {
    db.prepare(
      "DELETE FROM arr_targeted_search_grants WHERE user_id=? AND instance_id=?",
    ).run("owner", sourceB);
    db.prepare("INSERT INTO arr_targeted_search_grants VALUES(?,?,?,?,?)").run(
      "owner",
      sourceB,
      activation,
      "33333333-3333-4333-8333-333333333333",
      start,
    );
  });
  assert.equal(check(), null);
  assert.equal(await store.read(chatgpt, "upgrade-draft"), null);
  assert.equal(await activate(store, "stale", stamp), false);
});
