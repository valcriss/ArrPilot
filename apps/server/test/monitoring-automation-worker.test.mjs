import { createServer } from "node:http";
import { once } from "node:events";
import { createActiveArrConnections } from "../dist/application/active-arr-connection.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { localPreviewFixture } from "./local-preview-fixture.mjs";
import { startArrHttpsDraftFixture } from "./arr-https-draft-fixture.mjs";
import { loadExternalSecretEnvelope } from "../dist/infrastructure/external-encryption-key.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedMovieMonitoringChannel } from "../dist/network/local-verified-radarr-movie-monitoring-channel.js";
import { createActiveMonitoringRuleReview } from "../dist/application/active-monitoring-rule-review.js";
import { createMonitoringAutomationWorker } from "../dist/application/monitoring-automation-worker.js";
import { createActiveMovieMonitoringExecution } from "../dist/application/active-movie-monitoring-execution.js";

const source = "arr-11111111-2222-4333-8444-555555555555";
async function fixture(t, lost, viaWeb = false, cutoff = false) {
  const cleanup = [];
  t.after(async () => {
    for (const work of cleanup.reverse()) await work();
  });
  const f = await localPreviewFixture(
    { after: (fn) => cleanup.push(fn) },
    { previousSessionLifetimeMs: 300000 },
  );
  const native = await startArrHttpsDraftFixture("radarr", {
    movieMonitoring: true,
    movieMonitoringUndo: !lost,
    movieMonitoringResponseLost: lost,
    movieMonitoringCutoff: cutoff,
  });
  cleanup.push(native.close);
  const vault = await loadExternalSecretEnvelope(f.env, "installation-v1", {
    privateFile: true,
  });
  const token = readWebSessionDigest(f.previous),
    activationId = randomUUID();
  f.withDb((db) => {
    db.exec("PRAGMA foreign_keys=ON");
    db.prepare(
      "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'radarr','Fixture monitor',1)",
    ).run(source);
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
    ).run(
      source,
      native.baseUrl,
      vault.seal(Buffer.from(native.apiKey), {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: source,
      }),
      "127.0.0.1",
      "7.0.3.10918",
      Date.now(),
      activationId,
    );
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
      f.adminId,
      source,
    );
  });
  let lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  cleanup.push(async () => {
    await lease.release();
    token.fill(0);
  });
  const access = await lease.runArrMovieMonitoringLedger(
    f.adminId,
    "access",
    { source },
    token,
  );
  assert.equal(access.state, "access");
  assert.equal(
    (
      await lease.runArrMovieMonitoringLedger(
        f.adminId,
        "grant",
        {
          source,
          activationId: access.activationId,
          revision: access.revision,
          expectedEpoch: access.writeEpoch,
        },
        token,
      )
    ).state,
    "granted",
  );
  const bound = native.bind(source);
  const approval = {
    find: (id) =>
      id === source
        ? {
            draftId: source,
            baseUrl: native.baseUrl,
            address: "127.0.0.1",
            keySha256: createHash("sha256").update(native.apiKey).digest("hex"),
          }
        : null,
    admit: bound.fixtureTransport.admit,
  };
  const options = () => ({
    store: lease,
    approval,
    openEnvelope: vault.open,
    connect: createLocalVerifiedArrChannel(native.ca),
    nativeQualified: () => true,
    qualityCutoffQualified: () => cutoff,
  });
  const worker = () =>
    createMonitoringAutomationWorker({
      ...options(),
      movieConnect: createLocalVerifiedMovieMonitoringChannel(native.ca),
    });
  const review = createActiveMonitoringRuleReview(options());
  const cap = {
    actor: f.adminId,
    scope: "fixture-rule",
    channel: "web",
    sessionDigest: token,
    permission: {
      signal: new globalThis.AbortController().signal,
      stillSignedIn: async () => true,
    },
  };
  const query = {
    source,
    target: { kind: "radarr-movie", nativeMovieId: 21, tmdbId: 401 },
    startAtMs: Date.now() + 1000,
    desiredMonitored: true,
    finalPolicy: lost
      ? { kind: "none" }
      : cutoff
        ? {
            kind: "condition",
            condition: { kind: "movie-profile-cutoff" },
            pollMs: 900000,
          }
        : { kind: "duration", durationMs: 60000 },
  };
  let reviewed, confirmed;
  if (viaWeb) {
    let routes;
    const server = createServer((req, res) => void routes(req, res));
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await listening;
    cleanup.push(async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    });
    const port = server.address().port,
      origin = "http://127.0.0.1:" + port,
      cookie = "arrpilot-dev-session=" + f.previous;
    routes = createLocalWebLoginRoutes({
      port,
      privateSourceSetup: true,
      activeConnections: createActiveArrConnections({
        ...options(),
        monitoringAutomationAvailable: () => true,
        monitoringQualityCutoffAvailable: () => cutoff,
      }),
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => undefined,
      },
      resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
      drafts: { list: lease.listArrDrafts, create: async () => null },
    });
    const csrf = (
      await (
        await globalThis.fetch(origin + "/api/v1/demo/instance-drafts", {
          headers: { cookie },
        })
      ).json()
    ).csrf;
    const send = (command, token = csrf) =>
      globalThis.fetch(origin + "/api/v1/local/active-arr-connections", {
        method: "POST",
        headers: {
          origin,
          cookie,
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": token,
        },
        body: JSON.stringify({
          action: "monitoring-rule",
          draftId: source,
          command,
        }),
      });
    assert.equal(
      (await send({ action: "prepare", query }, "invalid")).status,
      403,
    );
    reviewed = await (await send({ action: "prepare", query })).json();
    assert.equal(reviewed.state, "monitoring-rule-preview");
    const q = {
      source,
      targetKind: "radarr-movie",
      ruleId: reviewed.ruleId,
      proof: reviewed.proof,
      confirmedByUser: true,
    };
    assert.equal(
      (
        await send({
          action: "confirm",
          query: { ...q, confirmedByUser: false },
        })
      ).status,
      400,
    );
    confirmed = await (await send({ action: "confirm", query: q })).json();
    assert.equal(confirmed.state, "rule-recorded");
    assert.equal(
      (await (await send({ action: "confirm", query: q })).json()).state,
      "stale-review",
    );
    const list = await (
      await send({
        action: "list",
        query: { source, targetKind: "radarr-movie", limit: 10, before: null },
      })
    ).json();
    assert.equal(list.entries.length, 1);
    assert.equal(list.automationAvailable, true);
    assert.equal(list.qualityCutoffAvailable, cutoff);
    assert.equal(
      (
        await (
          await send({
            action: "pause",
            query: {
              source,
              targetKind: "radarr-movie",
              ruleId: confirmed.ruleId,
              confirmedByUser: true,
            },
          })
        ).json()
      ).status,
      "suspended",
    );
    assert.equal(
      (
        await (
          await send({
            action: "cancel",
            query: {
              source,
              targetKind: "radarr-movie",
              ruleId: confirmed.ruleId,
              confirmedByUser: true,
            },
          })
        ).json()
      ).status,
      "cancelled",
    );
  } else {
    reviewed = await review.prepare(cap, query);
    assert.equal(reviewed.state, "monitoring-rule-preview");
    assert.equal(native.countMovieMonitoringPuts(), 0);
    confirmed = await review.confirm(cap, {
      source,
      proof: reviewed.proof,
      confirmedByUser: true,
    });
  }
  assert.equal(confirmed.state, "rule-recorded");
  assert.equal(native.countMovieMonitoringPuts(), 0);
  f.withDb((db) => db.exec("DELETE FROM web_sessions"));
  const reopen = async () => {
    await lease.release();
    lease = await acquireStartupDatabase(f.file);
    assert.equal(lease.status, "verified");
  };
  const readRule = () =>
    f.withDb((db) =>
      db
        .prepare(
          "SELECT status,next_check_ms FROM arr_monitoring_automation_rules WHERE id=?",
        )
        .get(reviewed.ruleId),
    );
  return {
    f,
    native,
    token,
    review: reviewed,
    worker,
    reopen,
    readRule,
    options,
    cap,
  };
}
test("durable rule uses real pinned TLS and no web session; observes start, reopens SQLite and restores exact movie", async (t) => {
  const f = await fixture(t, false);
  const real = Date.now;
  let time = Math.max(real(), f.readRule().next_check_ms);
  Date.now = () => time;
  try {
    assert.equal((await f.worker().cycle()).state, "observed");
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    assert.equal(f.native.movieMonitoringSnapshot()[0].monitored, true);
    assert.equal(f.native.movieMonitoringSnapshot()[1].monitored, true);
    assert.equal((await f.worker().cycle()).state, "idle");
    await f.reopen();
    time = f.readRule().next_check_ms;
    assert.equal((await f.worker().cycle()).state, "observed");
    assert.equal(f.native.countMovieMonitoringPuts(), 2);
    assert.equal(f.native.movieMonitoringSnapshot()[0].monitored, false);
    assert.equal(f.native.movieMonitoringSnapshot()[1].monitored, true);
    assert.equal(f.readRule().status, "completed");
    assert.equal((await f.worker().cycle()).state, "idle");
  } finally {
    Date.now = real;
  }
});
test("lost native response suspends, reopen never retries, explicit fresh MFA GET reconciliation remains available", async (t) => {
  const f = await fixture(t, true);
  const real = Date.now;
  const time = Math.max(real(), f.readRule().next_check_ms);
  Date.now = () => time;
  try {
    assert.equal((await f.worker().cycle()).state, "unknown");
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    assert.equal(f.native.movieMonitoringSnapshot()[0].monitored, true);
    assert.equal(f.readRule().status, "suspended");
    await f.reopen();
    assert.equal((await f.worker().cycle()).state, "idle");
    // A real, distinct fresh fixture session is granted solely for explicit
    // interactive GET-only reconciliation. The worker did not fabricate it.
    f.f.withDb((db) =>
      db
        .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
        .run(
          "fresh-reconcile",
          f.f.adminId,
          f.token,
          time - 2000,
          time - 1000,
          time + 60000,
        ),
    );
    const exec = createActiveMovieMonitoringExecution({
      ...f.options(),
      monitorConnect: createLocalVerifiedMovieMonitoringChannel(f.native.ca),
    });
    const receipt = await exec.reconcileReceipt(f.cap, {
      source,
      operationId: f.review.startOperationId,
    });
    assert.equal(receipt.receipt?.state, "change-observed");
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    assert.equal(f.readRule().status, "suspended");
    assert.equal((await f.worker().cycle()).state, "idle");
  } finally {
    Date.now = real;
  }
});

