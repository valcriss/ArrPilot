import { recordFictionalMfaSession } from "./fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

test("creates disabled drafts under the verified lease without exposing API keys", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-instance-draft-"));
  const file = join(dir, "drafts.db");
  t.after(() => rm(dir, { recursive: true, force: true }));
  applyMigrations(file);
  await enableDatabaseWal(file);
  const db = new DatabaseSync(file);
  t.after(() => {
    if (db.isOpen) db.close();
  });
  const user = db.prepare(
    "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)",
  );
  for (const [id, active, role] of [
    ["admin", 1, "administrator"],
    ["observer", 1, "observer"],
    ["inactive", 0, "administrator"],
  ])
    user.run(id, id + "@example.invalid", active, role);
  const envelope = createSecretEnvelope(
    "test",
    new Map([["test", Buffer.alloc(32, 32)]]),
  );
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  t.after(() => lease.release());
  assert.deepEqual(await lease.listArrDrafts("admin"), {
    items: [],
    truncated: false,
  });
  assert.equal(await lease.listArrDrafts("observer"), null);
  const candidate = {
    kind: "sonarr",
    name: " Séries ",
    baseUrl: "https://sonarr.example.invalid/custom/subpath/",
    apiKey: "fixture-not-a-real-key",
    isEnabled: true,
  };
  for (const actor of ["observer", "inactive", "unknown", null])
    assert.equal(await lease.createArrDraft(actor, candidate, envelope), null);
  for (const baseUrl of [
    "not-a-url",
    "ftp://example.invalid",
    "https://example.invalid/?option=test",
  ])
    assert.equal(
      await lease.createArrDraft("admin", { ...candidate, baseUrl }, envelope),
      null,
    );
  assert.equal(
    await lease.createArrDraft("admin", candidate, { seal: () => null }),
    null,
  );
  const a = await lease.createArrDraft("admin", candidate, envelope);
  const b = await lease.createArrDraft(
    "admin",
    { kind: "radarr", name: "Films" },
    envelope,
  );
  assert.notEqual(a.id, b.id);
  assert.deepEqual(a, {
    id: a.id,
    kind: "sonarr",
    name: "Séries",
    state: "draft",
    hasApiKey: true,
  });
  assert.equal(b.hasApiKey, false);
  const read = db.prepare(
    "SELECT i.is_enabled AS enabled, d.base_url AS url, d.api_key_envelope AS key FROM arr_instances i JOIN arr_instance_drafts d ON i.id=d.instance_id WHERE i.id=?",
  );
  const row = read.get(a.id);
  assert.equal(row.enabled, 0);
  assert.equal(row.url, candidate.baseUrl);
  assert.notEqual(row.key, candidate.apiKey);
  const context = (id) => ({
    purpose: "arr-api-key",
    ownerId: "arrpilot-instance",
    recordId: id,
  });
  assert.equal(
    envelope.open(row.key, context(a.id)).toString(),
    candidate.apiKey,
  );
  assert.equal(envelope.open(row.key, context(b.id)), null);
  const digest = createHash("sha256").update(candidate.apiKey).digest();
  const receipt = await lease.readPrivateArrDraftBinding(
    "admin",
    a.id,
    candidate.baseUrl,
    digest,
    envelope.open,
  );
  assert.equal(receipt.id, a.id);
  assert.match(receipt.revision, /^[0-9a-f]{64}$/u);
  assert.deepEqual(Object.keys(receipt).sort(), [
    "baseUrl",
    "id",
    "kind",
    "revision",
  ]);
  const transportKey = (...args) => lease.readApprovedArrDraftKey(...args);
  const old = "ab".repeat(32);
  for (const [actor, url, sha, rev] of [
    ["observer", candidate.baseUrl, digest, receipt.revision],
    ["admin", "https://wrong.fixture.invalid/", digest, receipt.revision],
    ["admin", candidate.baseUrl, Buffer.alloc(32), receipt.revision],
    ["admin", candidate.baseUrl, digest, old],
    ["admin", candidate.baseUrl, digest, "invalid"],
  ])
    assert.equal(
      await transportKey(actor, a.id, url, sha, envelope.open, rev),
      null,
    );
  const keyForRead = await transportKey(
    "admin",
    a.id,
    candidate.baseUrl,
    digest,
    envelope.open,
    receipt.revision,
  );
  try {
    assert.equal(keyForRead?.toString("ascii"), candidate.apiKey);
  } finally {
    keyForRead?.fill(0);
  }
  digest.fill(0);

  assert.equal(read.get(b.id).key, null);
  assert.equal(read.get(b.id).url, null);
  const draftList = await lease.listArrDrafts("admin");
  assert.deepEqual(draftList, {
    items: [
      { ...b, baseUrl: null },
      { ...a, baseUrl: candidate.baseUrl },
    ],
    truncated: false,
  });
  assert.equal(await lease.listArrDrafts("inactive"), null);
  assert.equal(await lease.listArrDrafts("observer"), null);
  const selection = {
    draftId: b.id,
    kind: "radarr",
    profileId: 21,
    profileName: "Films HD",
    folderId: 41,
    folderPath: "/demo/films",
  };
  const expectedDefaults = {
    provenance: "local-fixture",
    profile: { id: 21, name: "Films HD" },
    folder: { id: 41, path: "/demo/films" },
  };
  for (const actor of ["observer", "inactive", null])
    assert.equal(await lease.saveArrDemoDefaults(actor, selection), null);
  assert.equal(
    await lease.saveArrDemoDefaults("admin", { ...selection, draftId: a.id }),
    null,
  );
  assert.equal(
    await lease.saveArrDemoDefaults("admin", { ...selection, profileId: 0 }),
    null,
  );
  assert.deepEqual(
    await lease.saveArrDemoDefaults("admin", selection),
    expectedDefaults,
  );
  assert.deepEqual(
    (await lease.listArrDrafts("admin")).items.find(({ id }) => id === b.id)
      .demoDefaults,
    expectedDefaults,
  );
  assert.equal(
    db.prepare("SELECT is_enabled FROM arr_instances WHERE id=?").get(b.id)
      .is_enabled,
    0,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "UPDATE arr_demo_draft_defaults SET provenance='production' WHERE instance_id=?",
        )
        .run(b.id),
    /CHECK/,
  );
  const rename = {
    draftId: a.id,
    expectedName: "Séries",
    name: " Séries famille ",
  };
  for (const actor of ["observer", "inactive", "unknown"])
    assert.equal(await lease.renameArrDraft(actor, rename), "forbidden");
  assert.equal(
    await lease.renameArrDraft("admin", { ...rename, name: " " }),
    "invalid",
  );
  assert.equal(await lease.renameArrDraft("admin", rename), "changed");
  assert.equal(
    await lease.renameArrDraft("admin", { ...rename, name: "Écrasement" }),
    "stale",
  );
  assert.deepEqual(read.get(a.id), row);
  assert.equal(
    (await lease.listArrDrafts("admin")).items.find(({ id }) => id === a.id)
      .name,
    "Séries famille",
  );
  const readFreshAddress = () => {
    const current = new DatabaseSync(file, { readOnly: true });
    try {
      return current
        .prepare(
          "SELECT i.is_enabled AS enabled, d.base_url AS url, d.api_key_envelope AS key FROM arr_instances i JOIN arr_instance_drafts d ON i.id=d.instance_id WHERE i.id=?",
        )
        .get(a.id);
    } finally {
      current.close();
    }
  };
  const address = {
    draftId: a.id,
    expectedBaseUrl: candidate.baseUrl,
    baseUrl: "https://sonarr-new.example.invalid/",
  };
  for (const actor of ["observer", "inactive", "unknown"])
    assert.equal(
      await lease.changeArrDraftAddress(actor, address),
      "forbidden",
    );
  for (const baseUrl of [
    "https://user:password@sonarr-new.example.invalid/",
    "https://sonarr-new.example.invalid/?query=yes",
    "file:///test",
  ])
    assert.equal(
      await lease.changeArrDraftAddress("admin", { ...address, baseUrl }),
      "invalid",
    );
  assert.equal(
    await lease.changeArrDraftAddress("admin", {
      ...address,
      baseUrl: " HTTPS://SONARR.EXAMPLE.INVALID:443/custom/subpath/ ",
    }),
    "changed",
  );
  assert.deepEqual(readFreshAddress(), row);
  assert.equal(await lease.changeArrDraftAddress("admin", address), "changed");
  assert.equal(
    await lease.changeArrDraftAddress("admin", {
      ...address,
      baseUrl: "https://stale.example.invalid/",
    }),
    "stale",
  );
  assert.deepEqual(
    { ...readFreshAddress() },
    { enabled: 0, url: address.baseUrl, key: null },
  );
  assert.equal(
    await lease.changeArrDraftAddress("admin", {
      draftId: b.id,
      expectedBaseUrl: null,
      baseUrl: "https://radarr.example.invalid",
    }),
    "changed",
  );
  const addKey = {
    draftId: b.id,
    expectedBaseUrl: "https://radarr.example.invalid/",
    apiKey: "new-fixture-key",
  };
  for (const actor of ["observer", "inactive", "unknown"])
    assert.equal(
      await lease.addArrDraftKey(actor, addKey, envelope),
      "forbidden",
    );
  assert.equal(
    await lease.addArrDraftKey("admin", { ...addKey, apiKey: " " }, envelope),
    "invalid",
  );
  assert.equal(
    await lease.addArrDraftKey(
      "admin",
      { ...addKey, expectedBaseUrl: "" },
      envelope,
    ),
    "invalid",
  );
  assert.equal(
    await lease.addArrDraftKey(
      "admin",
      {
        ...addKey,
        expectedBaseUrl: "https://old.example.invalid/",
      },
      envelope,
    ),
    "stale",
  );
  assert.equal(
    await lease.addArrDraftKey("admin", addKey, { seal: () => null }),
    null,
  );
  assert.equal(
    await lease.addArrDraftKey("admin", addKey, envelope),
    "changed",
  );
  assert.equal(
    await lease.addArrDraftKey(
      "admin",
      {
        ...addKey,
        apiKey: "stale-tab-must-not-overwrite",
      },
      envelope,
    ),
    "stale",
  );
  const keyedDraft = (await lease.listArrDrafts("admin")).items.find(
    ({ id }) => id === b.id,
  );
  assert.deepEqual(keyedDraft, {
    ...b,
    baseUrl: addKey.expectedBaseUrl,
    hasApiKey: true,
    demoDefaults: expectedDefaults,
  });
  db.prepare("UPDATE arr_instances SET is_enabled=1 WHERE id=?").run(a.id);
  db.prepare(
    "INSERT INTO arr_instance_grants (user_id,instance_id,level) VALUES ('admin',?,'read')",
  ).run(a.id);
  // Close the fixture writer before handing its committed WAL changes to Prisma.
  db.close();
  assert.deepEqual(await lease.readArrReadScope("admin"), []);
  assert.equal(
    await lease.renameArrDraft("admin", {
      ...rename,
      expectedName: "Séries famille",
    }),
    "stale",
  );
  assert.equal(
    await lease.changeArrDraftAddress("admin", {
      ...address,
      expectedBaseUrl: address.baseUrl,
      baseUrl: "",
    }),
    "stale",
  );
  assert.equal(
    await lease.changeArrDraftAddress("admin", {
      ...address,
      draftId: "arr-00000000-0000-0000-0000-000000000000",
    }),
    "stale",
  );
  assert.equal(
    await lease.saveArrDemoDefaults("admin", {
      ...selection,
      draftId: a.id,
      kind: "sonarr",
    }),
    null,
  );
  assert.equal(
    await lease.addArrDraftKey(
      "admin",
      {
        draftId: a.id,
        expectedBaseUrl: address.baseUrl,
        apiKey: addKey.apiKey,
      },
      envelope,
    ),
    "stale",
  );
  await lease.release();
  assert.equal(await lease.saveArrDemoDefaults("admin", selection), null);
  assert.equal(await lease.createArrDraft("admin", candidate, envelope), null);
  assert.equal(await lease.listArrDrafts("admin"), null);
  const reopened = await acquireStartupDatabase(file);
  assert.equal(reopened.status, "verified", JSON.stringify(reopened));
  const reopenedDb = new DatabaseSync(file, { readOnly: true });
  try {
    const stored = reopenedDb.prepare(
      "SELECT api_key_envelope AS key, base_url AS url FROM arr_instance_drafts WHERE instance_id=?",
    );
    assert.equal(stored.get(a.id).key, null);
    assert.equal(stored.get(a.id).url, address.baseUrl);
    const keyed = stored.get(b.id);
    assert.equal(keyed.url, addKey.expectedBaseUrl);
    assert.notEqual(keyed.key, addKey.apiKey);
    assert.equal(
      envelope.open(keyed.key, context(b.id)).toString(),
      addKey.apiKey,
    );
    assert.equal(envelope.open(keyed.key, context(a.id)), null);
    assert.deepEqual(await reopened.readArrReadScope("admin"), []);
    assert.deepEqual(
      (await reopened.listArrDrafts("admin")).items.find(
        ({ id }) => id === b.id,
      ).demoDefaults,
      expectedDefaults,
    );
    assert.equal(
      reopenedDb.prepare("SELECT count(*) AS n FROM arr_instances").get().n,
      2,
    );
  } finally {
    reopenedDb.close();
    await reopened.release();
  }
});

