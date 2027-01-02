import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "./fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { createHash, createSecretKey } from "node:crypto";
import { createProductionOAuthReadGrantStore } from "../dist/production-oauth-read-grant.mjs";
import {
  readActiveEpisodeMonitoringMaterialUnderLease,
  readActiveSeriesAdditionMaterialUnderLease,
  listActiveArrSourcesUnderLease,
} from "../dist/arr-active-connection.js";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import { Buffer } from "node:buffer";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { createSecretEnvelope } from "@arrpilot/security";
import {
  captureEpisodeMonitoringRequest,
  runEpisodeMonitoringLedgerUnderLease,
  quarantineEpisodeMonitoringUnderLease,
} from "../dist/arr-episode-monitoring-ledger.mjs";
import { resetRestoredAccess } from "../src/local-recovery-impact.mjs";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555";
const owner = "owner",
  other = "other",
  token = Buffer.alloc(32, 7),
  otherToken = Buffer.alloc(32, 8);
const id = (n) => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(n).padStart(12, "0");
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-episode-ledger-")),
    file = join(dir, "fixture.db");
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Exercise the real migration SQL directly on an isolated SQLite file. The
  // separate migrations suite exercises Prisma deployment and manifest checks.
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA foreign_keys=ON");
    const root = fileURLToPath(
      new URL("../prisma/migrations/", import.meta.url),
    );
    for (const entry of readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))) {
      db.exec(readFileSync(join(root, entry.name, "migration.sql"), "utf8"));
    }
    assert.equal(
      db.prepare("PRAGMA journal_mode=WAL").get().journal_mode,
      "wal",
    );
    const now = Date.now();
    const env = createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 12)]]),
    );
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture',1)",
    ).run(source);
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      source,
      "https://fixture.invalid",
      env.seal(Buffer.from("fictional-key"), {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: source,
      }),
      "127.0.0.1",
      "4.0.20.3014",
      now,
      activationId,
    );
    for (const [a, d] of [
      [owner, token],
      [other, otherToken],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(a, a + "@example.invalid");
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,1,2,0)").run(
        a + "-factor",
        a,
        env.seal(Buffer.alloc(20, 12), {
          purpose: "totp",
          ownerId: a,
          recordId: a + "-factor",
        }),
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
  } finally {
    db.close();
  }
  function sql(fn) {
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      return fn(db);
    } finally {
      db.close();
    }
  }
  function call(action, value, a = owner, d = token) {
    const req = captureEpisodeMonitoringRequest(a, action, value, d);
    if (!req) return { state: "invalid" };
    try {
      return runEpisodeMonitoringLedgerUnderLease(file, req);
    } finally {
      if (req.token instanceof Uint8Array) req.token.fill(0);
    }
  }
  function grant(a = owner, d = token) {
    const access = call("access", { source }, a, d);
    assert.equal(access.state, "access");
    const args = {
      source,
      activationId: access.activationId,
      revision: access.revision,
      expectedEpoch: access.writeEpoch,
    };
    const approved = call("grant", args, a, d);
    assert.equal(approved.state, "granted");
    return { ...args, writeEpoch: approved.writeEpoch };
  }
  return { file, sql, call, grant };
}
function plan(g, n = 1, tvdbId = 420) {
  return {
    intent: {
      operationId: id(n),
      source,
      activationId: g.activationId,
      writeEpoch: g.writeEpoch,
      revision: g.revision,
      channel: "web",
      seriesId: tvdbId,
      tvdbId,
      operation: "add-only",
      includeSpecials: false,
      targets: [
        { id: 12, tvdbId: 101, seasonNumber: 1, episodeNumber: 1 },
        { id: 13, tvdbId: 102, seasonNumber: 2, episodeNumber: 1 },
      ],
      evidenceDigest: "a".repeat(64),
    },
    changedIds: [12],
    expectedObservationDigest: "b".repeat(64),
  };
}
function begin(f, p) {
  assert.equal(f.call("reserve", p).state, "reserved");
  const claim = f.call("claim", p);
  assert.equal(claim.state, "claimed");
  assert.equal(
    f.call("admit", { plan: p, claimId: claim.claimId }).state,
    "admitted",
  );
  return claim.claimId;
}
function observe(f, p, overrides = {}) {
  return f.call("reconcile", {
    source,
    operationId: p.intent.operationId,
    revision: p.intent.revision,
    observationDigest: p.expectedObservationDigest,
    observedAtMs: Date.now(),
    ...overrides,
  });
}
test("explicit independent grant, owner-bound immutable review, single admission and observed rather than claimed execution", async (t) => {
  const f = await fixture(t);
  const a = f.call("access", { source });
  assert.equal(a.enabled, false);
  const initial = plan({ ...a, writeEpoch: id(99) });
  assert.equal(f.call("reserve", initial).state, "denied");
  assert.equal(
    f.call("grant", {
      source,
      activationId,
      revision: "f".repeat(64),
      expectedEpoch: null,
    }).state,
    "denied",
  );
  const g = f.grant(),
    otherGrant = f.grant(other, otherToken),
    p = plan(g);
  assert.notEqual(g.writeEpoch, otherGrant.writeEpoch);
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) n FROM arr_series_addition_grants").get().n,
    ),
    0,
  );
  assert.equal(f.call("reserve", { ...p, changedIds: [99] }).state, "invalid");
  assert.equal(
    f.call("reserve", { ...p, intent: { ...p.intent, includeSpecials: true } })
      .state,
    "invalid",
  );
  const claim = begin(f, p);
  assert.equal(f.call("admit", { plan: p, claimId: claim }).state, "denied");
  assert.equal(f.call("claim", p).state, "denied");
  assert.equal(f.call("reserve", p).state, "replayed");
  assert.equal(
    f.call("reserve", { ...p, expectedObservationDigest: "c".repeat(64) })
      .state,
    "denied",
  );
  assert.equal(
    f.call("reserve", plan(otherGrant, 2), other, otherToken).state,
    "conflict",
  );
  assert.equal(
    f.call("read", { operationId: p.intent.operationId }, other, otherToken)
      .state,
    "denied",
  );
  const report = f.call("settle", {
    plan: p,
    claimId: claim,
    outcome: "reported",
  });
  assert.equal(report.receipt.state, "reported");
  assert.deepEqual(report.receipt.changedIds, [12]);
  assert.equal(report.receipt.searchRequested, false);
  assert.equal(report.receipt.seriesActivationRequested, false);
  assert.equal(f.call("reserve", plan(g, 2)).state, "conflict");
  assert.equal(
    f.call("reconcile-check", { source, operationId: p.intent.operationId })
      .state,
    "observation-ready",
  );
  assert.equal(
    observe(f, p, { observationDigest: "c".repeat(64) }).state,
    "denied",
  );
  assert.equal(observe(f, p, { revision: "c".repeat(64) }).state, "denied");
  assert.equal(
    observe(f, p, { observedAtMs: Date.now() - 40000 }).state,
    "denied",
  );
  assert.equal(observe(f, p).receipt.state, "change-observed");
  assert.equal(f.call("reserve", p).state, "replayed");
  assert.equal(f.call("reserve", plan(g, 2)).state, "reserved");
  const events = f.sql((db) =>
    db
      .prepare(
        "SELECT state,reason FROM arr_episode_monitoring_events WHERE intent_id=? ORDER BY id",
      )
      .all(p.intent.operationId)
      .map((r) => [r.state, r.reason]),
  );
  assert.deepEqual(events, [
    ["reserved", "confirmed"],
    ["dispatching", "claimed"],
    ["dispatching", "dispatch-admitted"],
    ["reported", "native-reported"],
    ["change-observed", "change-observed"],
  ]);
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "UPDATE arr_episode_monitoring_intents SET evidence_digest=? WHERE id=?",
          )
          .run("c".repeat(64), p.intent.operationId),
      ),
    /IMMUTABLE_EPISODE_MONITORING_IDENTITY/,
  );
  assert.throws(
    () => f.sql((db) => db.exec("DELETE FROM arr_episode_monitoring_events")),
    /IMMUTABLE_EPISODE_MONITORING_EVENT/,
  );
});
test("revoked and restarted admitted writes remain unknown; pre-admission refusal allows fresh review; restoration removes the grant", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    p = plan(g);
  const claim = begin(f, p);
  assert.equal(
    f.call("settle", { plan: p, claimId: claim, outcome: "unknown" }).receipt
      .state,
    "outcome-unknown",
  );
  assert.equal(f.call("reserve", plan(g, 2)).state, "conflict");
  assert.equal(
    f.call("revoke", {
      source,
      activationId: g.activationId,
      revision: g.revision,
      expectedEpoch: g.writeEpoch,
    }).state,
    "revoked",
  );
  assert.equal(
    f.call("reconcile-check", { source, operationId: p.intent.operationId })
      .state,
    "observation-ready",
  );
  assert.equal(observe(f, p).receipt.state, "change-observed");
  const fresh = f.grant();
  const reserved = plan(fresh, 2),
    dispatched = plan(fresh, 3, 421),
    reported = plan(fresh, 4, 422);
  assert.equal(f.call("reserve", reserved).state, "reserved");
  begin(f, dispatched);
  const reportedClaim = begin(f, reported);
  assert.equal(
    f.call("settle", {
      plan: reported,
      claimId: reportedClaim,
      outcome: "reported",
    }).receipt.state,
    "reported",
  );
  assert.equal(quarantineEpisodeMonitoringUnderLease(f.file), 3);
  assert.equal(
    f.call("read", { operationId: reserved.intent.operationId }).receipt.state,
    "refused",
  );
  assert.equal(
    f.call("read", { operationId: dispatched.intent.operationId }).receipt
      .state,
    "outcome-unknown",
  );
  assert.equal(
    f.call("read", { operationId: reported.intent.operationId }).receipt.state,
    "outcome-unknown",
  );
  assert.equal(f.call("reserve", plan(fresh, 5)).state, "reserved");
  const restorePlan = plan(fresh, 6, 423);
  begin(f, restorePlan);
  resetRestoredAccess(f.file);
  assert.equal(
    f.sql(
      (db) =>
        db.prepare("SELECT count(*) n FROM arr_episode_monitoring_grants").get()
          .n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT state FROM arr_episode_monitoring_intents WHERE id=?",
          )
          .get(restorePlan.intent.operationId).state,
    ),
    "outcome-unknown",
  );
  assert.equal(
    f.sql((db) => db.prepare("PRAGMA foreign_key_check").all().length),
    0,
  );
});
test("capture freezes a caller's intent; activation change invalidates observation even if library identity was reused", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    p = plan(g);
  const captured = captureEpisodeMonitoringRequest(owner, "reserve", p, token);
  p.intent.targets[0].id = 99;
  p.changedIds[0] = 99;
  try {
    assert.deepEqual(
      runEpisodeMonitoringLedgerUnderLease(f.file, captured).receipt.changedIds,
      [12],
    );
  } finally {
    captured.token.fill(0);
  }
  const original = plan(g),
    c = f.call("claim", original);
  assert.equal(
    f.call("admit", { plan: original, claimId: c.claimId }).state,
    "admitted",
  );
  assert.equal(
    f.call("settle", {
      plan: original,
      claimId: c.claimId,
      outcome: "reported",
    }).receipt.state,
    "reported",
  );
  f.sql((db) =>
    db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(id(99), source),
  );
  assert.equal(
    f.call("reconcile-check", {
      source,
      operationId: original.intent.operationId,
    }).state,
    "denied",
  );
  assert.equal(observe(f, original).state, "denied");
});
test("revocation invalidates claims and separates provably unadmitted refusal from an admitted unknown outcome", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    admitted = plan(g),
    claimed = plan(g, 2, 421);
  const c = begin(f, admitted);
  assert.equal(f.call("reserve", claimed).state, "reserved");
  const pending = f.call("claim", claimed);
  assert.equal(pending.state, "claimed");
  assert.equal(
    f.call("revoke", {
      source,
      activationId: g.activationId,
      revision: g.revision,
      expectedEpoch: g.writeEpoch,
    }).state,
    "revoked",
  );
  assert.equal(
    f.call("admit", { plan: claimed, claimId: pending.claimId }).state,
    "denied",
  );
  assert.equal(
    f.call("settle", { plan: admitted, claimId: c, outcome: "reported" }).state,
    "denied",
  );
  assert.equal(
    f.call("read", { operationId: admitted.intent.operationId }).receipt.state,
    "outcome-unknown",
  );
  assert.equal(
    f.call("read", { operationId: claimed.intent.operationId }).receipt.state,
    "refused",
  );
  const fresh = f.grant();
  assert.notEqual(fresh.writeEpoch, g.writeEpoch);
  assert.equal(f.call("reserve", plan(fresh, 3)).state, "conflict");
  assert.equal(f.call("reserve", plan(fresh, 4, 421)).state, "reserved");
  assert.equal(observe(f, admitted).receipt.state, "change-observed");
  assert.equal(f.call("reserve", plan(fresh, 5)).state, "reserved");
});

