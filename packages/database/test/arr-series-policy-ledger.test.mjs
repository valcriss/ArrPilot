import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "./fictional-mfa-session.mjs";
import { readMonitoringRuleReviewAuthorityUnderLease } from "../dist/monitoring-automation-authority.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  readActiveSeriesMonitoringPolicyMaterialUnderLease,
  readActiveEpisodeMonitoringMaterialUnderLease,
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
  captureSeriesMonitoringPolicyRequest,
  runSeriesMonitoringPolicyLedgerUnderLease,
  quarantineSeriesMonitoringPolicyUnderLease,
} from "../dist/arr-series-policy-ledger.mjs";
import {
  captureEpisodeMonitoringRequest,
  runEpisodeMonitoringLedgerUnderLease,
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
    const req = captureSeriesMonitoringPolicyRequest(a, action, value, d);
    if (!req) return { state: "invalid" };
    try {
      return runSeriesMonitoringPolicyLedgerUnderLease(file, req);
    } finally {
      req.token.fill(0);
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
      seriesId: tvdbId + 100,
      tvdbId,
      change: { kind: "series", monitored: true },
      evidenceDigest: "a".repeat(64),
    },
    beforeEnabled: false,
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
        db.prepare("SELECT count(*) n FROM arr_episode_monitoring_grants").get()
          .n,
    ),
    0,
  );
  assert.equal(
    f.call("reserve", { ...p, beforeEnabled: true }).state,
    "invalid",
  );
  assert.equal(
    f.call("reserve", { ...p, intent: { ...p.intent, seriesId: 0 } }).state,
    "invalid",
  );
  const claim = begin(f, p);
  assert.equal(
    f.call("reserve", {
      ...plan(g, 9, 999),
      intent: {
        ...plan(g, 9, 999).intent,
        seriesId: p.intent.seriesId,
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
  assert.equal(report.receipt.beforeEnabled, false);
  assert.equal(report.receipt.enabled, true);
  assert.equal(report.receipt.tvdbId, 420);
  assert.equal(report.receipt.seriesId, 520);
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
        "SELECT state,reason FROM arr_series_policy_events WHERE intent_id=? ORDER BY id",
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
            "UPDATE arr_series_policy_intents SET evidence_digest=? WHERE id=?",
          )
          .run("c".repeat(64), p.intent.operationId),
      ),
    /IMMUTABLE_SERIES_POLICY_IDENTITY/,
  );
  assert.throws(
    () => f.sql((db) => db.exec("DELETE FROM arr_series_policy_events")),
    /IMMUTABLE_SERIES_POLICY_EVENT/,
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
  assert.equal(quarantineSeriesMonitoringPolicyUnderLease(f.file), 3);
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
        db.prepare("SELECT count(*) n FROM arr_series_policy_grants").get().n,
    ),
    0,
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare("SELECT state FROM arr_series_policy_intents WHERE id=?")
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
  const captured = captureSeriesMonitoringPolicyRequest(
    owner,
    "reserve",
    p,
    token,
  );
  p.intent.seriesId = 99;
  p.intent.change.monitored = false;
  p.beforeEnabled = true;
  try {
    assert.equal(
      runSeriesMonitoringPolicyLedgerUnderLease(f.file, captured).receipt
        .seriesId,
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

test("series policy key capability is distinct from episode monitoring and bound to live source, epoch, digest and MFA session", async (t) => {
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
  assert.equal(
    readActiveSeriesMonitoringPolicyMaterialUnderLease(...args),
    null,
  );
  const g = f.grant();
  const b = readActiveSeriesMonitoringPolicyMaterialUnderLease(...args);
  assert.equal(b.activationId, g.activationId);
  assert.equal(b.revision, g.revision);
  assert.equal(b.writeEpoch, g.writeEpoch);
  assert.equal(readActiveEpisodeMonitoringMaterialUnderLease(...args), null);
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0]
      .seriesMonitoringPolicyEnabled,
    true,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0].episodeMonitoringEnabled,
    undefined,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, other)[0]
      .seriesMonitoringPolicyEnabled,
    undefined,
  );
  const key = readActiveSeriesMonitoringPolicyMaterialUnderLease(
    ...args,
    g.revision,
    g.activationId,
    g.writeEpoch,
  );
  assert.equal(key?.toString(), "fictional-key");
  key.fill(0);
  assert.equal(
    readActiveSeriesMonitoringPolicyMaterialUnderLease(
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
    readActiveSeriesMonitoringPolicyMaterialUnderLease(...wrongDigest),
    null,
  );
  const foreign = [...args];
  foreign[1] = other;
  foreign[6] = otherToken;
  assert.equal(
    readActiveSeriesMonitoringPolicyMaterialUnderLease(...foreign),
    null,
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
    readActiveSeriesMonitoringPolicyMaterialUnderLease(
      ...args,
      g.revision,
      g.activationId,
      g.writeEpoch,
    ),
    null,
  );
  assert.equal(
    listActiveArrSourcesUnderLease(f.file, owner)[0]
      .seriesMonitoringPolicyEnabled,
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
    ...plan(g, n, p.intent.tvdbId),
    intent: {
      ...plan(g, n, p.intent.tvdbId).intent,
      change:
        p.intent.change.kind === "series"
          ? { kind: "series", monitored: p.beforeEnabled }
          : {
              kind: "future-seasons",
              monitorNewItems: p.beforeEnabled ? "all" : "none",
            },
    },
    beforeEnabled:
      p.intent.change.kind === "series"
        ? p.intent.change.monitored
        : p.intent.change.monitorNewItems === "all",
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
            "DELETE FROM arr_series_policy_reversals WHERE undo_intent_id=?",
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
    intent: {
      ...plan(otherGrant, 3).intent,
      change: { kind: "series", monitored: false },
    },
    beforeEnabled: true,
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

function episode(f, action, raw, a = owner, d = token) {
  const req = captureEpisodeMonitoringRequest(a, action, raw, d);
  if (!req) return { state: "invalid" };
  try {
    return runEpisodeMonitoringLedgerUnderLease(f.file, req);
  } finally {
    req.token.fill(0);
  }
}
function episodeGrant(f, a = other, d = otherToken) {
  const access = episode(f, "access", { source }, a, d);
  const args = {
    source,
    activationId: access.activationId,
    revision: access.revision,
    expectedEpoch: access.writeEpoch,
  };
  const g = episode(f, "grant", args, a, d);
  assert.equal(g.state, "granted");
  return { ...args, writeEpoch: g.writeEpoch };
}
function episodePlan(g, n = 10) {
  return {
    intent: {
      operationId: id(n),
      source,
      activationId: g.activationId,
      writeEpoch: g.writeEpoch,
      revision: g.revision,
      channel: "web",
      seriesId: 520,
      tvdbId: 420,
      operation: "add-only",
      includeSpecials: false,
      targets: [{ id: 12, tvdbId: 600, seasonNumber: 1, episodeNumber: 1 }],
      evidenceDigest: "a".repeat(64),
    },
    expectedObservationDigest: "b".repeat(64),
    changedIds: [12],
  };
}

test("future policy is independently captured, and cross-capability reservations and inverse reviews fail closed", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    eg = episodeGrant(f),
    p = plan(g),
    e = episodePlan(eg);
  p.intent.change = { kind: "future-seasons", monitorNewItems: "all" };
  assert.equal(
    f.call("reserve", {
      ...p,
      intent: {
        ...p.intent,
        change: { kind: "series", monitored: true, monitorNewItems: "all" },
      },
    }).state,
    "invalid",
  );
  assert.equal(f.call("reserve", p).receipt.policyKind, "future-seasons");
  assert.equal(episode(f, "reserve", e, other, otherToken).state, "conflict");
  const c = f.call("claim", p);
  assert.equal(
    f.call("admit", { plan: p, claimId: c.claimId }).state,
    "admitted",
  );
  assert.equal(
    f.call("settle", { plan: p, claimId: c.claimId, outcome: "reported" })
      .receipt.enabled,
    true,
  );
  assert.deepEqual(
    f.call("reconcile-check", { source, operationId: p.intent.operationId })
      .intent.change,
    { kind: "future-seasons", monitorNewItems: "all" },
  );
  assert.equal(observe(f, p).receipt.state, "change-observed");
  assert.equal(
    f.call("undo-check", { source, operationId: p.intent.operationId }).state,
    "undo-ready",
  );
  assert.equal(episode(f, "reserve", e, other, otherToken).state, "reserved");
  assert.equal(f.call("reserve", plan(g, 2)).state, "conflict");
  const ec = episode(f, "claim", e, other, otherToken);
  assert.equal(
    episode(
      f,
      "settle",
      { plan: e, claimId: ec.claimId, outcome: "refused" },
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

test("mode read fence rejects unresolved policy from another actor and detects a refused policy decision with unchanged flags", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    e = episodeGrant(f);
  const p = plan(g, 401);
  const query = {
    source,
    activationId: e.activationId,
    writeEpoch: e.writeEpoch,
    revision: e.revision,
    seriesId: p.intent.seriesId,
    tvdbId: p.intent.tvdbId,
  };
  const get = () => episode(f, "mode-fence", query, other, otherToken);
  const initial = get();
  assert.equal(initial.state, "mode-fence");
  assert.equal(f.call("reserve", p).state, "reserved");
  assert.equal(get().state, "denied");
  const c = f.call("claim", p);
  assert.equal(c.state, "claimed");
  assert.equal(
    f.call("settle", { plan: p, claimId: c.claimId, outcome: "refused" })
      .receipt.state,
    "refused",
  );
  const next = get();
  assert.equal(next.state, "mode-fence");
  assert.notEqual(next.digest, initial.digest);
});

test("persistent Sonarr global rule review fence includes independent exact episode decisions", async (t) => {
  const f = await fixture(t),
    g = f.grant(),
    eg = episodeGrant(f);
  const q = {
    source,
    activationId: g.activationId,
    writeEpoch: g.writeEpoch,
    revision: g.revision,
    target: { kind: "sonarr-series", seriesId: 520, tvdbId: 420 },
  };
  const read = () =>
    readMonitoringRuleReviewAuthorityUnderLease(f.file, owner, q, token);
  const initial = read();
  assert.equal(initial.state, "review-authorized");
  const p = episodePlan(eg, 602);
  assert.equal(episode(f, "reserve", p, other, otherToken).state, "reserved");
  assert.equal(read().state, "not-authorized");
  const claim = episode(f, "claim", p, other, otherToken);
  assert.equal(
    episode(
      f,
      "settle",
      { plan: p, claimId: claim.claimId, outcome: "refused" },
      other,
      otherToken,
    ).receipt.state,
    "refused",
  );
  assert.notEqual(read().decisionFence, initial.decisionFence);
  f.sql((db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=1,hold_reason='restored' WHERE id=1",
      )
      .run(),
  );
  assert.equal(read().state, "not-authorized");
});

test("monitoring worker: concurrent episode writes blocked, restart quarantines admitted Sonarr child and cannot replay", async (t) => {
  const {
    registerConfirmedMonitoringRuleUnderLease,
    cancelMonitoringAutomationRuleUnderLease,
  } = await import("../dist/monitoring-automation-authority.mjs");
  const {
    captureMonitoringAutomationWorkerRequest,
    runMonitoringAutomationWorkerUnderLease,
    recoverMonitoringAutomationRunsUnderLease,
  } = await import("../dist/monitoring-automation-worker.mjs");
  const f = await fixture(t),
    g = f.grant(),
    eg = episodeGrant(f);
  const target = { kind: "sonarr-series", seriesId: 520, tvdbId: 420 };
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
  assert.equal(auth.state, "review-authorized");
  const now = Date.now();
  const base = {
    ruleId: id(1000),
    creatorId: owner,
    channel: "mcp",
    ...binding,
    reviewedAtMs: now,
    startAtMs: now,
    desiredMonitored: true,
    finalPolicy: { kind: "none" },
    initialMonitored: false,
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
  const call = (action, value = {}) => {
    const req = captureMonitoringAutomationWorkerRequest(action, value);
    return req
      ? runMonitoringAutomationWorkerUnderLease(f.file, req)
      : { state: "invalid" };
  };
  const start = call("claim-due");
  assert.equal(start.state, "claimed");
  assert.equal(
    cancelMonitoringAutomationRuleUnderLease(f.file, owner, rule.ruleId, token)
      .state,
    "not-authorized",
  );
  const c = { runId: start.runId, claimId: start.claimId };
  const p = {
    ...c,
    observation: {
      ...binding,
      monitored: false,
      contextDigest: rule.contextDigest,
      decisionFence: rule.decisionFence,
      condition: "not-applicable",
    },
    evidenceDigest: "d".repeat(64),
    expectedObservationDigest: "e".repeat(64),
  };
  const reserved = call("reserve", p);
  assert.equal(reserved.state, "reserved");
  assert.equal(
    episode(f, "reserve", episodePlan(eg, 1001), other, otherToken).state,
    "conflict",
  );
  assert.equal(call("admit", p).state, "admitted");
  // Process failure at admission: normal startup first quarantines ordinary
  // native receipts, then the scheduler run. Nothing may restart the child.
  quarantineSeriesMonitoringPolicyUnderLease(f.file);
  assert.equal(recoverMonitoringAutomationRunsUnderLease(f.file), 1);
  assert.equal(call("claim-due").state, "idle");
  assert.equal(
    call("settle", { ...c, outcome: "reported" }).state,
    "not-authorized",
  );
  const state = f.sql(
    (db) =>
      db
        .prepare("SELECT state FROM arr_series_policy_intents WHERE id=?")
        .get(reserved.operationId).state,
  );
  assert.equal(state, "outcome-unknown");
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT status FROM arr_monitoring_automation_rules WHERE id=?",
          )
          .get(rule.ruleId).status,
    ),
    "suspended",
  );
  assert.equal(
    f.sql(
      (db) =>
        db
          .prepare(
            "SELECT state FROM arr_monitoring_automation_runs WHERE id=?",
          )
          .get(start.runId).state,
    ),
    "unknown",
  );
  assert.equal(
    cancelMonitoringAutomationRuleUnderLease(f.file, owner, rule.ruleId, token)
      .status,
    "cancelled",
  );
});

test("production policy grant credentials isolate ledger attribution, undo, observation and revocation", async (t) => {
  const start = Date.now();
  t.mock.method(Date, "now", () => start);
  const f = await fixture(t);
  const g = f.grant();
  const sourceA = source,
    seriesEpoch = g.writeEpoch,
    activation = g.activationId,
    digestA = token;
  const seasonEpoch = "77777777-7777-4777-8777-777777777777";
  f.sql((db) =>
    db
      .prepare("INSERT INTO arr_season_policy_grants VALUES(?,?,?,?,?)")
      .run(owner, source, activation, seasonEpoch, start),
  );
  const { createSecretKey } = await import("node:crypto");
  const { createProductionOAuthReadGrantStore } =
    await import("../dist/production-oauth-read-grant.mjs");
  const store = createProductionOAuthReadGrantStore(f.file, {
    issuer: "https://arrpilot.example.com",
    grantKey: createSecretKey(Buffer.alloc(32, 54)),
    clock: () => start,
    enablePolicyWrite: true,
  });
  t.after(() => store.close());
  const client = "https://chatgpt.com/oauth/client.json",
    otherClient = "aprod-abcdefghijklmnop";
  const review = {
    [source]: {
      "series-policy": await store.policyConsentRevision(
        owner,
        source,
        "series-policy",
        token,
      ),
      "season-policy": await store.policyConsentRevision(
        owner,
        source,
        "season-policy",
        token,
      ),
    },
  };
  assert.match(review[source]["series-policy"], /^[a-f0-9]{64}$/u);
  assert.match(review[source]["season-policy"], /^[a-f0-9]{64}$/u);
  for (const [clientId, grantId] of [
    [client, "both"],
    [otherClient, "foreign"],
  ]) {
    assert.equal(
      await store.activate({
        clientId,
        grantId,
        accountId: owner,
        sessionDigest: token,
        scope: "library:read series:policy season:policy",
        sources: [source],
        revisions: { [source]: g.revision },
        policyRevisions: review,
      }),
      true,
    );
  }
  const signal = new globalThis.AbortController();
  const authority = (clientId, grantId, operation) =>
    store.nativePolicyAuthority(
      clientId,
      grantId,
      owner,
      source,
      operation,
      Math.floor(start / 1000) + 60,
      signal.signal,
    );
  const a = authority(client, "both", "series-policy"),
    b = authority(client, "both", "season-policy"),
    foreign = authority(otherClient, "foreign", "series-policy");
  assert.ok(a && b && foreign);
  const { readActiveSeasonMonitoringPolicyMaterialUnderLease } =
    await import("../dist/arr-active-connection.js");
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 12)]]),
  );
  const keyDigest = createHash("sha256").update("fictional-key").digest();
  const material = (family, credential, exactBinding = false) => {
    const read =
      family === "series"
        ? readActiveSeriesMonitoringPolicyMaterialUnderLease
        : readActiveSeasonMonitoringPolicyMaterialUnderLease;
    return read(
      f.file,
      owner,
      source,
      "https://fixture.invalid",
      "127.0.0.1",
      keyDigest,
      credential,
      envelope.open,
      ...(exactBinding
        ? [
            g.revision,
            activation,
            family === "series" ? seriesEpoch : seasonEpoch,
          ]
        : []),
    );
  };
  assert.deepEqual(material("series", a), {
    id: source,
    kind: "sonarr",
    baseUrl: "https://fixture.invalid",
    revision: g.revision,
    activationId: activation,
    writeEpoch: seriesEpoch,
  });
  assert.equal(material("series", b), null);
  assert.equal(material("season", a), null);
  const handed = material("season", b, true);
  assert.deepEqual(handed, Buffer.from("fictional-key"));
  handed.fill(0);

  const exact = { revision: g.revision },
    intent = "88888888-8888-4888-8888-888888888888";
  const {
    captureSeriesMonitoringPolicyRequest,
    runSeriesMonitoringPolicyLedgerUnderLease,
  } = await import("../dist/arr-series-policy-ledger.mjs");
  const {
    captureSeasonMonitoringPolicyRequest,
    runSeasonMonitoringPolicyLedgerUnderLease,
  } = await import("../dist/arr-season-policy-ledger.mjs");
  const call = (family, action, value, credential) => {
    const [capture, run] =
      family === "series"
        ? [
            captureSeriesMonitoringPolicyRequest,
            runSeriesMonitoringPolicyLedgerUnderLease,
          ]
        : [
            captureSeasonMonitoringPolicyRequest,
            runSeasonMonitoringPolicyLedgerUnderLease,
          ];
    const request = capture("owner", action, value, credential);
    if (!request) return { state: "invalid" };
    try {
      return run(f.file, request);
    } finally {
      if (request.token instanceof Uint8Array) request.token.fill(0);
    }
  };
  const makePlan = (id, revision, epoch, seriesId, change) => ({
    intent: {
      operationId: id,
      source: sourceA,
      activationId: activation,
      writeEpoch: epoch,
      revision,
      channel: "mcp",
      seriesId,
      tvdbId: seriesId + 1,
      change,
      evidenceDigest: "a".repeat(64),
    },
    expectedObservationDigest: "b".repeat(64),
    beforeEnabled: false,
  });
  const seasonExact = f.sql(
    (db) =>
      db
        .prepare(
          "SELECT binding_revision AS revision FROM oauth_prod_native_policy_bindings WHERE source_id=? AND operation=? LIMIT 1",
        )
        .get(sourceA, "season-policy").revision,
  );
  const seriesPlan = makePlan(intent, exact.revision, seriesEpoch, 100, {
    kind: "future-seasons",
    monitorNewItems: "all",
  });
  const seasonPlan = makePlan(
    "99999999-9999-4999-8999-999999999999",
    seasonExact,
    seasonEpoch,
    200,
    { seasonNumber: 0, monitored: true, includeSpecials: true },
  );
  assert.equal(
    call("series", "access", { source: sourceA }, a).state,
    "invalid",
  );
  assert.equal(call("series", "reserve", seriesPlan, b).state, "denied");
  assert.equal(call("series", "reserve", seriesPlan, a).state, "reserved");
  assert.equal(call("series", "reserve", seriesPlan, foreign).state, "denied");
  assert.equal(call("series", "reserve", seriesPlan, digestA).state, "denied");
  assert.equal(call("series", "reserve", seriesPlan, a).state, "replayed");
  assert.equal(call("series", "claim", seriesPlan, foreign).state, "denied");
  assert.equal(call("series", "claim", seriesPlan, digestA).state, "denied");
  const claim = call("series", "claim", seriesPlan, a);
  assert.equal(claim.state, "claimed");
  const admission = { plan: seriesPlan, claimId: claim.claimId };
  assert.equal(call("series", "admit", admission, foreign).state, "denied");
  assert.equal(call("series", "admit", admission, a).state, "admitted");
  assert.equal(call("series", "admit", admission, a).state, "denied");
  assert.equal(
    call("series", "read", { operationId: intent }, foreign).state,
    "denied",
  );
  assert.equal(
    call("series", "read", { operationId: intent }, a).state,
    "observed",
  );
  assert.equal(call("season", "reserve", seasonPlan, a).state, "denied");
  assert.equal(call("season", "reserve", seasonPlan, b).state, "reserved");
  const seasonClaim = call("season", "claim", seasonPlan, b);
  assert.equal(seasonClaim.state, "claimed");
  assert.equal(
    call(
      "season",
      "admit",
      { plan: seasonPlan, claimId: seasonClaim.claimId },
      b,
    ).state,
    "admitted",
  );
  assert.equal(
    call(
      "season",
      "settle",
      { plan: seasonPlan, claimId: seasonClaim.claimId, outcome: "reported" },
      b,
    ).receipt.state,
    "reported",
  );
  const observation = {
    source: sourceA,
    operationId: seasonPlan.intent.operationId,
    revision: seasonPlan.intent.revision,
    observationDigest: seasonPlan.expectedObservationDigest,
    observedAtMs: start,
  };
  assert.equal(
    call("season", "reconcile", observation, digestA).state,
    "denied",
  );
  assert.equal(
    call("season", "reconcile", observation, b).receipt.state,
    "change-observed",
  );
  assert.equal(
    call(
      "season",
      "undo-check",
      { source: sourceA, operationId: seasonPlan.intent.operationId },
      b,
    ).state,
    "undo-ready",
  );
  assert.equal(
    call(
      "season",
      "undo-check",
      { source: sourceA, operationId: seasonPlan.intent.operationId },
      digestA,
    ).state,
    "denied",
  );

  assert.equal(await store.revokeGrant(client, "both", owner), true);
  assert.equal(material("series", a), null);
  assert.equal(material("season", b, true), null);
  assert.equal(
    call("series", "settle", { ...admission, outcome: "reported" }, foreign)
      .state,
    "denied",
  );
  assert.equal(
    call("series", "settle", { ...admission, outcome: "reported" }, a).receipt
      .state,
    "outcome-unknown",
  );
  assert.equal(
    call("series", "read", { operationId: intent }, a).state,
    "denied",
  );
  assert.equal(
    call("series", "read", { operationId: intent }, digestA).receipt.state,
    "outcome-unknown",
  );
});
