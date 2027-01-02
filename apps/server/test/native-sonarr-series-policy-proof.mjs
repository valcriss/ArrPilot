import { assertNativeSonarrPolicyOAuth } from "./native-sonarr-policy-oauth-proof.mjs";
import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import { createActiveMonitoringRuleReview } from "../dist/application/active-monitoring-rule-review.js";
import { createMonitoringAutomationWorker } from "../dist/application/monitoring-automation-worker.js";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { createActiveSeriesMonitoringPolicyExecution } from "../dist/application/active-series-monitoring-policy-execution.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";
import { createLocalVerifiedSeriesMonitoringPolicyChannel } from "../dist/network/local-verified-sonarr-series-monitoring-policy-channel.js";
import { createVerifiedSonarrSeriesMonitoringPolicyTransport } from "../dist/application/verified-sonarr-series-monitoring-policy.js";
import { metadataHost } from "./native-sonarr-metadata-fixture.mjs";
import { projectEpisodeMonitoringEvidence } from "../dist/application/sonarr-episode-monitoring-contract.js";
import {
  bindSonarrSeriesMonitoringPolicy,
  buildNativeSonarrSeriesMonitoringPolicy,
  expectedSonarrSeriesMonitoringPolicy,
  matchesSonarrSeriesMonitoringPolicyObservation,
  nativeSeriesMonitoringPolicyPayload,
} from "../dist/application/sonarr-series-monitoring-policy-contract.js";