test("episode key capability is distinct from series addition and bound to live source, epoch, digest and MFA session", async (t) => {
  const f = await fixture(t);
  const env = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 12)]]),
  );
  const digest = createHash("sha256").update("fictional-key").digest();
  const args = [
    f.file,
    owner,
    source,
    "https://fixture.invalid",
    "127.0.0.1",
    digest,
    token,
    env.open,
  ];
  assert.equal(readActiveEpisodeMonitoringMaterialUnderLease(...args), null);
  const g = f.grant();
  const b = readActiveEpisodeMonitoringMaterialUnderLease(...args);
  assert.equal(b.activationId, g.activationId);
  assert.equal(b.revision, g.revision);
  assert.equal(b.writeEpoch, g.writeEpoch);
  assert.equal(readActiveSeriesAdditionMaterialUnderLease(...args), null);
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].episodeMonitoringEnabled,
    true,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].seriesAdditionEnabled,
    undefined,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, other)[0].episodeMonitoringEnabled,
    undefined,
  );
  const key = readActiveEpisodeMonitoringMaterialUnderLease(
    ...args,
    g.revision,
    g.activationId,
    g.writeEpoch,
  );
  assert.equal(key?.toString(), "fictional-key");
  key.fill(0);
  assert.equal(
    readActiveEpisodeMonitoringMaterialUnderLease(
      ...args,
      g.revision,
      g.activationId,
      id(99),
    ),
    null,
  );
  const wrongDigest = [...args];
  wrongDigest[5] = Buffer.alloc(32);
  assert.equal(
    readActiveEpisodeMonitoringMaterialUnderLease(...wrongDigest),
    null,
  );
  const foreign = [...args];
  foreign[1] = other;
  foreign[6] = otherToken;
  assert.equal(readActiveEpisodeMonitoringMaterialUnderLease(...foreign), null);
  assert.equal(
    f.call("revoke", {
      source,
      activationId: g.activationId,
      revision: g.revision,
      expectedEpoch: g.writeEpoch,
    }).state,
    "revoked",
  );
  assert.equal(
    readActiveEpisodeMonitoringMaterialUnderLease(
      ...args,
      g.revision,
      g.activationId,
      g.writeEpoch,
    ),
    null,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].episodeMonitoringEnabled,
    undefined,
  );
});

