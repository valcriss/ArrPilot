import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "./fictional-mfa-session.mjs";
import { Buffer } from "node:buffer";
import { setTimeout } from "node:timers";
import { URL } from "node:url";
import assert from "node:assert/strict";
import {
  createHash,
  createSecretKey,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtemp, rm, cp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";
import { assertDatabaseSchema } from "../src/schema-check.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";

const source = "arr-00000000-0000-0000-0000-000000000001";
const other = "arr-00000000-0000-0000-0000-000000000002";
const target = { kind: "film", movieId: 8, tmdbId: 401 };
const settings = {
  priority: "high",
  exclusion: "ignored",
  untilMs: null,
  reason: "Personal test",
};
const scope = (id, activation, at) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        id,
        "radarr",
        "https://fixture.invalid/",
        "fixture-envelope",
        "192.168.10.2",
        String(at),
        "7.0.3.10918",
        activation,
      ]),
    )
    .digest("hex");
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-personal-media-"));
  const file = join(dir, "test.db");
  applyMigrations(file);
  await enableDatabaseWal(file);
  const db = new DatabaseSync(file, { allowExtension: false });
  const digests = new Map();
  const now = Date.now();
  for (const [actor, role] of [
    ["admin", "administrator"],
    ["member", "user"],
    ["observer", "observer"],
    ["other", "user"],
  ]) {
    db.prepare(
      "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
    ).run(actor, actor + "@example.invalid", role);
    const digest = randomBytes(32);
    digests.set(actor, digest);
    seedFictionalConfirmedMfa(db, actor, now - 2000);
    const fixtureSessionId = randomUUID();
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      fixtureSessionId,
      actor,
      digest,
      now - 1000,
      now - 500,
      now + 3600000,
    );
    recordFictionalMfaSession(db, actor, fixtureSessionId);
  }
  const activation = randomUUID(),
    otherActivation = randomUUID();
  for (const [id, a] of [
    [source, activation],
    [other, otherActivation],
  ]) {
    db.prepare("INSERT INTO arr_instances VALUES (?,'radarr','Fixture',1)").run(
      id,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections (instance_id,base_url,api_key_envelope,address,version,activated_at_ms,activation_id) VALUES (?,'https://fixture.invalid/','fixture-envelope','192.168.10.2','7.0.3.10918',?,?)",
    ).run(id, now, a);
    for (const actor of ["admin", "member", "observer"])
      db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
        actor,
        id,
      );
  }
  let lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  t.after(async () => {
    await lease.release();
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  return {
    db,
    file,
    now,
    openProductionGrants: () =>
      lease.openProductionOAuthReadGrants({
        issuer: "https://arrpilot.example.com",
        grantKey: createSecretKey(Buffer.alloc(32, 54)),
        enablePreferenceWrite: true,
      }),
    runProductionOAuth: (actor, q, authority) =>
      lease.runPersonalMediaPreference(
        actor,
        "save",
        q,
        undefined,
        undefined,
        undefined,
        authority,
      ),
    activation,
    otherActivation,
    digests,
    scope: scope(source, activation, now),
    otherScope: scope(other, otherActivation, now),
    run: (actor, action, q, digest = digests.get(actor)) =>
      lease.runPersonalMediaPreference(actor, action, q, digest),
    runOAuth: (actor, q, guard) =>
      lease.runPersonalMediaPreference(actor, "save", q, undefined, guard),
    listRun: (actor, action, q, digest = digests.get(actor)) =>
      lease.runLibraryPersonalList(
        actor,
        action,
        q,
        action === "list" || action === "read" ? undefined : digest,
      ),
    listOAuth: (actor, action, q, guard) =>
      lease.runLibraryPersonalList(actor, action, q, undefined, guard),
    dashboard: (actor, action, q, digest = digests.get(actor)) =>
      lease.runDashboardLayout(actor, action, q, digest),
    watch: (actor, action, q, digest = digests.get(actor)) =>
      lease.runLibraryWatchStatus(
        actor,
        action,
        q,
        action === "save" ? digest : undefined,
      ),
    tasteRun: (actor, action, q, digest = digests.get(actor)) =>
      lease.runLibraryTastePreference(
        actor,
        action,
        q,
        action === "save" ? digest : undefined,
      ),
    tasteOAuth: (actor, q, guard) =>
      lease.runLibraryTastePreference(actor, "save", q, undefined, guard),

    createGoal: (actor, q, auth = { sessionDigest: digests.get(actor) }) =>
      lease.createLibraryQualityGoal(actor, q, auth),
    loadGoal: (actor, id, auth = { sessionDigest: digests.get(actor) }) =>
      lease.loadLibraryQualityGoal(actor, id, auth),
    recordGoal: (actor, id, q, auth = { sessionDigest: digests.get(actor) }) =>
      lease.recordLibraryQualityGoalProgress(actor, id, q, auth),
    async restart() {
      await lease.release();
      lease = await acquireStartupDatabase(file);
      assert.equal(lease.status, "verified");
    },
  };
}
test("owns preferences by account, exact source revision and verified native identity; compare-and-set is durable", async (t) => {
  const f = await fixture(t);
  const q = { source, revision: f.scope, target };
  const save = { ...q, expectedVersion: 0, preference: settings };
  const initial = await f.run("member", "read", q);
  assert.equal(initial.state, "visible");
  assert.equal(initial.preference.version, 0);
  const result = await f.run("member", "save", save);
  assert.equal(result.state, "saved");
  assert.equal(result.preference.version, 1);
  assert.equal(result.preference.effectiveExclusion, "ignored");
  assert.deepEqual(await f.run("member", "save", save), { state: "conflict" });
  const page = await f.run("member", "page", {
    source,
    revision: f.scope,
    targets: [target, { ...target, movieId: 9, tmdbId: 402 }],
  });
  assert.deepEqual(page, {
    state: "page",
    entries: [
      {
        target,
        priority: "high",
        exclusion: "ignored",
        effectiveExclusion: "ignored",
        expired: false,
      },
      {
        target: { ...target, movieId: 9, tmdbId: 402 },
        priority: "normal",
        exclusion: "none",
        effectiveExclusion: "none",
        expired: false,
      },
    ],
  });
  assert.doesNotMatch(JSON.stringify(page), /Personal test/u);
  assert.deepEqual(
    await f.run("member", "page", {
      source,
      revision: f.scope,
      targets: [target, target],
    }),
    { state: "invalid" },
  );
  assert.deepEqual(
    await f.run("other", "page", {
      source,
      revision: f.scope,
      targets: [target],
    }),
    { state: "not-visible" },
  );

  assert.equal((await f.run("admin", "read", q)).preference.version, 0);
  assert.equal(
    (
      await f.run("member", "read", {
        ...q,
        target: { ...target, tmdbId: 402 },
      })
    ).preference.version,
    0,
  );
  assert.equal(
    (
      await f.run("member", "read", {
        ...q,
        source: other,
        revision: f.otherScope,
      })
    ).preference.version,
    0,
  );
  await f.restart();
  assert.deepEqual(
    (await f.run("member", "read", q)).preference,
    result.preference,
  );
  const cleared = await f.run("member", "save", {
    ...q,
    expectedVersion: 1,
    preference: {
      priority: "normal",
      exclusion: "none",
      untilMs: null,
      reason: null,
    },
  });
  assert.equal(cleared.state, "saved");
  assert.equal(cleared.preference.version, 2);
  assert.equal(cleared.preference.effectiveExclusion, "none");
  const a = randomUUID();
  f.db
    .prepare(
      "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
    )
    .run(a, source);
  assert.deepEqual(await f.run("member", "read", q), { state: "not-visible" });
  assert.equal(
    (await f.run("member", "read", { ...q, revision: scope(source, a, f.now) }))
      .preference.version,
    0,
  );
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM arr_personal_media_preferences")
      .get().n,
    1,
  );
});
test("local writes require a current owned browser session and role, grant revocation and expiry fail closed", async (t) => {
  const f = await fixture(t),
    q = { source, revision: f.scope, target },
    save = { ...q, expectedVersion: 0, preference: settings };
  assert.equal((await f.run("observer", "read", q)).canEdit, false);
  assert.deepEqual(await f.run("observer", "save", save), {
    state: "not-visible",
  });
  assert.deepEqual(await f.run("other", "read", q), { state: "not-visible" });
  assert.deepEqual(
    await f.run("member", "save", save, f.digests.get("admin")),
    { state: "not-visible" },
  );
  assert.deepEqual(
    await f.run("member", "save", {
      ...save,
      preference: {
        ...settings,
        exclusion: "deferred",
        untilMs: Date.now() - 1,
      },
    }),
    { state: "invalid" },
  );
  const expires = Date.now() + 700;
  const saved = await f.run("member", "save", {
    ...save,
    preference: { ...settings, exclusion: "deferred", untilMs: expires },
  });
  assert.equal(saved.state, "saved");
  assert.equal(saved.preference.effectiveExclusion, "deferred");
  await new Promise((resolve) => setTimeout(resolve, 750));
  const read = await f.run("member", "read", q);
  assert.equal(read.preference.exclusion, "deferred");
  assert.equal(read.preference.effectiveExclusion, "none");
  assert.equal(read.preference.expired, true);
  assert.equal(read.preference.version, 1);
  f.db
    .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='member'")
    .run(Date.now());
  assert.deepEqual(
    await f.run("member", "save", { ...save, expectedVersion: 1 }),
    { state: "not-visible" },
  );
  f.db
    .prepare(
      "DELETE FROM arr_instance_grants WHERE user_id='member' AND instance_id=?",
    )
    .run(source);
  assert.deepEqual(await f.run("member", "read", q), { state: "not-visible" });
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM arr_personal_media_preferences")
      .get().n,
    1,
  );
  assert.throws(
    () =>
      f.db
        .prepare(
          "UPDATE arr_personal_media_preferences SET exclusion='invalid'",
        )
        .run(),
    /CHECK constraint/u,
  );
});
test("additive preference migration preserves predecessor account data and foreign keys", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-personal-media-upgrade-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "before.db"),
    migrations = join(dir, "migrations");
  await cp(new URL("../prisma/migrations/", import.meta.url), migrations, {
    recursive: true,
    filter: (path) => {
      const migration = String(path).match(
        /(?:^|[\\/])(\d{14})_[a-z0-9_]+(?:[\\/]|$)/u,
      );
      return !migration || migration[1] < "20261223071500";
    },
  });
  await writeFile(
    join(dir, "old.prisma"),
    'datasource db {\n provider = "sqlite"\n }\n',
  );
  const config = join(dir, "old.config.mts");
  await writeFile(
    config,
    'export default {schema:"old.prisma",migrations:{path:"migrations"},datasource:{url:process.env.ARRPILOT_MIGRATION_DATABASE_URL}};\n',
  );
  applyMigrations(file, config);
  const db = new DatabaseSync(file);
  db.exec(
    "INSERT INTO user_accounts VALUES ('existing','existing@example.invalid',1,'administrator',CURRENT_TIMESTAMP)",
  );
  db.close();
  assert.throws(() => assertDatabaseSchema(file), {
    code: "DATABASE_SCHEMA_MIGRATION_MISSING",
  });
  applyMigrations(file);
  assertDatabaseSchema(file);
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(
      reopened.prepare("SELECT id FROM user_accounts").get().id,
      "existing",
    );
    assert.equal(
      reopened
        .prepare("SELECT count(*) AS n FROM arr_personal_media_preferences")
        .get().n,
      0,
    );
    assert.deepEqual(reopened.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    reopened.close();
  }
});

