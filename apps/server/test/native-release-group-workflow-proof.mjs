import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, createSecretKey } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope, readWebSessionDigest } from "@arrpilot/security";
import { createActiveArrConnections } from "../dist/application/active-arr-connection.js";
import { createProductionReleaseGroupService } from "../dist/application/production-release-group-service.js";
import { createReleaseEvidenceFingerprints } from "../dist/application/private-release-evidence-fingerprint.js";
import { projectReleaseGrabAcceptance } from "../dist/application/verified-release-grab-transport.js";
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

/** Two exact fictional native targets on one isolated, pinned Arr instance.
 * The only upstream is the disposable binary's loopback API and a fake
 * blackhole descriptor. No external indexer, client, credentials or media. */
export async function assertNativeReleaseGroupWorkflow(
  kind,
  native,
  feed,
  { dropReply = false } = {},
) {
  await fixtureOnly();
  assert.ok(kind === "radarr" || kind === "sonarr");
  assert.equal(feed.syntheticGroupGrab, true);
  assert.equal(feed.syntheticGrab, false);
  const count = dropReply ? 1 : 2;
  const catalogue = await native.populate(feed, {
    destination: true,
    batch: true,
    groupGrabCount: count,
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
  const targets =
    kind === "sonarr"
      ? (await get("/api/v3/episode?seriesId=" + catalogue.series[0].id))
          .sort((a, b) => a.episodeNumber - b.episodeNumber)
          .map((x) => {
            assert.equal(x.hasFile, false);
            return {
              kind: "episode",
              seriesId: x.seriesId,
              episodeId: x.id,
              seasonNumber: x.seasonNumber,
              episodeNumber: x.episodeNumber,
            };
          })
      : catalogue.movies.map((x, i) => {
          assert.equal(x.hasFile, false);
          return {
            kind: "film",
            movieId: x.id,
            tmdbId: i === 0 ? 2000000003 : 2000000005,
          };
        });
  assert.equal(targets.length, 2);
  assert.notDeepEqual(targets[0], targets[1]);
  const releasePaths = targets.map(
      (t) =>
        "/api/v3/release?" +
        (t.kind === "film"
          ? "movieId=" + t.movieId
          : "episodeId=" + t.episodeId),
    ),
    historyPaths = targets.map(
      (t) =>
        "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
        (t.kind === "film"
          ? "includeMovie=true&movieIds=" + t.movieId
          : "includeSeries=true&includeEpisode=true&seriesIds=" +
            t.seriesId +
            "&episodeId=" +
            t.episodeId),
    ),
    queuePaths = targets.map(
      (t) =>
        "/api/v3/queue?page=1&pageSize=25&" +
        (t.kind === "film"
          ? "movieIds=" + t.movieId
          : "seriesIds=" + t.seriesId),
    ),
    targetPaths = targets.flatMap((t) =>
      t.kind === "film"
        ? ["/api/v3/movie/" + t.movieId]
        : [
            "/api/v3/series/" + t.seriesId,
            "/api/v3/episode?seriesId=" + t.seriesId,
          ],
    );
  for (const p of historyPaths) assert.equal((await get(p)).totalRecords, 0);
  const titles =
    kind === "radarr"
      ? [
          "L.Ile.en.papier.2024.1080p.WEB-DL.H264-FIXTURE",
          "La.Montagne.en.carton.2024.1080p.WEB-DL.H264-FIXTURE",
        ]
      : [
          "Le.Phare.en.carton.S01E01.1080p.WEB-DL.H264-FIXTURE",
          "Le.Phare.en.carton.S01E02.1080p.WEB-DL.H264-FIXTURE",
        ];
  const identity = kind + "-release-group.fixture.invalid",
    { key, cert, ca } = await makeFixtureCertificate(
      identity,
      "ArrPilot synthetic group fixture CA",
    );
  const allow = new Set([
    "/api/v3/system/status",
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
    ...releasePaths,
    ...historyPaths,
    ...queuePaths,
    ...targetPaths,
  ]);
  const chosen = new Map(),
    evidence = new Map(),
    reads = [];
  let posts = 0,
    accepted = 0,
    refused = 0;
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
        process.stderr.write(
          "Native group fixture refused " +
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
        let body, index;
        if (writing) {
          try {
            index = posts;
            assert.ok(index < count);
            assert.ok(chosen.has(index));
            const value = JSON.parse(Buffer.concat(chunks).toString());
            assert.deepEqual(value, chosen.get(index));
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
                const releaseIndex = releasePaths.indexOf(incoming.url);
                if (reading && releaseIndex >= 0) {
                  const rows = JSON.parse(raw.toString()),
                    matches = rows.filter(
                      (r) =>
                        r.title === titles[releaseIndex] &&
                        r.approved === true &&
                        r.rejected === false &&
                        r.downloadAllowed === true,
                    );
                  assert.equal(matches.length, 1);
                  const c = matches[0];
                  chosen.set(releaseIndex, {
                    guid: c.guid,
                    indexerId: c.indexerId,
                  });
                  evidence.set(releaseIndex, {
                    guid: c.guid,
                    indexer: c.indexer,
                    protocol: c.protocol,
                    ...(c.protocol === "torrent" &&
                    typeof c.infoHash === "string"
                      ? { infoHash: c.infoHash }
                      : {}),
                  });
                  if (chosen.size === 2)
                    assert.notDeepEqual(chosen.get(0), chosen.get(1));
                }
                if (writing) {
                  assert.equal(response.statusCode, 200);
                  assert.equal(
                    projectReleaseGrabAcceptance(
                      chosen.get(index),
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
      {
        kind,
        name: "Synthetic " + kind + " group",
        baseUrl,
        apiKey: native.key,
      },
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
    const readConnect = createLocalVerifiedArrChannel(ca),
      releaseConnect = createLocalVerifiedReleaseGrabChannel(ca);
    const active = createActiveArrConnections({
      approval,
      store: lease,
      openEnvelope: envelope.open,
      connect: readConnect,
      releaseGrabQualified: () => true,
      releaseGrabFingerprints: fingerprints,
      releaseGrabConnect: releaseConnect,
    });
    const actor = fixture.adminId,
      source = draft.id;
    const call = (input) =>
      active(actor, fixture.previous, "native-release-group-web", input, {
        signal: globalThis.AbortSignal.timeout(30000),
        stillSignedIn: async () => true,
      });
    const check = await call({ action: "test", draftId: source });
    assert.equal(check.state, "tested");
    assert.equal(
      (await call({ action: "activate", draftId: source, proof: check.proof }))
        .state,
      "activated",
    );
    const grant = await call({
      action: "release-grab-access-prepare",
      draftId: source,
      enable: true,
    });
    assert.equal(grant.state, "release-grab-access-preview");
    assert.equal(
      (
        await call({
          action: "release-grab-access-confirm",
          draftId: source,
          enable: true,
          proof: grant.proof,
        })
      ).state,
      "release-grab-access-changed",
    );
    const clientId = "arrpilot-manual-native-group-proof",
      grantId = "native-release-group-proof";
    const store = await lease.openProductionOAuthReadGrants({
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(Buffer.alloc(32, 94)),
      enableReleaseGrabWrite: true,
      enableReleaseGrabBulk: true,
    });
    consent = store;
    const sessionDigest = readWebSessionDigest(fixture.previous),
      pin = approval.find(source),
      pinDigest = Buffer.from(pin.keySha256, "hex");
    try {
      const binding = await lease.readActiveArrBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        pinDigest,
        envelope.open,
      );
      assert.ok(binding);
      const revision = await store.commandConsentRevision(
        actor,
        source,
        "release-grab",
        sessionDigest,
      );
      assert.ok(revision);
      const input = {
        clientId,
        accountId: actor,
        sessionDigest,
        sources: [source],
        revisions: { [source]: binding.revision },
        commandRevisions: { [source]: { "release-grab": revision } },
      };
      assert.equal(
        await store.activate({
          ...input,
          grantId: "native-singleton-grant",
          scope: "library:read releases:search release:grab",
        }),
        true,
      );
      assert.equal(
        await store.activate({
          ...input,
          grantId,
          scope: "library:read releases:search release:grab release:bulk",
        }),
        true,
      );
    } finally {
      sessionDigest.fill(0);
      pinDigest.fill(0);
    }
    const service = createProductionReleaseGroupService({
      store: lease,
      approval,
      openEnvelope: envelope.open,
      fingerprints,
      readConnect,
      releaseConnect,
    });
    const expiry = Math.floor(Date.now() / 1000) + 270;
    let admissions = 0;
    const run = async (action, input) => {
      const signal = globalThis.AbortSignal.timeout(
        action === "execute" ? 190000 : 110000,
      );
      const stillAuthorized = async () =>
        !signal.aborted && !!(await store.read(clientId, grantId));
      const mint = (c) =>
        store.nativeReleaseGroupAuthority(
          clientId,
          grantId,
          actor,
          source,
          expiry,
          signal,
          c,
        );
      const context =
        action === "receipt" || action === "observe"
          ? {
              stage: "receipt",
              groupRef: input.groupRef,
              planDigest: input.planDigest,
              childId: input.operationId,
              position: input.position,
              size: input.size,
              selection: input.selection,
            }
          : { stage: "review" };
      const authority = await mint(context);
      if (!authority) return null;
      return service(
        {
          actor,
          authority,
          signal,
          stillAuthorized,
          mintChild: async (c) =>
            action === "execute" && (await stillAuthorized()) ? mint(c) : null,
          admitChildWrite: () => {
            admissions++;
            return admissions <= 2;
          },
        },
        action,
        input,
      );
    };
    assert.equal(
      await store.nativeReleaseGroupAuthority(
        clientId,
        "native-singleton-grant",
        actor,
        source,
        expiry,
        globalThis.AbortSignal.timeout(5000),
        { stage: "review" },
      ),
      null,
    );
    const items = [];
    for (const [i, target] of targets.entries()) {
      const q = { source, target, page: 1, pageSize: 10, filter: "compatible" };
      const first = await run("review", q);
      assert.ok(first?.sessionId);
      const candidate = first.rows.find(
        (r) => r.title === titles[i] && r.decision === "approved",
      );
      assert.ok(candidate);
      const prepared = await run("review", {
        ...q,
        sessionId: first.sessionId,
        prepareRank: candidate.rank,
      });
      assert.equal(prepared?.preparation?.status, "revalidated");
      const preparationRef = prepared.preparation.preparationRef;
      const confirmed = await run("review", {
        ...q,
        sessionId: first.sessionId,
        confirmPreparationRef: preparationRef,
      });
      assert.equal(confirmed?.confirmation?.status, "selection-recorded");
      assert.equal(
        confirmed.confirmation.duplicateEvidence.result,
        "not-proven",
      );
      assert.equal(
        confirmed.confirmation.duplicateEvidence.queue.totalRecords,
        0,
      );
      assert.equal(
        confirmed.confirmation.duplicateEvidence.history.totalRecords,
        0,
      );
      if (kind === "sonarr")
        assert.equal(
          confirmed.confirmation.duplicateEvidence.historyFilter,
          "episode",
        );
      items.push({
        target,
        sessionId: first.sessionId,
        preparationRef,
        rank: candidate.rank,
      });
    }
    assert.equal(posts, 0);
    assert.equal(feed.stats().downloads, 0);
    const preview = await run("prepare", { source, items });
    assert.equal(preview?.state, "prepared");
    const plan = preview.plan;
    assert.equal(plan.childIds.length, 2);
    for (const c of chosen.values())
      assert.ok(!JSON.stringify(preview).includes(c.guid));
    const exact = {
      source,
      items,
      groupRef: plan.groupRef,
      planDigest: plan.planDigest,
      confirmedByUser: true,
    };
    assert.equal(
      await run("execute", { ...exact, confirmedByUser: false }),
      null,
    );
    assert.equal(
      await run("execute", { ...exact, items: [...items].reverse() }),
      null,
    );
    assert.equal(posts, 0);
    const response = await run("execute", exact);
    assert.equal(response?.state, dropReply ? "stopped" : "complete");
    assert.deepEqual(
      response.children.map((c) => c.status),
      dropReply
        ? ["needs-reconciliation", "not-attempted"]
        : ["accepted", "accepted"],
    );
    assert.equal(posts, count);
    assert.equal(accepted, count);
    assert.equal(admissions, count);
    assert.equal(feed.stats().downloads, count);
    assert.equal(refused, 0);
    const beforeReplay = reads.length;
    assert.equal(await run("execute", exact), null);
    assert.equal(posts, count);
    assert.equal(reads.length, beforeReplay);
    const query = (i) => ({
      source,
      groupRef: plan.groupRef,
      planDigest: plan.planDigest,
      position: i + 1,
      size: 2,
      selection: items[i],
      operationId: plan.childIds[i],
    });
    for (let i = 0; i < 2; i++) {
      const expected =
        i >= count ? null : dropReply ? "outcome-unknown" : "accepted";
      const r = await run("receipt", query(i));
      if (expected === null) {
        assert.equal(r, null);
        assert.equal((await get(historyPaths[i])).totalRecords, 0);
        continue;
      }
      assert.equal(r?.receipt?.state, expected);
      assert.equal(r.receipt.nativeCommandId, null);
      assert.equal(r.receipt.transfer, "not-checked");
      assert.equal(r.receipt.file, "not-checked");
      const singleton = await store.nativeCommandAuthority(
        clientId,
        "native-singleton-grant",
        actor,
        source,
        "release-grab",
        expiry,
        globalThis.AbortSignal.timeout(5000),
      );
      assert.ok(singleton);
      assert.equal(
        (
          await lease.runProductionNativeCommandLedger(
            actor,
            "read",
            { sourceId: source, operationId: plan.childIds[i] },
            singleton,
          )
        ).state,
        "not-visible",
      );
      const receiptAuthority = await store.nativeReleaseGroupAuthority(
        clientId,
        grantId,
        actor,
        source,
        expiry,
        globalThis.AbortSignal.timeout(10000),
        {
          stage: "receipt",
          groupRef: plan.groupRef,
          planDigest: plan.planDigest,
          childId: plan.childIds[i],
          position: i + 1,
          size: 2,
          selection: items[i],
        },
      );
      assert.ok(receiptAuthority);
      const stored = await lease.runProductionNativeReleaseGroupLedger(
        actor,
        "read-release-evidence",
        { sourceId: source, operationId: plan.childIds[i] },
        receiptAuthority,
      );
      assert.equal(stored.state, "release-evidence");
      assert.deepEqual(
        fingerprints.compare(
          stored.fingerprint,
          {
            actor,
            source,
            activationId: stored.activationId,
            operationId: plan.childIds[i],
            target: targets[i],
          },
          evidence.get(i),
        ),
        { state: "match", basis: "reported-reference" },
      );
      const owner = await lease.runArrCommandLedger(actor, "read", {
        sourceId: source,
        operationId: plan.childIds[i],
      });
      assert.equal(owner.receipt.state, expected);
      assert.ok(!JSON.stringify(owner).includes(stored.fingerprint.reference));
      for (let attempt = 0; attempt < 20; attempt++) {
        if ((await get(historyPaths[i])).totalRecords === 1) break;
        await delay(250);
      }
      const history = await get(historyPaths[i]);
      assert.equal(history.totalRecords, 1);
      assert.equal(history.records[0].downloadId, undefined);
      const observed = await run("observe", query(i));
      assert.equal(observed?.state, "release-history-context");
      assert.equal(observed.history.grabRecordedInWindow, 1);
      assert.equal(observed.releaseEvidence?.state, "observed");
      assert.equal(observed.releaseEvidence?.referenceMatches, 1);
      assert.equal(observed.receiptCorrelation, "not-established");
      assert.equal(observed.file, "not-checked");
    }
    assert.equal(await store.revokeGrant(clientId, grantId, actor), true);
    assert.equal(await run("receipt", query(0)), null);
    assert.equal(await run("execute", exact), null);
    assert.equal(posts, count);
    consent.close();
    consent = undefined;
    await lease.release();
    lease = await acquireStartupDatabase(fixture.file);
    assert.equal(lease.status, "verified");
    const db = new DatabaseSync(fixture.file, {
      readOnly: true,
      allowExtension: false,
    });
    try {
      const rows = db
        .prepare(
          "SELECT i.id, i.state, g.group_ref, g.group_position, g.group_size FROM arr_command_intents i JOIN oauth_prod_native_release_group_intents g ON g.intent_id=i.id ORDER BY g.group_position",
        )
        .all();
      assert.equal(rows.length, count);
      for (const [i, row] of rows.entries()) {
        assert.equal(row.id, plan.childIds[i]);
        assert.equal(row.state, dropReply ? "outcome-unknown" : "accepted");
        assert.equal(row.group_ref, plan.groupRef);
        assert.equal(row.group_position, i + 1);
        assert.equal(row.group_size, 2);
      }
      assert.equal(
        db
          .prepare(
            "SELECT count(*) AS n FROM oauth_prod_native_command_intents",
          )
          .get().n,
        0,
      );
    } finally {
      db.close();
    }
    assert.equal(posts, count);
    assert.equal(refused, 0);
    process.stdout.write(
      "Pinned " +
        kind +
        " native exact release group: " +
        count +
        " artificial descriptor(s), " +
        (dropReply
          ? "lost first response, no tail"
          : "two accepted acknowledgments") +
        ", durable scoped receipts and no replay after revocation/restart.\n",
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