function finishObserved(f, p) {
  const claimId = begin(f, p);
  assert.equal(
    f.call("settle", { plan: p, claimId, outcome: "reported" }).state,
    "recorded",
  );
  assert.equal(observe(f, p).receipt.state, "change-observed");
}
function inverse(g, p, n = 2) {
  const next = plan(g, n, p.intent.tvdbId);
  return {
    ...next,
    intent: {
      ...next.intent,
      operation: "remove-only",
      targets: p.intent.targets.filter((t) => p.changedIds.includes(t.id)),
    },
    changedIds: [...p.changedIds],
    expectedObservationDigest: "c".repeat(64),
    undo: {
      originalOperationId: p.intent.operationId,
      currentObservationDigest: p.expectedObservationDigest,
    },
  };
}
test("owner history is source-bound, paginated, redacted, and preserves every observed and reversal event", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    otherGrant = f.grant(other, otherToken);
  const original = plan(g),
    undo = inverse(g, original);
  finishObserved(f, original);
  const q = { source, operationId: original.intent.operationId };
  assert.equal(f.call("undo-check", q).state, "undo-ready");
  assert.equal(f.call("undo-check", q, other, otherToken).state, "denied");
  assert.equal(
    f.call("reserve", {
      ...undo,
      undo: { ...undo.undo, currentObservationDigest: "f".repeat(64) },
    }).state,
    "denied",
  );
  assert.equal(
    f.call("reserve", {
      ...undo,
      intent: { ...undo.intent, targets: original.intent.targets },
      changedIds: original.intent.targets.map((t) => t.id),
    }).state,
    "denied",
  );
  finishObserved(f, undo);
  assert.equal(f.call("undo-check", q).state, "denied");
  assert.equal(f.call("reserve", undo).state, "replayed");
  const ordinary = { ...undo };
  delete ordinary.undo;
  assert.equal(f.call("reserve", ordinary).state, "denied");
  const p = plan(otherGrant, 5, 500);
  assert.equal(f.call("reserve", p, other, otherToken).state, "reserved");
  const first = f.call("history", { source, limit: 1, before: null });
  assert.equal(first.state, "history");
  assert.equal(first.entries.length, 1);
  assert.equal(first.entries[0].actor, owner);
  assert.equal(first.entries[0].undoOf, original.intent.operationId);
  assert.deepEqual(
    first.entries[0].events.map((e) => e.reason),
    [
      "confirmed",
      "claimed",
      "dispatch-admitted",
      "native-reported",
      "change-observed",
    ],
  );
  assert.ok(first.next);
  const more = f.call("history", { source, limit: 1, before: first.next });
  assert.equal(
    more.entries[0].receipt.operationId,
    original.intent.operationId,
  );
  assert.equal(more.entries[0].undoOf, null);
  assert.equal(more.next, null);
  assert.doesNotMatch(
    JSON.stringify(first),
    /activationId|writeEpoch|revision|Digest|private-name/u,
  );
  assert.equal(
    f.call("history", { source, limit: 51, before: null }).state,
    "invalid",
  );
  assert.equal(
    f.call("history", { source, limit: 1, before: null }, owner, otherToken)
      .state,
    "denied",
  );
  assert.equal(
    f.call("revoke", {
      source,
      activationId: g.activationId,
      revision: g.revision,
      expectedEpoch: g.writeEpoch,
    }).state,
    "revoked",
  );
  assert.equal(
    f.call("history", { source, limit: 5, before: null }).entries.length,
    2,
  );
  assert.equal(
    f.call("undo-check", { source, operationId: undo.intent.operationId })
      .state,
    "denied",
  );
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "DELETE FROM arr_episode_monitoring_reversals WHERE undo_intent_id=?",
          )
          .run(undo.intent.operationId),
      ),
    /IMMUTABLE/u,
  );
});
test("a later intent from a different owner blocks reversal even if it never dispatches", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    otherGrant = f.grant(other, otherToken);
  const p = plan(g);
  finishObserved(f, p);
  assert.equal(
    f.call("undo-check", { source, operationId: p.intent.operationId }).state,
    "undo-ready",
  );
  const later = {
    ...plan(otherGrant, 3),
    intent: { ...plan(otherGrant, 3).intent, operation: "remove-only" },
  };
  assert.equal(f.call("reserve", later, other, otherToken).state, "reserved");
  const claim = f.call("claim", later, other, otherToken);
  assert.equal(
    f.call(
      "settle",
      { plan: later, claimId: claim.claimId, outcome: "refused" },
      other,
      otherToken,
    ).receipt.state,
    "refused",
  );
  assert.equal(
    f.call("undo-check", { source, operationId: p.intent.operationId }).state,
    "denied",
  );
  assert.equal(f.call("reserve", inverse(g, p)).state, "denied");
});
test("undo admission fails after the 30 day window, and does not reinterpret an old intent as a new confirmation", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    p = plan(g);
  finishObserved(f, p);
  const u = inverse(g, p);
  assert.equal(f.call("reserve", u).state, "reserved");
  const claim = f.call("claim", u);
  assert.equal(claim.state, "claimed");
  // Move the application clock only. Keep the fixture session valid under
  // the shifted date, preserving the original durable creation timestamp.
  const real = Date.now,
    future = real() + 31 * 86400000;
  f.sql((db) =>
    db
      .prepare(
        "UPDATE web_sessions SET created_at_ms=?,last_activity_at_ms=?,absolute_expires_at_ms=? WHERE user_id=?",
      )
      .run(future - 2000, future - 1000, future + 120000, owner),
  );
  Date.now = () => future;
  try {
    assert.equal(
      f.call("admit", { plan: u, claimId: claim.claimId }).state,
      "denied",
    );
    assert.equal(
      f.call("settle", { plan: u, claimId: claim.claimId, outcome: "refused" })
        .receipt.state,
      "refused",
    );
  } finally {
    Date.now = real;
  }
});

