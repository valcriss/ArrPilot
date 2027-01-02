import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "./fictional-mfa-session.mjs";
import {
  readMonitoringRuleReviewAuthorityUnderLease,
  registerConfirmedMonitoringRuleUnderLease,
  replaceConfirmedMonitoringRuleUnderLease,
  captureMonitoringAutomationRequest,
  runMonitoringAutomationUnderLease,
  readMonitoringAutomationRuleUnderLease,
  cancelMonitoringAutomationRuleUnderLease,
} from "../dist/monitoring-automation-authority.mjs";
import assert from "node:assert/strict";
import { createHash, createSecretKey } from "node:crypto";
import { createProductionOAuthReadGrantStore } from "../dist/production-oauth-read-grant.mjs";
import {
  readActiveMovieMonitoringMaterialUnderLease,
  readActiveMovieAdditionMaterialUnderLease,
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
  captureMovieMonitoringRequest,
  runMovieMonitoringLedgerUnderLease,
  quarantineMovieMonitoringUnderLease,
} from "../dist/arr-movie-monitoring-ledger.mjs";
import {
  resetRestoredAccess,
  previewRestoreImpact,
} from "../src/local-recovery-impact.mjs";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555";
const owner = "owner",
  other = "other",
  token = Buffer.alloc(32, 7),
  otherToken = Buffer.alloc(32, 8);