test("production draft creation revalidates exact live administrator MFA session in its write transaction", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-bound-draft-"));
  const file = join(dir, "drafts.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const db = new DatabaseSync(file);
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  t.after(async () => {
    db.close();
    try {
      await lease.release();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  const now = Date.now();
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 15)]]),
  );
  const addUser = db.prepare(
    "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
  );
  addUser.run("admin", "admin@fixture.invalid", "administrator");
  addUser.run("other", "other@fixture.invalid", "administrator");
  const addPassword = db.prepare(
    "INSERT INTO account_password_credentials VALUES (?,?,?)",
  );
  const addFactor = db.prepare("INSERT INTO totp_factors VALUES (?,?,?,?,?,0)");
  for (const actor of ["admin", "other"]) {
    addPassword.run(
      actor,
      "$argon2id$v=19$m=65536,t=3,p=1$" + "a".repeat(22) + "$" + "b".repeat(43),
      now - 6000,
    );
    const id = "factor-" + actor;
    addFactor.run(
      id,
      actor,
      envelope.seal(Buffer.alloc(20, 42), {
        purpose: "totp",
        recordId: id,
        ownerId: actor,
      }),
      now - 7000,
      now - 6000,
    );
  }
  const addSession = db.prepare(
    "INSERT INTO web_sessions VALUES (?,?,?,?,?,?,?)",
  );
  const good = Buffer.alloc(32, 1),
    foreign = Buffer.alloc(32, 2),
    revoked = Buffer.alloc(32, 3),
    expired = Buffer.alloc(32, 4),
    idle = Buffer.alloc(32, 5);
  const day = 86_400_000;
  addSession.run(
    "good",
    "admin",
    good,
    now - 5000,
    now - 1000,
    now + 60_000,
    null,
  );
  addSession.run(
    "foreign",
    "other",
    foreign,
    now - 5000,
    now - 1000,
    now + 60_000,
    null,
  );
  recordFictionalMfaSession(db, "admin", "good");
  recordFictionalMfaSession(db, "other", "foreign");
  addSession.run(
    "revoked",
    "admin",
    revoked,
    now - 5000,
    now - 1000,
    now + 60_000,
    now - 500,
  );
  addSession.run(
    "expired",
    "admin",
    expired,
    now - 5000,
    now - 3000,
    now - 1000,
    null,
  );
  addSession.run(
    "idle",
    "admin",
    idle,
    now - day - 5000,
    now - day - 1000,
    now + 60_000,
    null,
  );
  const candidate = {
    kind: "radarr",
    name: "Bound fixture",
    apiKey: "fixture-only",
  };
  for (const digest of [
    undefined,
    Buffer.alloc(31),
    Buffer.alloc(32),
    foreign,
    revoked,
    expired,
    idle,
  ])
    assert.equal(
      await lease.createAuthenticatedArrDraft(
        "admin",
        candidate,
        envelope,
        digest,
      ),
      null,
    );
  assert.equal(
    await lease.createAuthenticatedArrDraft("other", candidate, envelope, good),
    null,
  );
  db.prepare(
    "UPDATE user_accounts SET role_key='observer' WHERE id='admin'",
  ).run();
  assert.equal(
    await lease.createAuthenticatedArrDraft("admin", candidate, envelope, good),
    null,
  );
  db.prepare(
    "UPDATE user_accounts SET role_key='administrator' WHERE id='admin'",
  ).run();
  db.prepare(
    "UPDATE totp_factors SET confirmed_at_ms=NULL,last_accepted_step=NULL WHERE user_id='admin'",
  ).run();
  assert.equal(
    await lease.createAuthenticatedArrDraft("admin", candidate, envelope, good),
    null,
  );
  db.prepare(
    "UPDATE totp_factors SET confirmed_at_ms=?,last_accepted_step=0 WHERE user_id='admin'",
  ).run(now);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM arr_instances").get().n,
    0,
  );
  // A new factor confirmation does not resurrect older session evidence.
  assert.equal(
    await lease.createAuthenticatedArrDraft("admin", candidate, envelope, good),
    null,
  );
  const renewed = Buffer.alloc(32, 6),
    renewedAt = Date.now();
  addSession.run(
    "renewed",
    "admin",
    renewed,
    renewedAt,
    renewedAt,
    renewedAt + 60000,
    null,
  );
  recordFictionalMfaSession(db, "admin", "renewed");
  const created = await lease.createAuthenticatedArrDraft(
    "admin",
    candidate,
    envelope,
    renewed,
  );
  assert.equal(created?.state, "draft");
  assert.equal(
    db
      .prepare("SELECT is_enabled AS active FROM arr_instances WHERE id=?")
      .get(created.id).active,
    0,
  );
  db.prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE id='renewed'").run(
    Date.now(),
  );
  assert.equal(
    await lease.createAuthenticatedArrDraft(
      "admin",
      candidate,
      envelope,
      renewed,
    ),
    null,
  );
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM arr_instances").get().n,
    1,
  );
});
