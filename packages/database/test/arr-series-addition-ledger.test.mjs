import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "./fictional-mfa-session.mjs";
import { createHash, createSecretKey } from "node:crypto";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { applyMigrations } from "./prisma-fixture.mjs";
import { enableDatabaseWal } from "../src/wal-maintenance.mjs";
import { acquireStartupDatabase } from "../dist/index.mjs";
import { resetRestoredAccess } from "../src/local-recovery-impact.mjs";
import { assertDatabaseSchema } from "../src/schema-check.mjs";

const source = "arr-11111111-2222-4333-8444-555555555555",
  active = "11111111-2222-4333-8444-555555555555",
  owner = "owner",
  token = Buffer.alloc(32, 7),
  other = "other",
  otherToken = Buffer.alloc(32, 8);
const baseIntent = {
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  source,
  activationId: active,
  writeEpoch: "00000000-0000-4000-8000-000000000000",
  channel: "web",
  tvdbId: 420,
  revision: "0".repeat(64),
  selection: {
    profileId: 2,
    folderId: 3,
    tagIds: [4],
    seriesType: "anime",
    seasonFolder: true,
    mode: "unmonitored",
    seasonSelection: { kind: "none" },
    includeSpecials: false,
    futureSeasons: false,
  },
  evidenceDigest: "0".repeat(64),
};
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-series-addition-")),
    file = join(dir, "fixture.db");
  let lease;
  t.after(async () => {
    try {
      if (lease) await lease.release();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  applyMigrations(file);
  await enableDatabaseWal(file);
  const now = Date.now();
  const sql = (work) => {
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      return work(db);
    } finally {
      db.close();
    }
  };
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 12)]]),
  );
  sql((db) => {
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture',1)",
    ).run(source);
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      source,
      "https://fixture.invalid",
      envelope.seal(Buffer.from("fictional-key"), {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: source,
      }),
      "127.0.0.1",
      "4.0.20.3014",
      now,
      active,
    );
    for (const [a, d] of [
      [owner, token],
      [other, otherToken],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(a, a + "@example.invalid");
      const factor = envelope.seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: a,
        recordId: a + "-factor",
      });
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,1,2,0)").run(
        a + "-factor",
        a,
        factor,
      );
      seedFictionalPasswordCredential(db, a, now - 3000);
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        a + "-session",
        a,
        d,
        now - 2000,
        now - 1000,
        now + 120000,
      );
      recordFictionalMfaSession(db, a, a + "-session");
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        a,
        source,
      );
    }
  });
  lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  return {
    file,
    sql,
    call: (action, value, a = owner, d = token) =>
      lease.runArrSeriesAdditionLedger(a, action, value, d),
    movieAccess: () =>
      lease.runArrMovieAdditionLedger(owner, "access", { source }, token),
    binding: (
      a = owner,
      d = token,
      digest = createHash("sha256").update("fictional-key").digest(),
    ) =>
      lease.readActiveSeriesAdditionBinding(
        a,
        source,
        "https://fixture.invalid",
        "127.0.0.1",
        digest,
        d,
        envelope.open,
      ),
    key: (b, a = owner, d = token) =>
      lease.readActiveSeriesAdditionKey(
        a,
        source,
        "https://fixture.invalid",
        "127.0.0.1",
        createHash("sha256").update("fictional-key").digest(),
        d,
        envelope.open,
        b.revision,
        b.activationId,
        b.writeEpoch,
      ),
    openProductionGrants: () =>
      lease.openProductionOAuthReadGrants({
        issuer: "https://arrpilot.example.com",
        grantKey: createSecretKey(Buffer.alloc(32, 54)),
        enableAdditionWrite: true,
      }),
    productionBinding: (authority) =>
      lease.readProductionSeriesAdditionBinding(
        owner,
        source,
        "https://fixture.invalid",
        "127.0.0.1",
        createHash("sha256").update("fictional-key").digest(),
        authority,
        envelope.open,
      ),
    productionKey: (authority, b) =>
      lease.readProductionSeriesAdditionKey(
        owner,
        source,
        "https://fixture.invalid",
        "127.0.0.1",
        createHash("sha256").update("fictional-key").digest(),
        authority,
        envelope.open,
        b.revision,
        b.activationId,
        b.writeEpoch,
      ),
    async reopen() {
      await lease.release();
      lease = await acquireStartupDatabase(file);
      assert.equal(lease.status, "verified");
    },
    async close() {
      await lease.release();
    },
  };
}
async function grantArgs(f, a = owner, d = token) {
  const access = await f.call("access", { source }, a, d);
  assert.equal(access.state, "access");
  return {
    source,
    activationId: access.activationId,
    revision: access.revision,
    expectedEpoch: access.writeEpoch,
  };
}
test("explicit independent TVDB grants, exact durable receipts and single native admission; revocation forbids retry", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.call("reserve", baseIntent)).state, "denied");
  assert.equal(await f.binding(), null);
  assert.equal((await f.movieAccess()).state, "denied");
  const args = await grantArgs(f);
  assert.equal(
    (await f.call("grant", { ...args, revision: "f".repeat(64) })).state,
    "denied",
  );
  const g = await f.call("grant", args);
  assert.equal(g.state, "granted");
  const binding = await f.binding();
  assert.equal(binding.activationId, active);
  assert.equal(binding.writeEpoch, g.writeEpoch);
  assert.equal(binding.revision, args.revision);
  assert.equal(await f.binding(other, otherToken), null);
  assert.equal(await f.binding(owner, Buffer.alloc(32)), null);
  assert.equal(await f.binding(owner, token, Buffer.alloc(32)), null);
  assert.equal(
    await f.key({
      ...binding,
      writeEpoch: "00000000-0000-4000-8000-000000000000",
    }),
    null,
  );
  const key = await f.key(binding);
  assert.equal(key.toString(), "fictional-key");
  key.fill(0);

  const i = {
    ...baseIntent,
    writeEpoch: g.writeEpoch,
    revision: args.revision,
  };
  assert.equal(
    (await f.call("reserve", { ...i, revision: "f".repeat(64) })).state,
    "denied",
  );
  assert.equal(
    (
      await f.call("reserve", {
        ...i,
        selection: { ...i.selection, mode: "monitor-only" },
      })
    ).state,
    "invalid",
  );
  assert.equal((await f.call("grant", args)).state, "denied");
  assert.deepEqual(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT level FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
          )
          .get(owner, source).level,
    ),
    "read",
  );
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM arr_targeted_search_grants").get()
          .n,
    ),
    0,
  );
  assert.equal(
    (await f.call("reserve", { ...i, rootFolderPath: "/attempt" })).state,
    "invalid",
  );
  assert.equal((await f.call("reserve", i)).state, "reserved");
  assert.equal((await f.call("reserve", i)).state, "replayed");
  const g2 = await f.call(
    "grant",
    await grantArgs(f, other, otherToken),
    other,
    otherToken,
  );
  assert.equal(g2.state, "granted");
  assert.equal(
    (
      await f.call(
        "reserve",
        {
          ...i,
          writeEpoch: g2.writeEpoch,
          operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        },
        other,
        otherToken,
      )
    ).state,
    "conflict",
  );
  const claimed = await Promise.all([f.call("claim", i), f.call("claim", i)]);
  assert.equal(claimed.filter((x) => x.state === "claimed").length, 1);
  const claimId = claimed.find((x) => x.state === "claimed").claimId;
  const admissions = await Promise.all([
    f.call("admit", { intent: i, claimId }),
    f.call("admit", { intent: i, claimId }),
  ]);
  assert.equal(admissions.filter((x) => x.state === "admitted").length, 1);
  const revokeArgs = await grantArgs(f);
  assert.equal(
    (
      await f.call("revoke", {
        ...revokeArgs,
        expectedEpoch: "00000000-0000-4000-8000-000000000000",
      })
    ).state,
    "denied",
  );
  assert.equal((await f.call("revoke", revokeArgs)).state, "revoked");
  assert.equal(await f.key(binding), null);
  assert.equal(await f.binding(), null);
  assert.equal(
    (
      await f.call("settle", {
        intent: i,
        claimId,
        outcome: { state: "accepted", nativeSeriesId: 81 },
      })
    ).state,
    "denied",
  );
  assert.deepEqual(
    f.sql((db) => ({
      ...db
        .prepare(
          "SELECT state,reason,native_series_id FROM arr_series_addition_intents WHERE id=?",
        )
        .get(i.operationId),
    })),
    {
      state: "outcome-unknown",
      reason: "authorization-changed",
      native_series_id: null,
    },
  );
  const g3 = await f.call("grant", await grantArgs(f));
  assert.notEqual(g3.writeEpoch, g.writeEpoch);
  assert.equal(
    (
      await f.call("reserve", {
        ...i,
        writeEpoch: g3.writeEpoch,
        operationId: "cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa",
      })
    ).state,
    "conflict",
  );
  const later = {
    ...i,
    writeEpoch: g3.writeEpoch,
    operationId: "dddddddd-eeee-4fff-8aaa-bbbbbbbbbbbb",
    tvdbId: 421,
  };
  assert.equal((await f.call("reserve", later)).state, "reserved");
  await f.reopen();
  assert.equal((await f.call("claim", later)).state, "denied");
  const own = await f.call("read", { operationId: i.operationId });
  assert.equal(own.receipt.state, "outcome-unknown");
  const check = await f.call("reconcile-check", {
    source,
    operationId: i.operationId,
  });
  assert.equal(check.state, "reconcile-ready");
  assert.equal(check.tvdbId, i.tvdbId);
  assert.equal(
    (
      await f.call(
        "reconcile-check",
        { source, operationId: i.operationId },
        other,
        otherToken,
      )
    ).state,
    "denied",
  );
  assert.equal(
    (
      await f.call("reconcile", {
        source,
        operationId: i.operationId,
        tvdbId: i.tvdbId,
        nativeSeriesId: 81,
        observedAtMs: Date.now(),
        revision: "a".repeat(64),
      })
    ).state,
    "denied",
  );
  assert.equal(
    (await f.call("read", { operationId: i.operationId }, other, otherToken))
      .state,
    "denied",
  );
  assert.equal(
    (
      await f.call("reconcile", {
        source,
        operationId: i.operationId,
        tvdbId: 999,
        nativeSeriesId: 81,
        observedAtMs: Date.now(),
        revision: check.revision,
      })
    ).state,
    "denied",
  );
  const observed = await f.call("reconcile", {
    source,
    operationId: i.operationId,
    tvdbId: i.tvdbId,
    nativeSeriesId: 81,
    observedAtMs: Date.now(),
    revision: check.revision,
  });
  assert.equal(observed.receipt.state, "registration-observed");
  assert.equal(observed.receipt.searchRequested, false);
  assert.equal(observed.receipt.download, "not-verified");
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM arr_series_addition_events").get()
          .n,
    ),
    7,
  );
  assert.throws(
    () => f.sql((db) => db.exec("DELETE FROM arr_series_addition_events")),
    /IMMUTABLE/,
  );
  assert.throws(
    () =>
      f.sql((db) =>
        db.exec("UPDATE arr_series_addition_intents SET tvdb_id=500"),
      ),
    /IMMUTABLE/,
  );
  await f.close();
  resetRestoredAccess(f.file);
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) AS n FROM arr_series_addition_grants").get()
          .n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get().write_hold,
    ),
    1,
  );
  f.sql((db) =>
    db.exec("DROP TRIGGER arr_series_addition_intent_audit_update"),
  );
  assert.throws(() => assertDatabaseSchema(f.file), /DATABASE_SCHEMA_LAYOUT/);
});
test("verified 201 evidence can settle once, but no second series or download is claimed", async (t) => {
  const f = await fixture(t),
    g = await f.call("grant", await grantArgs(f)),
    i = {
      ...baseIntent,
      writeEpoch: g.writeEpoch,
      revision: (await f.binding()).revision,
    };
  assert.equal((await f.call("reserve", i)).state, "reserved");
  const c = await f.call("claim", i);
  assert.equal(c.state, "claimed");
  assert.equal(
    (await f.call("admit", { intent: i, claimId: c.claimId })).state,
    "admitted",
  );
  const r = await f.call("settle", {
    intent: i,
    claimId: c.claimId,
    outcome: { state: "accepted", nativeSeriesId: 82 },
  });
  assert.equal(r.state, "recorded");
  assert.equal(r.receipt.state, "accepted");
  assert.equal(r.receipt.searchRequested, false);
  assert.equal(r.receipt.monitoring, "series-reported-unmonitored");
  assert.equal(r.receipt.episodes, "not-verified");
  assert.equal(r.receipt.download, "not-verified");
  assert.equal(
    (
      await f.call("settle", {
        intent: i,
        claimId: c.claimId,
        outcome: { state: "accepted", nativeSeriesId: 83 },
      })
    ).state,
    "denied",
  );
  assert.equal((await f.call("reserve", i)).receipt.nativeSeriesId, 82);
});