const id = (n) => "aaaaaaaa-bbbb-4ccc-8ddd-" + String(n).padStart(12, "0");
async function fixture(t) {
  const dir = await mkdtemp(
      join(tmpdir(), "arrpilot-movie-monitoring-ledger-"),
    ),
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
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture',1)",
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
      "7.0.3.10918",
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
    const req = captureMovieMonitoringRequest(a, action, value, d);
    if (!req) return { state: "invalid" };
    try {
      return runMovieMonitoringLedgerUnderLease(file, req);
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
function plan(g, n = 1, tmdbId = 420) {
  return {
    intent: {
      operationId: id(n),
      source,
      activationId: g.activationId,
      writeEpoch: g.writeEpoch,
      revision: g.revision,
      channel: "web",
      nativeMovieId: tmdbId + 100,
      tmdbId,
      monitored: true,
      evidenceDigest: "a".repeat(64),
    },
    beforeMonitored: false,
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
        db.prepare("SELECT count(*) n FROM arr_movie_addition_grants").get().n,
    ),
    0,
  );
  assert.equal(
    f.call("reserve", { ...p, beforeMonitored: true }).state,
    "invalid",
  );
  assert.equal(
    f.call("reserve", { ...p, intent: { ...p.intent, nativeMovieId: 0 } })
      .state,
    "invalid",
  );
  const claim = begin(f, p);
  assert.equal(
    f.call("reserve", {
      ...plan(g, 9, 999),
      intent: {
        ...plan(g, 9, 999).intent,
        nativeMovieId: p.intent.nativeMovieId,
      },
    }).state,
    "conflict",
  );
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
  assert.equal(report.receipt.beforeMonitored, false);
  assert.equal(report.receipt.monitored, true);
  assert.equal(report.receipt.tmdbId, 420);
  assert.equal(report.receipt.nativeMovieId, 520);
  assert.equal(report.receipt.searchRequested, false);
  assert.equal(report.receipt.download, "not-verified");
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
        "SELECT state,reason FROM arr_movie_monitoring_events WHERE intent_id=? ORDER BY id",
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
            "UPDATE arr_movie_monitoring_intents SET evidence_digest=? WHERE id=?",
          )
          .run("c".repeat(64), p.intent.operationId),
      ),
    /IMMUTABLE_MOVIE_MONITORING_IDENTITY/,
  );
  assert.throws(
    () => f.sql((db) => db.exec("DELETE FROM arr_movie_monitoring_events")),
    /IMMUTABLE_MOVIE_MONITORING_EVENT/,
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
  assert.equal(quarantineMovieMonitoringUnderLease(f.file), 3);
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
        db.prepare("SELECT count(*) n FROM arr_movie_monitoring_grants").get()
          .n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT state FROM arr_movie_monitoring_intents WHERE id=?")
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
  const captured = captureMovieMonitoringRequest(owner, "reserve", p, token);
  p.intent.nativeMovieId = 99;
  p.beforeMonitored = true;
  try {
    assert.equal(
      runMovieMonitoringLedgerUnderLease(f.file, captured).receipt
        .nativeMovieId,
      520,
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

test("movie monitoring key capability is distinct from movie addition and bound to live source, epoch, digest and MFA session", async (t) => {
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
  assert.equal(readActiveMovieMonitoringMaterialUnderLease(...args), null);
  const g = f.grant();
  const b = readActiveMovieMonitoringMaterialUnderLease(...args);
  assert.equal(b.activationId, g.activationId);
  assert.equal(b.revision, g.revision);
  assert.equal(b.writeEpoch, g.writeEpoch);
  assert.equal(readActiveMovieAdditionMaterialUnderLease(...args), null);
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].movieMonitoringEnabled,
    true,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].movieAdditionEnabled,
    undefined,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, other)[0].movieMonitoringEnabled,
    undefined,
  );
  const key = readActiveMovieMonitoringMaterialUnderLease(
    ...args,
    g.revision,
    g.activationId,
    g.writeEpoch,
  );
  assert.equal(key?.toString(), "fictional-key");
  key.fill(0);
  assert.equal(
    readActiveMovieMonitoringMaterialUnderLease(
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
    readActiveMovieMonitoringMaterialUnderLease(...wrongDigest),
    null,
  );
  const foreign = [...args];
  foreign[1] = other;
  foreign[6] = otherToken;
  assert.equal(readActiveMovieMonitoringMaterialUnderLease(...foreign), null);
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
    readActiveMovieMonitoringMaterialUnderLease(
      ...args,
      g.revision,
      g.activationId,
      g.writeEpoch,
    ),
    null,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].movieMonitoringEnabled,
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
  return {
    ...plan(g, n, p.intent.tmdbId),
    intent: {
      ...plan(g, n, p.intent.tmdbId).intent,
      monitored: p.beforeMonitored,
    },
    beforeMonitored: p.intent.monitored,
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
            "DELETE FROM arr_movie_monitoring_reversals WHERE undo_intent_id=?",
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
    intent: { ...plan(otherGrant, 3).intent, monitored: false },
    beforeMonitored: true,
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

test("persistent movie rule review authority requires live MFA and exact grant, fences decisions from every actor", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    otherG = f.grant(other, otherToken);
  const q = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    target: { kind: "radarr-movie", nativeMovieId: 520, tmdbId: 420 },
  };
  const read = (query = q, a = owner, d = token) =>
    readMonitoringRuleReviewAuthorityUnderLease(f.file, a, query, d);
  const initial = read();
  assert.equal(initial.state, "review-authorized");
  assert.match(initial.decisionFence, /^[0-9a-f]{64}$/u);
  assert.deepEqual(read(), initial);
  assert.equal(read(q, other, otherToken).state, "not-authorized");
  assert.equal(
    read({ ...q, revision: "f".repeat(64) }).state,
    "not-authorized",
  );
  const p = plan(otherG, 601);
  p.intent.nativeMovieId = 521; // TMDB catches native identity changes
  assert.equal(f.call("reserve", p, other, otherToken).state, "reserved");
  assert.equal(read().state, "not-authorized");
  const claim = f.call("claim", p, other, otherToken);
  assert.equal(
    f.call(
      "settle",
      { plan: p, claimId: claim.claimId, outcome: "refused" },
      other,
      otherToken,
    ).receipt.state,
    "refused",
  );
  const after = read();
  assert.equal(after.state, "review-authorized");
  assert.notEqual(after.decisionFence, initial.decisionFence);
  assert.equal(
    f.call("revoke", {
      source,
      activationId: g.activationId,
      revision: g.revision,
      expectedEpoch: g.writeEpoch,
    }).state,
    "revoked",
  );
  assert.equal(read().state, "not-authorized");
});