test("mode read fence is exact, owner-authorized and invalidated by later refused decisions across actors and identities", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    otherG = f.grant(other, otherToken);
  const base = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    seriesId: 420,
    tvdbId: 420,
  };
  const get = () => f.call("mode-fence", base);
  const initial = get();
  assert.equal(initial.state, "mode-fence");
  assert.match(initial.digest, /^[0-9a-f]{64}$/u);
  assert.deepEqual(get(), initial);
  assert.equal(
    f.call("mode-fence", { ...base, writeEpoch: otherG.writeEpoch }).state,
    "denied",
  );
  assert.equal(f.call("mode-fence", { ...base, seriesId: 0 }).state, "invalid");
  const unrelated = plan(otherG, 302, 500);
  assert.equal(
    f.call("reserve", unrelated, other, otherToken).state,
    "reserved",
  );
  assert.deepEqual(get(), initial);
  const otherDecision = plan(otherG, 303, 420);
  otherDecision.intent.seriesId = 421; // TVDB identity catches native ID drift.
  assert.equal(
    f.call("reserve", otherDecision, other, otherToken).state,
    "reserved",
  );
  assert.equal(get().state, "denied");
  const claim = f.call("claim", otherDecision, other, otherToken);
  assert.equal(claim.state, "claimed");
  assert.equal(
    f.call(
      "settle",
      { plan: otherDecision, claimId: claim.claimId, outcome: "refused" },
      other,
      otherToken,
    ).state,
    "recorded",
  );
  const changed = get();
  assert.equal(changed.state, "mode-fence");
  assert.notEqual(changed.digest, initial.digest);
  assert.equal(
    f.call("revoke", {
      source,
      activationId: g.activationId,
      revision: g.revision,
      expectedEpoch: g.writeEpoch,
    }).state,
    "revoked",
  );
  assert.equal(get().state, "denied");
});