test("authenticated Web rule API requires CSRF and explicit confirmation, owner list/pause/cancel issue no native PUT", async (t) => {
  const f = await fixture(t, false, true);
  assert.equal(f.readRule().status, "cancelled");
  assert.equal(f.native.countMovieMonitoringPuts(), 0);
});

test("quality cutoff rule uses real pinned TLS/SQLite: below cutoff defers, meets configured group restores, no session retained", async (t) => {
  const f = await fixture(t, false, false, true);
  assert.deepEqual(f.review.qualityTarget, {
    profileId: 11,
    cutoffId: 1001,
    cutoffResolved: true,
    basis: "configured-quality-order",
    state: "not-satisfied",
    customFormatsEvaluated: false,
    diskEvidence: "not-checked",
  });
  const real = Date.now;
  let time = Math.max(real(), f.readRule().next_check_ms);
  Date.now = () => time;
  try {
    assert.equal((await f.worker().cycle()).state, "observed");
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    f.native.setMovieMonitoringCutoffQuality(19);
    time = f.readRule().next_check_ms;
    assert.deepEqual(await f.worker().cycle(), {
      state: "deferred",
      reason: "condition-pending",
    });
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    f.native.setMovieMonitoringCutoffQuality(111);
    time = f.readRule().next_check_ms;
    assert.deepEqual(await f.worker().cycle(), {
      state: "deferred",
      reason: "condition-unverified",
    });
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    await f.reopen();
    f.native.setMovieMonitoringCutoffQuality(3);
    time = f.readRule().next_check_ms;
    assert.equal((await f.worker().cycle()).state, "observed");
    assert.equal(f.native.countMovieMonitoringPuts(), 2);
    assert.equal(f.native.movieMonitoringSnapshot()[0].monitored, false);
    assert.equal(f.native.movieMonitoringSnapshot()[1].monitored, true);
    assert.equal(f.readRule().status, "completed");
    assert.equal((await f.worker().cycle()).state, "idle");
  } finally {
    Date.now = real;
  }
});
test("quality rule suspends on a profile revision change even if the native quality would meet cutoff", async (t) => {
  const f = await fixture(t, false, false, true);
  const real = Date.now;
  let time = Math.max(real(), f.readRule().next_check_ms);
  Date.now = () => time;
  try {
    assert.equal((await f.worker().cycle()).state, "observed");
    f.native.setMovieMonitoringCutoffQuality(3);
    f.native.changeMovieMonitoringCutoffProfile();
    time = f.readRule().next_check_ms;
    assert.deepEqual(await f.worker().cycle(), {
      state: "suspended",
      reason: "conflicting-context",
    });
    assert.equal(f.native.countMovieMonitoringPuts(), 1);
    assert.equal(f.readRule().status, "suspended");
    assert.equal((await f.worker().cycle()).state, "idle");
  } finally {
    Date.now = real;
  }
});