test("confirmed persistent movie rule is durable, duplicate/conflicting review denied, cancellation is local and restoration suspends", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    otherG = f.grant(other, otherToken);
  const q = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    target: { kind: "radarr-movie", nativeMovieId: 520, tmdbId: 420 },
  };
  const authority = () =>
    readMonitoringRuleReviewAuthorityUnderLease(f.file, owner, q, token);
  const sign = (overrides = {}) => {
    const now = Date.now();
    const base = {
      ruleId: id(701),
      creatorId: owner,
      channel: "web",
      ...q,
      reviewedAtMs: now,
      startAtMs: now + 60000,
      desiredMonitored: false,
      finalPolicy: { kind: "duration", durationMs: 120000 },
      initialMonitored: true,
      contextDigest: "c".repeat(64),
      decisionFence: authority().decisionFence,
      ...overrides,
    };
    return {
      ...base,
      reviewDigest: createHash("sha256")
        .update(JSON.stringify(["monitoring-rule-v1", base]))
        .digest("hex"),
    };
  };
  const register = (r, confirmedByUser = true, a = owner, d = token) =>
    registerConfirmedMonitoringRuleUnderLease(
      f.file,
      a,
      { rule: r, confirmedByUser },
      d,
    );
  const initial = sign();
  assert.equal(register(initial, false).state, "not-authorized");
  assert.equal(
    register({ ...initial, desiredMonitored: true }).state,
    "not-authorized",
  );
  assert.equal(
    register(initial, true, other, otherToken).state,
    "not-authorized",
  );
  const stale = sign({
    ruleId: id(702),
    reviewedAtMs: Date.now() - 121000,
    startAtMs: Date.now() + 60000,
  });
  assert.equal(register(stale).state, "not-authorized");
  const p = plan(otherG, 703);
  assert.equal(f.call("reserve", p, other, otherToken).state, "reserved");
  assert.equal(register(initial).state, "not-authorized");
  const claim = f.call("claim", p, other, otherToken);
  assert.equal(
    f.call(
      "settle",
      { plan: p, claimId: claim.claimId, outcome: "refused" },
      other,
      otherToken,
    ).receipt.state,
    "refused",
  );
  assert.equal(register(initial).state, "not-authorized");
  const fresh = sign();
  const saved = register(fresh);
  assert.equal(saved.state, "rule-recorded");
  assert.equal(saved.status, "scheduled");
  assert.equal(saved.finalPolicy.kind, "duration");
  assert.equal(register(fresh).state, "conflict");
  assert.equal(register(sign({ ruleId: id(704) })).state, "conflict");
  assert.equal(
    readMonitoringAutomationRuleUnderLease(
      f.file,
      other,
      fresh.ruleId,
      otherToken,
    ).state,
    "not-authorized",
  );
  assert.deepEqual(
    readMonitoringAutomationRuleUnderLease(f.file, owner, fresh.ruleId, token),
    saved,
  );
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "UPDATE arr_monitoring_automation_rules SET rule_json='{}' WHERE id=?",
          )
          .run(fresh.ruleId),
      ),
    /IMMUTABLE_MONITORING_AUTOMATION_RULE/u,
  );
  assert.equal(
    cancelMonitoringAutomationRuleUnderLease(
      f.file,
      other,
      fresh.ruleId,
      otherToken,
    ).state,
    "not-authorized",
  );
  assert.equal(
    cancelMonitoringAutomationRuleUnderLease(f.file, owner, fresh.ruleId, token)
      .status,
    "cancelled",
  );
  const second = sign({ ruleId: id(705) });
  assert.equal(register(second).status, "scheduled");
  assert.equal(
    previewRestoreImpact(f.file, "fixture", "plain", "fixture").reset
      .monitoringRulesSuspended,
    1,
  );
  resetRestoredAccess(f.file);
  const rows = f
    .sql((db) =>
      db
        .prepare(
          "SELECT id,status,reason,next_check_ms FROM arr_monitoring_automation_rules ORDER BY id",
        )
        .all(),
    )
    .map((x) => ({ ...x }));
  assert.deepEqual(rows, [
    {
      id: fresh.ruleId,
      status: "cancelled",
      reason: "operator",
      next_check_ms: null,
    },
    {
      id: second.ruleId,
      status: "suspended",
      reason: "restored",
      next_check_ms: null,
    },
  ]);
  const events = f
    .sql((db) =>
      db
        .prepare(
          "SELECT rule_id,status,reason,origin FROM arr_monitoring_automation_events ORDER BY id",
        )
        .all(),
    )
    .map((x) => ({ ...x }));
  assert.deepEqual(events, [
    {
      rule_id: fresh.ruleId,
      status: "scheduled",
      reason: "confirmed",
      origin: "actor",
    },
    {
      rule_id: fresh.ruleId,
      status: "cancelled",
      reason: "operator",
      origin: "actor",
    },
    {
      rule_id: second.ruleId,
      status: "scheduled",
      reason: "confirmed",
      origin: "actor",
    },
    {
      rule_id: second.ruleId,
      status: "suspended",
      reason: "restored",
      origin: "system",
    },
  ]);
});