test("durable mode steps neither lose their fence at admission nor run after a later refused decision", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    otherG = f.grant(other, otherToken);
  const query = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    seriesId: 420,
    tvdbId: 420,
  };
  const get = () => f.call("mode-fence", query);
  const original = get();
  assert.equal(original.state, "mode-fence");
  const first = plan(g, 501);
  first.intent.operation = "remove-only";
  first.modeStep = {
    reviewId: id(500),
    step: 1,
    decisionDigest: original.digest,
    beforeObservationDigest: "d".repeat(64),
    priorOperationId: null,
  };
  // Durable exact binding; the ordinary path cannot claim this child.
  assert.equal(f.call("reserve", first).state, "reserved");
  const { modeStep: _, ...ordinary } = first;
  void _;
  assert.equal(f.call("claim", ordinary).state, "denied");
  const bad = {
    ...first,
    modeStep: { ...first.modeStep, beforeObservationDigest: "e".repeat(64) },
  };
  assert.equal(f.call("claim", bad).state, "denied");
  const c = f.call("claim", first);
  assert.equal(c.state, "claimed");
  assert.equal(
    f.call("admit", { plan: ordinary, claimId: c.claimId }).state,
    "denied",
  );
  assert.equal(
    f.call("admit", { plan: first, claimId: c.claimId }).state,
    "admitted",
  );
  assert.equal(
    f.call("settle", { plan: first, claimId: c.claimId, outcome: "reported" })
      .state,
    "recorded",
  );
  assert.equal(observe(f, first).receipt.state, "change-observed");
  const second = plan(g, 502);
  second.modeStep = {
    ...first.modeStep,
    step: 2,
    priorOperationId: first.intent.operationId,
    beforeObservationDigest: first.expectedObservationDigest,
  };
  assert.equal(
    f.call("reserve", {
      ...second,
      modeStep: { ...second.modeStep, priorOperationId: id(999) },
    }).state,
    "denied",
  );
  assert.equal(
    f.call("reserve", {
      ...second,
      modeStep: { ...second.modeStep, beforeObservationDigest: "f".repeat(64) },
    }).state,
    "denied",
  );
  const later = plan(otherG, 503);
  assert.equal(f.call("reserve", later, other, otherToken).state, "reserved");
  const laterClaim = f.call("claim", later, other, otherToken);
  assert.equal(
    f.call(
      "settle",
      { plan: later, claimId: laterClaim.claimId, outcome: "refused" },
      other,
      otherToken,
    ).receipt.state,
    "refused",
  );
  assert.equal(f.call("reserve", second).state, "denied");
  // A brand new review of the exact series can proceed after its own confirmation.
  const newer = get();
  const first2 = plan(g, 505);
  first2.intent.operation = "remove-only";
  first2.modeStep = {
    ...first.modeStep,
    reviewId: id(504),
    decisionDigest: newer.digest,
  };
  const c2 = begin(f, first2);
  assert.equal(
    f.call("settle", { plan: first2, claimId: c2, outcome: "reported" }).state,
    "recorded",
  );
  assert.equal(observe(f, first2).receipt.state, "change-observed");
  const second2 = plan(g, 506);
  second2.modeStep = {
    ...first2.modeStep,
    step: 2,
    priorOperationId: first2.intent.operationId,
    beforeObservationDigest: first2.expectedObservationDigest,
  };
  const c3 = begin(f, second2);
  assert.equal(
    f.call("settle", { plan: second2, claimId: c3, outcome: "reported" }).state,
    "recorded",
  );
  assert.equal(observe(f, second2).receipt.state, "change-observed");
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare("UPDATE arr_episode_mode_steps SET step=2 WHERE intent_id=?")
          .run(first2.intent.operationId),
      ),
    /IMMUTABLE_EPISODE_MODE_STEP/u,
  );
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare("DELETE FROM arr_episode_mode_steps WHERE intent_id=?")
          .run(first2.intent.operationId),
      ),
    /IMMUTABLE_EPISODE_MODE_STEP/u,
  );
});