test("local OAuth write capability is checked inside the startup lease and at commit, never substitutes a Web token", async (t) => {
  const f = await fixture(t);
  const q = { source, revision: f.scope, target };
  const save = { ...q, expectedVersion: 0, preference: settings };
  let calls = 0;
  let live = true;
  const guard = (actor, id, revision) => {
    calls++;
    if (actor !== "member" || id !== source || revision !== f.scope || !live)
      return null;
    return Uint8Array.from(f.digests.get("member"));
  };
  assert.deepEqual(
    await f.runOAuth("member", save, () => {
      if (calls++ === 0) return Uint8Array.from(f.digests.get("member"));
      return null;
    }),
    { state: "not-visible" },
  );
  assert.equal((await f.run("member", "read", q)).preference.version, 0);
  assert.deepEqual(await f.runOAuth("observer", save, guard), {
    state: "not-visible",
  });
  assert.deepEqual(
    await f.runOAuth(
      "member",
      { ...save, source: other, revision: f.otherScope },
      guard,
    ),
    { state: "not-visible" },
  );
  calls = 0;
  const saved = await f.runOAuth("member", save, guard);
  assert.equal(saved.state, "saved");
  assert.equal(saved.preference.version, 1);
  assert.equal(calls, 2);
  assert.deepEqual(await f.runOAuth("member", save, guard), {
    state: "conflict",
  });
  live = false;
  assert.deepEqual(
    await f.runOAuth("member", { ...save, expectedVersion: 1 }, guard),
    { state: "not-visible" },
  );
  live = true;
  f.db
    .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='member'")
    .run(Date.now());
  assert.deepEqual(
    await f.runOAuth("member", { ...save, expectedVersion: 1 }, guard),
    { state: "not-visible" },
  );
  assert.equal((await f.run("member", "read", q)).preference.version, 1);
});