test("owner list is source-bound and pause never restores; maintenance is authoritative before admission", async (t) => {
  const {
    listMonitoringAutomationRulesUnderLease,
    pauseMonitoringAutomationRuleUnderLease,
  } = await import("../dist/monitoring-automation-authority.mjs");
  const {
    captureMonitoringAutomationWorkerRequest,
    runMonitoringAutomationWorkerUnderLease,
  } = await import("../dist/monitoring-automation-worker.mjs");
  const f = await fixture(t),
    g = f.grant(),
    now = Date.now(),
    target = { kind: "radarr-movie", nativeMovieId: 81, tmdbId: 420 };
  const binding = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    target,
  };
  const auth = readMonitoringRuleReviewAuthorityUnderLease(
    f.file,
    owner,
    binding,
    token,
  );
  const base = {
    ruleId: id(1005),
    creatorId: owner,
    channel: "web",
    ...binding,
    reviewedAtMs: now,
    startAtMs: now,
    desiredMonitored: false,
    finalPolicy: { kind: "none" },
    initialMonitored: true,
    contextDigest: "c".repeat(64),
    decisionFence: auth.decisionFence,
  };
  const rule = {
    ...base,
    reviewDigest: createHash("sha256")
      .update(JSON.stringify(["monitoring-rule-v1", base]))
      .digest("hex"),
  };
  assert.equal(
    registerConfirmedMonitoringRuleUnderLease(
      f.file,
      owner,
      { rule, confirmedByUser: true },
      token,
    ).status,
    "scheduled",
  );
  const q = { source, targetKind: "radarr-movie", limit: 10, before: null };
  assert.equal(
    listMonitoringAutomationRulesUnderLease(f.file, owner, q, token).entries
      .length,
    1,
  );

  assert.deepEqual(
    listMonitoringAutomationRulesUnderLease(f.file, owner, q, token).counts,
    { scheduled: 1, suspended: 0, completed: 0, cancelled: 0 },
  );
  assert.deepEqual(
    listMonitoringAutomationRulesUnderLease(f.file, other, q, otherToken)
      .counts,
    { scheduled: 0, suspended: 0, completed: 0, cancelled: 0 },
  );
  assert.equal(
    listMonitoringAutomationRulesUnderLease(f.file, other, q, otherToken)
      .entries.length,
    0,
  );
  assert.equal(
    listMonitoringAutomationRulesUnderLease(
      f.file,
      owner,
      { ...q, targetKind: "sonarr-series" },
      token,
    ).entries.length,
    0,
  );
  f.sql((db) =>
    db
      .prepare(
        "INSERT INTO arr_scheduler_maintenance_windows(id,instance_id,creator_id,created_at_ms,starts_at_ms,duration_ms,repeat_ms,ends_at_ms) VALUES(?,?,?,?,?,60000,0,?)",
      )
      .run(id(1010), source, owner, now - 1000, now, now + 60000),
  );
  const result = runMonitoringAutomationWorkerUnderLease(
    f.file,
    captureMonitoringAutomationWorkerRequest("claim-due", {}),
  );
  assert.deepEqual(result, { state: "deferred", reason: "maintenance" });
  assert.equal(
    pauseMonitoringAutomationRuleUnderLease(
      f.file,
      other,
      rule.ruleId,
      otherToken,
    ).state,
    "not-authorized",
  );
  const paused = pauseMonitoringAutomationRuleUnderLease(
    f.file,
    owner,
    rule.ruleId,
    token,
  );
  assert.equal(paused.status, "suspended");
  assert.equal(paused.reason, "operator-pause");
  assert.equal(paused.runs[0].reason, "maintenance");
  const future = {
    ...base,
    ruleId: id(1011),
    reviewedAtMs: Date.now(),
    startAtMs: Date.now() + 60000,
  };
  const proposed = {
    ...future,
    reviewDigest: createHash("sha256")
      .update(JSON.stringify(["monitoring-rule-v1", future]))
      .digest("hex"),
  };
  assert.equal(
    replaceConfirmedMonitoringRuleUnderLease(
      f.file,
      owner,
      {
        rule: proposed,
        previous: {
          ruleId: paused.ruleId,
          status: paused.status,
          updatedAtMs: paused.updatedAtMs,
        },
        confirmedByUser: true,
      },
      token,
    ).state,
    "conflict",
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM arr_movie_monitoring_intents")
          .get().n,
    ),
    0,
  );
});
test("monitoring worker: no session, exact single native child and duration restore, immutable claims", async (t) => {
  const {
    captureMonitoringAutomationWorkerRequest,
    runMonitoringAutomationWorkerUnderLease,
    readMonitoringAutomationWorkerKeyUnderLease,
  } = await import("../dist/monitoring-automation-worker.mjs");
  const f = await fixture(t),
    g = f.grant();
  const target = { kind: "radarr-movie", nativeMovieId: 81, tmdbId: 420 };
  const binding = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    target,
  };
  const authority = readMonitoringRuleReviewAuthorityUnderLease(
    f.file,
    owner,
    binding,
    token,
  );
  assert.equal(authority.state, "review-authorized");
  const now = Date.now();
  const base = {
    ruleId: id(1000),
    creatorId: owner,
    channel: "web",
    ...binding,
    reviewedAtMs: now,
    startAtMs: now,
    desiredMonitored: false,
    finalPolicy: { kind: "duration", durationMs: 60000 },
    initialMonitored: true,
    contextDigest: "c".repeat(64),
    decisionFence: authority.decisionFence,
  };
  const rule = {
    ...base,
    reviewDigest: createHash("sha256")
      .update(JSON.stringify(["monitoring-rule-v1", base]))
      .digest("hex"),
  };
  assert.equal(
    registerConfirmedMonitoringRuleUnderLease(
      f.file,
      owner,
      { rule, confirmedByUser: true },
      token,
    ).status,
    "scheduled",
  );
  // No session exists during scheduler execution; only durable approval and current MFA account/grant.
  f.sql((db) => db.exec("DELETE FROM web_sessions"));
  const call = (action, value = {}) => {
    const req = captureMonitoringAutomationWorkerRequest(action, value);
    return req
      ? runMonitoringAutomationWorkerUnderLease(f.file, req)
      : { state: "invalid" };
  };
  const prepare = (claim, monitored) => ({
    runId: claim.runId,
    claimId: claim.claimId,
    observation: {
      ...binding,
      monitored,
      contextDigest: rule.contextDigest,
      decisionFence: rule.decisionFence,
      condition: "not-applicable",
    },
    evidenceDigest: "d".repeat(64),
    expectedObservationDigest: "e".repeat(64),
  });
  const start = call("claim-due");
  assert.equal(start.state, "claimed");
  assert.equal(start.phase.phase, "start");
  assert.equal(call("claim-due").state, "idle");
  const p = prepare(start, true),
    c = { runId: start.runId, claimId: start.claimId };
  assert.equal(
    call("preflight", { ...c, claimId: id(77) }).state,
    "not-authorized",
  );
  assert.equal(call("preflight", c).state, "authorized");
  const env = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 12)]]),
  );
  const digest = createHash("sha256").update("fictional-key").digest();
  const open = (str, context) => env.open(str, context);
  assert.equal(
    readMonitoringAutomationWorkerKeyUnderLease(
      f.file,
      c,
      "https://wrong.invalid",
      "127.0.0.1",
      digest,
      open,
    ),
    null,
  );
  const key = readMonitoringAutomationWorkerKeyUnderLease(
    f.file,
    c,
    "https://fixture.invalid",
    "127.0.0.1",
    digest,
    open,
  );
  assert.equal(key?.toString("ascii"), "fictional-key");
  key?.fill(0);
  assert.equal(
    call("reserve", {
      ...p,
      observation: { ...p.observation, monitored: false },
    }).state,
    "not-authorized",
  );
  const reserved = call("reserve", p);
  assert.equal(reserved.state, "reserved");
  assert.equal(call("reserve", p).state, "not-authorized");
  assert.equal(call("admit", p).state, "admitted");
  assert.equal(call("admit", p).state, "not-authorized");
  assert.equal(call("settle", { ...c, outcome: "reported" }).state, "reported");
  assert.equal(
    call("observe", {
      ...c,
      observationDigest: p.expectedObservationDigest,
      observedAtMs: Date.now(),
    }).state,
    "observed",
  );
  assert.equal(call("claim-due").state, "idle");
  // Advance wall clock for the duration measured from observed start.
  const real = Date.now;
  const observed = f.sql(
    (db) =>
      db
        .prepare(
          "SELECT finished_at_ms AS t FROM arr_monitoring_automation_runs WHERE id=?",
        )
        .get(start.runId).t,
  );
  Date.now = () => observed + 60001;
  try {
    const restore = call("claim-due");
    assert.equal(restore.state, "claimed");
    assert.equal(restore.phase.phase, "restore");
    assert.equal(restore.phase.priorOperationId, reserved.operationId);
    const p2 = prepare(restore, false),
      c2 = { runId: restore.runId, claimId: restore.claimId };
    const child = call("reserve", p2);
    assert.equal(child.state, "reserved");
    assert.notEqual(child.operationId, reserved.operationId);
    assert.equal(call("admit", p2).state, "admitted");
    assert.equal(
      call("settle", { ...c2, outcome: "reported" }).state,
      "reported",
    );
    assert.equal(
      call("observe", {
        ...c2,
        observationDigest: p2.expectedObservationDigest,
        observedAtMs: Date.now(),
      }).state,
      "observed",
    );
    assert.equal(call("claim-due").state, "idle");
    assert.equal(
      f.sql(
        (db) =>
          db
            .prepare(
              "SELECT status FROM arr_monitoring_automation_rules WHERE id=?",
            )
            .get(rule.ruleId).status,
      ),
      "completed",
    );
    assert.equal(
      f.sql(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM arr_movie_monitoring_intents WHERE state='change-observed'",
            )
            .get().n,
      ),
      2,
    );
    assert.throws(
      () =>
        f.sql((db) =>
          db
            .prepare(
              "UPDATE arr_monitoring_automation_runs SET reason='fabricated' WHERE id=?",
            )
            .run(start.runId),
        ),
      /IMMUTABLE_MONITORING_AUTOMATION_RUN/u,
    );
  } finally {
    Date.now = real;
  }
});