test("production OAuth series addition binds real ledger, material and receipt to original grant", async (t) => {
  const f = await fixture(t);
  const a = await grantArgs(f);
  const g = await f.call("grant", a);
  assert.equal(g.state, "granted");
  const store = await f.openProductionGrants();
  t.after(() => store.close());
  const client = "https://chatgpt.com/oauth/client.json";
  const review = await store.additionConsentRevision(
    owner,
    source,
    "series-addition",
    token,
  );
  assert.match(review, /^[0-9a-f]{64}$/);
  for (const grantId of ["native-one", "native-two"]) {
    assert.equal(
      await store.activate({
        clientId: client,
        grantId,
        accountId: owner,
        sessionDigest: token,
        scope: "library:read media:search series:add",
        sources: [source],
        revisions: { [source]: a.revision },
        additionRevisions: { [source]: review },
      }),
      true,
    );
  }
  const signal = new globalThis.AbortController();
  const mint = (id) =>
    store.nativeAdditionAuthority(
      client,
      id,
      owner,
      source,
      "series-addition",
      Math.floor(Date.now() / 1000) + 60,
      signal.signal,
    );
  const authority = await mint("native-one"),
    second = await mint("native-two");
  assert.ok(authority);
  assert.ok(second);
  const binding = await f.productionBinding(authority);
  assert.equal(binding.writeEpoch, g.writeEpoch);
  assert.equal(
    await f.productionKey(authority, { ...binding, revision: "f".repeat(64) }),
    null,
  );
  const key = await f.productionKey(authority, binding);
  assert.equal(key.toString(), "fictional-key");
  key.fill(0);
  const intent = {
    ...baseIntent,
    channel: "mcp",
    writeEpoch: g.writeEpoch,
    revision: binding.revision,
  };
  const command = (action, body, cred = authority) =>
    f.call(action, body, owner, cred);
  assert.equal((await command("grant", a)).state, "invalid");
  assert.equal(
    (await command("reserve", { ...intent, channel: "web" })).state,
    "denied",
  );
  assert.equal((await command("reserve", intent)).state, "reserved");
  assert.equal((await command("reserve", intent, second)).state, "denied");
  assert.equal((await command("claim", intent, token)).state, "denied");
  assert.equal((await command("claim", intent, second)).state, "denied");
  const claim = await command("claim", intent);
  assert.equal(claim.state, "claimed");
  const admitted = { intent, claimId: claim.claimId };
  assert.equal((await command("admit", admitted, second)).state, "denied");
  assert.equal((await command("admit", admitted)).state, "admitted");
  assert.equal((await command("admit", admitted)).state, "denied");
  const settle = {
    ...admitted,
    outcome: { state: "unknown", nativeSeriesId: null },
  };
  assert.equal((await command("settle", settle, second)).state, "denied");
  const receipt = await command("settle", settle);
  assert.equal(receipt.receipt.state, "outcome-unknown");
  assert.equal(
    (await command("read", { operationId: intent.operationId }, second)).state,
    "denied",
  );
  assert.equal(
    (
      await command("reconcile-check", {
        source,
        operationId: intent.operationId,
      })
    ).state,
    "reconcile-ready",
  );
  const evidence = {
    source,
    operationId: intent.operationId,
    tvdbId: intent.tvdbId,
    nativeSeriesId: 69,
    revision: binding.revision,
    observedAtMs: Date.now(),
  };
  assert.equal((await command("reconcile", evidence, second)).state, "denied");
  assert.equal(
    (await command("reconcile", evidence)).receipt.state,
    "registration-observed",
  );
  assert.equal((await command("reserve", intent)).state, "replayed");

  const late = {
    ...intent,
    operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    tvdbId: intent.tvdbId + 1,
  };
  assert.equal((await command("reserve", late)).state, "reserved");
  const lateClaim = await command("claim", late);
  assert.equal(lateClaim.state, "claimed");
  const lateBound = { intent: late, claimId: lateClaim.claimId };
  assert.equal((await command("admit", lateBound)).state, "admitted");
  assert.equal(await store.revokeGrant(client, "native-one", owner), true);
  const lateAcceptance = {
    ...lateBound,
    outcome: { state: "accepted", nativeSeriesId: 70 },
  };
  assert.equal(
    (await command("settle", lateAcceptance, second)).state,
    "denied",
  );
  const lateResult = await command("settle", lateAcceptance);
  assert.equal(lateResult.receipt.state, "outcome-unknown");
  assert.equal(lateResult.receipt.nativeSeriesId, null);
  assert.equal((await command("reserve", late, second)).state, "denied");
  assert.equal(
    (await f.call("read", { operationId: late.operationId })).receipt.state,
    "outcome-unknown",
  );

  assert.equal(await f.productionBinding(authority), null);
  assert.equal(
    (await command("read", { operationId: intent.operationId })).state,
    "denied",
  );
  assert.equal(
    (await f.call("read", { operationId: intent.operationId })).receipt.state,
    "registration-observed",
  );
});