test("library taste is account-wide but source-gated; compare and set is durable and never grants another account access", async (t) => {
  const f = await fixture(t),
    q = { source, revision: f.scope },
    q2 = { source: other, revision: f.otherScope };
  const fields = {
    likedGenres: ["drama", "comedy"],
    excludedGenres: ["horror"],
    minimumRatingTenths: 75,
    endedSeriesOnly: true,
  };
  const initial = await f.tasteRun("member", "read", q);
  assert.deepEqual(initial, {
    state: "visible",
    canEdit: true,
    preference: {
      likedGenres: [],
      excludedGenres: [],
      minimumRatingTenths: null,
      endedSeriesOnly: false,
      version: 0,
      updatedAtMs: null,
    },
  });
  const save = { ...q, expectedVersion: 0, preference: fields };
  const result = await f.tasteRun("member", "save", save);
  assert.equal(result.state, "saved");
  assert.deepEqual(result.preference.likedGenres, ["comedy", "drama"]);
  assert.deepEqual(await f.tasteRun("member", "save", save), {
    state: "conflict",
  });
  assert.deepEqual(
    (await f.tasteRun("member", "read", q2)).preference,
    result.preference,
  );
  assert.equal((await f.tasteRun("admin", "read", q)).preference.version, 0);
  assert.equal((await f.tasteRun("observer", "read", q)).canEdit, false);
  assert.deepEqual(await f.tasteRun("observer", "save", save), {
    state: "not-visible",
  });
  assert.deepEqual(await f.tasteRun("other", "read", q), {
    state: "not-visible",
  });
  assert.deepEqual(
    await f.tasteRun("member", "save", {
      ...save,
      expectedVersion: 1,
      preference: { ...fields, excludedGenres: ["drama"] },
    }),
    { state: "invalid" },
  );
  assert.deepEqual(
    await f.tasteRun("member", "save", {
      ...save,
      expectedVersion: 1,
      preference: { ...fields, likedGenres: ["/raw/private"] },
    }),
    { state: "invalid" },
  );
  f.db
    .prepare(
      "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
    )
    .run("member", source);
  assert.deepEqual(await f.tasteRun("member", "read", q), {
    state: "not-visible",
  });
  await f.restart();
  assert.deepEqual(
    (await f.tasteRun("member", "read", q2)).preference,
    result.preference,
  );
  const newActivation = randomUUID();
  f.db
    .prepare(
      "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
    )
    .run(newActivation, other);
  assert.deepEqual(await f.tasteRun("member", "read", q2), {
    state: "not-visible",
  });
  assert.deepEqual(
    (
      await f.tasteRun("member", "read", {
        source: other,
        revision: scope(other, newActivation, f.now),
      })
    ).preference,
    result.preference,
  );
});
test("library taste OAuth capability is checked twice in the write transaction, revoked session or different digest rolls back", async (t) => {
  const f = await fixture(t),
    q = {
      source,
      revision: f.scope,
      expectedVersion: 0,
      preference: {
        likedGenres: ["action"],
        excludedGenres: [],
        minimumRatingTenths: null,
        endedSeriesOnly: false,
      },
    };
  let calls = 0;
  assert.deepEqual(
    await f.tasteOAuth("member", q, () =>
      ++calls === 1 ? Buffer.from(f.digests.get("member")) : null,
    ),
    { state: "not-visible" },
  );
  assert.equal(
    (await f.tasteRun("member", "read", { source, revision: f.scope }))
      .preference.version,
    0,
  );
  calls = 0;
  const result = await f.tasteOAuth(
    "member",
    q,
    (actor, sourceId, revision) => {
      assert.equal(actor, "member");
      assert.equal(sourceId, source);
      assert.equal(revision, f.scope);
      calls++;
      return Buffer.from(f.digests.get("member"));
    },
  );
  assert.equal(calls, 2);
  assert.equal(result.state, "saved");
  f.db
    .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id=?")
    .run(Date.now(), "member");
  assert.deepEqual(
    await f.tasteRun("member", "save", { ...q, expectedVersion: 1 }),
    { state: "not-visible" },
  );
  assert.equal(
    (await f.tasteRun("member", "read", { source, revision: f.scope }))
      .preference.version,
    1,
  );
});