test("confirmed revision atomically replaces an untouched schedule, preserves linked receipts and refuses conflicts", async (t) => {
  const f = await fixture(t),
    g = f.grant();
  const q = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    target: { kind: "radarr-movie", nativeMovieId: 520, tmdbId: 420 },
  };
  const read = (ruleId, actor = owner, credential = token) =>
    readMonitoringAutomationRuleUnderLease(f.file, actor, ruleId, credential);
  const sign = (num, overrides = {}) => {
    const now = Date.now();
    const base = {
      ruleId: id(num),
      creatorId: owner,
      channel: "web",
      ...q,
      reviewedAtMs: now,
      startAtMs: now + 60000,
      desiredMonitored: false,
      finalPolicy: { kind: "duration", durationMs: 120000 },
      initialMonitored: true,
      contextDigest: "c".repeat(64),
      decisionFence: readMonitoringRuleReviewAuthorityUnderLease(
        f.file,
        owner,
        q,
        token,
      ).decisionFence,
      ...overrides,
    };
    return {
      ...base,
      reviewDigest: createHash("sha256")
        .update(JSON.stringify(["monitoring-rule-v1", base]))
        .digest("hex"),
    };
  };
  const old = sign(810),
    first = registerConfirmedMonitoringRuleUnderLease(
      f.file,
      owner,
      { rule: old, confirmedByUser: true },
      token,
    );
  assert.equal(first.status, "scheduled");
  const next = sign(811, {
    startAtMs: old.startAtMs + 60000,
    finalPolicy: { kind: "duration", durationMs: 180000 },
  });
  const ref = {
    ruleId: old.ruleId,
    status: first.status,
    updatedAtMs: first.updatedAtMs,
  };
  const proposed = { rule: next, previous: ref, confirmedByUser: true };
  const replace = (raw = proposed, actor = owner, credential = token) =>
    replaceConfirmedMonitoringRuleUnderLease(f.file, actor, raw, credential);
  assert.equal(
    replace({ ...proposed, confirmedByUser: false }).state,
    "not-authorized",
  );
  assert.equal(replace(proposed, other, otherToken).state, "not-authorized");
  assert.equal(
    replace({
      ...proposed,
      previous: { ...ref, updatedAtMs: ref.updatedAtMs - 1 },
    }).state,
    "conflict",
  );
  assert.deepEqual(read(old.ruleId), first);
  assert.equal(read(next.ruleId).state, "not-authorized");
  // A failure after cancellation but before the link is inserted must roll back both rows.
  f.sql((db) =>
    db.exec(
      "CREATE TRIGGER revision_fixture_abort BEFORE INSERT ON arr_monitoring_automation_revisions BEGIN SELECT RAISE(ABORT,'REVISION_TEST_ABORT'); END;",
    ),
  );
  assert.throws(() => replace(), /REVISION_TEST_ABORT/u);
  f.sql((db) => db.exec("DROP TRIGGER revision_fixture_abort"));
  assert.deepEqual(read(old.ruleId), first);
  assert.equal(read(next.ruleId).state, "not-authorized");
  const captured = captureMonitoringAutomationRequest(
    owner,
    "replace",
    proposed,
    token,
  );
  assert.ok(captured);
  const replacement = runMonitoringAutomationUnderLease(f.file, captured);
  assert.equal(replacement.status, "scheduled");
  assert.equal(replacement.supersedes, old.ruleId);
  assert.equal(replacement.finalPolicy.durationMs, 180000);
  const superseded = read(old.ruleId);
  assert.equal(superseded.status, "cancelled");
  assert.equal(superseded.supersededBy, next.ruleId);
  assert.equal(superseded.finalPolicy.durationMs, 120000);
  assert.equal(read(next.ruleId, other, otherToken).state, "not-authorized");
  assert.equal(replace().state, "conflict");
  assert.throws(
    () =>
      f.sql((db) =>
        db
          .prepare(
            "DELETE FROM arr_monitoring_automation_revisions WHERE old_rule_id=?",
          )
          .run(old.ruleId),
      ),
    /IMMUTABLE_MONITORING_AUTOMATION_REVISION/u,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_monitoring_automation_rules WHERE status='scheduled'",
          )
          .get().n,
    ),
    1,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM arr_monitoring_automation_runs")
          .get().n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT count(*) AS n FROM arr_movie_monitoring_intents")
          .get().n,
    ),
    0,
  );
  const { pauseMonitoringAutomationRuleUnderLease } =
    await import("../dist/monitoring-automation-authority.mjs");
  const paused = pauseMonitoringAutomationRuleUnderLease(
    f.file,
    owner,
    next.ruleId,
    token,
  );
  assert.equal(paused.status, "suspended");
  const third = sign(812);
  const updated = replace({
    rule: third,
    previous: {
      ruleId: next.ruleId,
      status: "suspended",
      updatedAtMs: paused.updatedAtMs,
    },
    confirmedByUser: true,
  });
  assert.equal(updated.status, "scheduled");
  assert.equal(updated.supersedes, next.ruleId);
  assert.equal(read(next.ruleId).supersedes, old.ruleId);
  assert.equal(read(next.ruleId).supersededBy, third.ruleId);
});

