import { createActiveArrLibraryCollector } from "../dist/application/active-arr-library-collector.js";
import { createPrivateLibraryGrowth } from "../dist/application/private-library-growth.js";
import { createActiveArrCalendarCollector } from "../dist/application/active-arr-calendar-collector.js";
import { privateNativeCalendarObservationPath } from "../dist/application/private-native-calendar-observation.js";
import { createActiveArrDownloadCollector } from "../dist/application/active-arr-download-collector.js";
import { createPrivateDownloadObservations } from "../dist/application/private-download-observations.js";
import { createArrWebhookHints } from "../dist/application/arr-webhook-hints.js";
import { createActiveArrWebhookReconciler } from "../dist/application/active-arr-webhook-reconcile.js";
import { createArrWebhookBus } from "../dist/application/arr-webhook-bus.js";
import {
  createLocalArrWebhookRoute,
  arrWebhookPrefix,
} from "../dist/http/local-arr-webhook-route.js";
import { createActiveArrHealthCollector } from "../dist/application/active-arr-health-collector.js";
import { createPrivateHealthHistory } from "../dist/application/private-health-history.js";
import assert from "node:assert/strict";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { URL } from "node:url";
import { createServer } from "node:https";
import { request, createServer as createHttpServer } from "node:http";
import { createHash, randomBytes, createSecretKey } from "node:crypto";
import { createProductionNativeCommandService } from "../dist/application/production-native-command-service.js";
import { createProductionTargetedBatchService } from "../dist/application/production-targeted-batch-service.js";
import { targetedBatchChildId } from "../dist/application/active-arr-targeted-batch-execution.js";
import { createReleaseEvidenceFingerprints } from "../dist/application/private-release-evidence-fingerprint.js";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { createLocalVerifiedTargetedSearchChannel } from "../dist/network/local-verified-arr-command-channel.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import {
  createActiveArrConnections,
  activeArrBindingStore,
} from "../dist/application/active-arr-connection.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import {
  acquireStartupDatabase,
  calendarWindowsAt,
  calendarPollMs,
} from "@arrpilot/database";
import { createSecretEnvelope, readWebSessionDigest } from "@arrpilot/security";
import { createPrivateSchedulerInventory } from "../dist/application/private-scheduler-inventory.js";
import { createPrivateCommandJournal } from "../dist/application/private-command-journal.js";
import { createPrivateCommandObservation } from "../dist/application/private-command-observation.js";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { createSchedulerReconciliation } from "../dist/application/scheduled-search-reconciliation.js";
import { createSchedulerHealthObserver } from "../dist/application/scheduled-search-health.js";
import { createScheduledSearchWorker } from "../dist/application/scheduled-search-worker.js";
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
export async function assertTargetedSearchNativeContract(
  kind,
  native,
  feed,
  {
    batch = false,
    dropFirstResponse = false,
    scheduler = false,
    productionOAuth = false,
    productionBatchOAuth = false,
  } = {},
) {
  await fixtureOnly();
  assert.ok(["sonarr", "radarr"].includes(kind));
  assert.ok(!dropFirstResponse || batch);
  assert.ok(!scheduler || (batch && !dropFirstResponse));
  assert.ok(
    !productionOAuth ||
      (!batch && !scheduler && !dropFirstResponse && !productionBatchOAuth),
  );
  assert.ok(!productionBatchOAuth || (batch && !scheduler && !productionOAuth));
  feed.change("empty");
  const catalogue = await native.populate(feed, { destination: true, batch });
  const localOrigin = "http://127.0.0.1:" + native.port + "/compat";
  async function get(path) {
    assert.match(
      path,
      /^\/api\/v3\/(?:system\/status|episode\?seriesId=[1-9][0-9]*|command\/[1-9][0-9]*|queue\?page=1&pageSize=25)$/,
    );
    const r = await globalThis.fetch(localOrigin + path, {
      headers: { "X-Api-Key": native.key },
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(6000),
    });
    assert.equal(r.status, 200);
    return r.json();
  }
  let targets;
  if (kind === "sonarr") {
    const seriesId = catalogue.series[0].id,
      episodes = await get("/api/v3/episode?seriesId=" + seriesId);
    assert.equal(episodes.length, batch ? 2 : 1);
    targets = episodes
      .sort((a, b) => a.episodeNumber - b.episodeNumber)
      .map((e) => {
        assert.equal(e.hasFile, false);
        return {
          kind: "episode",
          seriesId,
          episodeId: e.id,
          seasonNumber: e.seasonNumber,
          episodeNumber: e.episodeNumber,
        };
      });
  } else {
    assert.equal(catalogue.movies.length, batch ? 2 : 1);
    targets = catalogue.movies.map((movie, index) => {
      assert.equal(movie.hasFile, false);
      return {
        kind: "film",
        movieId: movie.id,
        tmdbId: index === 0 ? 2_000_000_003 : 2_000_000_005,
      };
    });
  }
  const expectedCommands = targets.map((target) =>
    target.kind === "film"
      ? { name: "MoviesSearch", movieIds: [target.movieId] }
      : { name: "EpisodeSearch", episodeIds: [target.episodeId] },
  );
  const target = targets[0],
    expected = expectedCommands[0];
  const identity = kind + "-command.fixture.invalid",
    { key, cert, ca } = await makeFixtureCertificate(
      identity,
      "ArrPilot command fixture CA",
    );
  const seen = [],
    reads = [];
  let droppedNativeId = null;
  const allowedReads = new Set([
    "/api/v3/system/status",
    "/api/v3/health",
    "/api/v3/diskspace",
    "/api/v3/qualityprofile",
    "/api/v3/rootfolder",
    "/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
      (kind === "sonarr" ? "&includeSeries=true" : ""),
    "/api/v3/queue?page=1&pageSize=25",
  ]);
  if (batch && !dropFirstResponse) {
    for (const t of targets) {
      if (t.kind === "film") allowedReads.add("/api/v3/movie/" + t.movieId);
      else {
        allowedReads.add("/api/v3/series/" + t.seriesId);
        allowedReads.add("/api/v3/episode?seriesId=" + t.seriesId);
      }
    }
  }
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
          assert.ok(seen.length < expectedCommands.length);
          assert.deepEqual(raw, expectedCommands[seen.length]);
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
            if (dropFirstResponse && seen.length === 1) {
              // Deliberately lose the reply only AFTER the isolated vendor
              // accepted and returned the command. No response reaches the
              // application and it must never invent the native ID.
              const pieces = [];
              let total = 0;
              response.on("data", (chunk) => {
                total += chunk.length;
                if (total <= 65536) pieces.push(chunk);
                else response.destroy();
              });
              response.on("error", () => outgoing.destroy());
              response.on("end", () => {
                try {
                  const raw = JSON.parse(Buffer.concat(pieces).toString());
                  if (
                    [200, 201, 202].includes(response.statusCode) &&
                    Number.isSafeInteger(raw.id) &&
                    raw.id > 0
                  )
                    droppedNativeId = raw.id;
                } catch {
                  /* asserted later without exposing native response */
                }
                outgoing.destroy();
              });
              return;
            }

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
      const fingerprints = createReleaseEvidenceFingerprints(secret);
      secret.fill(0);
      lease = await acquireStartupDatabase(
        fixture.file,
        scheduler ? "production" : "local",
      );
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
        schedulerAvailable: () => scheduler,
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
      if (productionOAuth || productionBatchOAuth) {
        const actor = fixture.adminId,
          clientId = "arrpilot-manual-native-targeted-proof",
          grantId = "native-targeted-proof";
        const store = await lease.openProductionOAuthReadGrants({
          issuer: "https://arrpilot.example.com",
          grantKey: createSecretKey(Buffer.alloc(32, 92)),
          enableTargetedSearchWrite: true,
          ...(productionBatchOAuth ? { enableTargetedSearchBulk: true } : {}),
        });
        consent = store;
        const sessionDigest = readWebSessionDigest(fixture.previous);
        const pin = approval.find(draft.id),
          pinDigest = Buffer.from(pin.keySha256, "hex");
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
            "targeted-search",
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
              commandRevisions: { [draft.id]: { "targeted-search": revision } },
              scope:
                "library:read quality:read downloads:read releases:search preferences:read downloads:write" +
                (productionBatchOAuth ? " downloads:bulk" : ""),
            }),
            true,
          );
        } finally {
          sessionDigest.fill(0);
          pinDigest.fill(0);
        }
        if (productionBatchOAuth) {
          const service = createProductionTargetedBatchService({
            store: lease,
            approval,
            openEnvelope: envelope.open,
            readConnect: createLocalVerifiedArrChannel(ca),
            targetedConnect: createLocalVerifiedTargetedSearchChannel(ca),
          });
          const expiry = Math.floor(Date.now() / 1000) + 180;
          const mint = (signal, context) =>
            store.nativeTargetedBatchAuthority(
              clientId,
              grantId,
              actor,
              draft.id,
              expiry,
              signal,
              context,
            );
          const run = async (action, input) => {
            const signal = globalThis.AbortSignal.timeout(
              action === "execute" ? 70000 : 30000,
            );
            const stillAuthorized = async () =>
              !signal.aborted && !!(await store.read(clientId, grantId));
            const context =
              action === "receipt" || action === "reconcile"
                ? {
                    stage: "receipt",
                    batchRef: input.batchRef,
                    planDigest: input.planDigest,
                    childId: targetedBatchChildId(
                      input.batchRef,
                      draft.id,
                      input.position - 1,
                      input.target,
                    ),
                    position: input.position,
                    size: input.size,
                    target: input.target,
                  }
                : { stage: "review" };
            const authority = await mint(signal, context);
            return authority
              ? service(
                  {
                    actor,
                    authority,
                    signal,
                    stillAuthorized,
                    mintChild: async (c) =>
                      action === "execute" &&
                      c.stage === "child" &&
                      (await stillAuthorized())
                        ? mint(signal, c)
                        : null,
                  },
                  action,
                  input,
                )
              : null;
          };
          const selection = { source: draft.id, targets, page: 1 };
          const prepared = await run("review", selection);
          assert.equal(
            prepared?.page?.targetedSearchPlan?.state,
            "prepared",
            JSON.stringify(prepared),
          );
          const preparationRef =
            prepared.page.targetedSearchPlan.preparationRef;
          assert.equal(prepared.planDigest, null);
          const prematurely = await run("execute", {
            ...selection,
            preparationRef,
            planDigest: "a".repeat(64),
            confirmedByUser: true,
          });
          assert.equal(prematurely?.state, "not-submitted");
          const reviewed = await run("review", {
            ...selection,
            preparationRef,
          });
          assert.equal(
            reviewed?.page?.targetedSearchPlan?.state,
            "confirmed-preview",
            JSON.stringify(reviewed),
          );
          assert.match(reviewed.planDigest, /^[a-f0-9]{64}$/u);
          const planDigest = reviewed.planDigest,
            launch = {
              ...selection,
              preparationRef,
              planDigest,
              confirmedByUser: true,
            };
          assert.equal(
            await run("execute", { ...launch, confirmedByUser: false }),
            null,
          );
          assert.equal(
            await run("execute", {
              ...launch,
              source: "arr-00000000-0000-0000-0000-000000000001",
            }),
            null,
          );
          assert.deepEqual(seen, []);
          const submitted = await run("execute", launch);
          assert.equal(
            submitted?.state,
            "batch-result",
            JSON.stringify(submitted),
          );
          assert.equal(submitted.batchRef, preparationRef);
          assert.equal(submitted.planDigest, planDigest);
          assert.equal(submitted.transfer, "not-checked");
          assert.equal(submitted.file, "not-checked");
          assert.deepEqual(
            submitted.entries.map((e) => e.outcome),
            dropFirstResponse
              ? ["outcome-unknown", "not-attempted"]
              : ["accepted", "accepted"],
            JSON.stringify(submitted),
          );
          assert.deepEqual(
            submitted.entries.map((e) => e.target),
            targets,
          );
          assert.deepEqual(
            seen,
            dropFirstResponse ? [expectedCommands[0]] : expectedCommands,
          );
          assert.equal((await run("execute", launch))?.state, "not-submitted");
          const receipts = [];
          for (let index = 0; index < targets.length; index++) {
            const t = targets[index],
              e = submitted.entries[index];
            const q = {
              source: draft.id,
              batchRef: preparationRef,
              planDigest,
              position: index + 1,
              size: targets.length,
              target: t,
            };
            const op = targetedBatchChildId(preparationRef, draft.id, index, t);
            assert.equal(e.operationId, op);
            if (dropFirstResponse && index === 1) {
              assert.equal(await run("receipt", q), null);
              assert.equal(e.nativeCommandId, undefined);
              continue;
            }
            const result = await run("receipt", q);
            const row = result?.receipt;
            assert.equal(
              row?.state,
              dropFirstResponse ? "outcome-unknown" : "accepted",
              JSON.stringify(result),
            );
            assert.equal(row.channel, "mcp");
            assert.equal(row.operationId, op);
            assert.deepEqual(row.batch, {
              reference: preparationRef,
              position: index + 1,
              size: targets.length,
            });
            assert.equal(row.transfer, "not-checked");
            assert.equal(row.file, "not-checked");
            assert.equal(
              await run("receipt", { ...q, planDigest: "b".repeat(64) }),
              null,
            );
            const standalone = await store.nativeCommandAuthority(
              clientId,
              grantId,
              actor,
              draft.id,
              "targeted-search",
              expiry,
              globalThis.AbortSignal.timeout(10000),
            );
            assert.ok(standalone);
            assert.equal(
              (
                await lease.runProductionNativeCommandLedger(
                  actor,
                  "read",
                  { sourceId: draft.id, operationId: op },
                  standalone,
                )
              ).state,
              "not-visible",
            );
            const local = await lease.runArrCommandLedger(actor, "read", {
              sourceId: draft.id,
              operationId: op,
            });
            assert.equal(local.receipt.operationId, op);
            if (dropFirstResponse) {
              assert.equal(row.nativeCommandId, null);
              assert.ok(
                Number.isSafeInteger(droppedNativeId) && droppedNativeId > 0,
              );
              const actual = await get("/api/v3/command/" + droppedNativeId);
              assert.equal(actual.id, droppedNativeId);
              assert.equal(actual.name, expectedCommands[index].name);
              assert.deepEqual(
                actual.body[kind === "radarr" ? "movieIds" : "episodeIds"],
                expectedCommands[index][
                  kind === "radarr" ? "movieIds" : "episodeIds"
                ],
              );
              assert.equal(
                (await run("reconcile", q))?.state,
                "not-reconciled",
              );
            } else {
              assert.equal(row.nativeCommandId, e.nativeCommandId);
              let command;
              for (let n = 0; n < 60; n++) {
                command = await get("/api/v3/command/" + row.nativeCommandId);
                if (
                  ["completed", "failed", "aborted", "cancelled"].includes(
                    command.status,
                  )
                )
                  break;
                await delay(250);
              }
              assert.ok(
                ["completed", "failed", "aborted", "cancelled"].includes(
                  command.status,
                ),
              );
              assert.equal(command.name, expectedCommands[index].name);
              assert.deepEqual(
                command.body[kind === "radarr" ? "movieIds" : "episodeIds"],
                expectedCommands[index][
                  kind === "radarr" ? "movieIds" : "episodeIds"
                ],
              );
              allowedReads.add("/api/v3/command/" + row.nativeCommandId);
              const reconciled = await run("reconcile", q);
              assert.equal(
                reconciled?.state,
                "reconciled",
                JSON.stringify(reconciled),
              );
              assert.equal(
                reconciled.receipt.reconciliation.status,
                command.status,
              );
            }
            receipts.push({ q, op });
          }
          const local = await lease.runArrCommandLedger(actor, "list", {
            sourceId: draft.id,
            batchRef: preparationRef,
          });
          assert.equal(local.state, "listed");
          assert.equal(local.receipts.length, dropFirstResponse ? 1 : 2);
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
          assert.equal(await run("execute", launch), null);
          for (const { q, op } of receipts) {
            assert.equal(await run("receipt", q), null);
            const owner = await lease.runArrCommandLedger(actor, "read", {
              sourceId: draft.id,
              operationId: op,
            });
            assert.equal(owner.receipt.operationId, op);
          }
          assert.deepEqual(
            seen,
            dropFirstResponse ? [expectedCommands[0]] : expectedCommands,
          );
          assert.equal(
            (await get("/api/v3/queue?page=1&pageSize=25")).totalRecords,
            0,
          );
          assert.equal(feed.stats().downloads, 0);
          process.stdout.write(
            "Verified production group consent, exact ordered native commands, receipts, revocation and no downloads on pinned " +
              kind +
              (dropFirstResponse
                ? " (lost first response, no second POST)"
                : " (two terminal reconciliations)") +
              ".\n",
          );
          return;
        }
        const service = createProductionNativeCommandService({
          store: lease,
          approval,
          openEnvelope: envelope.open,
          fingerprints,
          readConnect: createLocalVerifiedArrChannel(ca),
          targetedConnect: createLocalVerifiedTargetedSearchChannel(ca),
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
            "targeted-search",
            expiry,
            signal,
          );
          return authority
            ? service(
                { actor, authority, signal, stillAuthorized },
                "targeted-search",
                action,
                input,
              )
            : null;
        };
        const selection = { source: draft.id, target, page: 1 };
        const prepared = await run("review", selection);
        assert.equal(prepared?.targetedSearchPlan?.state, "prepared");
        const preparationRef = prepared.targetedSearchPlan.preparationRef;
        const launch = { ...selection, preparationRef, confirmedByUser: true };
        assert.equal((await run("execute", launch)).state, "not-submitted");
        assert.equal(seen.length, 0);
        const reviewed = await run("review", { ...selection, preparationRef });
        assert.equal(reviewed?.targetedSearchPlan?.state, "confirmed-preview");
        const submitted = await run("execute", launch);
        assert.equal(
          submitted?.receipt?.state,
          "accepted",
          JSON.stringify(submitted),
        );
        assert.equal(submitted.receipt.channel, "mcp");
        assert.equal(submitted.receipt.operationId, preparationRef);
        assert.equal(submitted.receipt.file, "not-checked");
        assert.deepEqual(seen, [expected]);
        const nativeId = submitted.receipt.nativeCommandId;
        let command;
        for (let i = 0; i < 60; i++) {
          command = await get("/api/v3/command/" + nativeId);
          if (
            ["completed", "failed", "aborted", "cancelled"].includes(
              command.status,
            )
          )
            break;
          await delay(250);
        }
        assert.ok(
          ["completed", "failed", "aborted", "cancelled"].includes(
            command.status,
          ),
        );
        allowedReads.add("/api/v3/command/" + nativeId);
        const q = { source: draft.id, operationId: preparationRef };
        const reconciled = await run("reconcile", q);
        assert.equal(
          reconciled?.state,
          "reconciled",
          JSON.stringify(reconciled),
        );
        assert.equal(reconciled.receipt.nativeCommandId, nativeId);
        assert.equal(reconciled.receipt.reconciliation.status, command.status);
        assert.equal((await run("receipt", q)).receipt.state, "accepted");
        assert.equal((await run("execute", launch)).state, "not-submitted");
        assert.equal(
          (
            await lease.runArrCommandLedger(actor, "preflight", {
              sourceId: draft.id,
              targets: [target],
            })
          ).entries[0].conflict,
          "own-recent",
        );
        const revoke = await call({
          action: "targeted-access-prepare",
          draftId: draft.id,
          enable: false,
        });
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
        assert.equal(await run("execute", launch), null);
        assert.equal(await run("reconcile", q), null);
        assert.equal(
          (
            await lease.runArrCommandLedger(actor, "read", {
              sourceId: draft.id,
              operationId: preparationRef,
            })
          ).receipt.nativeCommandId,
          nativeId,
        );
        assert.deepEqual(seen, [expected]);
        assert.equal(
          (await get("/api/v3/queue?page=1&pageSize=25")).totalRecords,
          0,
        );
        assert.equal(feed.stats().downloads, 0);
        process.stdout.write(
          "Verified exact native " +
            expected.name +
            " via production scope, revoked grant, one native POST and terminal reconciliation, no media.\n",
        );
        return;
      }
      if (batch && !dropFirstResponse) {
        const preview = await call({
          action: "scheduled-draft-prepare",
          draftId: draft.id,
          mode: "missing",
          selection: targets.map((target) => ({ target, priority: 50 })),
          intervalDays: 1,
          perRun: 10,
          perDay: 50,
          cooldownDays: 1,
        });
        assert.equal(preview.state, "scheduled-draft-preview");
        assert.equal(preview.effect, "save-disabled-draft-only");
        assert.equal(preview.execution, "not-attempted");
        assert.equal(preview.items.length, targets.length);
        const plan = {
          action: "scheduled-draft-save",
          draftId: draft.id,
          proof: preview.proof,
        };
        assert.equal(
          (await call(plan, "other-scope")).state,
          "scheduled-draft-stale",
        );
        const saved = await call(plan);
        assert.equal(saved.state, "scheduled-draft-saved");
        assert.equal(saved.status, "draft");
        assert.equal(saved.execution, "not-attempted");
        assert.equal((await call(plan)).state, "scheduled-draft-stale");
        const inventory = await call({
          action: "scheduled-draft-list",
          draftId: draft.id,
        });
        assert.equal(inventory.state, "scheduled-drafts");
        assert.equal(inventory.rules.length, 1);
        assert.equal(inventory.rules[0].id, saved.ruleId);
        const review = await call({
          action: "scheduled-draft-read",
          draftId: draft.id,
          ruleId: saved.ruleId,
        });
        assert.equal(review.state, "scheduled-draft");
        assert.deepEqual(
          review.draft.targets.map(({ target }) => target),
          targets,
        );
        const digest = readWebSessionDigest(fixture.previous);
        try {
          const durable = await lease.readScheduledSearchDraft(
            fixture.adminId,
            saved.ruleId,
            digest,
          );
          assert.equal(durable.status, "draft");
          assert.equal(durable.targets.length, targets.length);
          for (const row of durable.targets)
            assert.match(row.profileRevision, /^[a-f0-9]{64}$/u);
          if (scheduler) {
            // Short proposed time only in this isolated fixture. The exact
            // profile observation comes from the actual native Web review.
            const dueAt = Date.now() + 6000;
            const candidate = await lease.createScheduledSearchDraft(
              fixture.adminId,
              {
                sourceId: durable.sourceId,
                activationId: durable.activationId,
                writeEpoch: durable.writeEpoch,
                mode: durable.mode,
                nextRunMs: dueAt,
                intervalMs: 86400000,
                perRun: 10,
                perDay: 50,
                cooldownMs: 86400000,
                targets: durable.targets.map(
                  ({ target, profileRevision, priority }) => ({
                    target,
                    profileRevision,
                    priority,
                  }),
                ),
              },
              digest,
            );
            assert.ok(candidate?.id);
            const consentPreview = await call({
              action: "scheduled-rule-prepare",
              draftId: draft.id,
              ruleId: candidate.id,
            });
            assert.equal(consentPreview.state, "scheduled-rule-preview");
            assert.equal(
              consentPreview.effect,
              "separate-durable-scheduler-consent",
            );
            assert.equal(
              Object.hasOwn(consentPreview, "configurationDigest"),
              false,
            );
            const confirmation = {
              action: "scheduled-rule-confirm",
              draftId: draft.id,
              ruleId: candidate.id,
              proof: consentPreview.proof,
            };
            assert.equal(
              (await call(confirmation, "different-scope")).state,
              "scheduled-rule-stale",
            );
            const confirmed = await call(confirmation);
            assert.equal(confirmed.state, "scheduled-rule-enabled");
            const rule = confirmed.rule;
            assert.equal(rule.status, "enabled");
            // The pinned binary proof must exercise the same durable
            // production-only approval domain as production Web, not a local
            // fixture rule that would be invisible to the production worker.
            fixture.withDb((db) => {
              const binding = db
                .prepare(
                  "SELECT configuration_digest,assignment_revision,factor_id FROM arr_production_scheduler_consents WHERE rule_id=?",
                )
                .get(rule.ruleId);
              assert.match(binding.configuration_digest, /^[0-9a-f]{64}$/u);
              assert.ok(binding.assignment_revision > 0);
              assert.equal(typeof binding.factor_id, "string");
            });
            assert.equal(
              (await call(confirmation)).state,
              "scheduled-rule-stale",
            );
            assert.equal(
              (await call({ action: "scheduled-rule-list", draftId: draft.id }))
                .rules[0].ruleId,
              rule.ruleId,
            );
            assert.equal(seen.length, 0);
            const observeHealth = createSchedulerHealthObserver({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            });
            const maintenanceStart = Date.now() + 100;
            const window = await lease.createSchedulerMaintenance(
              fixture.adminId,
              {
                sourceId: draft.id,
                startsAtMs: maintenanceStart,
                durationMs: 60000,
                repeatMs: 0,
                endsAtMs: maintenanceStart + 60000,
              },
              digest,
            );
            assert.ok(window);
            await delay(Math.max(0, maintenanceStart - Date.now()) + 10);
            const binding = await lease.readSchedulerHealthBinding(rule.ruleId);
            assert.equal(binding.maintenance, true);
            const dueRule = {
              ruleId: rule.ruleId,
              sourceId: draft.id,
              activationId: candidate.activationId,
            };
            assert.equal(
              (
                await observeHealth(
                  dueRule,
                  globalThis.AbortSignal.timeout(10000),
                )
              ).state,
              "maintenance",
            );
            assert.equal(seen.length, 0);
            assert.equal(
              await lease.cancelSchedulerMaintenance(
                fixture.adminId,
                window,
                digest,
              ),
              true,
            );
            assert.equal(
              (
                await observeHealth(
                  dueRule,
                  globalThis.AbortSignal.timeout(10000),
                )
              ).state,
              "ready",
            );
            await delay(Math.max(0, dueAt - Date.now()) + 10);
            const worker = createScheduledSearchWorker({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
              commandConnect: createLocalVerifiedTargetedSearchChannel(ca),
              observeHealth,
            });
            assert.equal(
              (await worker(globalThis.AbortSignal.timeout(90000))).state,
              "cycle-reviewed",
            );
            assert.deepEqual(seen, expectedCommands);
            const journal = await lease.runArrCommandLedger(
              fixture.adminId,
              "list",
              { sourceId: draft.id },
            );
            assert.equal(journal.state, "listed");
            assert.equal(journal.receipts.length, targets.length);
            for (const receipt of journal.receipts) {
              assert.equal(receipt.channel, "scheduler");
              assert.ok(receipt.schedulerRunId);
              assert.equal(receipt.state, "accepted");
              assert.equal(receipt.events[0].origin, "scheduler");
              assert.equal(receipt.events[1].origin, "scheduler");
              assert.equal(receipt.transfer, "not-checked");
            }
            for (const receipt of journal.receipts) {
              allowedReads.add("/api/v3/command/" + receipt.nativeCommandId);
              let final;
              for (let i = 0; i < 60; i++) {
                final = await get("/api/v3/command/" + receipt.nativeCommandId);
                if (
                  ["completed", "failed", "aborted", "cancelled"].includes(
                    final.status,
                  )
                )
                  break;
                await delay(250);
              }
              assert.ok(
                ["completed", "failed", "aborted", "cancelled"].includes(
                  final.status,
                ),
              );
            }
            const reconcile = createSchedulerReconciliation({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            });
            await reconcile(globalThis.AbortSignal.timeout(30000));
            const reconciled = await lease.runArrCommandLedger(
              fixture.adminId,
              "list",
              { sourceId: draft.id },
            );
            for (const receipt of reconciled.receipts) {
              assert.ok(receipt.reconciliation);
              assert.equal(receipt.transfer, "not-checked");
            }
            assert.deepEqual(await lease.listSchedulerReceipts(null), []);
            assert.deepEqual(await lease.listDueSchedulerRules(), []);
            assert.equal(
              (await worker(globalThis.AbortSignal.timeout(90000))).state,
              "idle",
            );
            assert.equal(seen.length, targets.length);
            assert.equal(
              (
                await call({
                  action: "scheduled-rule-cancel",
                  draftId: draft.id,
                  ruleId: rule.ruleId,
                })
              ).state,
              "scheduled-rule-cancelled",
            );
            const healthCollector = createActiveArrHealthCollector({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            });
            await healthCollector(globalThis.AbortSignal.timeout(20000));
            // Isolated actual native calendar GETs: the relay admits only the
            // two exact windows around this slot, solely for this probe.
            const calendarPaths = new Set(
              [
                ...calendarWindowsAt(Date.now()),
                ...calendarWindowsAt(Date.now() + calendarPollMs),
              ].map((w) =>
                privateNativeCalendarObservationPath(
                  kind === "sonarr" ? "Sonarr" : "Radarr",
                  w,
                ),
              ),
            );
            for (const path of calendarPaths) if (path) allowedReads.add(path);
            const beforeCalendar = reads.length;
            const calendarCollector = createActiveArrCalendarCollector({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            });
            try {
              await calendarCollector(globalThis.AbortSignal.timeout(20000));
              const actual = reads
                .slice(beforeCalendar)
                .filter((p) => p.startsWith("/api/v3/calendar?"));
              assert.equal(actual.length, 2);
              assert.ok(actual.every((p) => calendarPaths.has(p)));
              assert.equal(seen.length, targets.length);
            } finally {
              for (const path of calendarPaths)
                if (path) allowedReads.delete(path);
            }
            // An authenticated synthetic webhook is only a refresh hint.
            // Reconcile current real native API through the same leased SQLite
            // activation and pinned TLS, without a new Arr command.
            const webhookBinding = await lease.readHealthCollectorBinding(
              draft.id,
            );
            assert.ok(webhookBinding);
            const webhookSecret = randomBytes(32).toString("hex");
            const webhookPin = {
              activationId: webhookBinding.activationId,
              secretSha256: createHash("sha256")
                .update(webhookSecret)
                .digest("hex"),
            };
            const webhookApproval = parsePrivateArrApproval({
              version: 1,
              sources: [{ ...approval.find(draft.id), webhook: webhookPin }],
            });
            const webhookBus = createArrWebhookBus();
            const webhookHints = createArrWebhookHints({
              find: (id) => webhookApproval.find(id)?.webhook ?? null,
              readBinding: lease.readHealthCollectorBinding,
              reconcile: createActiveArrWebhookReconciler({
                approval: webhookApproval,
                store: lease,
                openEnvelope: envelope.open,
                connect: createLocalVerifiedArrChannel(ca),
                healthCollector,
              }),
              publish: webhookBus.publish,
            });
            const mediaId =
              kind === "sonarr" ? targets[0].seriesId : targets[0].movieId;
            const scope =
              kind === "sonarr"
                ? "seriesIds=" + mediaId
                : "movieIds=" + mediaId;
            allowedReads.add("/api/v3/queue?page=1&pageSize=25&" + scope);
            allowedReads.add(
              "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
                (kind === "sonarr"
                  ? "includeSeries=true&includeEpisode=true"
                  : "includeMovie=true") +
                "&" +
                scope,
            );
            let webhookRoute;
            const webhookServer = createHttpServer(
              (q, s) => void webhookRoute(q, s),
            );
            webhookServer.listen(0, "127.0.0.1");
            await once(webhookServer, "listening");
            try {
              const endpoint = webhookServer.address();
              assert.ok(endpoint && typeof endpoint !== "string");
              webhookRoute = createLocalArrWebhookRoute(
                endpoint.port,
                webhookHints,
              );
              const payload = {
                eventType: "Download",
                [kind === "sonarr" ? "series" : "movie"]: {
                  id: mediaId,
                  path: "/SYNTHETIC-PRIVATE",
                },
                downloadId: "PRIVATE-TRANSFER",
              };
              const body = JSON.stringify(payload);
              const trigger = () =>
                globalThis.fetch(
                  "http://127.0.0.1:" +
                    endpoint.port +
                    arrWebhookPrefix +
                    draft.id,
                  {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      "X-ArrPilot-Webhook-Secret": webhookSecret,
                    },
                    body,
                    signal: globalThis.AbortSignal.timeout(6000),
                  },
                );
              const writesBefore = seen.length;
              assert.equal((await trigger()).status, 202);
              assert.equal((await trigger()).status, 204);
              for (
                let i = 0;
                i < 80 &&
                !webhookBus.read(draft.id, webhookBinding.activationId);
                i++
              )
                await delay(200);
              const observedWebhook = webhookBus.read(
                draft.id,
                webhookBinding.activationId,
              );
              assert.ok(observedWebhook);
              assert.equal(observedWebhook.api, "reachable");
              assert.equal(observedWebhook.category, "transfer");
              assert.equal(observedWebhook.queue, "complete-first-page");
              assert.equal(observedWebhook.history, "complete-first-page");
              assert.equal(observedWebhook.causal, "not-established");
              assert.doesNotMatch(
                JSON.stringify(observedWebhook),
                /SYNTHETIC-PRIVATE|PRIVATE-TRANSFER/u,
              );
              assert.equal(seen.length, writesBefore);
              process.stdout.write(
                "Pinned " +
                  kind +
                  " authenticated webhook hint reconciled exact native source through SQLite/TLS, duplicate coalesced, no native write or receipt correlation.\n",
              );
            } finally {
              webhookServer.close();
              webhookServer.closeAllConnections();
              await webhookHints.close();
              webhookBus.clear();
            }

            // Independent periodic collection, using the existing pinned TLS
            // and SQLite lease. No webhook, no native write and no raw data.
            allowedReads.add(
              "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
                (kind === "sonarr"
                  ? "includeSeries=true&includeEpisode=true"
                  : "includeMovie=true"),
            );
            const collectDownloads = createActiveArrDownloadCollector({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            });
            const commandsBefore = seen.length;
            await collectDownloads(globalThis.AbortSignal.timeout(20000));
            const webDownloads = await call({
              action: "download-observations",
              draftId: draft.id,
              days: 1,
            });
            assert.equal(webDownloads.state, "download-observations");
            assert.equal(webDownloads.result.latest.state, "observed");
            assert.ok(webDownloads.result.latest.queue);
            assert.deepEqual(webDownloads.result.latest.queue.stagnation, {
              thresholdMinutes: 120,
              eligible: 0,
              possible: 0,
            });
            assert.ok(webDownloads.result.latest.history);
            assert.equal(
              webDownloads.result.basis,
              "sampled-page-counts-not-transfer-totals",
            );
            assert.equal(seen.length, commandsBefore);
            process.stdout.write(
              "Pinned " +
                kind +
                " independent download observations persisted via SQLite/TLS, no webhook or write.\n",
            );
            // Fresh complete pinned source read; persist one real daily aggregate.
            const libraryPath =
              kind === "radarr" ? "/api/v3/movie" : "/api/v3/series";
            allowedReads.add(libraryPath);
            const collectLibrary = createActiveArrLibraryCollector({
              approval,
              store: lease,
              openEnvelope: envelope.open,
              connect: createLocalVerifiedArrChannel(ca),
            });
            const libraryReadsBefore = reads.filter(
              (r) => r === libraryPath,
            ).length;
            await collectLibrary(globalThis.AbortSignal.timeout(35000));
            const libraryStats = await call({
              action: "library-statistics",
              draftId: draft.id,
            });
            assert.equal(libraryStats.state, "library-statistics");
            assert.equal(libraryStats.result.kind, kind);
            assert.equal(
              libraryStats.result.genres.taggedTitles +
                libraryStats.result.genres.emptyTitles +
                libraryStats.result.genres.unknownTitles,
              libraryStats.result.titles,
            );
            if (kind === "sonarr")
              assert.equal(
                libraryStats.result.seriesStorage.knownSeries +
                  libraryStats.result.seriesStorage.unknownSeries,
                libraryStats.result.titles,
              );
            const webGrowth = await call({
              action: "library-growth",
              draftId: draft.id,
              months: 24,
              page: 1,
            });
            assert.equal(webGrowth.state, "library-growth");
            assert.equal(webGrowth.result.recordedDays, 1);
            assert.equal(
              webGrowth.result.missingDays,
              webGrowth.result.expectedDays - 1,
            );
            assert.equal(webGrowth.result.rows.length, 1);
            assert.equal(webGrowth.result.rows[0].kind, kind);
            assert.ok(webGrowth.result.rows[0].titles > 0);
            assert.equal(
              webGrowth.result.rows[0].metric,
              kind === "radarr"
                ? "declared-file-bytes"
                : "declared-episode-files",
            );
            assert.equal(
              reads.filter((r) => r === libraryPath).length,
              libraryReadsBefore + 2,
            );
            const readCount = reads.length;
            await collectLibrary(globalThis.AbortSignal.timeout(35000));
            assert.equal(reads.length, readCount);
            assert.equal(seen.length, commandsBefore);
            const webHealth = await call({
              action: "health-history",
              draftId: draft.id,
              days: 1,
            });
            assert.equal(webHealth.state, "health-history");
            assert.ok(
              ["operational", "degraded"].includes(
                webHealth.result.latest?.state,
              ),
            );
            assert.equal(webHealth.result.latest.stale, false);
            assert.ok(webHealth.result.statistics.coverageRatio < 0.01);
            assert.equal(webHealth.result.incidents.length, 0);
            const version = kind === "sonarr" ? "4.0.20.3014" : "7.0.3.10918";
            assert.equal(webHealth.result.versions.observed.version, version);
            assert.equal(webHealth.result.versions.observed.stale, false);
            assert.equal(webHealth.result.versions.activationVersion, version);
            assert.equal(
              webHealth.result.versions.referenceState,
              "pinned-read-reference",
            );
            assert.equal(webHealth.result.versions.update.state, "unknown");
            assert.equal(
              webHealth.result.notifications.calendarCollection.near.status,
              "observed",
            );
            assert.equal(
              webHealth.result.notifications.calendarCollection.far.status,
              "observed",
            );
            assert.deepEqual(webHealth.result.calendarChanges.items, []);
            assert.ok(
              !webHealth.result.notifications.items.some(
                (i) => i.category === "calendar",
              ),
            );

            assert.ok(!reads.includes("/api/v3/update"));

            const inventoryAuth = {
              token: "isolated-scheduler-inventory-token",
              clientId: "fixture-client",
              resource: new URL("http://127.0.0.1:8081/mcp"),
              scopes: ["library:read"],
              expiresAt: Math.floor(Date.now() / 1000) + 60,
              extra: {
                accountId: fixture.adminId,
                consentId: "scheduler-inventory-fixture",
              },
            };
            const inventoryCatalogue = createLocalMcpAdminConsentCatalogue(
              {
                approval,
                store: activeArrBindingStore({ store: lease, approval }),
                openEnvelope: envelope.open,
                connect: createLocalVerifiedArrChannel(ca),
              },
              [draft.id],
              async () => inventoryAuth,
              false,
              undefined,
              undefined,
              undefined,
              undefined,
              createPrivateSchedulerInventory(lease),
              createPrivateHealthHistory(lease),
              // Additional optional write-capability arguments are deliberately omitted.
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
              undefined,
              undefined,
              createPrivateDownloadObservations(lease),
              undefined, // sourceDiagnostics
              undefined, // sourceIncidents
              undefined, // sourceDiagnosticsGroup
              undefined, // diagnosticReport
              createPrivateLibraryGrowth(lease),
            );
            try {
              assert.equal(
                await inventoryCatalogue.consent.activate({
                  id: inventoryAuth.extra.consentId,
                  accountId: fixture.adminId,
                  clientId: inventoryAuth.clientId,
                  sources: [draft.id],
                  sessionDigest: () => readWebSessionDigest(fixture.previous),
                  stillSignedIn: async () => true,
                }),
                true,
              );
              const mcpDownloads =
                await inventoryCatalogue.readPage.readDownloadObservations(
                  inventoryAuth,
                  { source: draft.id, days: 1 },
                  globalThis.AbortSignal.timeout(6000),
                );
              assert.deepEqual(mcpDownloads.latest, webDownloads.result.latest);
              assert.equal(
                mcpDownloads.basis,
                "sampled-page-counts-not-transfer-totals",
              );
              const mcpGrowth =
                await inventoryCatalogue.readPage.readLibraryGrowth(
                  inventoryAuth,
                  { source: draft.id, months: 24, page: 1 },
                  globalThis.AbortSignal.timeout(6000),
                );
              assert.deepEqual(mcpGrowth.rows, webGrowth.result.rows);
              assert.equal(mcpGrowth.recordedDays, 1);
              assert.equal(
                await inventoryCatalogue.readPage.readLibraryGrowth(
                  inventoryAuth,
                  {
                    source: "arr-00000000-0000-4000-8000-000000000001",
                    months: 24,
                    page: 1,
                  },
                  globalThis.AbortSignal.timeout(6000),
                ),
                null,
              );
              const readInventory = () =>
                inventoryCatalogue.readPage.readSchedulerInventory(
                  inventoryAuth,
                  { source: draft.id },
                  globalThis.AbortSignal.timeout(6000),
                );
              const inventory = await readInventory();
              assert.equal(inventory.rules[0].ruleId, rule.ruleId);
              assert.equal(inventory.rules[0].status, "cancelled");
              assert.equal(inventory.rules[0].latestRun.state, "completed");
              assert.equal(inventory.windows[0].id, window);
              assert.equal(inventory.windows[0].active, false);
              assert.ok(inventory.windows[0].cancelledAtMs);
              assert.doesNotMatch(
                JSON.stringify(inventory),
                /claimId|claimDigest|activationId|writeEpoch|configurationDigest|profileRevision|creatorId/,
              );
              assert.equal(
                await inventoryCatalogue.readPage.readSchedulerInventory(
                  inventoryAuth,
                  { source: "arr-00000000-0000-4000-8000-000000000001" },
                  globalThis.AbortSignal.timeout(6000),
                ),
                null,
              );
              const mcpHealth =
                await inventoryCatalogue.readPage.readHealthHistory(
                  inventoryAuth,
                  { source: draft.id, days: 1 },
                  globalThis.AbortSignal.timeout(6000),
                );
              assert.deepEqual(mcpHealth.latest, webHealth.result.latest);
              assert.deepEqual(mcpHealth.versions, webHealth.result.versions);
              assert.deepEqual(
                mcpHealth.notifications.calendarCollection,
                webHealth.result.notifications.calendarCollection,
              );
              assert.deepEqual(mcpHealth.calendarChanges.items, []);

              const yearly =
                await inventoryCatalogue.readPage.readHealthHistory(
                  inventoryAuth,
                  { source: draft.id, days: 365, trendPage: 1 },
                  globalThis.AbortSignal.timeout(6000),
                );
              assert.equal(yearly.windowBasis, "utc-calendar-days");
              assert.equal(yearly.quantilePrecisionMs, 100);
              assert.equal(yearly.trend.total, 365);
              assert.equal(yearly.trend.nextPage, 2);
              assert.deepEqual(yearly.latest, webHealth.result.latest);
              assert.ok(yearly.statistics.coverageRatio < 0.01);
              assert.ok(
                yearly.trend.buckets
                  .slice(1)
                  .every((b) => b.availableRatio === null),
              );

              assert.equal(mcpHealth.incidents.length, 0);
              assert.doesNotMatch(
                JSON.stringify(mcpHealth),
                /activationId|actorId|apiKey|baseUrl/,
              );
              inventoryCatalogue.consent.close();
              assert.equal(await readInventory(), null);
              assert.equal(
                await inventoryCatalogue.readPage.readLibraryGrowth(
                  inventoryAuth,
                  { source: draft.id, months: 24, page: 1 },
                  globalThis.AbortSignal.timeout(6000),
                ),
                null,
              );
              assert.equal(
                await inventoryCatalogue.readPage.readDownloadObservations(
                  inventoryAuth,
                  { source: draft.id, days: 1 },
                  globalThis.AbortSignal.timeout(6000),
                ),
                null,
              );

              assert.equal(
                await inventoryCatalogue.readPage.readHealthHistory(
                  inventoryAuth,
                  { source: draft.id, days: 1 },
                  globalThis.AbortSignal.timeout(6000),
                ),
                null,
              );
              assert.equal(seen.length, targets.length);
            } finally {
              inventoryCatalogue.consent.close();
            }
            // Stop/reopen the actual lease and prove the same current activation's
            // aggregate remains queryable without a native request.
            await lease.release();
            lease = await acquireStartupDatabase(
              fixture.file,
              scheduler ? "production" : "local",
            );
            assert.equal(lease.status, "verified");
            const reopenedDownloads = await lease.readDownloadObservations(
              fixture.adminId,
              draft.id,
              1,
            );
            assert.deepEqual(
              reopenedDownloads.latest,
              webDownloads.result.latest,
            );
            const reopenedGrowth = await lease.readLibraryDailyGrowth(
              fixture.adminId,
              draft.id,
              24,
              1,
            );
            assert.deepEqual(reopenedGrowth.rows, webGrowth.result.rows);
            assert.equal(seen.length, commandsBefore);
            process.stdout.write(
              "Verified " +
                kind +
                " production scheduler durable consent, true singleton native POSTs, scheduler provenance, Web opt-in, native health/maintenance, independent terminal reconciliation, read-only OAuth scheduler inventory and revocation, independent native observed health with Web/MCP parity and paginated long history, no replay; isolated fixture only\n",
            );
            return;
          }
        } finally {
          digest.fill(0);
        }
        assert.equal(
          (
            await call({
              action: "scheduled-draft-cancel",
              draftId: draft.id,
              ruleId: saved.ruleId,
            })
          ).state,
          "scheduled-draft-cancelled",
        );
        assert.deepEqual(
          (await call({ action: "scheduled-draft-list", draftId: draft.id }))
            .rules,
          [],
        );
        assert.equal(seen.length, 0);
        process.stdout.write(
          "Verified native " +
            kind +
            " exact selected profile draft prepare/save/read/cancel; no command POST\n",
        );
      }
      const wanted = {
        source: draft.id,
        mode: "missing",
        monitored: true,
        page: 1,
        triage: true,
        selection: targets,
        targetedSearch: { stage: "prepare" },
      };
      const channel = kind === "sonarr" ? "web" : "mcp";
      let review, launch, reconcile, readBatchJournal;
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
          call({
            action: batch
              ? "targeted-batch-execute"
              : "targeted-search-execute",
            draftId: draft.id,
            query,
          });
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
          createPrivateCommandJournal(lease),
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
        const execute = batch
          ? cat.readPage.executeTargetedBatch
          : cat.readPage.executeTargetedSearch;
        launch = (query) =>
          execute(auth, query, globalThis.AbortSignal.timeout(25000));
        readBatchJournal = (query) =>
          cat.readPage.readCommandJournal(
            auth,
            query,
            globalThis.AbortSignal.timeout(6000),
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
          await execute(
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
      if (batch) {
        assert.equal(result.state, "batch-result", JSON.stringify(result));
        assert.equal(
          result.batchRef,
          confirmedQuery.targetedSearch.preparationRef,
        );
        assert.equal(result.source, draft.id);
        assert.equal(result.file, "not-checked");
        assert.equal(result.transfer, "not-checked");
        assert.equal(result.entries.length, 2);
        if (dropFirstResponse) {
          assert.deepEqual(
            result.entries.map((e) => e.outcome),
            ["outcome-unknown", "not-attempted"],
            JSON.stringify(result),
          );
          assert.ok(
            result.entries.every((e) => e.nativeCommandId === undefined),
          );
          assert.deepEqual(
            result.entries.map((e) => e.target),
            targets,
          );
          assert.deepEqual(seen, [expectedCommands[0]]);
          assert.ok(
            Number.isSafeInteger(droppedNativeId) && droppedNativeId > 0,
          );
          const actual = await get("/api/v3/command/" + droppedNativeId);
          assert.equal(actual.id, droppedNativeId);
          assert.equal(actual.name, expectedCommands[0].name);
          if (kind === "radarr")
            assert.deepEqual(
              actual.body.movieIds,
              expectedCommands[0].movieIds,
            );
          else
            assert.deepEqual(
              actual.body.episodeIds,
              expectedCommands[0].episodeIds,
            );
          const local = await lease.runArrCommandLedger(
            fixture.adminId,
            "list",
            { sourceId: draft.id, batchRef: result.batchRef },
          );
          assert.equal(local.state, "listed");
          assert.equal(local.receipts.length, 1);
          const row = local.receipts[0];
          assert.equal(row.operationId, result.entries[0].operationId);
          assert.equal(row.state, "outcome-unknown");
          assert.equal(row.nativeCommandId, null);
          assert.deepEqual(row.batch, {
            reference: result.batchRef,
            position: 1,
            size: 2,
          });
          assert.equal(row.file, "not-checked");
          assert.equal(row.transfer, "not-checked");
          if (readBatchJournal) {
            const journal = await readBatchJournal({
              source: draft.id,
              batchRef: result.batchRef,
            });
            assert.deepEqual(journal.receipts, local.receipts);
          }
          assert.equal((await launch(confirmedQuery)).state, "not-submitted");
          const preflight = await lease.runArrCommandLedger(
            fixture.adminId,
            "preflight",
            { sourceId: draft.id, targets },
          );
          assert.deepEqual(
            preflight.entries.map((e) => e.conflict),
            ["own-unresolved", "none-observed"],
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
          const refused = await launch(confirmedQuery);
          if (channel === "web") assert.equal(refused.state, "not-submitted");
          else assert.equal(refused, null);
          assert.deepEqual(seen, [expectedCommands[0]]);
          assert.equal(feed.stats().downloads, 0);
          process.stdout.write(
            "Verified lost response after REAL native command acceptance stops the two-target batch; unknown first receipt, no second POST or replay, on isolated " +
              kind +
              ".\n",
          );
          return;
        }
        assert.deepEqual(
          result.entries.map((e) => e.outcome),
          ["accepted", "accepted"],
          JSON.stringify(result),
        );
        assert.deepEqual(
          result.entries.map((e) => e.target),
          targets,
        );
        assert.equal(new Set(result.entries.map((e) => e.operationId)).size, 2);
        assert.equal(
          new Set(result.entries.map((e) => e.nativeCommandId)).size,
          2,
        );
        assert.deepEqual(seen, expectedCommands);
        const local = await lease.runArrCommandLedger(fixture.adminId, "list", {
          sourceId: draft.id,
          batchRef: result.batchRef,
        });
        assert.equal(local.state, "listed");
        assert.equal(local.receipts.length, 2);
        for (let i = 0; i < result.entries.length; i++) {
          const e = result.entries[i],
            row = local.receipts.find((r) => r.operationId === e.operationId);
          assert.equal(row.state, "accepted");
          assert.equal(row.sourceBinding, "current-activation");
          assert.equal(row.channel, channel);
          assert.deepEqual(row.target, targets[i]);
          assert.equal(row.nativeCommandId, e.nativeCommandId);
          assert.deepEqual(row.batch, {
            reference: result.batchRef,
            position: i + 1,
            size: 2,
          });
          assert.equal(row.file, "not-checked");
          assert.equal(row.transfer, "not-checked");
          let command;
          for (let j = 0; j < 60; j++) {
            command = await get("/api/v3/command/" + e.nativeCommandId);
            assert.equal(command.id, e.nativeCommandId);
            assert.equal(command.name, expectedCommands[i].name);
            if (kind === "radarr")
              assert.deepEqual(
                command.body.movieIds,
                expectedCommands[i].movieIds,
              );
            else
              assert.deepEqual(
                command.body.episodeIds,
                expectedCommands[i].episodeIds,
              );
            if (
              [
                "completed",
                "failed",
                "aborted",
                "cancelled",
                "orphaned",
              ].includes(command.status)
            )
              break;
            await delay(250);
          }
          assert.ok(
            ["completed", "failed", "aborted", "cancelled"].includes(
              command.status,
            ),
          );
        }
        if (channel === "mcp") {
          const listed = await readBatchJournal({
            source: draft.id,
            batchRef: result.batchRef,
          });
          assert.equal(listed.state, "listed");
          assert.deepEqual(listed.receipts, local.receipts);
        } else {
          const listed = await call({ action: "journal", draftId: draft.id });
          assert.equal(listed.state, "journal");
          assert.deepEqual(listed.receipts, local.receipts);
        }
        const preflight = await lease.runArrCommandLedger(
          fixture.adminId,
          "preflight",
          { sourceId: draft.id, targets },
        );
        assert.ok(
          preflight.entries.every((e) => e.conflict === "own-unresolved"),
        );
        assert.equal((await launch(confirmedQuery)).state, "not-submitted");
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
        const revoked = await launch(confirmedQuery);
        if (channel === "web") assert.equal(revoked.state, "not-submitted");
        else assert.equal(revoked, null);
        assert.deepEqual(seen, expectedCommands);
        assert.equal(
          (await get("/api/v3/queue?page=1&pageSize=25")).totalRecords,
          0,
        );
        assert.equal(feed.stats().downloads, 0);
        process.stdout.write(
          "Verified real confirmed two-target batch through " +
            channel +
            " on isolated " +
            kind +
            ", exact singleton POSTs, persisted child receipts and replay/revocation refusal; no transfer or monitoring change.\n",
        );
        return;
      }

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