test("durable native OAuth episode monitoring permits only one exact episode and fences the original claim across clients and revocation", async (t) => {
  const f = await fixture(t),
    g = f.grant();
  const store = createProductionOAuthReadGrantStore(f.file, {
    issuer: "https://arrpilot.example.com",
    grantKey: createSecretKey(Buffer.alloc(32, 56)),
    enableMonitoringWrite: true,
  });
  t.after(() => store.close());
  const client = "arrpilot-manual-12345678",
    otherClient = "arrpilot-manual-87654321";
  const preview = await store.monitoringConsentRevision(owner, source, token);
  assert.ok(preview);
  const grant = (clientId, grantId) =>
    store.activate({
      clientId,
      grantId,
      accountId: owner,
      sessionDigest: token,
      sources: [source],
      revisions: { [source]: g.revision },
      monitoringRevisions: { [source]: preview },
      scope: "library:read monitoring:write",
    });
  assert.equal(await grant(client, "native"), true);
  assert.equal(await grant(otherClient, "native-other"), true);
  const expiry = Math.floor(Date.now() / 1000) + 60,
    signal = new globalThis.AbortController();
  const authority = store.nativeMonitoringAuthority(
      client,
      "native",
      owner,
      source,
      "episode-monitoring",
      expiry,
      signal.signal,
    ),
    foreign = store.nativeMonitoringAuthority(
      otherClient,
      "native-other",
      owner,
      source,
      "episode-monitoring",
      expiry,
      signal.signal,
    );
  assert.ok(authority);
  assert.ok(foreign);
  const call = (action, value, credential = authority) =>
    f.call(action, value, owner, credential);
  const p = plan(g, 601, 602);
  p.intent.channel = "mcp";
  assert.equal(call("reserve", p).state, "invalid");
  p.intent.targets = p.intent.targets.slice(0, 1);
  assert.equal(call("access", { source }).state, "invalid");
  assert.equal(call("reserve", p).state, "reserved");
  assert.equal(call("reserve", p, foreign).state, "denied");
  assert.equal(call("claim", p, token).state, "denied");
  const claim = call("claim", p);
  assert.equal(claim.state, "claimed");
  const bound = { plan: p, claimId: claim.claimId };
  assert.equal(call("admit", bound, foreign).state, "denied");
  assert.equal(call("admit", bound).state, "admitted");
  assert.equal(
    call("settle", { ...bound, outcome: "reported" }, foreign).state,
    "denied",
  );
  assert.equal(
    call("settle", { ...bound, outcome: "reported" }).receipt.state,
    "reported",
  );
  const q = { source, operationId: p.intent.operationId };
  assert.equal(call("reconcile-check", q).state, "observation-ready");
  assert.equal(
    call("reconcile", {
      ...q,
      revision: g.revision,
      observationDigest: p.expectedObservationDigest,
      observedAtMs: Date.now(),
    }).receipt.state,
    "change-observed",
  );
  assert.equal(
    call("read", { operationId: p.intent.operationId }, foreign).state,
    "denied",
  );
  assert.equal(call("undo-check", q).state, "undo-ready");
  assert.equal(call("undo-check", q, foreign).state, "denied");
  const next = plan(g, 603, 604);
  next.intent.channel = "mcp";
  next.intent.targets = next.intent.targets.slice(0, 1);
  assert.equal(call("reserve", next).state, "reserved");
  const nextClaim = call("claim", next);
  assert.equal(nextClaim.state, "claimed");
  const nextBound = { plan: next, claimId: nextClaim.claimId };
  signal.abort();
  assert.equal(call("admit", nextBound).state, "denied");
  assert.equal(
    call("settle", { ...nextBound, outcome: "reported" }).receipt.state,
    "refused",
  );
  assert.equal(call("reserve", next).state, "denied");
  assert.equal(
    f.call("read", { operationId: next.intent.operationId }).receipt.state,
    "refused",
  );
});