test("durable native OAuth movie monitoring is grant-bound at each writer transition, revocation settles unknown without replay", async (t) => {
  const f = await fixture(t),
    g = f.grant();
  const store = createProductionOAuthReadGrantStore(f.file, {
    issuer: "https://arrpilot.example.com",
    grantKey: createSecretKey(Buffer.alloc(32, 55)),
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
  const expiry = Math.floor(Date.now() / 1000) + 60;
  const signal = new globalThis.AbortController();
  const authority = store.nativeMonitoringAuthority(
    client,
    "native",
    owner,
    source,
    "movie-monitoring",
    expiry,
    signal.signal,
  );
  const foreign = store.nativeMonitoringAuthority(
    otherClient,
    "native-other",
    owner,
    source,
    "movie-monitoring",
    expiry,
    signal.signal,
  );
  assert.ok(authority);
  assert.ok(foreign);
  const call = (action, value, credential = authority) =>
    f.call(action, value, owner, credential);
  const p = plan(g, 501, 502);
  p.intent.channel = "mcp";
  const deniedWeb = plan(g, 503, 504);
  assert.equal(call("reserve", deniedWeb).state, "denied");
  assert.equal(call("access", { source }).state, "invalid");
  assert.equal(call("reserve", p).state, "reserved");
  assert.equal(call("reserve", p, foreign).state, "denied");
  assert.equal(call("reserve", p, token).state, "denied");
  assert.equal(call("claim", p, foreign).state, "denied");
  assert.equal(call("claim", p, token).state, "denied");
  const claim = call("claim", p);
  assert.equal(claim.state, "claimed");
  const bound = { plan: p, claimId: claim.claimId };
  assert.equal(call("admit", bound, foreign).state, "denied");
  assert.equal(call("admit", bound).state, "admitted");
  assert.equal(
    call("settle", { ...bound, outcome: "reported" }, token).state,
    "denied",
  );
  assert.equal(
    call("settle", { ...bound, outcome: "reported" }).receipt.state,
    "reported",
  );
  const q = { source, operationId: p.intent.operationId };
  assert.equal(call("reconcile-check", q).state, "observation-ready");
  assert.equal(call("reconcile-check", q, foreign).state, "denied");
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
    call("read", { operationId: p.intent.operationId }).receipt.state,
    "change-observed",
  );
  assert.equal(
    call("read", { operationId: p.intent.operationId }, foreign).state,
    "denied",
  );
  assert.equal(call("undo-check", q).state, "undo-ready");
  assert.equal(call("undo-check", q, foreign).state, "denied");
  // New target, same grant. Revocation after admission cannot result in a
  // reported receipt or a second dispatch, but the original claim can settle.
  const next = plan(g, 505, 506);
  next.intent.channel = "mcp";
  assert.equal(call("reserve", next).state, "reserved");
  const nextClaim = call("claim", next);
  assert.equal(nextClaim.state, "claimed");
  const nextBound = { plan: next, claimId: nextClaim.claimId };
  assert.equal(call("admit", nextBound).state, "admitted");
  assert.equal(await store.revokeGrant(client, "native", owner), true);
  assert.equal(
    call("settle", { ...nextBound, outcome: "reported" }).receipt.state,
    "outcome-unknown",
  );
  assert.equal(call("reserve", next).state, "denied");
  assert.equal(
    call("read", { operationId: next.intent.operationId }).state,
    "denied",
  );
  assert.equal(
    f.call("read", { operationId: next.intent.operationId }).receipt.state,
    "outcome-unknown",
  );
  assert.equal(
    f.call("reconcile", {
      source,
      operationId: next.intent.operationId,
      revision: g.revision,
      observationDigest: next.expectedObservationDigest,
      observedAtMs: Date.now(),
    }).receipt.state,
    "change-observed",
  );
});