test("personal lists remain account-owned; explicit sharing is read-only and never grants another source; ordered external references survive restart", async (t) => {
  const f = await fixture(t),
    q = { source, revision: f.scope },
    q2 = { source: other, revision: f.otherScope };
  const created = await f.listRun("member", "create", {
    ...q,
    name: "À voir",
    kind: "watch-later",
  });
  assert.equal(created.state, "saved");
  const listId = created.list.id;
  const read = (actor, anchor = q) =>
    f.listRun(actor, "read", { ...anchor, listId, page: 1 });
  assert.deepEqual(await read("admin"), { state: "not-visible" });
  assert.deepEqual(
    await f.listRun("member", "create", {
      ...q,
      name: "Duplicate",
      kind: "watch-later",
    }),
    { state: "conflict" },
  );
  const movie = { kind: "film", canonicalId: 123 },
    series = { kind: "series", canonicalId: 456 };
  const add1 = await f.listRun("member", "add-item", {
    ...q,
    listId,
    expectedVersion: 1,
    reference: movie,
    title: "Un film imaginé",
  });
  assert.equal(add1.state, "saved");
  assert.deepEqual(
    await f.listRun("member", "add-item", {
      ...q,
      listId,
      expectedVersion: 2,
      reference: movie,
      title: null,
    }),
    { state: "conflict" },
  );
  const add2 = await f.listRun("member", "add-item", {
    ...q,
    listId,
    expectedVersion: 2,
    reference: series,
    title: null,
  });
  assert.equal(add2.state, "saved");
  const moved = await f.listRun("member", "move-item", {
    ...q,
    listId,
    expectedVersion: 3,
    reference: series,
    position: 1,
  });
  assert.equal(moved.state, "saved");
  assert.deepEqual(
    (await read("member")).items.map((x) => [
      x.kind,
      x.canonicalId,
      x.position,
    ]),
    [
      ["series", 456, 1],
      ["film", 123, 2],
    ],
  );
  const shared = await f.listRun("member", "share", {
    ...q,
    listId,
    expectedVersion: 4,
    recipientId: "admin",
  });
  assert.equal(shared.state, "saved");
  const sharedView = await read("admin", q2);
  assert.equal(sharedView.list.owned, false);
  assert.equal(sharedView.list.canEdit, false);
  assert.deepEqual(sharedView.recipients, []);
  assert.deepEqual(
    await f.listRun("admin", "remove-item", {
      ...q,
      listId,
      expectedVersion: 5,
      reference: movie,
    }),
    { state: "not-visible" },
  );
  f.db
    .prepare(
      "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
    )
    .run("admin", other);
  assert.deepEqual(await read("admin", q2), { state: "not-visible" });
  await f.restart();
  assert.equal((await read("member")).items.length, 2);
  const removed = await f.listRun("member", "remove-item", {
    ...q,
    listId,
    expectedVersion: 5,
    reference: series,
  });
  assert.equal(removed.state, "saved");
  assert.equal((await read("member")).items[0].position, 1);
  assert.equal(
    (
      await f.listRun("member", "unshare", {
        ...q,
        listId,
        expectedVersion: 6,
        recipientId: "admin",
      })
    ).state,
    "saved",
  );
  assert.deepEqual(await read("admin"), { state: "not-visible" });
  assert.equal(
    (await f.listRun("member", "delete", { ...q, listId, expectedVersion: 7 }))
      .state,
    "deleted",
  );
  assert.deepEqual(await read("member"), { state: "not-visible" });
});

