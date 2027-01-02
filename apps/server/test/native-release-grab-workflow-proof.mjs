import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, createSecretKey } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createProductionNativeCommandService } from "../dist/application/production-native-command-service.js";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope, readWebSessionDigest } from "@arrpilot/security";
import {
  createActiveArrConnections,
  activeArrBindingStore,
} from "../dist/application/active-arr-connection.js";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { createPrivateCommandJournal } from "../dist/application/private-command-journal.js";
import { createPrivateCommandObservation } from "../dist/application/private-command-observation.js";
import { createReleaseEvidenceFingerprints } from "../dist/application/private-release-evidence-fingerprint.js";
import { projectReleaseGrabAcceptance } from "../dist/application/verified-release-grab-transport.js";
import { projectReleaseGrabOutput } from "../dist/application/active-release-grab-workflow.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedReleaseGrabChannel } from "../dist/network/local-verified-arr-release-grab-channel.js";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";
import { localPreviewFixture } from "./local-preview-fixture.mjs";

const address = "192.168.249.17";
async function fixtureOnly() {
  const net = await readFile("/proc/net/dev", "utf8");
  assert.deepEqual(
    net
      .split("\n")
      .slice(2)
      .map((row) => row.split(":")[0].trim())
      .filter(Boolean),
    ["lo"],
  );
  assert.doesNotMatch(
    await readFile("/proc/net/route", "utf8"),
    /^\S+\s+00000000\s/m,
  );
  assert.ok(process.getuid() > 0);
}

/** Pinned native and real SQLite/TLS proof. The sole upstream is a
 * disposable loopback native process; its blackhole accepts exactly one
 * fabricated NZB descriptor and has no article server. No user source. */
