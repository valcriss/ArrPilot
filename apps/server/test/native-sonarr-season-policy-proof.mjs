import { assertNativeSonarrPolicyOAuth } from "./native-sonarr-policy-oauth-proof.mjs";
import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { createActiveSeasonMonitoringPolicyExecution } from "../dist/application/active-season-monitoring-policy-execution.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";
import { createLocalVerifiedSeasonMonitoringPolicyChannel } from "../dist/network/local-verified-sonarr-season-monitoring-policy-channel.js";
import { createVerifiedSonarrSeasonMonitoringPolicyTransport } from "../dist/application/verified-sonarr-season-monitoring-policy.js";
import { metadataHost } from "./native-sonarr-metadata-fixture.mjs";
import { projectEpisodeMonitoringEvidence } from "../dist/application/sonarr-episode-monitoring-contract.js";
import {
  bindSonarrSeasonMonitoringPolicy,
  buildNativeSonarrSeasonMonitoringPolicy,
  expectedSonarrSeasonMonitoringPolicy,
  matchesSonarrSeasonMonitoringPolicyObservation,
  nativeSeasonMonitoringPolicyPayload,
} from "../dist/application/sonarr-season-monitoring-policy-contract.js";

// Only the hermetic native fixture, already registered synthetic series.
export async function assertNativeSonarrSeasonMonitoringPolicy(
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
    const e = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.ok(e);
    assert.equal(e.series.id, seriesId);
    assert.equal(e.series.tvdbId, tvdbId);
    return e;
  };
  const baseline = await observe();
  assert.equal(baseline.series.monitored, true);
  assert.ok(baseline.episodes.some((e) => e.monitored));
  assert.ok(baseline.episodes.some((e) => !e.monitored));
  const regular = baseline.series.seasons.find((s) => s.seasonNumber === 1),
    special = baseline.series.seasons.find((s) => s.seasonNumber === 0);
  assert.ok(regular && special);
  const address = "192.168.249.17",
    payload = (seasonNumber, monitored) => ({
      series: [{ id: seriesId, seasons: [{ seasonNumber, monitored }] }],
    });
  const expected = [
      payload(1, !regular.monitored),
      payload(1, regular.monitored),
      payload(0, !special.monitored),
      payload(0, special.monitored),
      payload(1, !regular.monitored),
      payload(1, regular.monitored),
      payload(1, !regular.monitored),
      payload(1, regular.monitored),
    ],
    writes = [];
  const server = createServer({ key, cert }, (req, res) => {
    void (async () => {
      if (
        req.headers.host !== metadataHost + ":" + server.address().port ||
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
        const reply = await api(req.url.slice("/compat/api/v3/".length));
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(reply));
        return;
      }
      if (req.method !== "POST" || req.url !== "/compat/api/v3/seasonpass") {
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
      const p = nativeSeasonMonitoringPolicyPayload.safeParse(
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
      const reply = await api("seasonpass", "POST", p.data, 202);
      assert.deepEqual(reply, {});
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
      "https://" + metadataHost + ":" + server.address().port + "/compat",
    transport = createVerifiedSonarrSeasonMonitoringPolicyTransport({
      admit: createArrPrivateTargetPolicy([
        {
          instanceId: binding.source,
          baseUrl: storedBaseUrl,
          addresses: [address],
        },
      ]),
      connect: createLocalVerifiedSeasonMonitoringPolicyChannel(ca),
      readKey: async (id, signal) =>
        id === binding.source && !signal.aborted ? Buffer.from(apiKey) : null,
    }),
    source = {
      kind: "Sonarr",
      instanceId: binding.source,
      storedBaseUrl,
      addresses: [address],
    },
    permission = {
      signal: globalThis.AbortSignal.timeout(180000),
      canContinue: async () => true,
    };
  try {
    async function change(before, n, monitored) {
      const draft = {
          ...binding,
          seriesId,
          tvdbId,
          operationId: randomUUID(),
          channel: "web",
          change: { seasonNumber: n, monitored, includeSpecials: n === 0 },
          evidenceDigest: "0".repeat(64),
        },
        review = bindSonarrSeasonMonitoringPolicy(draft, before);
      assert.ok(review?.changed);
      const intent = { ...draft, evidenceDigest: review.evidenceDigest };
      assert.deepEqual(
        buildNativeSonarrSeasonMonitoringPolicy(intent, before),
        { state: "ready", payload: payload(n, monitored) },
      );
      const send = transport(source, permission);
      assert.deepEqual(await send(intent, before), {
        state: "reported",
        seriesId,
      });
      assert.deepEqual(await send(intent, before), { state: "unknown" });
      const after = await observe();
      assert.equal(
        matchesSonarrSeasonMonitoringPolicyObservation(
          expectedSonarrSeasonMonitoringPolicy(intent, before),
          after,
        ),
        true,
      );
      assert.deepEqual(after, review.next);
      assert.deepEqual(after.episodes, before.episodes);
      return after;
    }
    const changed = await change(baseline, 1, !regular.monitored),
      restored = await change(changed, 1, regular.monitored);
    assert.deepEqual(restored, baseline);
    // Reuse the separately qualified global policy only in this isolated test
    // to prove a season flag cannot implicitly activate a disabled series.
    await api(
      "series/editor",
      "PUT",
      { seriesIds: [seriesId], monitored: false, moveFiles: false },
      202,
    );
    const disabled = await observe();
    assert.deepEqual(disabled, {
      ...baseline,
      series: { ...baseline.series, monitored: false },
    });
    const changedSpecial = await change(disabled, 0, !special.monitored),
      restoredSpecial = await change(changedSpecial, 0, special.monitored);
    assert.deepEqual(restoredSpecial, disabled);
    assert.equal(changedSpecial.series.monitored, false);
    await api(
      "series/editor",
      "PUT",
      { seriesIds: [seriesId], monitored: true, moveFiles: false },
      202,
    );
    assert.deepEqual(await observe(), baseline);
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
      beforeEnabled: regular.monitored,
    });
    assert.deepEqual(writes, expected);
    assert.deepEqual(await observe(), baseline);
    process.stdout.write(
      "Pinned Sonarr season flag proof: real TLS exact seasonpass POST, only requested season flag changed, existing episode flags unchanged, S00 explicit, global disable preserved, independent GET, baseline restored; no search or move.\n",
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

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
  beforeEnabled,
}) {
  assert.ok(databaseFile);
  const actor = "native-season-policy-owner",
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
      ).run(actor, "season-policy@example.invalid");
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
    const access = await lease.runArrSeasonMonitoringPolicyLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrSeasonMonitoringPolicyLedger(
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
    assert.equal(
      (
        await lease.runArrSeriesMonitoringPolicyLedger(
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
      createActiveSeasonMonitoringPolicyExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedSeasonMonitoringPolicyChannel(ca),
        nativeQualified: () => true,
      });
    let exec = make();
    const cap = {
      actor,
      scope: "native-season-policy-proof",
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
      change: {
        seasonNumber: 1,
        monitored: !beforeEnabled,
        includeSpecials: false,
      },
    });
    assert.equal(review.state, "season-policy-review");
    assert.equal(review.before.seriesMonitored, true);
    assert.equal(review.after.seriesMonitored, true);
    assert.equal(review.before.seasonConfigured, beforeEnabled);
    assert.equal(review.after.seasonConfigured, !beforeEnabled);
    assert.equal(review.before.monitorNewItems, review.after.monitorNewItems);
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
    assert.equal(inverse.state, "season-policy-undo-review");
    assert.deepEqual(inverse.change, {
      seasonNumber: 1,
      monitored: beforeEnabled,
      includeSpecials: false,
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
    assert.equal(history.state, "season-policy-history");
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
      operation: "season-policy",
      change: {
        seasonNumber: 1,
        monitored: !beforeEnabled,
        includeSpecials: false,
      },
      undoChange: {
        seasonNumber: 1,
        monitored: beforeEnabled,
        includeSpecials: false,
      },
      writes,
    });
    assert.equal(writes.length, 8);
    process.stdout.write(
      "Durable Sonarr season flag: independent Web and production OAuth grant credentials through pinned Sonarr, real native lost response, SQLite reopen, GET-only reconciliation, explicit inverse, immutable history, no replay.\n",
    );
  } finally {
    if (lease?.status === "verified") await lease.release();
    token.fill(0);
  }
}