test("personal list mutations require the owner, active recipient, exact current CAS, and OAuth guard through commit", async (t) => {
  const f = await fixture(t),
    q = { source, revision: f.scope };
  assert.equal(
    (await f.listRun("observer", "list", { ...q, page: 1 })).canCreate,
    false,
  );
  assert.deepEqual(
    await f.listRun("observer", "create", { ...q, name: "No", kind: "custom" }),
    { state: "not-visible" },
  );
  const created = await f.listRun("member", "create", {
    ...q,
    name: "Personal",
    kind: "custom",
  });
  assert.equal(created.state, "saved");
  const listId = created.list.id,
    edit = { ...q, listId, expectedVersion: 1 },
    reference = { kind: "film", canonicalId: 123 };
  assert.deepEqual(
    await f.listRun("member", "share", { ...edit, recipientId: "missing" }),
    { state: "not-visible" },
  );
  f.db.prepare("UPDATE user_accounts SET is_active=0 WHERE id=?").run("other");
  assert.deepEqual(
    await f.listRun("member", "share", { ...edit, recipientId: "other" }),
    { state: "not-visible" },
  );
  assert.deepEqual(
    await f.listRun("member", "move-item", { ...edit, reference, position: 1 }),
    { state: "conflict" },
  );
  let calls = 0;
  assert.deepEqual(
    await f.listOAuth(
      "member",
      "add-item",
      { ...edit, reference, title: null },
      () => (++calls === 1 ? Buffer.from(f.digests.get("member")) : null),
    ),
    { state: "not-visible" },
  );
  assert.equal(calls, 2);
  assert.equal(
    (await f.listRun("member", "read", { ...q, listId, page: 1 })).total,
    0,
  );
  assert.equal(
    (
      await f.listOAuth(
        "member",
        "add-item",
        { ...edit, reference, title: null },
        () => Buffer.from(f.digests.get("member")),
      )
    ).state,
    "saved",
  );
  assert.deepEqual(
    await f.listRun("member", "rename", { ...edit, name: "Stale" }),
    { state: "conflict" },
  );
  assert.deepEqual(
    await f.listRun("member", "move-item", {
      ...edit,
      expectedVersion: 2,
      reference,
      position: 2,
    }),
    { state: "invalid" },
  );
  assert.equal(
    (await f.listRun("member", "read", { ...q, listId, page: 1 })).list.name,
    "Personal",
  );
  assert.equal(
    (await f.listRun("member", "list", { ...q, page: 1 })).canCreate,
    true,
  );
});