// Called only by native-sonarr-addition-proof.mjs after loopback-only
// isolation is established. Never forward a user-supplied route or payload.
export async function assertNativeSonarrSeriesMonitoringPolicy(
  api,
  seriesId,
  tvdbId,
  { apiKey, key, cert, ca, databaseFile },
) {
  const binding = {
    source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
    activationId: randomUUID(),
    writeEpoch: randomUUID(),
    revision: "a".repeat(64),
  };
  const observe = async () => {
    const result = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.ok(result);
    assert.equal(result.series.id, seriesId);
    assert.equal(result.series.tvdbId, tvdbId);
    return result;
  };
  const baseline = await observe();
  assert.equal(baseline.series.monitored, true);
  assert.equal(baseline.series.monitorNewItems, "none");
  assert.ok(baseline.episodes.some((e) => e.monitored));
  assert.ok(baseline.episodes.some((e) => !e.monitored));
  const address = "192.168.249.17";
  const expected = [
    { seriesIds: [seriesId], monitored: false, moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "all", moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "none", moveFiles: false },
    { seriesIds: [seriesId], monitored: true, moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "all", moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "none", moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "all", moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "none", moveFiles: false },
    { seriesIds: [seriesId], monitored: false, moveFiles: false },
    { seriesIds: [seriesId], monitored: true, moveFiles: false },
  ];
  const writes = [];
  const server = createServer({ key, cert }, (req, res) => {
    void (async () => {
      const authority = metadataHost + ":" + server.address().port;
      if (
        req.headers.host !== authority ||
        req.headers["x-api-key"] !== apiKey
      ) {
        res.writeHead(403).end();
        return;
      }
      const readable = [
        "system/status",
        "series/" + seriesId,
        "episode?seriesId=" + seriesId,
      ];
      if (
        req.method === "GET" &&
        readable.some((path) => req.url === "/compat/api/v3/" + path)
      ) {
        const path = req.url.slice("/compat/api/v3/".length);
        const reply = await api(path);
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(reply));
        return;
      }
      if (req.method !== "PUT" || req.url !== "/compat/api/v3/series/editor") {
        res.writeHead(403).end();
        return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 256) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const p = nativeSeriesMonitoringPolicyPayload.safeParse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
      if (
        !p.success ||
        JSON.stringify(p.data) !== JSON.stringify(expected[writes.length])
      ) {
        res.writeHead(403).end();
        return;
      }
      writes.push(p.data);
      const reply = await api("series/editor", "PUT", p.data, 202);
      if (writes.length === 5) {
        res.destroy();
        return;
      }
      res
        .writeHead(202, { "Content-Type": "application/json" })
        .end(JSON.stringify(reply));
    })().catch(() => {
      if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
      else res.destroy();
    });
  });
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  const storedBaseUrl =
    "https://" + metadataHost + ":" + server.address().port + "/compat";
  const transport = createVerifiedSonarrSeriesMonitoringPolicyTransport({
    admit: createArrPrivateTargetPolicy([
      {
        instanceId: binding.source,
        baseUrl: storedBaseUrl,
        addresses: [address],
      },
    ]),
    connect: createLocalVerifiedSeriesMonitoringPolicyChannel(ca),
    readKey: async (id, signal) =>
      id === binding.source && !signal.aborted ? Buffer.from(apiKey) : null,
  });
  const source = {
    kind: "Sonarr",
    instanceId: binding.source,
    storedBaseUrl,
    addresses: [address],
  };
  const permission = {
    signal: globalThis.AbortSignal.timeout(180000),
    canContinue: async () => true,
  };
  try {
    async function change(before, change) {
      const draft = {
        ...binding,
        seriesId,
        tvdbId,
        operationId: randomUUID(),
        channel: "web",
        change,
        evidenceDigest: "0".repeat(64),
      };
      const review = bindSonarrSeriesMonitoringPolicy(draft, before);
      assert.ok(review?.changed);
      const intent = { ...draft, evidenceDigest: review.evidenceDigest };
      const command = buildNativeSonarrSeriesMonitoringPolicy(intent, before);
      assert.equal(command.state, "ready");
      assert.deepEqual(
        command.payload,
        change.kind === "series"
          ? {
              seriesIds: [seriesId],
              monitored: change.monitored,
              moveFiles: false,
            }
          : {
              seriesIds: [seriesId],
              monitorNewItems: change.monitorNewItems,
              moveFiles: false,
            },
      );
      const send = transport(source, permission);
      assert.deepEqual(await send(intent, before), {
        state: "reported",
        seriesId,
      });
      assert.deepEqual(await send(intent, before), { state: "unknown" });
      const after = await observe();
      assert.equal(
        matchesSonarrSeriesMonitoringPolicyObservation(
          expectedSonarrSeriesMonitoringPolicy(intent, before),
          after,
        ),
        true,
      );
      assert.deepEqual(after, review.next);
      return { after, review };
    }
    const disabled = await change(baseline, {
      kind: "series",
      monitored: false,
    });
    assert.equal(
      disabled.review.before.effectiveEpisodes,
      baseline.episodes.filter((e) => e.monitored).length,
    );
    assert.equal(disabled.review.after.effectiveEpisodes, 0);
    const future = await change(disabled.after, {
      kind: "future-seasons",
      monitorNewItems: "all",
    });
    assert.equal(future.after.series.monitored, false);
    assert.equal(future.review.after.effectiveEpisodes, 0);
    const restoredFuture = await change(future.after, {
      kind: "future-seasons",
      monitorNewItems: "none",
    });
    assert.deepEqual(restoredFuture.after, disabled.after);
    const enabled = await change(restoredFuture.after, {
      kind: "series",
      monitored: true,
    });
    assert.deepEqual(enabled.after, baseline);
    assert.deepEqual(writes, expected.slice(0, 4));
    await durable({
      apiKey,
      databaseFile,
      address,
      storedBaseUrl,
      ca,
      sourceId: binding.source,
      seriesId,
      tvdbId,
      writes,
    });
    assert.deepEqual(writes, expected);
    assert.deepEqual(await observe(), baseline);
    process.stdout.write(
      "Pinned Sonarr series/future policy proof: real TLS minimal exact series editor PUT, globally disabled effective flags, independent future policy, preserved season/episode/file/settings context, restored original state. No explicit search or file move.\n",
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

// Exercise the real MFA-bound SQLite path after the independent transport proof.
// A lost native response is reconciled with GET only after reopening, then the explicit inverse restores the original axis.
async function durable({
  apiKey,
  databaseFile,
  address,
  storedBaseUrl,
  ca,
  sourceId,
  seriesId,
  tvdbId,
  writes,
}) {
  assert.ok(databaseFile);
  const actor = "native-series-policy-owner",
    token = randomBytes(32),
    activationId = randomUUID();
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", randomBytes(32)]]),
  );
  let lease;
  try {
    await enableDatabaseWal(databaseFile);
    const db = new DatabaseSync(databaseFile);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      db.prepare(
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture policy',1)",
      ).run(sourceId);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        sourceId,
        storedBaseUrl,
        envelope.seal(Buffer.from(apiKey), {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: sourceId,
        }),
        address,
        "4.0.20.3014",
        Date.now(),
        activationId,
      );
      db.prepare(
        "INSERT INTO user_accounts(id,email_normalized,is_active,role_key,created_at) VALUES(?,?,1,'administrator',CURRENT_TIMESTAMP)",
      ).run(actor, "series-policy@example.invalid");
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,1,2,0)").run(
        actor + "-factor",
        actor,
        envelope.seal(randomBytes(20), {
          purpose: "totp",
          ownerId: actor,
          recordId: actor + "-factor",
        }),
      );
      const now = Date.now();
      seedFictionalPasswordCredential(db, actor, now - 3000);
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        actor + "-session",
        actor,
        token,
        now - 2000,
        now - 1000,
        now + 600000,
      );
      recordFictionalMfaSession(db, actor, actor + "-session");
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        actor,
        sourceId,
      );
    } finally {
      db.close();
    }
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    const access = await lease.runArrSeriesMonitoringPolicyLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrSeriesMonitoringPolicyLedger(
      actor,
      "grant",
      {
        source: sourceId,
        activationId: access.activationId,
        revision: access.revision,
        expectedEpoch: access.writeEpoch,
      },
      token,
    );
    assert.equal(grant.state, "granted");
    assert.equal(
      (
        await lease.runArrEpisodeMonitoringLedger(
          actor,
          "access",
          { source: sourceId },
          token,
        )
      ).enabled,
      false,
    );
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: storedBaseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const make = () =>
      createActiveSeriesMonitoringPolicyExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedSeriesMonitoringPolicyChannel(ca),
        nativeQualified: () => true,
      });
    let exec = make();
    const cap = {
      actor,
      scope: "native-series-policy-proof",
      channel: "web",
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const review = await exec.prepare(cap, {
      source: sourceId,
      seriesId,
      tvdbId,
      change: { kind: "future-seasons", monitorNewItems: "all" },
    });
    assert.equal(review.state, "series-policy-review");
    assert.equal(review.before.seriesMonitored, true);
    assert.equal(review.after.seriesMonitored, true);
    assert.equal(review.before.monitorNewItems, "none");
    assert.equal(review.after.monitorNewItems, "all");
    assert.equal(writes.length, 4);
    const q = { source: sourceId, proof: review.proof };
    const uncertain = await exec.execute(cap, q);
    assert.equal(uncertain.result.receipt.state, "outcome-unknown");
    assert.equal(writes.length, 5);
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = make();
    assert.deepEqual(await exec.execute(cap, q), { state: "not-submitted" });
    const rQuery = { source: sourceId, operationId: review.proof };
    assert.equal(
      (await exec.readReceipt(cap, rQuery)).receipt.state,
      "outcome-unknown",
    );
    const recovered = await exec.reconcileReceipt(cap, rQuery);
    assert.equal(recovered.receipt.state, "change-observed");
    assert.equal(writes.length, 5);
    const inverse = await exec.prepareUndo(cap, rQuery);
    assert.equal(inverse.state, "series-policy-undo-review");
    assert.deepEqual(inverse.change, {
      kind: "future-seasons",
      monitorNewItems: "none",
    });
    assert.equal(inverse.downloadCancellation, false);
    const undoQuery = { source: sourceId, proof: inverse.proof };
    assert.deepEqual(await exec.execute(cap, undoQuery), {
      state: "not-submitted",
    });
    assert.equal(writes.length, 5);
    const undone = await exec.executeUndo(cap, undoQuery);
    assert.equal(undone.result.receipt.state, "change-observed");
    assert.equal(writes.length, 6);
    assert.deepEqual(await exec.executeUndo(cap, undoQuery), {
      state: "not-submitted",
    });
    assert.deepEqual(await exec.prepareUndo(cap, rQuery), {
      state: "not-submitted",
    });
    const history = await exec.history(cap, {
      source: sourceId,
      limit: 10,
      before: null,
    });
    assert.equal(history.state, "series-policy-history");
    assert.deepEqual(
      history.entries.map((e) => [
        e.receipt.operationId,
        e.receipt.state,
        e.undoOf,
      ]),
      [
        [inverse.proof, "change-observed", review.proof],
        [review.proof, "change-observed", null],
      ],
    );
    await assertNativeSonarrPolicyOAuth({
      lease,
      execution: exec,
      actor,
      sessionDigest: token,
      source: sourceId,
      revision: access.revision,
      seriesId,
      tvdbId,
      operation: "series-policy",
      change: { kind: "future-seasons", monitorNewItems: "all" },
      undoChange: { kind: "future-seasons", monitorNewItems: "none" },
      writes,
    });
    assert.equal(writes.length, 8);
    const options = () => ({
      store: lease,
      approval,
      openEnvelope: envelope.open,
      connect: createLocalVerifiedArrChannel(ca),
      nativeQualified: () => true,
    });
    const rules = createActiveMonitoringRuleReview(options());
    const ruleReview = await rules.prepare(cap, {
      source: sourceId,
      target: { kind: "sonarr-series", seriesId, tvdbId },
      startAtMs: Date.now() + 1000,
      desiredMonitored: false,
      finalPolicy: { kind: "duration", durationMs: 60000 },
    });
    assert.equal(ruleReview.state, "monitoring-rule-preview");
    const saved = await rules.confirm(cap, {
      source: sourceId,
      proof: ruleReview.proof,
      confirmedByUser: true,
    });
    assert.equal(saved.state, "rule-recorded");
    const readRule = () => {
      const db = new DatabaseSync(databaseFile, { readOnly: true });
      try {
        return db
          .prepare(
            "SELECT status,next_check_ms FROM arr_monitoring_automation_rules WHERE id=?",
          )
          .get(saved.ruleId);
      } finally {
        db.close();
      }
    };
    const dbSession = new DatabaseSync(databaseFile);
    try {
      dbSession.prepare("DELETE FROM web_sessions WHERE user_id=?").run(actor);
    } finally {
      dbSession.close();
    }
    const worker = () =>
      createMonitoringAutomationWorker({
        ...options(),
        seriesConnect: createLocalVerifiedSeriesMonitoringPolicyChannel(ca),
      });
    const realClock = Date.now;
    let clock = Math.max(realClock(), readRule().next_check_ms);
    Date.now = () => clock;
    try {
      assert.equal((await worker().cycle()).state, "observed");
      assert.equal(writes.length, 9);
      assert.equal((await worker().cycle()).state, "idle");
      await lease.release();
      lease = await acquireStartupDatabase(databaseFile);
      assert.equal(lease.status, "verified");
      clock = readRule().next_check_ms;
      assert.equal((await worker().cycle()).state, "observed");
      assert.equal(readRule().status, "completed");
      assert.equal(writes.length, 10);
      assert.equal((await worker().cycle()).state, "idle");
    } finally {
      Date.now = realClock;
    }
    process.stdout.write(
      "Persistent Sonarr rule: exact native monitoring start/restore, no web session, SQLite reopen, independent observation, no replay or search.\n",
    );
    process.stdout.write(
      "Durable Sonarr policy: independent Web and production OAuth grant credentials through pinned Sonarr, real native lost response, SQLite reopen, GET-only reconciliation, explicit inverse, immutable history, no replay.\n",
    );
  } finally {
    if (lease?.status === "verified") await lease.release();
    token.fill(0);
  }
}
