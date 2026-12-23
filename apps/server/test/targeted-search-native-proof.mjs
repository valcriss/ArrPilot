import assert from "node:assert/strict";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { URL } from "node:url";
import { createServer } from "node:https";
import { request } from "node:http";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { createLocalVerifiedTargetedSearchChannel } from "../dist/network/local-verified-arr-command-channel.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import {
  createActiveArrConnections,
  activeArrBindingStore,
} from "../dist/application/active-arr-connection.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope, readWebSessionDigest } from "@arrpilot/security";
import { createPrivateCommandObservation } from "../dist/application/private-command-observation.js";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { localPreviewFixture } from "./local-preview-fixture.mjs";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";

const address = "192.168.249.17";
async function fixtureOnly() {
  const network = await readFile("/proc/net/dev", "utf8");
  assert.deepEqual(
    network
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

/** Real pinned native command through the Web application handler and
 * real SQLite lease, without touching any personal Arr instance. The vendor fixture has no download clients and
 * the fake feed is empty with automatic search disabled. */
export async function assertTargetedSearchNativeContract(kind, native, feed) {
  await fixtureOnly();
  assert.ok(["sonarr", "radarr"].includes(kind));
  feed.change("empty");
  const catalogue = await native.populate(feed, { destination: true });
  const localOrigin = "http://127.0.0.1:" + native.port + "/compat";
  async function get(path) {
    assert.match(
      path,
      /^\/api\/v3\/(?:episode\?seriesId=[1-9][0-9]*|command\/[1-9][0-9]*|queue\?page=1&pageSize=25)$/,
    );
    const r = await globalThis.fetch(localOrigin + path, {
      headers: { "X-Api-Key": native.key },
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(6000),
    });
    assert.equal(r.status, 200);
    return r.json();
  }
  let target;
  if (kind === "sonarr") {
    const seriesId = catalogue.series[0].id,
      episodes = await get("/api/v3/episode?seriesId=" + seriesId);
    assert.equal(episodes.length, 1);
    const e = episodes[0];
    assert.equal(e.hasFile, false);
    target = {
      kind: "episode",
      seriesId,
      episodeId: e.id,
      seasonNumber: e.seasonNumber,
      episodeNumber: e.episodeNumber,
    };
  } else {
    const movie = catalogue.movies[0];
    assert.equal(movie.hasFile, false);
    target = { kind: "film", movieId: movie.id, tmdbId: 2_000_000_003 };
  }
  const expected =
    target.kind === "film"
      ? { name: "MoviesSearch", movieIds: [target.movieId] }
      : { name: "EpisodeSearch", episodeIds: [target.episodeId] };
  const identity = kind + "-command.fixture.invalid",
    { key, cert, ca } = await makeFixtureCertificate(
      identity,
      "ArrPilot command fixture CA",
    );
  const seen = [],
    reads = [];
  const allowedReads = new Set([
    "/api/v3/system/status",
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
    "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
      (kind === "sonarr" ? "&includeSeries=true" : ""),
    "/api/v3/queue?page=1&pageSize=25",
  ]);
  const relay = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (incoming, outgoing) => {
      if (
        incoming.method === "GET" &&
        allowedReads.has(incoming.url) &&
        incoming.headers["x-api-key"] === native.key
      ) {
        reads.push(incoming.url);
        const upstream = request(
          {
            hostname: "127.0.0.1",
            port: native.port,
            path: "/compat" + incoming.url,
            method: "GET",
            headers: { "X-Api-Key": native.key, Connection: "close" },
            timeout: 6000,
          },
          (response) => {
            outgoing.writeHead(response.statusCode ?? 502, {
              "Content-Type":
                response.headers["content-type"] ?? "application/json",
              Connection: "close",
            });
            response.pipe(outgoing);
          },
        );
        upstream.on("timeout", () => upstream.destroy());
        upstream.on("error", () => {
          if (!outgoing.headersSent) outgoing.writeHead(502).end();
          else outgoing.destroy();
        });
        outgoing.once("close", () => upstream.destroy());
        upstream.end();
        return;
      }
      if (
        incoming.method !== "POST" ||
        incoming.url !== "/api/v3/command" ||
        incoming.headers["x-api-key"] !== native.key
      ) {
        outgoing.writeHead(403, { Connection: "close" }).end();
        return;
      }
      const chunks = [];
      let bytes = 0;
      incoming.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > 256) incoming.destroy();
        else chunks.push(chunk);
      });
      incoming.on("end", () => {
        let raw;
        try {
          raw = JSON.parse(Buffer.concat(chunks).toString());
          assert.deepEqual(raw, expected);
        } catch {
          outgoing.writeHead(400, { Connection: "close" }).end();
          return;
        }
        seen.push(raw);
        const body = Buffer.from(JSON.stringify(raw));
        const upstream = request(
          {
            hostname: "127.0.0.1",
            port: native.port,
            path: "/compat/api/v3/command",
            method: "POST",
            headers: {
              "X-Api-Key": native.key,
              "Content-Type": "application/json",
              "Content-Length": body.length,
              Connection: "close",
            },
            timeout: 6000,
          },
          (response) => {
            outgoing.writeHead(response.statusCode ?? 502, {
              "Content-Type":
                response.headers["content-type"] ?? "application/json",
              Connection: "close",
            });
            response.pipe(outgoing);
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
  try {
    const cleanups = [];
    let lease, consent;
    try {
      const fixture = await localPreviewFixture({
        after(fn) {
          cleanups.push(fn);
        },
      });
      const secret = Buffer.from(
        (
          await readFile(fixture.env.ARRPILOT_ENCRYPTION_KEY_FILE, "utf8")
        ).trim(),
        "hex",
      );
      const envelope = createSecretEnvelope(
        "installation-v1",
        new Map([["installation-v1", secret]]),
      );
      secret.fill(0);
      lease = await acquireStartupDatabase(fixture.file);
      assert.equal(lease.status, "verified");
      const baseUrl = "https://" + identity + ":" + relay.address().port + "/";
      const draft = await lease.createArrDraft(
        fixture.adminId,
        { kind, name: "Isolated " + kind, baseUrl, apiKey: native.key },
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
      const active = createActiveArrConnections({
        approval,
        store: lease,
        openEnvelope: envelope.open,
        connect: createLocalVerifiedArrChannel(ca),
        commandConnect: createLocalVerifiedTargetedSearchChannel(ca),
      });
      const call = (input, scope = "native-web-fixture") =>
        active(fixture.adminId, fixture.previous, scope, input, {
          signal: globalThis.AbortSignal.timeout(25000),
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
      const enable = await call({
        action: "targeted-access-prepare",
        draftId: draft.id,
        enable: true,
      });
      assert.equal(enable.state, "targeted-access-preview");
      assert.equal(
        (
          await call(
            {
              action: "targeted-access-confirm",
              draftId: draft.id,
              enable: true,
              proof: enable.proof,
            },
            "other-scope",
          )
        ).state,
        "stale",
      );
      assert.equal(
        (
          await call({
            action: "targeted-access-confirm",
            draftId: draft.id,
            enable: true,
            proof: enable.proof,
          })
        ).state,
        "targeted-access-changed",
      );
      assert.equal(
        (await call({ action: "list" })).items[0].state,
        "active-targeted-search",
      );
      const wanted = {
        source: draft.id,
        mode: "missing",
        monitored: true,
        page: 1,
        triage: true,
        selection: [target],
        targetedSearch: { stage: "prepare" },
      };
      const channel = kind === "sonarr" ? "web" : "mcp";
      let review, launch, reconcile;
      if (channel === "web") {
        review = async (query) =>
          (
            await call({
              action: "review",
              draftId: draft.id,
              review: "wanted",
              query,
            })
          ).result;
        launch = (query) =>
          call({ action: "targeted-search-execute", draftId: draft.id, query });
        reconcile = (query) =>
          call({
            action: "command-reconcile",
            draftId: draft.id,
            operationId: query.operationId,
          });
      } else {
        const auth = {
          token: "isolated-native-targeted-token",
          clientId: "fixture-client",
          resource: new URL("http://127.0.0.1:8081/mcp"),
          scopes: [
            "downloads:write",
            "library:read",
            "preferences:read",
            "releases:search",
          ],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
          extra: { accountId: fixture.adminId, consentId: "targeted-fixture" },
        };
        const bound = activeArrBindingStore({ store: lease, approval });
        const cat = createLocalMcpAdminConsentCatalogue(
          {
            approval,
            store: bound,
            openEnvelope: envelope.open,
            connect: createLocalVerifiedArrChannel(ca),
          },
          [draft.id],
          async () => auth,
          false,
          undefined,
          createPrivateCommandObservation(
            {
              approval,
              store: bound,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            },
            lease,
          ),
          bound,
          createLocalVerifiedTargetedSearchChannel(ca),
        );
        consent = cat.consent;
        assert.equal(
          await consent.activate({
            id: auth.extra.consentId,
            accountId: fixture.adminId,
            clientId: auth.clientId,
            sources: [draft.id],
            preferencesRead: true,
            targetedSearch: true,
            sessionDigest: () => readWebSessionDigest(fixture.previous),
            stillSignedIn: async () => true,
          }),
          true,
        );
        review = (query) =>
          cat.readPage.readWanted(
            auth,
            query,
            globalThis.AbortSignal.timeout(25000),
          );
        launch = (query) =>
          cat.readPage.executeTargetedSearch(
            auth,
            query,
            globalThis.AbortSignal.timeout(25000),
          );
        reconcile = (query) =>
          cat.readPage.reconcileCommandReceipt(
            auth,
            query,
            globalThis.AbortSignal.timeout(6000),
          );
        assert.equal(
          await cat.readPage.reconcileCommandReceipt(
            { ...auth, scopes: ["library:read"] },
            {
              source: draft.id,
              operationId: "00000000-0000-4000-8000-000000000001",
            },
            globalThis.AbortSignal.timeout(5000),
          ),
          null,
        );
        assert.equal(
          await cat.readPage.executeTargetedSearch(
            { ...auth, scopes: ["library:read"] },
            wanted,
            globalThis.AbortSignal.timeout(5000),
          ),
          null,
        );
      }
      const prepared = await review(wanted);
      assert.equal(prepared.state, "observed");
      assert.equal(
        prepared.targetedSearchPlan.state,
        "prepared",
        JSON.stringify(
          prepared.targetedSearchPlan.items?.map((r) => r.reasons),
        ),
      );
      assert.equal(
        prepared.targetedSearchPlan.personalExclusions,
        "owner-observed",
      );
      const confirmedQuery = {
        ...wanted,
        targetedSearch: {
          stage: "confirm",
          preparationRef: prepared.targetedSearchPlan.preparationRef,
        },
      };
      assert.equal((await launch(confirmedQuery)).state, "not-submitted");
      assert.equal(seen.length, 0);
      const confirmed = await review(confirmedQuery);
      assert.equal(confirmed.targetedSearchPlan.state, "confirmed-preview");
      assert.equal(seen.length, 0);
      const result = await launch(confirmedQuery);
      assert.equal(result.state, "journal-result");
      assert.equal(
        result.result.receipt.state,
        "accepted",
        JSON.stringify(result.result.receipt.state),
      );
      assert.equal(
        result.result.receipt.operationId,
        prepared.targetedSearchPlan.preparationRef,
      );
      assert.equal(result.result.receipt.channel, channel);
      assert.equal(result.result.receipt.file, "not-checked");
      assert.equal(result.result.receipt.transfer, "not-checked");
      const response = {
        nativeCommandId: result.result.receipt.nativeCommandId,
      };
      assert.equal((await launch(confirmedQuery)).state, "not-submitted");
      let command;
      for (let i = 0; i < 60; i++) {
        command = await get("/api/v3/command/" + response.nativeCommandId);
        assert.equal(command.id, response.nativeCommandId);
        assert.equal(command.name, expected.name);
        if (kind === "radarr")
          assert.deepEqual(command.body.movieIds, expected.movieIds);
        else assert.deepEqual(command.body.episodeIds, expected.episodeIds);
        if (
          ["completed", "failed", "aborted", "cancelled", "orphaned"].includes(
            command.status,
          )
        )
          break;
        await delay(250);
      }
      assert.ok(
        ["completed", "failed", "aborted", "cancelled", "orphaned"].includes(
          command.status,
        ),
        "Native command did not finish in isolated fixture",
      );
      assert.ok(
        ["completed", "failed", "aborted", "cancelled"].includes(
          command.status,
        ),
        "Orphaned or uncertain native command must never reconcile",
      );
      allowedReads.add("/api/v3/command/" + response.nativeCommandId);
      const query = {
        source: draft.id,
        operationId: result.result.receipt.operationId,
      };
      const recorded = await reconcile(query);
      assert.equal(recorded.state, "reconciled", JSON.stringify(recorded));
      assert.equal(recorded.receipt.state, "accepted");
      assert.equal(recorded.receipt.nativeCommandId, response.nativeCommandId);
      assert.equal(recorded.receipt.reconciliation.status, command.status);
      assert.deepEqual(recorded.receipt.events, result.result.receipt.events);
      assert.equal(recorded.receipt.file, "not-checked");
      assert.equal(recorded.receipt.transfer, "not-checked");
      assert.deepEqual(await reconcile(query), recorded);
      const preflight = await lease.runArrCommandLedger(
        fixture.adminId,
        "preflight",
        { sourceId: draft.id, targets: [target] },
      );
      assert.equal(preflight.entries[0].conflict, "own-recent");
      assert.deepEqual(seen, [expected]);
      process.stdout.write(
        "Verified durable terminal reconciliation and local 24-hour cooldown on native " +
          kind +
          " through " +
          channel +
          "; no extra native POST.\n",
      );
      const revoke = await call({
        action: "targeted-access-prepare",
        draftId: draft.id,
        enable: false,
      });
      assert.equal(revoke.state, "targeted-access-preview");
      assert.equal(
        (
          await call({
            action: "targeted-access-confirm",
            draftId: draft.id,
            enable: false,
            proof: revoke.proof,
          })
        ).state,
        "targeted-access-changed",
      );
      assert.equal(
        (await call({ action: "list" })).items[0].state,
        "active-read-only",
      );
      const revokedReconcile = await reconcile(query);
      if (channel === "web")
        assert.equal(revokedReconcile.state, "not-reconciled");
      else assert.equal(revokedReconcile, null);
      const revokedLaunch = await launch(confirmedQuery);
      if (channel === "web") assert.equal(revokedLaunch.state, "not-submitted");
      else assert.equal(revokedLaunch, null);
      assert.equal(
        (await call({ action: "journal", draftId: draft.id })).receipts[0]
          .nativeCommandId,
        response.nativeCommandId,
      );
      assert.deepEqual(seen, [expected]);
      assert.equal(
        (await get("/api/v3/queue?page=1&pageSize=25")).totalRecords,
        0,
      );
      assert.equal(feed.stats().downloads, 0);
      assert.ok(reads.some((path) => path.includes("/wanted/missing")));
      process.stdout.write(
        "Verified explicit source write approval, fresh review, single " +
          channel +
          " execution, durable journal, replay refusal and revocation on native " +
          kind +
          "; no download or monitoring change.\n",
      );
      process.stdout.write(
        "Verified exact native " +
          expected.name +
          " POST and command identity on isolated " +
          kind +
          " through dedicated TLS channel; no download or monitoring change.\n",
      );
    } finally {
      consent?.close();
      if (lease?.status === "verified") await lease.release();
      for (const cleanup of cleanups.reverse()) await cleanup();
    }
  } finally {
    relay.closeAllConnections();
    if (relay.listening)
      await new Promise((resolve, reject) =>
        relay.close((error) => (error ? reject(error) : resolve())),
      );
  }
}