test("declarative watch status survives restart without any cross-account, series or file inference", async (t) => {
  const f = await fixture(t),
    q = { source, revision: f.scope },
    q2 = { source: other, revision: f.otherScope };
  const film = { kind: "film", canonicalId: 123 },
    series = { kind: "series", canonicalId: 123 },
    season = { kind: "season", canonicalId: 123, seasonNumber: 0 },
    episode = {
      kind: "episode",
      canonicalId: 123,
      seasonNumber: 0,
      episodeNumber: 1,
    };
  assert.equal(
    (await f.watch("member", "read", { ...q, target: film })).entry.version,
    0,
  );
  assert.equal(
    (
      await f.watch("member", "save", {
        ...q,
        target: film,
        status: "watched",
        expectedVersion: 0,
      })
    ).state,
    "saved",
  );
  assert.equal(
    (await f.watch("member", "read", { ...q, target: series })).entry.status,
    "unknown",
  );
  assert.equal(
    (await f.watch("admin", "read", { ...q, target: film })).entry.status,
    "unknown",
  );
  assert.equal(
    (
      await f.watch("member", "save", {
        ...q,
        target: episode,
        status: "in-progress",
        expectedVersion: 0,
      })
    ).state,
    "saved",
  );
  assert.equal(
    (await f.watch("member", "read", { ...q, target: season })).entry.status,
    "unknown",
  );
  await f.restart();
  assert.equal(
    (await f.watch("member", "read", { ...q2, target: episode })).entry.status,
    "in-progress",
  );
  assert.deepEqual(
    (
      await f.watch("member", "read-series", { ...q2, canonicalId: 123 })
    ).entries.map((v) => v.target),
    [episode],
  );
  assert.deepEqual(
    await f.watch("member", "save", {
      ...q,
      target: episode,
      status: "rewatch",
      expectedVersion: 0,
    }),
    { state: "conflict" },
  );
  assert.equal(
    (
      await f.watch("member", "save", {
        ...q,
        target: episode,
        status: "unknown",
        expectedVersion: 1,
      })
    ).entry.version,
    2,
  );
});