test("production episode mode child proof binds exact ordered plan, predecessor, grant and conservative receipts", async (t) => {
  const f = await fixture(t),
    g = f.grant();
  const { nativeEpisodeModePlanHash } =
    await import("../dist/native-episode-mode-ledger-credential.mjs");
  const store = createProductionOAuthReadGrantStore(f.file, {
    issuer: "https://arrpilot.example.com",
    grantKey: createSecretKey(Buffer.alloc(32, 56)),
    enableMonitoringWrite: true,
    enableModeWrite: true,
  });
  t.after(() => store.close());
  const client = "arrpilot-manual-12345678",
    foreign = "arrpilot-manual-87654321";
  const revision = await store.monitoringConsentRevision(owner, source, token);
  assert.ok(revision);
  const grant = (
    clientId,
    grantId,
    scope = "library:read monitoring:write monitoring:mode",
  ) =>
    store.activate({
      clientId,
      grantId,
      accountId: owner,
      sessionDigest: token,
      sources: [source],
      revisions: { [source]: g.revision },
      monitoringRevisions: { [source]: revision },
      scope,
    });
  assert.equal(await grant(client, "mode"), true);
  assert.equal(await grant(foreign, "foreign"), true);
  assert.equal(
    await grant(client, "singleton", "library:read monitoring:write"),
    true,
  );
  const sig = new globalThis.AbortController(),
    expiry = Math.floor(Date.now() / 1000) + 60;
  const mint = (context, clientId = client, grantId = "mode") =>
    store.nativeEpisodeModeAuthority(
      clientId,
      grantId,
      owner,
      source,
      expiry,
      sig.signal,
      context,
    );
  const review = mint({ stage: "review", seriesId: 420, tvdbId: 420 });
  const singleton = store.nativeMonitoringAuthority(
    client,
    "singleton",
    owner,
    source,
    "episode-monitoring",
    expiry,
    sig.signal,
  );
  const call = (action, value, authority) =>
    f.call(action, value, owner, authority);
  assert.ok(review && singleton);
  const q = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    seriesId: 420,
    tvdbId: 420,
  };
  const fence = call("mode-fence", q, review);
  assert.equal(fence.state, "mode-fence");
  assert.equal(
    call("mode-fence", { ...q, seriesId: 421 }, review).state,
    "denied",
  );
  assert.equal(call("mode-fence", q, singleton).state, "invalid");
  const reviewId = id(777),
    planDigest = "a".repeat(64);
  const childId = (step) => {
    const bytes = createHash("sha256")
      .update(
        JSON.stringify([
          "arrpilot-sonarr-mode-child-v1",
          reviewId,
          planDigest,
          step - 1,
        ]),
      )
      .digest()
      .subarray(0, 16);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const h = bytes.toString("hex");
    return (
      h.slice(0, 8) +
      "-" +
      h.slice(8, 12) +
      "-" +
      h.slice(12, 16) +
      "-" +
      h.slice(16, 20) +
      "-" +
      h.slice(20)
    );
  };
  const make = (step, prior) => {
    const p = plan(g, step);
    p.intent.operationId = childId(step);
    p.intent.channel = "mcp";
    p.intent.operation = step === 1 ? "remove-only" : "add-only";
    if (step === 2)
      p.intent.targets = [
        { id: 14, tvdbId: 103, seasonNumber: 3, episodeNumber: 1 },
        { id: 15, tvdbId: 104, seasonNumber: 3, episodeNumber: 2 },
      ];
    p.changedIds = p.intent.targets.map((x) => x.id);
    p.modeStep = {
      reviewId,
      step,
      decisionDigest: fence.digest,
      beforeObservationDigest:
        prior?.expectedObservationDigest ?? "d".repeat(64),
      priorOperationId: prior?.intent.operationId ?? null,
    };
    p.expectedObservationDigest = (step === 1 ? "b" : "c").repeat(64);
    return p;
  };
  const context = (p, stage = "child") => ({
    stage,
    seriesId: p.intent.seriesId,
    tvdbId: p.intent.tvdbId,
    reviewId,
    planDigest,
    step: p.modeStep.step,
    childId: p.intent.operationId,
    ...(stage === "child" ? { planHash: nativeEpisodeModePlanHash(p) } : {}),
  });
  const first = make(1),
    a = mint(context(first)),
    r1 = mint(context(first, "receipt"));
  assert.ok(a && r1);
  assert.equal(call("reserve", first, review).state, "invalid");
  assert.equal(call("reserve", first, r1).state, "invalid");
  assert.equal(call("reserve", first, singleton).state, "invalid");
  assert.equal(
    call("reserve", { ...first, changedIds: [12] }, a).state,
    "invalid",
  );
  assert.equal(call("reserve", first, a).state, "reserved");
  assert.equal(call("reserve", first, token).state, "denied");
  assert.equal(call("claim", first, token).state, "denied");
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "INSERT INTO oauth_prod_native_monitoring_episode_intents VALUES(?,?,?)",
          )
          .run(first.intent.operationId, "a".repeat(64), "b".repeat(64)),
      ),
    /IMMUTABLE/,
  );
  const c = call("claim", first, a);
  assert.equal(c.state, "claimed");
  assert.equal(
    call("admit", { plan: first, claimId: c.claimId }, r1).state,
    "invalid",
  );
  assert.equal(
    call("admit", { plan: first, claimId: c.claimId }, a).state,
    "admitted",
  );
  assert.equal(
    call("settle", { plan: first, claimId: c.claimId, outcome: "reported" }, a)
      .receipt.state,
    "reported",
  );
  const obs = {
    source,
    operationId: first.intent.operationId,
    revision: g.revision,
    observationDigest: first.expectedObservationDigest,
    observedAtMs: Date.now(),
  };
  assert.equal(call("reconcile", obs, token).state, "denied");
  assert.equal(call("reconcile", obs, singleton).state, "denied");
  assert.equal(call("reconcile", obs, r1).receipt.state, "change-observed");
  assert.equal(
    call("read", { operationId: first.intent.operationId }, r1).receipt.state,
    "change-observed",
  );
  assert.equal(
    call("undo-check", { source, operationId: first.intent.operationId }, token)
      .state,
    "denied",
  );
  const second = make(2, first),
    b = mint(context(second)),
    foreignChild = mint(context(second), foreign, "foreign");
  assert.ok(b && foreignChild);
  assert.equal(call("reserve", second, foreignChild).state, "denied");
  assert.equal(call("reserve", second, b).state, "reserved");
  const c2 = call("claim", second, b);
  assert.equal(c2.state, "claimed");
  assert.equal(
    call("admit", { plan: second, claimId: c2.claimId }, b).state,
    "admitted",
  );
  assert.equal(await store.revokeGrant(client, "mode", owner), true);
  assert.equal(
    call(
      "settle",
      { plan: second, claimId: c2.claimId, outcome: "reported" },
      foreignChild,
    ).state,
    "denied",
  );
  assert.equal(
    call(
      "settle",
      { plan: second, claimId: c2.claimId, outcome: "reported" },
      b,
    ).receipt.state,
    "outcome-unknown",
  );
  assert.equal(
    call("read", { operationId: second.intent.operationId }, b).state,
    "denied",
  );
  assert.equal(
    call("read", { operationId: second.intent.operationId }, token).receipt
      .state,
    "outcome-unknown",
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM oauth_prod_native_episode_mode_intents",
          )
          .get().n,
    ),
    2,
  );
});
