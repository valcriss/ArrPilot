import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../../../packages/database/test/fictional-mfa-session.mjs";
import { createActiveEpisodeMonitoringBatch } from "../dist/application/active-episode-monitoring-batch.js";
import { episodeMonitoringBatchChildId } from "../dist/application/sonarr-episode-monitoring-batch-contract.js";
import assert from "node:assert/strict";
import process from "node:process";
import { Buffer } from "node:buffer";
import {
  createHash,
  createSecretKey,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { enableDatabaseWal } from "../../../packages/database/src/wal-maintenance.mjs";
import { createActiveEpisodeMonitoringExecution } from "../dist/application/active-episode-monitoring-execution.js";
import { createProductionEpisodeModeService } from "../dist/application/production-episode-mode-service.js";
import { sonarrModeChildId } from "../dist/application/sonarr-episode-mode-execution.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedEpisodeMonitoringChannel } from "../dist/network/local-verified-sonarr-episode-monitoring-channel.js";
import { metadataHost } from "./native-sonarr-metadata-fixture.mjs";

import {
  bindEpisodeMonitoringEvidence,
  buildNativeEpisodeMonitoring,
  nativeEpisodeMonitoringPayload,
  projectEpisodeMonitoringEvidence,
  projectNativeEpisodeMonitoringAcceptance,
  verifyEpisodeMonitoringObservation,
} from "../dist/application/sonarr-episode-monitoring-contract.js";

const binding = {
  source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
// Invoked solely inside the existing loopback-only synthetic metadata proof.
// Setup globally enables this disposable, dormant fixture with every season
// and episode still disabled. This is NOT a qualified user-facing operation.
export async function assertNativeSonarrEpisodeMonitoring(
  api,
  seriesId,
  tvdbId,
  durableFixture,
) {
  async function observe() {
    const s = await api("series/" + seriesId);
    const episodes = await api("episode?seriesId=" + seriesId);
    const evidence = projectEpisodeMonitoringEvidence(binding, s, episodes);
    assert.ok(evidence, "Strict complete native episode evidence");
    return { s, evidence };
  }
  const dormant = await observe();
  assert.equal(dormant.evidence.series.tvdbId, tvdbId);
  assert.equal(dormant.evidence.series.monitored, false);
  assert.ok(dormant.evidence.episodes.every((e) => !e.monitored && !e.hasFile));
  await api(
    "series/" + seriesId + "?moveFiles=false",
    "PUT",
    { ...dormant.s, monitored: true },
    202,
  );
  const initial = await observe();
  assert.deepEqual(
    initial.evidence,
    {
      ...dormant.evidence,
      series: { ...dormant.evidence.series, monitored: true },
    },
    "Synthetic setup must not alter any episode or season flags",
  );

  let counter = 0;
  async function change(before, operation, seasons) {
    const targets = before.episodes
      .filter((e) => seasons.includes(e.seasonNumber))
      .map(({ id, tvdbId, seasonNumber, episodeNumber }) => ({
        id,
        tvdbId,
        seasonNumber,
        episodeNumber,
      }));
    assert.equal(targets.length, seasons.length);
    const intent = {
      ...binding,
      operationId:
        "aaaaaaaa-bbbb-4ccc-8ddd-" + String(++counter).padStart(12, "0"),
      channel: "web",
      tvdbId,
      seriesId,
      operation,
      includeSpecials: seasons.includes(0),
      targets,
      evidenceDigest: "0".repeat(64),
    };
    const plan = bindEpisodeMonitoringEvidence(intent, before);
    assert.ok(plan);
    intent.evidenceDigest = plan.hash;
    const command = buildNativeEpisodeMonitoring(intent, before);
    assert.equal(command?.state, "ready");
    assert.deepEqual(
      command.payload.episodeIds,
      [...targets.map((t) => t.id)].sort((a, b) => a - b),
    );
    const reply = await api("episode/monitor", "PUT", command.payload, 202);
    assert.equal(
      projectNativeEpisodeMonitoringAcceptance(intent, before, 202, reply)
        .state,
      "reported",
    );
    const after = (await observe()).evidence;
    assert.equal(
      verifyEpisodeMonitoringObservation(intent, before, after).state,
      "change-observed",
      "Independent reads must agree exactly with requested episode flags and preserve all other evidence",
    );
    return after;
  }
  const added = await change(initial.evidence, "add-only", [1, 2]);
  assert.deepEqual(
    added.episodes
      .filter((e) => e.monitored)
      .map((e) => e.seasonNumber)
      .sort((a, b) => a - b),
    [1, 2],
  );
  const specials = await change(added, "add-only", [0]);
  assert.deepEqual(
    specials.episodes
      .filter((e) => e.monitored)
      .map((e) => e.seasonNumber)
      .sort((a, b) => a - b),
    [0, 1, 2],
  );
  const removed = await change(specials, "remove-only", [1]);
  assert.deepEqual(
    removed.episodes
      .filter((e) => e.monitored)
      .map((e) => e.seasonNumber)
      .sort((a, b) => a - b),
    [0, 2],
  );
  assert.deepEqual(removed.series, initial.evidence.series);
  if (durableFixture) {
    await assertNativeDurableEpisodeInverse({
      api,
      seriesId,
      tvdbId,
      baseline: removed,
      ...durableFixture,
    });
    if (durableFixture.modeDatabaseFile)
      await assertNativeDurableEpisodeMode({
        api,
        seriesId,
        tvdbId,
        baseline: removed,
        ...durableFixture,
        databaseFile: durableFixture.modeDatabaseFile,
      });
  }
  process.stdout.write(
    "Pinned Sonarr native proof: exact additive and removal episode flags, S00 explicit, unchanged seasons/future/file state.\n",
  );
}

const sourceId = binding.source,
  address = "192.168.249.17";

/** An allow-listed HTTPS façade of the freshly started synthetic Sonarr binary.
 * No general-purpose proxy or path chosen by the test client is forwarded. */
async function startNativeEpisodeAdapter({
  api,
  key,
  cert,
  apiKey,
  seriesId,
  changedId,
  sequence,
}) {
  const writes = [];
  const allowedRead = new Set([
    "system/status",
    "series/" + seriesId,
    "episode?seriesId=" + seriesId,
  ]);
  let server;
  async function handle(req, res) {
    const authority = metadataHost + ":" + server.address().port;
    if (
      req.headers.host !== authority ||
      req.headers["x-api-key"] !== apiKey ||
      !req.url?.startsWith("/compat/api/v3/")
    ) {
      res.writeHead(403).end();
      return;
    }
    const route = req.url.slice("/compat/api/v3/".length);
    if (req.method === "GET" && allowedRead.has(route)) {
      const result = await api(route);
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(result));
      return;
    }
    if (req.method !== "PUT" || route !== "episode/monitor") {
      res.writeHead(404).end();
      return;
    }
    const parts = [];
    let bytes = 0;
    for await (const part of req) {
      bytes += part.length;
      if (bytes > 256) {
        res.writeHead(413).end();
        return;
      }
      parts.push(part);
    }
    const p = nativeEpisodeMonitoringPayload.safeParse(
      JSON.parse(Buffer.concat(parts).toString("utf8")),
    );
    if (
      !p.success ||
      p.data.episodeIds.length !== 1 ||
      (sequence
        ? !sequence[writes.length] ||
          p.data.episodeIds[0] !== sequence[writes.length].id ||
          p.data.monitored !== sequence[writes.length].monitored
        : p.data.episodeIds[0] !== changedId || writes.length >= 2)
    ) {
      res.writeHead(403).end();
      return;
    }
    const lose = sequence?.[writes.length]?.lost === true;
    writes.push({ id: p.data.episodeIds[0], monitored: p.data.monitored });
    const result = await api("episode/monitor", "PUT", p.data, 202);
    if (lose) {
      res.destroy();
      return;
    }
    res
      .writeHead(202, { "Content-Type": "application/json" })
      .end(JSON.stringify(result));
  }
  server = createServer({ key, cert }, (req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
      else res.destroy();
    });
  });
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  return {
    baseUrl:
      "https://" + metadataHost + ":" + server.address().port + "/compat",
    writes: () => [...writes],
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
async function assertNativeDurableEpisodeInverse({
  api,
  apiKey,
  databaseFile,
  key,
  cert,
  ca,
  seriesId,
  tvdbId,
  baseline,
}) {
  assert.ok(databaseFile, "Fresh migrated SQLite fixture required");
  const changed = baseline.episodes.find(
    (e) => e.seasonNumber === 1 && !e.monitored,
  );
  const already = baseline.episodes.find(
    (e) => e.seasonNumber === 2 && e.monitored,
  );
  assert.ok(changed && already);
  const adapter = await startNativeEpisodeAdapter({
    api,
    key,
    cert,
    apiKey,
    seriesId,
    changedId: changed.id,
    sequence: [
      { id: changed.id, monitored: true },
      { id: changed.id, monitored: false },
      { id: changed.id, monitored: true },
      { id: changed.id, monitored: false, lost: true },
    ],
  });
  const actor = "native-episode-monitoring-owner",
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
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture monitor',1)",
      ).run(sourceId);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        sourceId,
        adapter.baseUrl,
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
      ).run(actor, "episode-monitor@example.invalid");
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
    const access = await lease.runArrEpisodeMonitoringLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrEpisodeMonitoringLedger(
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
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const makeExecution = () =>
      createActiveEpisodeMonitoringExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedEpisodeMonitoringChannel(ca),
        nativeQualified: () => true,
      });
    let exec = makeExecution();
    const cap = {
      actor,
      scope: "native-episode-monitoring-proof",
      channel: "web",
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const exact = { source: sourceId, seriesId, tvdbId };
    const review = await exec.prepare(cap, {
      ...exact,
      operation: "add-only",
      includeSpecials: false,
      positions: [changed, already].map((e) => ({
        seasonNumber: e.seasonNumber,
        episodeNumber: e.episodeNumber,
      })),
    });
    assert.equal(review.state, "episode-monitoring-review");
    assert.deepEqual(
      review.episodes.map((e) => [e.seasonNumber, e.before, e.after]),
      [
        [1, false, true],
        [2, true, true],
      ],
    );
    assert.deepEqual(adapter.writes(), []);
    const written = await exec.execute(cap, {
      source: sourceId,
      proof: review.proof,
    });
    assert.equal(written.result.receipt.state, "change-observed");
    assert.deepEqual(written.result.receipt.changedIds, [changed.id]);
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = makeExecution();
    const hQuery = { source: sourceId, limit: 10, before: null };
    const history = await exec.history(cap, hQuery);
    assert.equal(history.state, "episode-monitoring-history");
    assert.deepEqual(
      history.entries.map((e) => [
        e.receipt.operationId,
        e.receipt.state,
        e.undoOf,
      ]),
      [[review.proof, "change-observed", null]],
    );
    const inverse = await exec.prepareUndo(cap, {
      source: sourceId,
      operationId: review.proof,
    });
    assert.equal(inverse.state, "episode-monitoring-undo-review");
    assert.deepEqual(
      inverse.episodes.map((e) => [
        e.seasonNumber,
        e.episodeNumber,
        e.before,
        e.after,
      ]),
      [[changed.seasonNumber, changed.episodeNumber, true, false]],
    );
    assert.equal(inverse.downloadCancellation, false);
    assert.deepEqual(
      await exec.execute(cap, { source: sourceId, proof: inverse.proof }),
      { state: "not-submitted" },
    );
    assert.equal(adapter.writes().length, 1);
    const reversed = await exec.executeUndo(cap, {
      source: sourceId,
      proof: inverse.proof,
    });
    assert.equal(reversed.result.receipt.state, "change-observed");
    assert.deepEqual(reversed.result.receipt.changedIds, [changed.id]);
    assert.deepEqual(
      await exec.executeUndo(cap, { source: sourceId, proof: inverse.proof }),
      { state: "not-submitted" },
    );
    assert.deepEqual(
      await exec.prepareUndo(cap, {
        source: sourceId,
        operationId: review.proof,
      }),
      { state: "not-submitted" },
    );
    const verified = await exec.history(cap, hQuery);
    assert.deepEqual(
      verified.entries.map((e) => [e.receipt.operationId, e.undoOf]),
      [
        [inverse.proof, review.proof],
        [review.proof, null],
      ],
    );
    assert.ok(
      verified.entries.every(
        (e) => e.events.at(-1)?.state === "change-observed",
      ),
    );
    const final = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.deepEqual(
      final,
      baseline,
      "Inverse should restore exact originally observed state while preserving all unrelated positions and series configuration",
    );
    assert.deepEqual(adapter.writes(), [
      { id: changed.id, monitored: true },
      { id: changed.id, monitored: false },
    ]);
    const grants = await lease.openProductionOAuthReadGrants({
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(randomBytes(32)),
      enableMonitoringWrite: true,
    });
    try {
      const client = "arrpilot-manual-native-episode",
        otherClient = "arrpilot-manual-native-foreign";
      const revision = await grants.monitoringConsentRevision(
        actor,
        sourceId,
        token,
      );
      assert.ok(revision);
      const consent = (clientId, grantId) =>
        grants.activate({
          clientId,
          grantId,
          accountId: actor,
          sessionDigest: token,
          sources: [sourceId],
          revisions: { [sourceId]: access.revision },
          monitoringRevisions: { [sourceId]: revision },
          scope: "library:read monitoring:write",
        });
      assert.equal(await consent(client, "episode-native"), true);
      assert.equal(await consent(otherClient, "episode-foreign"), true);
      const expiry = Math.floor(Date.now() / 1000) + 240;
      const signal = globalThis.AbortSignal.timeout(240000);
      const nativeCap = async (clientId, grantId) => {
        const authority = await grants.nativeMonitoringAuthority(
          clientId,
          grantId,
          actor,
          sourceId,
          "episode-monitoring",
          expiry,
          signal,
        );
        assert.ok(authority);
        return {
          actor,
          scope: "library:read monitoring:write",
          channel: "mcp",
          productionAuthority: authority,
          permission: {
            signal,
            stillSignedIn: async () => !!(await grants.read(clientId, grantId)),
          },
        };
      };
      const native = await nativeCap(client, "episode-native"),
        foreign = await nativeCap(otherClient, "episode-foreign");
      const query = {
        ...exact,
        operation: "add-only",
        includeSpecials: false,
        positions: [
          {
            seasonNumber: changed.seasonNumber,
            episodeNumber: changed.episodeNumber,
          },
        ],
      };
      assert.deepEqual(
        await exec.prepare(native, {
          ...query,
          positions: [
            ...query.positions,
            {
              seasonNumber: already.seasonNumber,
              episodeNumber: already.episodeNumber,
            },
          ],
        }),
        { state: "not-submitted" },
      );
      const nativeReview = await exec.prepare(native, query);
      assert.equal(nativeReview.state, "episode-monitoring-review");
      assert.deepEqual(
        await exec.execute(foreign, {
          source: sourceId,
          proof: nativeReview.proof,
        }),
        { state: "not-submitted" },
      );
      assert.equal(adapter.writes().length, 2);
      const nativeWrite = await exec.execute(native, {
        source: sourceId,
        proof: nativeReview.proof,
      });
      assert.equal(nativeWrite.result.receipt.state, "change-observed");
      assert.deepEqual(nativeWrite.result.receipt.changedIds, [changed.id]);
      assert.deepEqual(
        await exec.readReceipt(foreign, {
          source: sourceId,
          operationId: nativeReview.proof,
        }),
        { state: "not-submitted" },
      );
      const nativeUndo = await exec.prepareUndo(native, {
        source: sourceId,
        operationId: nativeReview.proof,
      });
      assert.equal(nativeUndo.state, "episode-monitoring-undo-review");
      const lost = await exec.executeUndo(native, {
        source: sourceId,
        proof: nativeUndo.proof,
      });
      assert.equal(lost.result.receipt.state, "outcome-unknown");
      assert.equal(adapter.writes().length, 4);
      const reconciled = await exec.reconcileReceipt(native, {
        source: sourceId,
        operationId: nativeUndo.proof,
      });
      assert.equal(reconciled.receipt.state, "change-observed");
      assert.equal(adapter.writes().length, 4);
      assert.equal(
        await grants.revokeGrant(client, "episode-native", actor),
        true,
      );
      assert.deepEqual(await exec.inspect(native, exact), {
        state: "not-submitted",
      });
      const webReceipt = await exec.readReceipt(cap, {
        source: sourceId,
        operationId: nativeUndo.proof,
      });
      assert.equal(webReceipt.receipt.state, "change-observed");
      assert.deepEqual(
        projectEpisodeMonitoringEvidence(
          binding,
          await api("series/" + seriesId),
          await api("episode?seriesId=" + seriesId),
        ),
        baseline,
      );
      process.stdout.write(
        "Sonarr native monitoring: real TLS exact OAuth-grant-bound singleton, independent observation, inverse lost 202 and GET-only reconciliation, revocation and no replay.\n",
      );
    } finally {
      grants.close();
    }
    process.stdout.write(
      "Pinned Sonarr durable inverse proof: real TLS exact episode PUT, unchanged selected episode excluded, SQLite reopen, linked audit, explicit inverse, no replay and complete unchanged surrounding evidence.\n",
    );
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}
async function assertNativeDurableEpisodeMode({
  api,
  apiKey,
  databaseFile,
  key,
  cert,
  ca,
  seriesId,
  tvdbId,
  baseline,
}) {
  assert.ok(databaseFile, "Fresh migrated SQLite fixture required");
  const changed = baseline.episodes.find(
    (e) => e.seasonNumber === 1 && !e.monitored,
  );
  const already = baseline.episodes.find(
    (e) => e.seasonNumber === 2 && e.monitored,
  );
  assert.ok(changed && already);
  const adapter = await startNativeEpisodeAdapter({
    api,
    key,
    cert,
    apiKey,
    seriesId,
    sequence: [
      { id: already.id, monitored: false },
      { id: changed.id, monitored: true },
      { id: changed.id, monitored: false, lost: true },
      { id: already.id, monitored: true },
      // Independent production OAuth mode journey after the Web baseline is restored.
      { id: already.id, monitored: false },
      { id: changed.id, monitored: true },
      { id: changed.id, monitored: false, lost: true },
      { id: already.id, monitored: true },
    ],
  });
  const actor = "native-episode-mode-owner",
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
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture monitor',1)",
      ).run(sourceId);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        sourceId,
        adapter.baseUrl,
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
      ).run(actor, "episode-monitor@example.invalid");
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
    const access = await lease.runArrEpisodeMonitoringLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrEpisodeMonitoringLedger(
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
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const makeExecution = () =>
      createActiveEpisodeMonitoringExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedEpisodeMonitoringChannel(ca),
        nativeQualified: () => true,
      });
    let exec = makeExecution();
    const cap = {
      actor,
      scope: "native-episode-mode-proof",
      channel: "web",
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const exact = { source: sourceId, seriesId, tvdbId };
    const position = (e) => ({
      seasonNumber: e.seasonNumber,
      episodeNumber: e.episodeNumber,
    });
    const query = (e, strategy = "replacement") => ({
      ...exact,
      strategy,
      includeSpecials: false,
      mode: { kind: "custom", positions: [position(e)] },
    });
    const confirm = (r) => ({
      source: sourceId,
      reviewId: r.reviewId,
      planDigest: r.planDigest,
      confirmedByUser: true,
    });
    const first = await exec.prepareMode(cap, query(changed));
    assert.equal(first.state, "episode-mode-review", JSON.stringify(first));
    assert.deepEqual(
      first.changes.map((e) => [e.seasonNumber, e.before, e.after]),
      [
        [2, true, false],
        [1, false, true],
      ],
    );
    assert.equal(first.summary.untouchedSpecials, 1);
    assert.deepEqual(adapter.writes(), []);
    assert.deepEqual(
      await exec.execute(cap, {
        source: sourceId,
        proof: first.steps[0].operationId,
      }),
      { state: "not-submitted" },
    );
    const result = await exec.executeMode(cap, confirm(first));
    assert.equal(result.finalObservation, "matched", JSON.stringify(result));
    assert.deepEqual(
      result.steps.map((e) => e.outcome),
      ["change-observed", "change-observed"],
    );
    assert.equal(adapter.writes().length, 2);
    const second = await exec.prepareMode(cap, query(already));
    assert.equal(second.state, "episode-mode-review");
    const lost = await exec.executeMode(cap, confirm(second));
    assert.equal(lost.state, "mode-execution");
    assert.deepEqual(
      lost.steps.map((e) => e.outcome),
      ["needs-reconciliation", "not-attempted"],
    );
    assert.equal(adapter.writes().length, 3);
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = makeExecution();
    assert.deepEqual(await exec.executeMode(cap, confirm(second)), {
      state: "not-submitted",
    });
    const q = { source: sourceId, operationId: second.steps[0].operationId };
    assert.equal(
      (await exec.readReceipt(cap, q)).receipt.state,
      "outcome-unknown",
    );
    assert.equal(
      (await exec.reconcileReceipt(cap, q)).receipt.state,
      "change-observed",
    );
    assert.deepEqual(
      await exec.readReceipt(cap, {
        source: sourceId,
        operationId: second.steps[1].operationId,
      }),
      { state: "not-submitted" },
    );
    assert.equal(
      adapter.writes().length,
      3,
      "No retry or tail after reopening SQLite",
    );
    const repair = await exec.prepareMode(cap, query(already, "additive"));
    assert.equal(repair.state, "episode-mode-review");
    assert.deepEqual(
      repair.steps.map((e) => e.operation),
      ["add-only"],
    );
    assert.equal(
      (await exec.executeMode(cap, confirm(repair))).finalObservation,
      "matched",
    );
    assert.deepEqual(adapter.writes(), [
      { id: already.id, monitored: false },
      { id: changed.id, monitored: true },
      { id: changed.id, monitored: false },
      { id: already.id, monitored: true },
    ]);
    const final = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.deepEqual(
      final,
      baseline,
      "Mode review preserves every unrelated context field, S00 and future flags",
    );
    const auditDb = new DatabaseSync(databaseFile, { readOnly: true });
    try {
      const steps = auditDb
        .prepare(
          "SELECT review_id,step,prior_intent_id FROM arr_episode_mode_steps ORDER BY rowid",
        )
        .all();
      assert.equal(steps.length, 4);
      assert.equal(steps[0].review_id, first.reviewId);
      assert.equal(steps[1].step, 2);
      assert.equal(steps[1].prior_intent_id, first.steps[0].operationId);
      assert.equal(steps[2].review_id, second.reviewId);
      assert.equal(steps[3].review_id, repair.reviewId);
    } finally {
      auditDb.close();
    }
    const grants = await lease.openProductionOAuthReadGrants({
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(randomBytes(32)),
      enableMonitoringWrite: true,
      enableModeWrite: true,
    });
    try {
      const client = "arrpilot-manual-native-episode-mode",
        foreign = "arrpilot-manual-native-other-mode";
      const scope = "library:read monitoring:write monitoring:mode";
      const revision = await grants.monitoringConsentRevision(
        actor,
        sourceId,
        token,
      );
      assert.ok(revision);
      const consent = (clientId, grantId) =>
        grants.activate({
          clientId,
          grantId,
          accountId: actor,
          sessionDigest: token,
          sources: [sourceId],
          revisions: { [sourceId]: access.revision },
          monitoringRevisions: { [sourceId]: revision },
          scope,
        });
      assert.equal(await consent(client, "mode-native"), true);
      assert.equal(await consent(foreign, "mode-foreign"), true);
      const service = createProductionEpisodeModeService({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedEpisodeMonitoringChannel(ca),
        nativeQualified: () => true,
      });
      const expiry = Math.floor(Date.now() / 1000) + 240;
      const signal = globalThis.AbortSignal.timeout(240000);
      const capability = async (clientId, grantId, context) => {
        const mintChild = (value) =>
          grants.nativeEpisodeModeAuthority(
            clientId,
            grantId,
            actor,
            sourceId,
            expiry,
            signal,
            value,
          );
        const authority = await mintChild(context);
        assert.ok(authority);
        return {
          actor,
          scope,
          authority,
          signal,
          stillAuthorized: async () => !!(await grants.read(clientId, grantId)),
          mintChild,
        };
      };
      const reviewContext = { stage: "review", seriesId, tvdbId };
      const cap = await capability(client, "mode-native", reviewContext),
        other = await capability(foreign, "mode-foreign", reviewContext);
      const queryProof = (r) => ({
        ...exact,
        reviewId: r.reviewId,
        planDigest: r.planDigest,
        confirmedByUser: true,
      });
      const receiptQuery = (r, step) => ({
        ...exact,
        reviewId: r.reviewId,
        planDigest: r.planDigest,
        step,
      });
      const receiptContext = (r, step) => ({
        stage: "receipt",
        seriesId,
        tvdbId,
        reviewId: r.reviewId,
        planDigest: r.planDigest,
        step,
        childId: sonarrModeChildId(r.reviewId, r.planDigest, step - 1),
      });
      const nativeReview = await service.prepare(cap, query(changed));
      assert.equal(
        nativeReview.state,
        "episode-mode-review",
        JSON.stringify(nativeReview),
      );
      assert.deepEqual(await service.execute(other, queryProof(nativeReview)), {
        state: "not-submitted",
      });
      assert.equal(adapter.writes().length, 4);
      const nativeResult = await service.execute(cap, queryProof(nativeReview));
      assert.equal(
        nativeResult.finalObservation,
        "matched",
        JSON.stringify(nativeResult),
      );
      assert.equal(adapter.writes().length, 6);
      const firstReceipt = await service.receipt(
        await capability(
          client,
          "mode-native",
          receiptContext(nativeReview, 1),
        ),
        receiptQuery(nativeReview, 1),
      );
      assert.equal(firstReceipt.receipt.state, "change-observed");
      assert.deepEqual(
        await service.receipt(
          await capability(
            foreign,
            "mode-foreign",
            receiptContext(nativeReview, 1),
          ),
          receiptQuery(nativeReview, 1),
        ),
        { state: "not-submitted" },
      );
      assert.deepEqual(
        await service.receipt(
          await capability(client, "mode-native", receiptContext(first, 1)),
          receiptQuery(first, 1),
        ),
        { state: "not-submitted" },
      );
      const nativeSecond = await service.prepare(cap, query(already));
      assert.equal(nativeSecond.state, "episode-mode-review");
      const nativeLost = await service.execute(cap, queryProof(nativeSecond));
      assert.equal(nativeLost.state, "mode-execution");
      assert.deepEqual(
        nativeLost.steps.map((e) => e.outcome),
        ["needs-reconciliation", "not-attempted"],
      );
      assert.equal(adapter.writes().length, 7);
      const lostCap = await capability(
        client,
        "mode-native",
        receiptContext(nativeSecond, 1),
      );
      const lostQuery = receiptQuery(nativeSecond, 1);
      assert.equal(
        (await service.receipt(lostCap, lostQuery)).receipt.state,
        "outcome-unknown",
      );
      assert.equal(
        (await service.reconcile(lostCap, lostQuery)).receipt.state,
        "change-observed",
      );
      assert.deepEqual(
        await service.receipt(
          await capability(
            client,
            "mode-native",
            receiptContext(nativeSecond, 2),
          ),
          receiptQuery(nativeSecond, 2),
        ),
        { state: "not-submitted" },
      );
      assert.deepEqual(await service.execute(cap, queryProof(nativeSecond)), {
        state: "not-submitted",
      });
      assert.equal(adapter.writes().length, 7);
      const nativeRepair = await service.prepare(
        cap,
        query(already, "additive"),
      );
      assert.equal(nativeRepair.state, "episode-mode-review");
      assert.equal(
        (await service.execute(cap, queryProof(nativeRepair))).finalObservation,
        "matched",
      );
      assert.equal(adapter.writes().length, 8);
      assert.equal(
        await grants.revokeGrant(client, "mode-native", actor),
        true,
      );
      assert.deepEqual(await service.receipt(lostCap, lostQuery), {
        state: "not-submitted",
      });
      assert.equal(
        (
          await exec.readReceipt(
            {
              actor,
              scope: "native-episode-mode-proof",
              channel: "web",
              sessionDigest: token,
              permission: { signal, stillSignedIn: async () => true },
            },
            {
              source: sourceId,
              operationId: nativeSecond.steps[0].operationId,
            },
          )
        ).receipt.state,
        "change-observed",
      );
      assert.deepEqual(
        projectEpisodeMonitoringEvidence(
          binding,
          await api("series/" + seriesId),
          await api("episode?seriesId=" + seriesId),
        ),
        baseline,
      );
      process.stdout.write(
        "Pinned Sonarr OAuth mode proof: exact grant-bound two-child write, lost first response stops tail, GET-only reconciliation, fresh repair, foreign grant and Web replay denied, revoked credential and owner audit verified.\n",
      );
    } finally {
      grants.close();
    }
    process.stdout.write(
      "Pinned Sonarr durable mode proof: real TLS exact sequential remove/add, independent full UTC observation, lost first response stops tail, SQLite reopen, GET-only reconciliation, fresh confirmed repair restores baseline, S00 preserved; no replay or search.\n",
    );
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}
async function startNativeEpisodeBatchAdapter({
  api,
  key,
  cert,
  apiKey,
  series,
  expectedIds,
}) {
  const writes = [];
  const allowedRead = new Set([
    "system/status",
    ...series.flatMap(({ seriesId }) => [
      "series/" + seriesId,
      "episode?seriesId=" + seriesId,
    ]),
  ]);
  let server;
  async function handle(req, res) {
    const authority = metadataHost + ":" + server.address().port;
    if (
      req.headers.host !== authority ||
      req.headers["x-api-key"] !== apiKey ||
      !req.url?.startsWith("/compat/api/v3/")
    ) {
      res.writeHead(403).end();
      return;
    }
    const route = req.url.slice("/compat/api/v3/".length);
    if (req.method === "GET" && allowedRead.has(route)) {
      const result = await api(route);
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(result));
      return;
    }
    if (req.method !== "PUT" || route !== "episode/monitor") {
      res.writeHead(404).end();
      return;
    }
    const parts = [];
    let bytes = 0;
    for await (const part of req) {
      bytes += part.length;
      if (bytes > 256) {
        res.writeHead(413).end();
        return;
      }
      parts.push(part);
    }
    const p = nativeEpisodeMonitoringPayload.safeParse(
      JSON.parse(Buffer.concat(parts).toString("utf8")),
    );
    if (
      !p.success ||
      p.data.episodeIds.length !== 1 ||
      p.data.episodeIds[0] !== expectedIds[writes.length] ||
      p.data.monitored !== true ||
      writes.length >= expectedIds.length
    ) {
      res.writeHead(403).end();
      return;
    }
    writes.push({ id: p.data.episodeIds[0], monitored: p.data.monitored });
    const result = await api("episode/monitor", "PUT", p.data, 202);
    if (writes.length === 2) {
      res.destroy();
      return;
    }
    res
      .writeHead(202, { "Content-Type": "application/json" })
      .end(JSON.stringify(result));
  }
  server = createServer({ key, cert }, (req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
      else res.destroy();
    });
  });
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  return {
    baseUrl:
      "https://" + metadataHost + ":" + server.address().port + "/compat",
    writes: () => [...writes],
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function assertNativeEpisodeMonitoringBatch({
  api,
  apiKey,
  databaseFile,
  key,
  cert,
  ca,
  series,
}) {
  assert.equal(series.length, 4);
  async function observe(seriesId) {
    const evidence = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.ok(evidence);
    return evidence;
  }
  const before = await Promise.all(series.map((e) => observe(e.seriesId)));
  assert.ok(
    before.every(
      (e) => e.series.monitored === true && e.episodes.every((p) => !p.hasFile),
    ),
  );
  const selected = [
    before[0].episodes.find((e) => e.seasonNumber === 1 && !e.monitored),
    before[1].episodes.find((e) => e.seasonNumber === 1 && !e.monitored),
    before[2].episodes.find((e) => e.seasonNumber === 0 && !e.monitored),
    before[3].episodes.find((e) => e.seasonNumber === 0 && !e.monitored),
  ];
  const already = before[1].episodes.find(
    (e) => e.seasonNumber === 2 && e.monitored,
  );
  assert.ok(selected.every(Boolean) && already);
  const expectedIds = [selected[1].id, selected[2].id];
  const adapter = await startNativeEpisodeBatchAdapter({
    api,
    key,
    cert,
    apiKey,
    series,
    expectedIds: [...expectedIds, selected[0].id, selected[3].id],
  });
  const actor = "native-episode-batch-owner",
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
        "INSERT INTO arr_instances(id,kind,name,is_enabled) VALUES(?,'sonarr','Fixture monitor',1)",
      ).run(sourceId);
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        sourceId,
        adapter.baseUrl,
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
      ).run(actor, "episode-batch@example.invalid");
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
    const access = await lease.runArrEpisodeMonitoringLedger(
      actor,
      "access",
      { source: sourceId },
      token,
    );
    assert.equal(access.state, "access");
    const grant = await lease.runArrEpisodeMonitoringLedger(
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
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const makeExecution = () =>
      createActiveEpisodeMonitoringExecution({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        monitorConnect: createLocalVerifiedEpisodeMonitoringChannel(ca),
        nativeQualified: () => true,
      });

    let exec = makeExecution(),
      batch = createActiveEpisodeMonitoringBatch(exec);
    const cap = {
      actor,
      scope: "native-episode-group",
      channel: "web",
      sessionDigest: token,
      permission: {
        signal: globalThis.AbortSignal.timeout(240000),
        stillSignedIn: async () => true,
      },
    };
    const principal = { actor, scope: cap.scope, channel: cap.channel };
    const withCap = async (source, work) =>
      source === sourceId ? work(cap) : null;
    const plan = {
      items: series.map((e, i) => ({
        source: sourceId,
        ...e,
        operation: i === 0 ? "remove-only" : "add-only",
        includeSpecials: i >= 2,
        positions: (i === 1 ? [selected[i], already] : [selected[i]]).map(
          ({ seasonNumber, episodeNumber }) => ({
            seasonNumber,
            episodeNumber,
          }),
        ),
      })),
    };
    const review = await batch.prepare(principal, plan, withCap);
    assert.equal(review.state, "batch-review");
    assert.deepEqual(
      review.entries.map((e) => e.outcome),
      ["already-configured", "ready", "ready", "ready"],
    );
    assert.deepEqual(adapter.writes(), []);
    const child = episodeMonitoringBatchChildId(review.batchRef, plan, 1);
    assert.deepEqual(
      await exec.execute(cap, { source: sourceId, proof: child }),
      { state: "not-submitted" },
    );
    const confirmation = {
      batchRef: review.batchRef,
      planDigest: review.planDigest,
    };
    const result = await batch.execute(principal, confirmation, withCap);
    assert.equal(result.state, "batch-result");
    assert.deepEqual(
      result.entries.map((e) => e.outcome),
      [
        "already-configured",
        "change-observed",
        "outcome-unknown",
        "not-attempted",
      ],
    );
    assert.deepEqual(
      adapter.writes(),
      expectedIds.map((id) => ({ id, monitored: true })),
    );
    await lease.release();
    lease = await acquireStartupDatabase(databaseFile);
    assert.equal(lease.status, "verified");
    exec = makeExecution();
    batch = createActiveEpisodeMonitoringBatch(exec);
    assert.deepEqual(await batch.execute(principal, confirmation, withCap), {
      state: "not-submitted",
    });
    const recovered = await batch.readReceipts(
      principal,
      { batchRef: review.batchRef, plan },
      withCap,
    );
    assert.equal(recovered.state, "batch-receipts");
    assert.deepEqual(
      recovered.entries.map((e) => e.state),
      ["not-visible", "visible", "visible", "not-visible"],
    );
    assert.deepEqual(recovered.entries[1].receipt.changedIds, [expectedIds[0]]);
    assert.equal(recovered.entries[2].receipt.state, "outcome-unknown");
    const reconciled = await exec.reconcileReceipt(cap, {
      source: sourceId,
      operationId: recovered.entries[2].operationId,
    });
    assert.equal(reconciled.receipt.state, "change-observed");
    const history = await exec.history(cap, {
      source: sourceId,
      limit: 10,
      before: null,
    });
    assert.equal(history.state, "episode-monitoring-history");
    assert.equal(history.entries.length, 2);
    assert.ok(
      history.entries.every(
        (e) => e.actor === actor && e.receipt.state === "change-observed",
      ),
    );
    const after = await Promise.all(series.map((e) => observe(e.seriesId)));
    const expected = before.map((e, i) => ({
      ...e,
      episodes: e.episodes.map((p) =>
        i === 1 || i === 2
          ? { ...p, monitored: p.id === selected[i].id ? true : p.monitored }
          : p,
      ),
    }));
    assert.deepEqual(
      after,
      expected,
      "Only exact selected episode flags may change, all series/season/future/file context unchanged",
    );
    assert.deepEqual(
      adapter.writes(),
      expectedIds.map((id) => ({ id, monitored: true })),
    );
    process.stdout.write(
      "Pinned Sonarr native monitoring group proof: real TLS exact episode PUT, unchanged selected episode excluded, lost native 202, untouched tail, durable receipts and GET-only recovery after reopening. No search or transfer.\n",
    );
    const grants = await lease.openProductionOAuthReadGrants({
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(randomBytes(32)),
      enableMonitoringWrite: true,
      enableMonitoringBulk: true,
    });
    try {
      const client = "arrpilot-manual-native-episode-group",
        otherClient = "arrpilot-manual-native-episode-group-foreign";
      const revision = await grants.monitoringConsentRevision(
        actor,
        sourceId,
        token,
      );
      assert.ok(revision);
      for (const [clientId, grantId] of [
        [client, "episode-group"],
        [otherClient, "episode-group-foreign"],
      ])
        assert.equal(
          await grants.activate({
            clientId,
            grantId,
            accountId: actor,
            sessionDigest: token,
            sources: [sourceId],
            revisions: { [sourceId]: access.revision },
            monitoringRevisions: { [sourceId]: revision },
            scope: "library:read monitoring:write monitoring:bulk",
          }),
          true,
        );
      const signal = globalThis.AbortSignal.timeout(240000),
        expiry = Math.floor(Date.now() / 1000) + 240;
      const nativePrincipal = {
        actor,
        scope: "fixture-exact-native-group",
        channel: "mcp",
      };
      const otherPrincipal = {
        ...nativePrincipal,
        scope: "fixture-other-native-group",
      };
      const makeAccess =
        (clientId, grantId, principal) => async (source, work, child) => {
          if (source !== sourceId) return null;
          const credential = await grants.nativeMonitoringAuthority(
            clientId,
            grantId,
            actor,
            source,
            "episode-monitoring",
            expiry,
            signal,
            child,
          );
          if (!credential) return null;
          return work({
            ...principal,
            productionAuthority: credential,
            permission: {
              signal,
              stillSignedIn: async () =>
                !!(await grants.read(clientId, grantId)),
            },
          });
        };
      const nativeAccess = makeAccess(client, "episode-group", nativePrincipal),
        foreignAccess = makeAccess(
          otherClient,
          "episode-group-foreign",
          otherPrincipal,
        );
      const nativePlan = {
        items: [0, 3].map((i) => ({
          source: sourceId,
          ...series[i],
          operation: "add-only",
          includeSpecials: i === 3,
          positions: [
            {
              seasonNumber: selected[i].seasonNumber,
              episodeNumber: selected[i].episodeNumber,
            },
          ],
        })),
      };
      const nativeReview = await batch.prepare(
        nativePrincipal,
        nativePlan,
        nativeAccess,
      );
      assert.equal(nativeReview.state, "batch-review");
      assert.deepEqual(
        nativeReview.entries.map((e) => e.outcome),
        ["ready", "ready"],
      );
      const exactProof = {
        batchRef: nativeReview.batchRef,
        planDigest: nativeReview.planDigest,
      };
      assert.deepEqual(
        await batch.execute(otherPrincipal, exactProof, foreignAccess),
        { state: "not-submitted" },
      );
      const nativeResult = await batch.execute(
        nativePrincipal,
        exactProof,
        nativeAccess,
      );
      assert.equal(
        nativeResult.state,
        "batch-result",
        JSON.stringify(nativeResult),
      );
      assert.deepEqual(
        nativeResult.entries.map((e) => e.outcome),
        ["change-observed", "change-observed"],
      );
      const receiptQuery = {
        batchRef: nativeReview.batchRef,
        plan: nativePlan,
      };
      const recovered = await createActiveEpisodeMonitoringBatch(
        makeExecution(),
      ).readReceipts(nativePrincipal, receiptQuery, nativeAccess);
      assert.deepEqual(
        recovered.entries.map((e) => e.state),
        ["visible", "visible"],
      );
      const foreign = await batch.readReceipts(
        otherPrincipal,
        receiptQuery,
        foreignAccess,
      );
      assert.deepEqual(
        foreign.entries.map((e) => e.state),
        ["not-visible", "not-visible"],
      );
      assert.deepEqual(
        await batch.execute(nativePrincipal, exactProof, nativeAccess),
        { state: "not-submitted" },
      );
      assert.deepEqual(
        adapter.writes(),
        [...expectedIds, selected[0].id, selected[3].id].map((id) => ({
          id,
          monitored: true,
        })),
      );
      assert.equal(
        await grants.revokeGrant(client, "episode-group", actor),
        true,
      );
      const revoked = await batch.readReceipts(
        nativePrincipal,
        receiptQuery,
        nativeAccess,
      );
      assert.deepEqual(
        revoked.entries.map((e) => e.state),
        ["not-visible", "not-visible"],
      );
      const ownerReceipt = await exec.readReceipt(cap, {
        source: sourceId,
        operationId: recovered.entries[0].operationId,
      });
      assert.equal(ownerReceipt.receipt.state, "change-observed");
      process.stdout.write(
        "Pinned Sonarr production group authority: exact singleton child PUTs, durable scoped receipts and foreign/revoked grant denial.\n",
      );
    } finally {
      grants.close();
    }
  } finally {
    token.fill(0);
    await lease?.release();
    await adapter.close();
  }
}