test("shared library list journey preserves private watch state and source grants through item removal", async (t) => {
  const f = await fixture(t);
  const q = { source, revision: f.scope };
  const denied = { source: other, revision: f.otherScope };
  const film = { kind: "film", canonicalId: 123 };
  f.db
    .prepare(
      "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
    )
    .run("admin", other);
  const sourceSnapshot = () => ({
    instances: f.db.prepare("SELECT * FROM arr_instances ORDER BY id").all(),
    grants: f.db
      .prepare(
        "SELECT * FROM arr_instance_grants ORDER BY user_id, instance_id",
      )
      .all(),
    connections: f.db
      .prepare("SELECT * FROM arr_instance_connections ORDER BY instance_id")
      .all(),
  });
  const before = sourceSnapshot();
  const created = await f.listRun("member", "create", {
    ...q,
    name: "Shared film",
    kind: "custom",
  });
  assert.equal(created.state, "saved");
  const listId = created.list.id;
  const read = (actor, anchor = q) =>
    f.listRun(actor, "read", { ...anchor, listId, page: 1 });
  const watch = (actor, anchor = q) =>
    f.watch(actor, "read", { ...anchor, target: film });
  assert.equal(
    (
      await f.listRun("member", "add-item", {
        ...q,
        listId,
        expectedVersion: 1,
        reference: film,
        title: null,
      })
    ).state,
    "saved",
  );
  assert.deepEqual(await read("admin"), { state: "not-visible" });
  assert.deepEqual(await read("other"), { state: "not-visible" });
  assert.equal(
    (
      await f.watch("member", "save", {
        ...q,
        target: film,
        status: "watched",
        expectedVersion: 0,
      })
    ).state,
    "saved",
  );
  assert.equal(
    (
      await f.listRun("member", "share", {
        ...q,
        listId,
        expectedVersion: 2,
        recipientId: "admin",
      })
    ).state,
    "saved",
  );
  const view = await read("admin");
  assert.equal(view.state, "visible");
  assert.equal(view.list.canEdit, false);
  assert.deepEqual(view.recipients, []);
  assert.equal(view.items[0].canonicalId, film.canonicalId);
  assert.deepEqual(await read("admin", denied), { state: "not-visible" });
  assert.deepEqual(await watch("admin", denied), { state: "not-visible" });
  assert.equal((await watch("admin")).entry.status, "unknown");
  assert.equal(
    (
      await f.watch("admin", "save", {
        ...q,
        target: film,
        status: "in-progress",
        expectedVersion: 0,
      })
    ).state,
    "saved",
  );
  assert.equal(
    (
      await f.listRun("member", "remove-item", {
        ...q,
        listId,
        expectedVersion: 3,
        reference: film,
      })
    ).state,
    "saved",
  );
  assert.equal((await read("admin")).items.length, 0);
  assert.equal((await watch("member")).entry.status, "watched");
  assert.equal((await watch("admin")).entry.status, "in-progress");
  assert.deepEqual(sourceSnapshot(), before);
  await f.restart();
  assert.equal((await read("admin")).items.length, 0);
  assert.equal((await watch("member")).entry.status, "watched");
  assert.equal((await watch("admin")).entry.status, "in-progress");
  assert.deepEqual(await read("admin", denied), { state: "not-visible" });
  assert.deepEqual(sourceSnapshot(), before);
});

test("dashboard layout persists across startup lease restart and isolates account presentation preferences", async (t) => {
  const f = await fixture(t);
  const initial = await f.dashboard("member", "read", {});
  assert.equal(initial.state, "visible");
  assert.equal(initial.layout.version, 0);
  const widgets = initial.layout.widgets.map((v) => ({ ...v }));
  [widgets[0], widgets[1]] = [widgets[1], widgets[0]];
  widgets[1].visible = false;
  const saved = await f.dashboard("member", "save", {
    expectedVersion: 0,
    widgets,
  });
  assert.equal(saved.state, "saved");
  assert.equal(saved.layout.version, 1);
  await f.restart();
  assert.deepEqual(
    (await f.dashboard("member", "read", {})).layout,
    saved.layout,
  );
  assert.equal((await f.dashboard("admin", "read", {})).layout.version, 0);
  assert.deepEqual(
    await f.dashboard("member", "reset", { expectedVersion: 0 }),
    { state: "conflict" },
  );
  assert.equal(
    (await f.dashboard("member", "reset", { expectedVersion: 1 })).layout
      .version,
    2,
  );
  assert.deepEqual(
    (await f.dashboard("member", "read", {})).layout.widgets,
    initial.layout.widgets,
  );
  assert.deepEqual(
    await f.dashboard("member", "read", {}, f.digests.get("admin")),
    { state: "not-visible" },
  );
});