export async function assertNativeReleaseGrabWorkflow(
  kind,
  native,
  feed,
  { channel = "web", dropReply = false, productionOAuth = false } = {},
) {
  await fixtureOnly();
  assert.ok(kind === "sonarr" || kind === "radarr");
  assert.ok(channel === "web" || channel === "mcp");
  assert.ok(!productionOAuth || channel === "mcp");
  assert.equal(feed.syntheticGrab, true);
  const catalogue = await native.populate(feed, {
    destination: true,
    grabFixture: true,
  });
  const get = async (path) => {
    assert.match(
      path,
      /^\/api\/v3\/(?:episode\?seriesId=[1-9]\d*|history\?page=1&pageSize=25&sortKey=date&sortDirection=descending&(?:includeMovie=true&movieIds=[1-9]\d*|includeSeries=true&includeEpisode=true&seriesIds=[1-9]\d*&episodeId=[1-9]\d*))$/u,
    );
    const r = await globalThis.fetch(
      "http://127.0.0.1:" + native.port + "/compat" + path,
      {
        headers: { "X-Api-Key": native.key },
        redirect: "error",
        signal: globalThis.AbortSignal.timeout(6000),
      },
    );
    assert.equal(r.status, 200);
    return r.json();
  };
  let target, nativeId, releasePath, historyPath;
  if (kind === "sonarr") {
    nativeId = catalogue.series[0].id;
    const episodes = await get("/api/v3/episode?seriesId=" + nativeId);
    assert.equal(episodes.length, 1);
    assert.equal(episodes[0].hasFile, false);
    target = {
      kind: "episode",
      seriesId: nativeId,
      seasonNumber: episodes[0].seasonNumber,
      episodeNumber: episodes[0].episodeNumber,
      episodeId: episodes[0].id,
    };
    releasePath = "/api/v3/release?episodeId=" + target.episodeId;
    historyPath =
      "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=" +
      nativeId +
      "&episodeId=" +
      target.episodeId;
  } else {
    nativeId = catalogue.movies[0].id;
    assert.equal(catalogue.movies[0].hasFile, false);
    target = { kind: "film", movieId: nativeId, tmdbId: 2_000_000_003 };
    releasePath = "/api/v3/release?movieId=" + nativeId;
    historyPath =
      "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=" +
      nativeId;
  }
  const queuePath =
    "/api/v3/queue?page=1&pageSize=25&" +
    (kind === "sonarr" ? "seriesIds=" : "movieIds=") +
    nativeId;
  assert.equal((await get(historyPath)).totalRecords, 0);
  const expectedTitle =
    kind === "sonarr"
      ? "Le.Phare.en.carton.S01E01.1080p.WEB-DL.H264-FIXTURE"
      : "L.Ile.en.papier.2024.1080p.WEB-DL.H264-FIXTURE";
  const identity = kind + "-release-grab.fixture.invalid",
    { key, cert, ca } = await makeFixtureCertificate(
      identity,
      "ArrPilot synthetic grab fixture CA",
    );
  const allow = new Set([
    "/api/v3/system/status",
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
    releasePath,
    historyPath,
    queuePath,
    ...(kind === "sonarr"
      ? ["/api/v3/series/" + nativeId, "/api/v3/episode?seriesId=" + nativeId]
      : ["/api/v3/movie/" + nativeId]),
  ]);
  let chosen = null,
    chosenEvidence = null,
    posts = 0,
    accepted = 0,
    refused = 0;
  const reads = [];
  const relay = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (incoming, outgoing) => {
      const reading = incoming.method === "GET" && allow.has(incoming.url);
      const writing =
        incoming.method === "POST" && incoming.url === "/api/v3/release";
      if (
        incoming.headers["x-api-key"] !== native.key ||
        (!reading && !writing)
      ) {
        refused++;
        // Only method and route from this synthetic fixture; never headers/key.
        process.stderr.write(
          "Native grab fixture refused " +
            incoming.method +
            " " +
            incoming.url +
            "\n",
        );
        outgoing.writeHead(403, { Connection: "close" }).end();
        return;
      }
      const chunks = [];
      let bytes = 0;
      incoming.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > 4096) incoming.destroy();
        else chunks.push(chunk);
      });
      incoming.on("end", () => {
        let body;
        if (writing) {
          try {
            const value = JSON.parse(Buffer.concat(chunks).toString());
            assert.equal(posts, 0);
            assert.ok(chosen);
            assert.deepEqual(value, chosen);
            body = Buffer.from(JSON.stringify(value));
            posts++;
          } catch {
            refused++;
            outgoing.writeHead(400, { Connection: "close" }).end();
            return;
          }
        } else reads.push(incoming.url);
        const upstream = request(
          {
            hostname: "127.0.0.1",
            port: native.port,
            path: "/compat" + incoming.url,
            method: incoming.method,
            headers: {
              "X-Api-Key": native.key,
              Connection: "close",
              ...(body
                ? {
                    "Content-Type": "application/json",
                    "Content-Length": body.length,
                  }
                : {}),
            },
            timeout: 15000,
          },
          (response) => {
            const parts = [];
            let total = 0;
            response.on("data", (chunk) => {
              total += chunk.length;
              if (total > 1048576) response.destroy();
              else parts.push(chunk);
            });
            response.on("error", () => outgoing.destroy());
            response.on("end", () => {
              const raw = Buffer.concat(parts);
              try {
                if (reading && incoming.url === releasePath) {
                  const rows = JSON.parse(raw.toString()),
                    matches = rows.filter(
                      (r) =>
                        r.title === expectedTitle &&
                        r.approved === true &&
                        r.rejected === false &&
                        r.downloadAllowed === true,
                    );
                  assert.equal(matches.length, 1);
                  chosen = {
                    guid: matches[0].guid,
                    indexerId: matches[0].indexerId,
                  };
                  const candidate = matches[0];
                  chosenEvidence = {
                    guid: candidate.guid,
                    indexer: candidate.indexer,
                    protocol: candidate.protocol,
                    ...(candidate.protocol === "torrent" &&
                    typeof candidate.infoHash === "string"
                      ? { infoHash: candidate.infoHash }
                      : {}),
                  };
                }
                if (writing) {
                  assert.equal(response.statusCode, 200);
                  assert.equal(
                    projectReleaseGrabAcceptance(
                      chosen,
                      JSON.parse(raw.toString()),
                    ).status,
                    "accepted",
                  );
                  accepted++;
                  if (dropReply) {
                    outgoing.destroy();
                    return;
                  }
                }
                outgoing
                  .writeHead(response.statusCode ?? 502, {
                    "Content-Type":
                      response.headers["content-type"] ?? "application/json",
                    Connection: "close",
                  })
                  .end(raw);
              } catch {
                outgoing.destroy();
              }
            });
          },
        );
        upstream.on("timeout", () => upstream.destroy());
        upstream.on("error", () => {
          if (!outgoing.headersSent) outgoing.writeHead(502).end();
          else outgoing.destroy();
        });
        outgoing.once("close", () => upstream.destroy());
        upstream.end(body);
      });
    },
  );
  const ready = once(relay, "listening");
  relay.listen(0, address);
  await ready;
  let lease, consent;
  const cleanups = [];
  try {
    const fixture = await localPreviewFixture(
      {
        after(fn) {
          cleanups.push(fn);
        },
      },
      { previousSessionLifetimeMs: 300000 },
    );
    const secret = Buffer.from(
      (await readFile(fixture.env.ARRPILOT_ENCRYPTION_KEY_FILE, "utf8")).trim(),
      "hex",
    );
    const envelope = createSecretEnvelope(
      "installation-v1",
      new Map([["installation-v1", secret]]),
    );
    const fingerprints = createReleaseEvidenceFingerprints(secret);
    secret.fill(0);
    lease = await acquireStartupDatabase(fixture.file);
    assert.equal(lease.status, "verified");
    const baseUrl = "https://" + identity + ":" + relay.address().port + "/";
    const draft = await lease.createArrDraft(
      fixture.adminId,
      { kind, name: "Synthetic " + kind, baseUrl, apiKey: native.key },
      envelope,
    );
    assert.ok(draft?.id);
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: draft.id,
          baseUrl,
          address,
          keySha256: createHash("sha256").update(native.key).digest("hex"),
        },
      ],
    });
    const config = {
      approval,
      store: lease,
      openEnvelope: envelope.open,
      connect: createLocalVerifiedArrChannel(ca),
      releaseGrabQualified: () => true,
      releaseGrabFingerprints: fingerprints,
      releaseGrabConnect: createLocalVerifiedReleaseGrabChannel(ca),
    };
    const active = createActiveArrConnections(config);
    const call = (input, scope = "native-grab-web") =>
      active(fixture.adminId, fixture.previous, scope, input, {
        signal: globalThis.AbortSignal.timeout(30000),
        stillSignedIn: async () => true,
      });
    const check = await call({ action: "test", draftId: draft.id });
    assert.equal(check.state, "tested");
    assert.equal(
      (
        await call({
          action: "activate",
          draftId: draft.id,
          proof: check.proof,
        })
      ).state,
      "activated",
    );
    const grant = await call({
      action: "release-grab-access-prepare",
      draftId: draft.id,
      enable: true,
    });
    assert.equal(grant.state, "release-grab-access-preview");
    assert.equal(
      (
        await call(
          {
            action: "release-grab-access-confirm",
            draftId: draft.id,
            enable: true,
            proof: grant.proof,
          },
          "other-scope",
        )
      ).state,
      "stale",
    );
    assert.equal(
      (
        await call({
          action: "release-grab-access-confirm",
          draftId: draft.id,
          enable: true,
          proof: grant.proof,
        })
      ).state,
      "release-grab-access-changed",
    );
    assert.equal(
      (await call({ action: "list" })).items[0].releaseGrabEnabled,
      true,
    );
    const query = {
      source: draft.id,
      target,
      page: 1,
      pageSize: 10,
      filter: "compatible",
    };
    let inspect, execute, context, nativeAuthority;
    if (channel === "web") {
      inspect = async (query) => {
        const r = await call({
          action: "review",
          review: "releases",
          draftId: draft.id,
          query,
        });
        assert.equal(r.state, "review");
        return r.result;
      };
      execute = (query) =>
        call({ action: "release-grab-execute", draftId: draft.id, query });
      context = (operationId) =>
        call({ action: "command-status", draftId: draft.id, operationId });
    } else if (productionOAuth) {
      const actor = fixture.adminId,
        clientId = "arrpilot-manual-native-proof",
        grantId = "native-release-grab-proof";
      const store = await lease.openProductionOAuthReadGrants({
        issuer: "https://arrpilot.example.com",
        grantKey: createSecretKey(Buffer.alloc(32, 91)),
        enableReleaseGrabWrite: true,
      });
      consent = store;
      const sessionDigest = readWebSessionDigest(fixture.previous);
      const pin = approval.find(draft.id);
      const pinDigest = Buffer.from(pin.keySha256, "hex");
      try {
        const binding = await lease.readActiveArrBinding(
          actor,
          draft.id,
          pin.baseUrl,
          pin.address,
          pinDigest,
          envelope.open,
        );
        assert.ok(binding);
        const revision = await store.commandConsentRevision(
          actor,
          draft.id,
          "release-grab",
          sessionDigest,
        );
        assert.ok(revision);
        assert.equal(
          await store.activate({
            clientId,
            grantId,
            accountId: actor,
            sessionDigest,
            sources: [draft.id],
            revisions: { [draft.id]: binding.revision },
            commandRevisions: { [draft.id]: { "release-grab": revision } },
            scope: "library:read releases:search release:grab",
          }),
          true,
        );
      } finally {
        sessionDigest.fill(0);
        pinDigest.fill(0);
      }
      const service = createProductionNativeCommandService({
        store: lease,
        approval,
        openEnvelope: envelope.open,
        fingerprints,
        readConnect: createLocalVerifiedArrChannel(ca),
        releaseConnect: createLocalVerifiedReleaseGrabChannel(ca),
      });
      const expiry = Math.floor(Date.now() / 1000) + 180;
      const run = async (action, input) => {
        const signal = globalThis.AbortSignal.timeout(30000);
        const stillAuthorized = async () =>
          !signal.aborted && !!(await store.read(clientId, grantId));
        const authority = await store.nativeCommandAuthority(
          clientId,
          grantId,
          actor,
          draft.id,
          "release-grab",
          expiry,
          signal,
        );
        if (!authority) return null;
        nativeAuthority = authority;
        return service(
          { actor, authority, signal, stillAuthorized },
          "release-grab",
          action,
          input,
        );
      };
      inspect = (q) => run("review", q);
      execute = ({ confirmed, ...q }) =>
        run("execute", { ...q, confirmedByUser: confirmed });
      context = (operationId) =>
        run("observe", { source: draft.id, operationId });
    } else {
      const auth = {
        token: "synthetic-native-grab-token",
        clientId: "fixture-sdk",
        scopes: ["library:read", "release:grab"],
        extra: {
          accountId: fixture.adminId,
          consentId: "fixture-grab-consent",
        },
        expiresAt: Math.floor(Date.now() / 1000) + 180,
      };
      const inspectionOptions = {
        approval,
        store: activeArrBindingStore({ store: lease, approval }),
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
      };
      const {
        readPage,
        consent: policy,
        readReleaseGrabScope,
      } = createLocalMcpAdminConsentCatalogue(
        inspectionOptions,
        [draft.id],
        async () => auth,
        true,
        createPrivateCommandJournal(lease),
        createPrivateCommandObservation(inspectionOptions, lease, fingerprints),
        undefined,
        undefined,
        undefined,
        undefined,
        async (actor) => actor === fixture.adminId,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        {
          store: lease,
          available: () => true,
          fingerprints,
          connect: createLocalVerifiedReleaseGrabChannel(ca),
        },
      );
      consent = policy;
      assert.deepEqual(
        await readReleaseGrabScope(fixture.adminId),
        new Set([draft.id]),
      );
      assert.equal(
        await policy.activate({
          id: auth.extra.consentId,
          accountId: fixture.adminId,
          clientId: auth.clientId,
          sources: [draft.id],
          releaseGrab: true,
          stillSignedIn: async () => true,
          sessionDigest: () => readWebSessionDigest(fixture.previous),
        }),
        true,
      );
      inspect = (q) =>
        readPage.readReleases(auth, q, globalThis.AbortSignal.timeout(30000));
      context = (operationId) =>
        readPage.readCommandStatus(
          auth,
          { source: draft.id, operationId },
          globalThis.AbortSignal.timeout(30000),
        );
      execute = async (q) =>
        projectReleaseGrabOutput(
          await readPage.executeReleaseGrab(
            auth,
            q,
            globalThis.AbortSignal.timeout(30000),
          ),
          q,
          "mcp",
        );
    }
    const result = await inspect(query);
    assert.ok(result && result.status === "observed");
    const selected = result.rows.filter(
      (r) => r.title === expectedTitle && r.decision === "approved",
    );
    assert.equal(selected.length, 1);
    const prepared = await inspect({
      ...query,
      sessionId: result.sessionId,
      prepareRank: selected[0].rank,
    });
    assert.equal(prepared?.preparation?.status, "revalidated");
    const receipt = await inspect({
      ...query,
      sessionId: result.sessionId,
      confirmPreparationRef: prepared.preparation.preparationRef,
    });
    assert.equal(receipt?.confirmation?.status, "selection-recorded");
    assert.equal(receipt.confirmation.duplicateEvidence.queue.totalRecords, 0);
    if (kind === "sonarr")
      assert.equal(
        receipt.confirmation.duplicateEvidence.historyFilter,
        "episode",
      );
    assert.equal(
      receipt.confirmation.duplicateEvidence.history.totalRecords,
      0,
    );
    const exact = {
      source: draft.id,
      target,
      sessionId: result.sessionId,
      preparationRef: prepared.preparation.preparationRef,
      confirmed: true,
    };
    assert.equal(posts, 0);
    const response = await execute(exact);
    assert.equal(response?.state, "staged");
    assert.equal(
      response.acknowledgment,
      dropReply ? "needs-reconciliation" : "accepted",
    );
    assert.equal(response.transfer, "not-checked");
    assert.equal(response.file, "not-checked");
    assert.equal(posts, 1);
    assert.equal(accepted, 1);
    assert.equal(feed.stats().downloads, 1);
    assert.equal(refused, 0);
    const beforeReplay = reads.length;
    const replay = await execute(exact);
    assert.equal(replay?.state, "already-staged");
    assert.equal(replay.operationId, response.operationId);
    assert.equal(posts, 1);
    assert.equal(reads.length, beforeReplay);
    const journal = await lease.runArrCommandLedger(fixture.adminId, "read", {
      sourceId: draft.id,
      operationId: response.operationId,
    });
    assert.equal(
      journal.receipt?.state,
      dropReply ? "outcome-unknown" : "accepted",
    );
    assert.equal(journal.receipt?.nativeCommandId, null);
    assert.equal(journal.receipt?.channel, channel);
    assert.equal(journal.receipt?.transfer, "not-checked");
    assert.equal(journal.receipt?.file, "not-checked");
    const evidenceQuery = {
      sourceId: draft.id,
      operationId: response.operationId,
    };
    const durableEvidence = productionOAuth
      ? await lease.runProductionNativeCommandLedger(
          fixture.adminId,
          "read-release-evidence",
          evidenceQuery,
          nativeAuthority,
        )
      : await lease.runArrCommandLedger(
          fixture.adminId,
          "read-release-evidence",
          evidenceQuery,
        );
    assert.equal(durableEvidence.state, "release-evidence");
    assert.deepEqual(
      fingerprints.compare(
        durableEvidence.fingerprint,
        {
          actor: fixture.adminId,
          source: draft.id,
          activationId: durableEvidence.activationId,
          operationId: response.operationId,
          target,
        },
        chosenEvidence,
      ),
      { state: "match", basis: "reported-reference" },
    );
    assert.equal(
      JSON.stringify(journal).includes(durableEvidence.fingerprint.reference),
      false,
    );

    for (let i = 0; i < 20; i++) {
      if ((await get(historyPath)).totalRecords === 1) break;
      await delay(250);
    }
    const nativeHistory = await get(historyPath);
    assert.equal(nativeHistory.totalRecords, 1);
    // The pinned native blackhole records the release reference, but not a
    // usable transfer ID. Do not invent one, query a transfer, or infer a file.
    assert.equal(nativeHistory.records[0].downloadId, undefined);
    const observed = await context(response.operationId);
    assert.equal(observed?.state, "release-history-context");
    assert.equal(
      observed.receiptState,
      dropReply ? "outcome-unknown" : "accepted",
    );
    assert.equal(observed.receiptCorrelation, "not-established");
    assert.equal(observed.identity, "current-activation-target-only");
    assert.equal(observed.history.grabRecordedInWindow, 1);
    assert.equal(observed.history.coverage, "complete-first-page");
    assert.equal(observed.releaseEvidence?.state, "observed");
    assert.equal(observed.releaseEvidence?.referenceMatches, 1);
    assert.equal(observed.lifecycle?.state, "unverified");
    assert.equal(observed.transfer, "not-checked");
    assert.equal(observed.file, "not-checked");
    assert.deepEqual(
      await lease.runArrCommandLedger(fixture.adminId, "read", {
        sourceId: draft.id,
        operationId: response.operationId,
      }),
      journal,
    );
    assert.equal(posts, 1);
    process.stdout.write(
      "Release grab native receipt history context " +
        kind +
        " " +
        channel +
        ": one target event and reported reference observed, no transfer ID, receipt correlation, media file or state change.\n",
    );
    const revoke = await call({
      action: "release-grab-access-prepare",
      draftId: draft.id,
      enable: false,
    });
    assert.equal(revoke.state, "release-grab-access-preview");
    assert.equal(
      (
        await call({
          action: "release-grab-access-confirm",
          draftId: draft.id,
          enable: false,
          proof: revoke.proof,
        })
      ).state,
      "release-grab-access-changed",
    );
    assert.equal(
      (await call({ action: "list" })).items[0].releaseGrabEnabled,
      undefined,
    );
    assert.equal(posts, 1);
    if (productionOAuth) {
      assert.equal(await execute(exact), null);
      assert.equal(await context(response.operationId), null);
    }
    consent?.close();
    consent = undefined;
    await lease.release();
    lease = await acquireStartupDatabase(fixture.file);
    assert.equal(lease.status, "verified");
    const recovered = await lease.runArrCommandLedger(fixture.adminId, "read", {
      sourceId: draft.id,
      operationId: response.operationId,
    });
    assert.equal(
      recovered.receipt?.state,
      dropReply ? "outcome-unknown" : "accepted",
    );
    assert.equal(recovered.receipt?.nativeCommandId, null);
    if (productionOAuth) {
      assert.equal(
        (
          await lease.runArrCommandLedger(
            fixture.adminId,
            "read-release-evidence",
            evidenceQuery,
          )
        ).state,
        "not-visible",
      );
      const db = new DatabaseSync(fixture.file, {
        readOnly: true,
        allowExtension: false,
      });
      try {
        const stored = db
          .prepare(
            "SELECT reference_digest FROM arr_release_grab_evidence WHERE command_id=?",
          )
          .get(response.operationId);
        assert.equal(
          stored.reference_digest,
          durableEvidence.fingerprint.reference,
        );
        assert.ok(
          db
            .prepare(
              "SELECT 1 FROM oauth_prod_native_command_intents WHERE intent_id=?",
            )
            .get(response.operationId),
        );
      } finally {
        db.close();
      }
    } else
      assert.deepEqual(
        await lease.runArrCommandLedger(
          fixture.adminId,
          "read-release-evidence",
          evidenceQuery,
        ),
        durableEvidence,
      );
    assert.equal(posts, 1);
    for (let i = 0; i < 20; i++) {
      if ((await get(historyPath)).totalRecords === 1) break;
      await delay(250);
    }
    assert.equal((await get(historyPath)).totalRecords, 1);
    process.stdout.write(
      "Release grab native durable proof " +
        kind +
        " " +
        channel +
        ": exact synthetic acknowledgment " +
        (dropReply ? "lost, outcome unknown" : "accepted") +
        ", one admission, no retry after receipt/revoke/restart, no media.\n",
    );
  } finally {
    consent?.close();
    if (lease?.status === "verified") await lease.release();
    for (const fn of cleanups.reverse()) await fn();
    await new Promise((resolve, reject) =>
      relay.close((e) => (e ? reject(e) : resolve())),
    );
  }
}