test("quality goal through the startup lease persists exact selected source state and refuses revoked scope after restart", async (t) => {
  const f = await fixture(t);
  const q = {
    criterion: "configured-quality-cutoff",
    dueOn: "2027-01-31",
    preparedAtMs: Date.now(),
    targets: [
      {
        source,
        activationId: f.activation,
        sourceRevision: f.scope,
        target,
        profileRevision: "a".repeat(64),
      },
      {
        source: other,
        activationId: f.otherActivation,
        sourceRevision: f.otherScope,
        target: { kind: "film", movieId: 9, tmdbId: 402 },
        profileRevision: "b".repeat(64),
      },
    ],
  };
  const created = await f.createGoal("member", q);
  assert.equal(created.state, "created");
  const id = created.goalId;
  assert.deepEqual(await f.loadGoal("admin", id), { state: "not-visible" });
  const loaded = await f.loadGoal("member", id);
  assert.equal(loaded.state, "loaded");
  assert.equal(loaded.definition.version, 1);
  assert.deepEqual(loaded.definition.targets, q.targets);
  const input = {
    definitionVersion: 1,
    evaluatedAtMs: Date.now(),
    total: 2,
    met: 1,
    notMet: 0,
    unknown: 1,
    profileChanged: 0,
  };
  assert.deepEqual(await f.recordGoal("member", id, input), {
    state: "recorded",
    progress: input,
  });
  await f.restart();
  const after = await f.loadGoal("member", id);
  assert.equal(after.state, "loaded");
  assert.deepEqual(after.definition.progress, input);
  assert.deepEqual(await f.recordGoal("member", id, input), {
    state: "conflict",
  });
  f.db
    .prepare(
      "DELETE FROM arr_instance_grants WHERE user_id='member' AND instance_id=?",
    )
    .run(other);
  assert.deepEqual(await f.loadGoal("member", id), { state: "not-visible" });
  assert.deepEqual(await f.recordGoal("member", id, input), {
    state: "not-visible",
  });
  assert.equal(
    f.db.prepare("SELECT count(*) AS n FROM library_quality_goals").get().n,
    1,
  );
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM library_quality_goal_progress")
      .get().n,
    1,
  );
  assert.equal(
    f.db.prepare("SELECT count(*) AS n FROM arr_instance_connections").get().n,
    2,
  );
});

test("durable production OAuth preference write commits one owner-local CAS and rejects revoked or aborted authority inside the SQLite transaction", async (t) => {
  const f = await fixture(t);
  const grants = await f.openProductionGrants();
  t.after(() => grants.close());
  const client = "arrpilot-manual-12345678";
  const grantId = "write-grant";
  const signal = new globalThis.AbortController();
  const expiry = Math.floor(f.now / 1000) + 3600;
  assert.equal(
    await grants.activate({
      clientId: client,
      grantId,
      accountId: "member",
      sessionDigest: f.digests.get("member"),
      scope: "library:read preferences:read preferences:write",
      sources: [source],
      revisions: { [source]: f.scope },
    }),
    true,
  );
  const guard = grants.preferenceWriteAuthority(
    client,
    grantId,
    "member",
    source,
    expiry,
    signal.signal,
  );
  assert.equal(typeof guard, "function");
  const q = {
    source,
    revision: f.scope,
    target,
    expectedVersion: 0,
    preference: settings,
  };
  assert.deepEqual(await f.runProductionOAuth("admin", q, guard), {
    state: "not-visible",
  });
  assert.deepEqual(
    await f.runProductionOAuth(
      "member",
      { ...q, source: other, revision: f.otherScope },
      guard,
    ),
    { state: "not-visible" },
  );
  const saved = await f.runProductionOAuth("member", q, guard);
  assert.equal(saved.state, "saved");
  assert.equal(saved.preference.version, 1);
  assert.deepEqual(await f.runProductionOAuth("member", q, guard), {
    state: "conflict",
  });
  assert.equal(
    (await f.run("admin", "read", { source, revision: f.scope, target }))
      .preference.version,
    0,
  );
  let calls = 0;
  const abortOnSecond = (...args) => {
    if (++calls === 2) signal.abort();
    return guard(...args);
  };
  const next = {
    ...q,
    expectedVersion: 1,
    preference: { ...settings, priority: "low" },
  };
  assert.deepEqual(await f.runProductionOAuth("member", next, abortOnSecond), {
    state: "not-visible",
  });
  assert.equal(calls, 2);
  assert.equal(
    (await f.run("member", "read", { source, revision: f.scope, target }))
      .preference.version,
    1,
  );
  const guard2 = grants.preferenceWriteAuthority(
    client,
    grantId,
    "member",
    source,
    expiry,
    new globalThis.AbortController().signal,
  );
  assert.equal(await grants.revokeGrant(client, grantId, "member"), true);
  assert.deepEqual(await f.runProductionOAuth("member", next, guard2), {
    state: "not-visible",
  });
  assert.equal(
    (await f.run("member", "read", { source, revision: f.scope, target }))
      .preference.priority,
    "high",
  );
});
