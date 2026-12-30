import { seriesAdditionBatchChildId } from "../dist/application/sonarr-series-addition-batch-contract.js";
import { parseReviewedMonitoringRule } from "../dist/application/monitoring-rule-contract.js";
import { episodeMonitoringBatchChildId } from "../dist/application/sonarr-episode-monitoring-batch-contract.js";
import { movieMonitoringBatchChildId } from "../dist/application/radarr-movie-monitoring-batch-contract.js";
import { movieAdditionBatchChildId } from "../dist/application/radarr-movie-addition-batch-contract.js";
import { startLocalPrivateOAuthRuntime } from "../dist/http/local-private-oauth-runtime.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { readWebSessionDigest } from "@arrpilot/security";
import { Provider, errors } from "oidc-provider";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { startArrHttpsDraftFixture } from "./arr-https-draft-fixture.mjs";
import { Buffer } from "node:buffer";
import { createLocalVerifiedMovieMonitoringChannel } from "../dist/network/local-verified-radarr-movie-monitoring-channel.js";
import { createLocalVerifiedMovieAdditionChannel } from "../dist/network/local-verified-radarr-movie-addition-channel.js";
import { createLocalVerifiedEpisodeMonitoringChannel } from "../dist/network/local-verified-sonarr-episode-monitoring-channel.js";
import { createLocalVerifiedSeriesAdditionChannel } from "../dist/network/local-verified-sonarr-series-addition-channel.js";
import { createLocalPrivateWebConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { runLocalPreviewServe } from "../dist/cli/local-preview-serve.js";
import { startProxiedMcpFixture } from "./proxied-mcp-fixture.mjs";
import { createLocalOAuthFixtureProtocol } from "./local-mcp-oauth-fixture-protocol.mjs";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const { AbortController, AbortSignal, fetch, URL, URLSearchParams } =
  globalThis;
const clientId = "arrpilot-local-test";
const redirectUri = "http://127.0.0.1:48900/client-callback";
const scope = "library:read";
const sonarr = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const radarr = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2";

async function verifyWebConsentAndCatalogue(
  t,
  viaProxy,
  mediaSearch = false,
  movieAddition = false,
  movieAdditionResponseLost = false,
  sonarrSearch = false,
  seriesAddition = false,
  seriesAdditionResponseLost = false,
  episodeMonitoring = false,
  episodeMonitoringResponseLost = false,
  radarrCollections = false,
  movieBatch = false,
  movieMonitoring = false,
  movieMonitoringResponseLost = false,
  movieMonitoringUndo = false,
  episodeMonitoringUndo = false,
  movieMonitoringBatch = false,
  episodeMonitoringBatch = false,
  episodeMonitoringMode = false,
  monitoringAutomation = false,
) {
  const seriesBatch = seriesAddition === "batch";
  if (seriesBatch) seriesAddition = true;
  const f = await localPreviewFixture(t);
  const s = await startArrHttpsDraftFixture("sonarr", {
    datedEpisodes: true,
    releaseSearch: true,
    metadataLookup: sonarrSearch || seriesAddition,
    seriesAddition,
    seriesAdditionResponseLost,
    episodeMonitoring,
    episodeMonitoringResponseLost,
    episodeMonitoringUndo,
    episodeMonitoringBatch,
    episodeMonitoringMode,
  });
  t.after(s.close);
  const r = await startArrHttpsDraftFixture("radarr", {
    datedMovies: true,
    releaseSearch: true,
    metadataLookup: mediaSearch,
    knownCollections: radarrCollections,
    movieAddition,
    movieAdditionResponseLost,
    movieMonitoring,
    movieMonitoringResponseLost,
    movieMonitoringUndo,
    movieMonitoringBatch,
    movieMonitoringCutoff: monitoringAutomation,
  });
  t.after(r.close);
  const fixtures = new Map([
    [
      sonarr,
      {
        service: s,
        binding: s.bind(sonarr),
        kind: "sonarr",
        revision: seriesAddition || episodeMonitoring ? "a".repeat(64) : "s1",
      },
    ],
    [
      radarr,
      {
        service: r,
        binding: r.bind(radarr),
        kind: "radarr",
        revision: movieMonitoring ? "b".repeat(64) : "r1",
      },
    ],
  ]);
  let runtime;
  let edge;
  const liveKeyReads = new Map();
  const activationId = "11111111-2222-4333-8444-555555555555";
  let writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
  const claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  let granted = true;
  let receipt = null;
  let admitted = false;
  const movieStore = {
    async readActiveArrBinding(owner, id, url, address, digest) {
      const row = fixtures.get(id);
      return owner === f.adminId &&
        id === radarr &&
        row?.binding.expectedBaseUrl === url &&
        address === "127.0.0.1" &&
        row.binding.digest.equals(digest)
        ? { id, kind: "radarr", baseUrl: url, revision: row.revision }
        : null;
    },
    async readActiveArrKey(owner, id, url, address, digest, _open, revision) {
      const b = await this.readActiveArrBinding(
        owner,
        id,
        url,
        address,
        digest,
      );
      if (!b || b.revision !== revision) return null;
      liveKeyReads.set(id, (liveKeyReads.get(id) ?? 0) + 1);
      return Buffer.from(r.apiKey, "ascii");
    },
    async listActiveArrSources(owner) {
      return owner === f.adminId
        ? [{ id: radarr, kind: "radarr", movieAdditionEnabled: granted }]
        : [];
    },
    async readActiveMovieAdditionBinding(
      owner,
      id,
      url,
      address,
      digest,
      session,
    ) {
      const row = fixtures.get(id);
      if (
        !granted ||
        owner !== f.adminId ||
        id !== radarr ||
        row?.binding.expectedBaseUrl !== url ||
        address !== "127.0.0.1" ||
        !row.binding.digest.equals(digest) ||
        session?.byteLength !== 32
      )
        return null;
      return {
        id,
        kind: "radarr",
        baseUrl: url,
        revision: row.revision,
        activationId,
        writeEpoch,
      };
    },
    async readActiveMovieAdditionKey(
      owner,
      id,
      url,
      address,
      digest,
      session,
      _open,
      revision,
      activation,
      epoch,
    ) {
      const b = await this.readActiveMovieAdditionBinding(
        owner,
        id,
        url,
        address,
        digest,
        session,
      );
      if (
        !b ||
        b.revision !== revision ||
        b.activationId !== activation ||
        b.writeEpoch !== epoch
      )
        return null;
      liveKeyReads.set(id, (liveKeyReads.get(id) ?? 0) + 1);
      return Buffer.from(r.apiKey, "ascii");
    },
    async runArrMovieAdditionLedger(owner, action, raw, session) {
      if (owner !== f.adminId || session?.byteLength !== 32)
        return { state: "denied" };
      if (action === "read")
        return receipt && raw.operationId === receipt.operationId
          ? { state: "observed", receipt }
          : { state: "denied" };
      if (action === "reconcile-check")
        return receipt?.state === "outcome-unknown" &&
          raw.operationId === receipt.operationId &&
          raw.source === receipt.source
          ? {
              state: "reconcile-ready",
              tmdbId: receipt.tmdbId,
              activationId,
              revision: fixtures.get(radarr).revision,
            }
          : { state: "denied" };
      if (
        action === "reconcile" &&
        receipt?.state === "outcome-unknown" &&
        raw.operationId === receipt.operationId &&
        raw.source === receipt.source &&
        raw.tmdbId === receipt.tmdbId &&
        raw.revision === fixtures.get(radarr).revision &&
        raw.nativeMovieId === 81
      ) {
        receipt = {
          ...receipt,
          state: "registration-observed",
          reason: "registration-observed",
          nativeMovieId: 81,
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      if (!granted) return { state: "denied" };
      if (action === "reserve") {
        if (receipt) return { state: "replayed", receipt };
        receipt = {
          operationId: raw.operationId,
          source: raw.source,
          tmdbId: raw.tmdbId,
          state: "reserved",
          reason: "confirmed",
          nativeMovieId: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          searchRequested: false,
          download: "not-verified",
        };
        return { state: "reserved", receipt };
      }
      if (action === "claim" && receipt?.operationId === raw.operationId) {
        receipt = { ...receipt, state: "dispatching", reason: "claimed" };
        return { state: "claimed", claimId, receipt };
      }
      if (
        action === "admit" &&
        raw.claimId === claimId &&
        raw.intent.operationId === receipt?.operationId &&
        !admitted
      ) {
        admitted = true;
        return { state: "admitted" };
      }
      if (
        action === "settle" &&
        admitted &&
        raw.claimId === claimId &&
        raw.intent.operationId === receipt?.operationId
      ) {
        const accepted = raw.outcome.state === "accepted";
        receipt = {
          ...receipt,
          state: accepted ? "accepted" : "outcome-unknown",
          reason: accepted ? "native-accepted" : "transport-unknown",
          nativeMovieId: accepted ? raw.outcome.nativeMovieId : null,
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      return { state: "denied" };
    },
  };
  const seriesStore = {
    async readActiveArrBinding(owner, id, url, address, digest) {
      const row = fixtures.get(id);
      return owner === f.adminId &&
        id === sonarr &&
        row?.binding.expectedBaseUrl === url &&
        address === "127.0.0.1" &&
        row.binding.digest.equals(digest)
        ? { id, kind: "sonarr", baseUrl: url, revision: row.revision }
        : null;
    },
    async readActiveArrKey(owner, id, url, address, digest, _open, revision) {
      const b = await this.readActiveArrBinding(
        owner,
        id,
        url,
        address,
        digest,
      );
      if (!b || b.revision !== revision) return null;
      liveKeyReads.set(id, (liveKeyReads.get(id) ?? 0) + 1);
      return Buffer.from(s.apiKey, "ascii");
    },
    async listActiveArrSources(owner) {
      return owner === f.adminId
        ? [{ id: sonarr, kind: "sonarr", seriesAdditionEnabled: granted }]
        : [];
    },
    async readActiveSeriesAdditionBinding(
      owner,
      id,
      url,
      address,
      digest,
      session,
    ) {
      const row = fixtures.get(id);
      if (
        !granted ||
        owner !== f.adminId ||
        id !== sonarr ||
        row?.binding.expectedBaseUrl !== url ||
        address !== "127.0.0.1" ||
        !row.binding.digest.equals(digest) ||
        session?.byteLength !== 32
      )
        return null;
      return {
        id,
        kind: "sonarr",
        baseUrl: url,
        revision: row.revision,
        activationId,
        writeEpoch,
      };
    },
    async readActiveSeriesAdditionKey(
      owner,
      id,
      url,
      address,
      digest,
      session,
      _open,
      revision,
      activation,
      epoch,
    ) {
      const b = await this.readActiveSeriesAdditionBinding(
        owner,
        id,
        url,
        address,
        digest,
        session,
      );
      if (
        !b ||
        b.revision !== revision ||
        b.activationId !== activation ||
        b.writeEpoch !== epoch
      )
        return null;
      liveKeyReads.set(id, (liveKeyReads.get(id) ?? 0) + 1);
      return Buffer.from(s.apiKey, "ascii");
    },
    async runArrSeriesAdditionLedger(owner, action, raw, session) {
      if (owner !== f.adminId || session?.byteLength !== 32)
        return { state: "denied" };
      if (action === "read")
        return receipt && raw.operationId === receipt.operationId
          ? { state: "observed", receipt }
          : { state: "denied" };
      if (action === "reconcile-check")
        return receipt?.state === "outcome-unknown" &&
          raw.operationId === receipt.operationId &&
          raw.source === receipt.source
          ? {
              state: "reconcile-ready",
              tvdbId: receipt.tvdbId,
              activationId,
              revision: fixtures.get(sonarr).revision,
            }
          : { state: "denied" };
      if (
        action === "reconcile" &&
        receipt?.state === "outcome-unknown" &&
        raw.operationId === receipt.operationId &&
        raw.source === receipt.source &&
        raw.tvdbId === receipt.tvdbId &&
        raw.revision === fixtures.get(sonarr).revision &&
        raw.nativeSeriesId === 81
      ) {
        receipt = {
          ...receipt,
          state: "registration-observed",
          reason: "registration-observed",
          nativeSeriesId: 81,
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      if (!granted) return { state: "denied" };
      if (action === "reserve") {
        if (receipt) return { state: "replayed", receipt };
        receipt = {
          operationId: raw.operationId,
          source: raw.source,
          tvdbId: raw.tvdbId,
          state: "reserved",
          reason: "confirmed",
          nativeSeriesId: null,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          monitoring: "not-verified",
          episodes: "not-verified",
          searchRequested: false,
          download: "not-verified",
        };
        return { state: "reserved", receipt };
      }
      if (action === "claim" && receipt?.operationId === raw.operationId) {
        receipt = { ...receipt, state: "dispatching", reason: "claimed" };
        return { state: "claimed", claimId, receipt };
      }
      if (
        action === "admit" &&
        raw.claimId === claimId &&
        raw.intent.operationId === receipt?.operationId &&
        !admitted
      ) {
        admitted = true;
        return { state: "admitted" };
      }
      if (
        action === "settle" &&
        admitted &&
        raw.claimId === claimId &&
        raw.intent.operationId === receipt?.operationId
      ) {
        const accepted = raw.outcome.state === "accepted";
        receipt = {
          ...receipt,
          state: accepted ? "accepted" : "outcome-unknown",
          reason: accepted ? "native-accepted" : "transport-unknown",
          nativeSeriesId: accepted ? raw.outcome.nativeSeriesId : null,
          monitoring: accepted ? "series-reported-unmonitored" : "not-verified",
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      return { state: "denied" };
    },
  };
  let monitoringPlan = null;
  const priorEpisodeMonitoring = [];
  const episodeGroupLedger = new Map();
  const monitorStore = {
    readActiveArrBinding: seriesStore.readActiveArrBinding,
    readActiveArrKey: seriesStore.readActiveArrKey,
    listActiveArrSources: async (owner) =>
      owner === f.adminId
        ? [{ id: sonarr, kind: "sonarr", episodeMonitoringEnabled: granted }]
        : [],
    readActiveEpisodeMonitoringBinding:
      seriesStore.readActiveSeriesAdditionBinding,
    async readActiveEpisodeMonitoringKey(...args) {
      return seriesStore.readActiveSeriesAdditionKey(...args);
    },
    async runArrEpisodeMonitoringLedger(owner, action, raw, session) {
      if (owner !== f.adminId || session?.byteLength !== 32)
        return { state: "denied" };
      if (action === "mode-fence")
        return episodeMonitoringMode && granted
          ? { state: "mode-fence", digest: "e".repeat(64) }
          : { state: "denied" };
      if (episodeMonitoringBatch || episodeMonitoringMode) {
        const id =
          raw.operationId ??
          raw.intent?.operationId ??
          raw.plan?.intent?.operationId;
        const row = episodeGroupLedger.get(id);
        if (action === "read")
          return row
            ? { state: "observed", receipt: row.receipt }
            : { state: "denied" };
        if (action === "reconcile-check")
          return row &&
            ["reported", "outcome-unknown"].includes(row.receipt.state)
            ? {
                state: "observation-ready",
                intent: row.plan.intent,
                expectedObservationDigest: row.plan.expectedObservationDigest,
              }
            : { state: "denied" };
        if (
          action === "reconcile" &&
          row &&
          raw.observationDigest === row.plan.expectedObservationDigest &&
          raw.revision === row.plan.intent.revision &&
          raw.source === row.receipt.source
        ) {
          row.receipt = {
            ...row.receipt,
            state: "change-observed",
            reason: "change-observed",
            updatedAtMs: Date.now(),
          };
          return { state: "recorded", receipt: row.receipt };
        }
        if (!granted) return { state: "denied" };
        if (action === "reserve") {
          if (row) return { state: "replayed", receipt: row.receipt };
          const i = raw.intent,
            r = {
              operationId: i.operationId,
              source: i.source,
              seriesId: i.seriesId,
              tvdbId: i.tvdbId,
              operation: i.operation,
              targets: i.targets,
              changedIds: raw.changedIds,
              state: "reserved",
              reason: "confirmed",
              createdAtMs: Date.now(),
              updatedAtMs: Date.now(),
              searchRequested: false,
              seriesActivationRequested: false,
            };
          episodeGroupLedger.set(id, {
            plan: raw,
            receipt: r,
            admitted: false,
          });
          return { state: "reserved", receipt: r };
        }
        if (action === "claim" && row?.receipt.state === "reserved") {
          row.receipt = {
            ...row.receipt,
            state: "dispatching",
            reason: "claimed",
          };
          return { state: "claimed", claimId, receipt: row.receipt };
        }
        if (
          action === "admit" &&
          row?.receipt.state === "dispatching" &&
          raw.claimId === claimId &&
          !row.admitted
        ) {
          row.admitted = true;
          return { state: "admitted" };
        }
        if (
          action === "settle" &&
          row?.receipt.state === "dispatching" &&
          row.admitted &&
          raw.claimId === claimId
        ) {
          row.receipt = {
            ...row.receipt,
            state: raw.outcome === "reported" ? "reported" : "outcome-unknown",
            reason:
              raw.outcome === "reported"
                ? "native-reported"
                : "transport-unknown",
            updatedAtMs: Date.now(),
          };
          return { state: "recorded", receipt: row.receipt };
        }
        return { state: "denied" };
      }
      if (action === "history")
        return {
          state: "history",
          source: sonarr,
          entries: [
            ...(receipt
              ? [
                  {
                    actor: f.adminId,
                    channel: monitoringPlan.intent.channel,
                    receipt,
                    undoOf: monitoringPlan.undo?.originalOperationId ?? null,
                    events: [
                      {
                        observedAtMs: receipt.updatedAtMs,
                        state: receipt.state,
                        reason: receipt.reason,
                      },
                    ],
                  },
                ]
              : []),
            ...priorEpisodeMonitoring,
          ],
          next: null,
        };
      if (action === "undo-check")
        return episodeMonitoringUndo &&
          granted &&
          receipt?.state === "change-observed" &&
          !monitoringPlan.undo &&
          raw.operationId === receipt.operationId
          ? {
              state: "undo-ready",
              receipt,
              expectedObservationDigest:
                monitoringPlan.expectedObservationDigest,
            }
          : { state: "denied" };
      if (action === "read")
        return receipt && raw.operationId === receipt.operationId
          ? { state: "observed", receipt }
          : { state: "denied" };
      if (action === "reconcile-check")
        return receipt &&
          ["reported", "outcome-unknown"].includes(receipt.state) &&
          raw.operationId === receipt.operationId &&
          raw.source === receipt.source
          ? {
              state: "observation-ready",
              intent: monitoringPlan.intent,
              expectedObservationDigest:
                monitoringPlan.expectedObservationDigest,
            }
          : { state: "denied" };
      if (
        action === "reconcile" &&
        receipt &&
        ["reported", "outcome-unknown"].includes(receipt.state) &&
        raw.operationId === receipt.operationId &&
        raw.source === receipt.source &&
        raw.revision === monitoringPlan.intent.revision &&
        raw.observationDigest === monitoringPlan.expectedObservationDigest
      ) {
        receipt = {
          ...receipt,
          state: "change-observed",
          reason: "change-observed",
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      if (!granted) return { state: "denied" };
      if (action === "reserve") {
        if (receipt) {
          if (
            !episodeMonitoringUndo ||
            !raw.undo ||
            receipt.state !== "change-observed" ||
            monitoringPlan.undo ||
            raw.undo.originalOperationId !== receipt.operationId ||
            raw.undo.currentObservationDigest !==
              monitoringPlan.expectedObservationDigest
          )
            return { state: "replayed", receipt };
          priorEpisodeMonitoring.push({
            actor: f.adminId,
            channel: monitoringPlan.intent.channel,
            receipt,
            undoOf: null,
            events: [
              {
                observedAtMs: receipt.updatedAtMs,
                state: receipt.state,
                reason: receipt.reason,
              },
            ],
          });
          admitted = false;
        }
        monitoringPlan = raw;
        receipt = {
          operationId: raw.intent.operationId,
          source: raw.intent.source,
          seriesId: raw.intent.seriesId,
          tvdbId: raw.intent.tvdbId,
          operation: raw.intent.operation,
          targets: raw.intent.targets,
          changedIds: raw.changedIds,
          state: "reserved",
          reason: "confirmed",
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          searchRequested: false,
          seriesActivationRequested: false,
        };
        return { state: "reserved", receipt };
      }
      if (
        action === "claim" &&
        receipt?.operationId === raw.intent.operationId
      ) {
        receipt = { ...receipt, state: "dispatching", reason: "claimed" };
        return { state: "claimed", claimId, receipt };
      }
      if (
        action === "admit" &&
        raw.claimId === claimId &&
        raw.plan.intent.operationId === receipt?.operationId &&
        !admitted
      ) {
        admitted = true;
        return { state: "admitted" };
      }
      if (
        action === "settle" &&
        admitted &&
        raw.claimId === claimId &&
        raw.plan.intent.operationId === receipt?.operationId
      ) {
        receipt = {
          ...receipt,
          state: raw.outcome === "reported" ? "reported" : "outcome-unknown",
          reason:
            raw.outcome === "reported"
              ? "native-reported"
              : "transport-unknown",
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      return { state: "denied" };
    },
  };
  let movieMonitoringPlan = null;
  const priorMovieMonitoring = [];
  const groupLedger = new Map();
  let savedRule = null;
  const replacedRules = [];
  const movieMonitorStore = {
    async runMonitoringAutomation(owner, action, raw, session) {
      if (
        !monitoringAutomation ||
        !granted ||
        owner !== f.adminId ||
        session?.byteLength !== 32
      )
        return { state: "not-authorized" };
      if (action === "review-authority")
        return raw.source === radarr && raw.target.kind === "radarr-movie"
          ? { state: "review-authorized", decisionFence: "e".repeat(64) }
          : { state: "not-authorized" };
      if (action === "register" || action === "replace") {
        const r = parseReviewedMonitoringRule(raw.rule);
        const old = action === "replace" ? savedRule : null;
        if (
          !r ||
          raw.confirmedByUser !== true ||
          (action === "register"
            ? savedRule
            : !old ||
              raw.previous.ruleId !== old.ruleId ||
              raw.previous.status !== old.status ||
              raw.previous.updatedAtMs !== old.updatedAtMs)
        )
          return { state: "conflict" };
        if (old)
          replacedRules.push({
            ...old,
            status: "cancelled",
            reason: "operator",
            nextCheckMs: null,
            supersededBy: r.ruleId,
          });
        savedRule = {
          ...(old ? { supersedes: old.ruleId } : {}),
          state: "rule-recorded",
          ruleId: r.ruleId,
          source: r.source,
          target: r.target,
          channel: r.channel,
          status: "scheduled",
          reason: "confirmed",
          initialMonitored: r.initialMonitored,
          desiredMonitored: r.desiredMonitored,
          startAtMs: r.startAtMs,
          finalPolicy: r.finalPolicy,
          nextCheckMs: r.startAtMs,
          approvedAtMs: Date.now(),
          updatedAtMs: Date.now(),
          runs: [],
          runsTruncated: false,
        };
        return savedRule;
      }
      if (action === "list")
        return {
          state: "rule-list",
          source: radarr,
          targetKind: "radarr-movie",
          entries: savedRule ? [savedRule, ...replacedRules] : [],
          next: null,
        };
      if (action === "read")
        return (
          [savedRule, ...replacedRules].find(
            (r) => r?.ruleId === raw.ruleId,
          ) ?? { state: "not-authorized" }
        );
      if (action === "pause" && savedRule?.ruleId === raw.ruleId) {
        savedRule = {
          ...savedRule,
          status: "suspended",
          reason: "operator-pause",
          nextCheckMs: null,
        };
        return savedRule;
      }
      return { state: "not-authorized" };
    },
    readActiveArrBinding: movieStore.readActiveArrBinding,
    readActiveArrKey: movieStore.readActiveArrKey,
    listActiveArrSources: async (owner) =>
      owner === f.adminId
        ? [{ id: radarr, kind: "radarr", movieMonitoringEnabled: granted }]
        : [],
    readActiveMovieAdditionBinding: movieStore.readActiveMovieAdditionBinding,
    readActiveMovieMonitoringBinding: movieStore.readActiveMovieAdditionBinding,
    async readActiveMovieMonitoringKey(...args) {
      return movieStore.readActiveMovieAdditionKey.call(this, ...args);
    },
    async runArrMovieMonitoringLedger(owner, action, raw, session) {
      if (owner !== f.adminId || session?.byteLength !== 32)
        return { state: "denied" };
      if (movieMonitoringBatch) {
        const id =
          raw.operationId ??
          raw.intent?.operationId ??
          raw.plan?.intent?.operationId;
        const row = groupLedger.get(id);
        if (action === "read")
          return row
            ? { state: "observed", receipt: row.receipt }
            : { state: "denied" };
        if (action === "reconcile-check")
          return row &&
            ["reported", "outcome-unknown"].includes(row.receipt.state)
            ? {
                state: "observation-ready",
                intent: row.plan.intent,
                expectedObservationDigest: row.plan.expectedObservationDigest,
              }
            : { state: "denied" };
        if (
          action === "reconcile" &&
          row &&
          raw.observationDigest === row.plan.expectedObservationDigest &&
          raw.revision === row.plan.intent.revision &&
          raw.source === row.receipt.source
        ) {
          row.receipt = {
            ...row.receipt,
            state: "change-observed",
            reason: "change-observed",
            updatedAtMs: Date.now(),
          };
          return { state: "recorded", receipt: row.receipt };
        }
        if (!granted) return { state: "denied" };
        if (action === "reserve") {
          if (row) return { state: "replayed", receipt: row.receipt };
          const i = raw.intent,
            r = {
              operationId: i.operationId,
              source: i.source,
              nativeMovieId: i.nativeMovieId,
              tmdbId: i.tmdbId,
              channel: i.channel,
              beforeMonitored: raw.beforeMonitored,
              monitored: i.monitored,
              state: "reserved",
              reason: "confirmed",
              createdAtMs: Date.now(),
              updatedAtMs: Date.now(),
              searchRequested: false,
              download: "not-verified",
            };
          groupLedger.set(id, { plan: raw, receipt: r, admitted: false });
          return { state: "reserved", receipt: r };
        }
        if (action === "claim" && row?.receipt.state === "reserved") {
          row.receipt = {
            ...row.receipt,
            state: "dispatching",
            reason: "claimed",
          };
          return { state: "claimed", claimId, receipt: row.receipt };
        }
        if (
          action === "admit" &&
          row?.receipt.state === "dispatching" &&
          raw.claimId === claimId &&
          !row.admitted
        ) {
          row.admitted = true;
          return { state: "admitted" };
        }
        if (
          action === "settle" &&
          row?.receipt.state === "dispatching" &&
          row.admitted &&
          raw.claimId === claimId
        ) {
          row.receipt = {
            ...row.receipt,
            state: raw.outcome === "reported" ? "reported" : "outcome-unknown",
            reason:
              raw.outcome === "reported"
                ? "native-reported"
                : "transport-unknown",
            updatedAtMs: Date.now(),
          };
          return { state: "recorded", receipt: row.receipt };
        }
        return { state: "denied" };
      }
      if (action === "history")
        return {
          state: "history",
          source: radarr,
          entries: [
            ...(receipt
              ? [
                  {
                    actor: f.adminId,
                    receipt,
                    undoOf:
                      movieMonitoringPlan.undo?.originalOperationId ?? null,
                    events: [
                      {
                        observedAtMs: receipt.updatedAtMs,
                        state: receipt.state,
                        reason: receipt.reason,
                      },
                    ],
                  },
                ]
              : []),
            ...priorMovieMonitoring,
          ],
          next: null,
        };
      if (action === "undo-check")
        return movieMonitoringUndo &&
          granted &&
          receipt?.state === "change-observed" &&
          !movieMonitoringPlan.undo &&
          raw.operationId === receipt.operationId
          ? {
              state: "undo-ready",
              receipt,
              expectedObservationDigest:
                movieMonitoringPlan.expectedObservationDigest,
            }
          : { state: "denied" };
      if (action === "read")
        return receipt && raw.operationId === receipt.operationId
          ? { state: "observed", receipt }
          : { state: "denied" };
      if (action === "reconcile-check")
        return receipt &&
          ["reported", "outcome-unknown"].includes(receipt.state) &&
          raw.operationId === receipt.operationId &&
          raw.source === receipt.source
          ? {
              state: "observation-ready",
              intent: movieMonitoringPlan.intent,
              expectedObservationDigest:
                movieMonitoringPlan.expectedObservationDigest,
            }
          : { state: "denied" };
      if (
        action === "reconcile" &&
        receipt &&
        ["reported", "outcome-unknown"].includes(receipt.state) &&
        raw.operationId === receipt.operationId &&
        raw.source === receipt.source &&
        raw.revision === movieMonitoringPlan.intent.revision &&
        raw.observationDigest === movieMonitoringPlan.expectedObservationDigest
      ) {
        receipt = {
          ...receipt,
          state: "change-observed",
          reason: "change-observed",
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      if (!granted) return { state: "denied" };
      if (action === "reserve") {
        if (receipt) {
          if (
            !movieMonitoringUndo ||
            !raw.undo ||
            receipt.state !== "change-observed" ||
            movieMonitoringPlan.undo ||
            raw.undo.originalOperationId !== receipt.operationId ||
            raw.undo.currentObservationDigest !==
              movieMonitoringPlan.expectedObservationDigest
          )
            return { state: "replayed", receipt };
          priorMovieMonitoring.push({
            actor: f.adminId,
            receipt,
            undoOf: null,
            events: [
              {
                observedAtMs: receipt.updatedAtMs,
                state: receipt.state,
                reason: receipt.reason,
              },
            ],
          });
          admitted = false;
        }
        movieMonitoringPlan = raw;
        receipt = {
          operationId: raw.intent.operationId,
          source: raw.intent.source,
          nativeMovieId: raw.intent.nativeMovieId,
          tmdbId: raw.intent.tmdbId,
          channel: raw.intent.channel,
          beforeMonitored: raw.beforeMonitored,
          monitored: raw.intent.monitored,
          state: "reserved",
          reason: "confirmed",
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          searchRequested: false,
          download: "not-verified",
        };
        return { state: "reserved", receipt };
      }
      if (
        action === "claim" &&
        receipt?.operationId === raw.intent.operationId
      ) {
        receipt = { ...receipt, state: "dispatching", reason: "claimed" };
        return { state: "claimed", claimId, receipt };
      }
      if (
        action === "admit" &&
        raw.claimId === claimId &&
        raw.plan.intent.operationId === receipt?.operationId &&
        !admitted
      ) {
        admitted = true;
        return { state: "admitted" };
      }
      if (
        action === "settle" &&
        admitted &&
        raw.claimId === claimId &&
        raw.plan.intent.operationId === receipt?.operationId
      ) {
        receipt = {
          ...receipt,
          state: raw.outcome === "reported" ? "reported" : "outcome-unknown",
          reason:
            raw.outcome === "reported"
              ? "native-reported"
              : "transport-unknown",
          updatedAtMs: Date.now(),
        };
        return { state: "recorded", receipt };
      }
      return { state: "denied" };
    },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    {
      approval: {
        find(source) {
          const fixture = fixtures.get(source);
          return fixture
            ? {
                draftId: source,
                baseUrl: fixture.binding.expectedBaseUrl,
                address: "127.0.0.1",
                keySha256: fixture.binding.digest.toString("hex"),
              }
            : null;
        },
        admit(source, ...args) {
          return (
            fixtures
              .get(source)
              ?.binding.fixtureTransport.admit(source, ...args) ?? null
          );
        },
      },
      store: {
        async readPrivateArrDraftBinding(owner, id, url, digest) {
          const row = fixtures.get(id);
          return owner === f.adminId &&
            row?.binding.expectedBaseUrl === url &&
            row.binding.digest.equals(digest)
            ? { id, kind: row.kind, baseUrl: url, revision: row.revision }
            : null;
        },
        async readApprovedArrDraftKey(owner, id, url, digest, _open, revision) {
          const match = await this.readPrivateArrDraftBinding(
            owner,
            id,
            url,
            digest,
          );
          if (match?.revision !== revision) return null;
          liveKeyReads.set(id, (liveKeyReads.get(id) ?? 0) + 1);
          return Buffer.from(fixtures.get(id).service.apiKey, "ascii");
        },
      },
      openEnvelope: () => {
        throw new Error("No database key payload in this in-memory fixture");
      },
      connect(target, signal) {
        for (const { binding } of fixtures.values()) {
          const url = new URL(binding.expectedBaseUrl);
          if (
            url.hostname === target.identity &&
            Number(url.port) === target.port
          )
            return binding.fixtureTransport.connect(target, signal);
        }
        throw new Error("Unexpected test transport target");
      },
    },
    [sonarr, radarr],
    ({ token }) => runtime?.revalidate(token) ?? Promise.resolve(null),
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    mediaSearch || episodeMonitoring || movieMonitoring
      ? async (actor) => actor === f.adminId
      : undefined,
    movieAddition ? movieStore : undefined,
    movieAddition ? createLocalVerifiedMovieAdditionChannel(r.ca) : undefined,
    seriesAddition ? seriesStore : undefined,
    seriesAddition ? createLocalVerifiedSeriesAdditionChannel(s.ca) : undefined,
    episodeMonitoring ? monitorStore : undefined,
    episodeMonitoring
      ? createLocalVerifiedEpisodeMonitoringChannel(s.ca)
      : undefined,
    movieMonitoring ? movieMonitorStore : undefined,
    movieMonitoring
      ? createLocalVerifiedMovieMonitoringChannel(r.ca)
      : undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    monitoringAutomation
      ? {
          store: movieMonitorStore,
          available: () => true,
          qualityCutoffAvailable: () => true,
        }
      : undefined,
  );
  const pending = createLocalPrivateWebConsentRequests({
    readScope: (owner) => catalogue.readScope(owner),
    ...(movieAddition
      ? {
          enableMediaAdd: true,
          readMediaAdditionScope: (owner) =>
            catalogue.readMediaAdditionScope(owner),
        }
      : {}),
    ...(seriesAddition
      ? {
          enableSeriesAdd: true,
          readSeriesAdditionScope: (owner) =>
            catalogue.readSeriesAdditionScope(owner),
        }
      : {}),
    ...(episodeMonitoring
      ? {
          enableSeriesMonitor: true,
          readEpisodeMonitoringScope: (owner) =>
            catalogue.readEpisodeMonitoringScope(owner),
        }
      : {}),
    ...(movieMonitoring
      ? {
          enableMovieMonitor: true,
          readMovieMonitoringScope: (owner) =>
            catalogue.readMovieMonitoringScope(owner),
        }
      : {}),
    ...(mediaSearch
      ? {
          enableMediaSearch: true,
          readMediaSearchScope: (owner) =>
            catalogue.readMediaSearchScope(owner),
        }
      : {}),
  });
  const approvals = catalogue.consent;
  t.after(() => approvals.close());
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map(),
    redirectUri,
    scope: movieMonitoring
      ? "library:read movie:monitor"
      : episodeMonitoring
        ? "library:read series:monitor"
        : seriesAddition
          ? "library:read media:search series:add"
          : movieAddition
            ? "library:read media:add media:search"
            : mediaSearch
              ? "library:read media:search"
              : scope,
  });
  const stopping = new AbortController();
  const address = Promise.withResolvers();
  const previewTask = runLocalPreviewServe(
    f.file,
    f.env,
    {
      stdout: (out) => address.resolve(out.trim()),
      stderr: () => undefined,
    },
    stopping.signal,
    "source-setup",
    pending,
  );
  try {
    const webOrigin = await Promise.race([
      address.promise,
      previewTask.then(() => {
        throw new Error("Missing packaged Web route");
      }),
    ]);
    if (viaProxy) edge = await startProxiedMcpFixture();
    runtime = await startLocalPrivateOAuthRuntime(
      {
        createProvider: (authority, configuration) =>
          new Provider(authority, configuration),
        clientId,
        redirectUri,
        accountId: f.adminId,
        sourceIds: [sonarr, radarr],
        pending,
        approvals,
        isKnownAccount: async (accountId) => accountId === f.adminId,
        invalidResource: () =>
          new errors.InvalidTarget("Unknown private resource"),
        invalidToken: () =>
          new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
        onPending(handle, res) {
          res.writeHead(202, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify({ handle }));
        },
        readPage: catalogue.readPage,
        ...(monitoringAutomation
          ? { readMonitoringSummary: catalogue.readPage.readMonitoringSummary }
          : {}),
        ...(radarrCollections
          ? { readRadarrCollections: catalogue.readPage.readRadarrCollections }
          : {}),

        readEpisodes: catalogue.readPage.readEpisodes,
        readSonarrCalendar: catalogue.readPage.readSonarrCalendar,
        readDestination: catalogue.readPage.readDestination,
        readReleases: catalogue.readPage.readReleases,
        ...(movieAddition
          ? {
              prepareMovieAddition: catalogue.readPage.prepareMovieAddition,
              executeMovieAddition: catalogue.readPage.executeMovieAddition,
              readMovieAdditionReceipt:
                catalogue.readPage.readMovieAdditionReceipt,
              reconcileMovieAdditionReceipt:
                catalogue.readPage.reconcileMovieAdditionReceipt,
            }
          : {}),
        ...(movieBatch
          ? {
              prepareMovieAdditionBatch:
                catalogue.readPage.prepareMovieAdditionBatch,
              executeMovieAdditionBatch:
                catalogue.readPage.executeMovieAdditionBatch,
              readMovieAdditionBatchReceipts:
                catalogue.readPage.readMovieAdditionBatchReceipts,
            }
          : {}),
        ...(seriesBatch
          ? {
              prepareSeriesAdditionBatch:
                catalogue.readPage.prepareSeriesAdditionBatch,
              executeSeriesAdditionBatch:
                catalogue.readPage.executeSeriesAdditionBatch,
              readSeriesAdditionBatchReceipts:
                catalogue.readPage.readSeriesAdditionBatchReceipts,
            }
          : {}),
        ...(seriesAddition
          ? {
              prepareSeriesAddition: catalogue.readPage.prepareSeriesAddition,
              executeSeriesAddition: catalogue.readPage.executeSeriesAddition,
              readSeriesAdditionReceipt:
                catalogue.readPage.readSeriesAdditionReceipt,
              reconcileSeriesAdditionReceipt:
                catalogue.readPage.reconcileSeriesAdditionReceipt,
            }
          : {}),
        ...(episodeMonitoring
          ? {
              inspectEpisodeMonitoring:
                catalogue.readPage.inspectEpisodeMonitoring,
              ...(episodeMonitoringMode
                ? {
                    prepareEpisodeMode: catalogue.readPage.prepareEpisodeMode,
                    executeEpisodeMode: catalogue.readPage.executeEpisodeMode,
                    cancelEpisodeMode: catalogue.readPage.cancelEpisodeMode,
                  }
                : {}),
              ...(episodeMonitoringBatch
                ? {
                    prepareEpisodeMonitoringBatch:
                      catalogue.readPage.prepareEpisodeMonitoringBatch,
                    executeEpisodeMonitoringBatch:
                      catalogue.readPage.executeEpisodeMonitoringBatch,
                    readEpisodeMonitoringBatchReceipts:
                      catalogue.readPage.readEpisodeMonitoringBatchReceipts,
                    cancelEpisodeMonitoringBatch:
                      catalogue.readPage.cancelEpisodeMonitoringBatch,
                  }
                : {}),

              ...(episodeMonitoringUndo
                ? {
                    readEpisodeMonitoringHistory:
                      catalogue.readPage.readEpisodeMonitoringHistory,
                    prepareEpisodeMonitoringUndo:
                      catalogue.readPage.prepareEpisodeMonitoringUndo,
                    executeEpisodeMonitoringUndo:
                      catalogue.readPage.executeEpisodeMonitoringUndo,
                  }
                : {}),
              prepareEpisodeMonitoring:
                catalogue.readPage.prepareEpisodeMonitoring,
              executeEpisodeMonitoring:
                catalogue.readPage.executeEpisodeMonitoring,
              readEpisodeMonitoringReceipt:
                catalogue.readPage.readEpisodeMonitoringReceipt,
              reconcileEpisodeMonitoringReceipt:
                catalogue.readPage.reconcileEpisodeMonitoringReceipt,
            }
          : {}),
        ...(monitoringAutomation
          ? { monitoringRule: catalogue.readPage.monitoringRule }
          : {}),
        ...(movieMonitoring
          ? {
              inspectMovieMonitoring: catalogue.readPage.inspectMovieMonitoring,
              ...(movieMonitoringBatch
                ? {
                    prepareMovieMonitoringBatch:
                      catalogue.readPage.prepareMovieMonitoringBatch,
                    executeMovieMonitoringBatch:
                      catalogue.readPage.executeMovieMonitoringBatch,
                    readMovieMonitoringBatchReceipts:
                      catalogue.readPage.readMovieMonitoringBatchReceipts,
                    cancelMovieMonitoringBatch:
                      catalogue.readPage.cancelMovieMonitoringBatch,
                  }
                : {}),

              ...(movieMonitoringUndo
                ? {
                    readMovieMonitoringHistory:
                      catalogue.readPage.readMovieMonitoringHistory,
                    prepareMovieMonitoringUndo:
                      catalogue.readPage.prepareMovieMonitoringUndo,
                  }
                : {}),
              prepareMovieMonitoring: catalogue.readPage.prepareMovieMonitoring,
              executeMovieMonitoring: catalogue.readPage.executeMovieMonitoring,
              readMovieMonitoringReceipt:
                catalogue.readPage.readMovieMonitoringReceipt,
              reconcileMovieMonitoringReceipt:
                catalogue.readPage.reconcileMovieMonitoringReceipt,
            }
          : {}),
        ...(mediaSearch
          ? {
              readRadarrLookup: catalogue.readPage.readRadarrLookup,
              readSonarrLookup: catalogue.readPage.readSonarrLookup,
              readSonarrSeriesPreparation:
                catalogue.readPage.readSonarrSeriesPreparation,
              readRadarrMoviePreparation:
                catalogue.readPage.readRadarrMoviePreparation,
            }
          : {}),
      },
      edge,
    );
    const { issuer, resource } = runtime;
    assert.equal(resource.protocol, viaProxy ? "https:" : "http:");
    assert.equal((await fetch(issuer + "/reg")).status, 404);
    assert.equal((await fetch(issuer + "/me")).status, 404);
    assert.equal(
      (
        await fetch(issuer + "/jwks", {
          headers: { "X-Forwarded-For": "127.0.0.1" },
        })
      ).status,
      403,
    );
    assert.equal((await fetch(issuer + "/jwks")).status, 200);
    const web = (path, cookie, body, csrf) =>
      fetch(webOrigin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined
            ? {}
            : { Origin: webOrigin, "Content-Type": "application/json" }),
          ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(6000),
      });
    const getCookie = (response, name) =>
      response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith(name + "="))
        ?.split(";")[0];
    const challenge = await web("/api/v1/demo/login/password", undefined, {
      email: f.email,
      password: f.password,
    });
    const pendingCookie = getCookie(challenge, "arrpilot-dev-challenge");
    assert.ok(pendingCookie);
    const loggedIn = await web("/api/v1/demo/login/totp", pendingCookie, {
      code: localPreviewFixtureCode(),
    });
    const session = getCookie(loggedIn, "arrpilot-dev-session");
    assert.ok(session);
    if (edge) {
      // The Web session only permits consent; it is not an MCP credential.
      const cookieOnly = await fetch(resource, {
        headers: { Cookie: session },
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(cookieOnly.status, 401);
      assert.match(cookieOnly.headers.get("www-authenticate"), /Bearer/iu);
      await cookieOnly.body?.cancel();
      for (const fixture of [s, r])
        assert.deepEqual(fixture.countReads(), { received: 0, keyReads: 0 });
    }
    const browserCookies = protocol.cookieJar();
    async function consent(handle, selection) {
      const path = "/api/v1/local-mcp/consent/" + handle;
      assert.equal((await web(path, pendingCookie)).status, 401);
      const screen = await web(path, session);
      assert.equal(screen.status, 200);
      const { csrf, sources } = await screen.json();
      assert.deepEqual(
        sources,
        seriesAddition || episodeMonitoring
          ? [sonarr]
          : movieAddition || movieMonitoring
            ? [radarr]
            : [sonarr, radarr],
      );
      if (viaProxy)
        assert.equal((await web(path, session, selection)).status, 403);
      assert.equal((await web(path, session, selection, csrf)).status, 204);
    }
    function authorize(selection) {
      return protocol.callIssuerForCode(
        new URL("/auth", issuer),
        issuer,
        resource,
        clientId,
        (handle) => consent(handle, selection),
        browserCookies,
      );
    }
    async function bundledClient(requested, selected, extra = []) {
      const script = fileURLToPath(
        new URL(
          "../../../docker/private-read-kit/arrpilot-mcp-check.py",
          import.meta.url,
        ),
      );
      const child = spawn(
        "python3",
        [
          script,
          "--issuer",
          issuer,
          "--resource",
          resource.href,
          "--source",
          requested,
          ...extra,
        ],
        {
          stdio: ["ignore", "pipe", "pipe"],
          signal: AbortSignal.timeout(20000),
        },
      );
      const completed = once(child, "close");
      // Attach a handler immediately; a spawn failure must not become unhandled.
      void completed.catch(() => undefined);
      let stdout = "";
      child.stdout.setEncoding("utf8").on("data", (chunk) => {
        stdout += chunk;
      });
      const lines = createInterface({ input: child.stderr });
      const lineIterator = lines[Symbol.asyncIterator]();
      try {
        const prompt = await lineIterator.next();
        assert.match(prompt.value ?? "", /Ouvre ce lien/u);
        const link = await lineIterator.next();
        const auth = new URL(link.value);
        assert.equal(auth.origin, issuer);
        assert.equal(auth.pathname, "/auth");
        assert.equal(auth.searchParams.get("redirect_uri"), redirectUri);
        assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
        const state = auth.searchParams.get("state");
        assert.ok(state);
        const callback = await protocol.followConsent(
          auth,
          issuer,
          state,
          (handle) => consent(handle, selected),
          protocol.cookieJar(),
        );
        const response = await fetch(redirectUri + "?" + callback.toString(), {
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
        });
        assert.equal(response.status, 200);
        await response.arrayBuffer();
        const [exit] = await completed;
        if (exit === 0) return JSON.parse(stdout);
        assert.equal(exit, 2);
        assert.equal(stdout, "");
        const errorLine = await lineIterator.next();
        return errorLine.value;
      } finally {
        lines.close();
        if (child.exitCode === null && child.signalCode === null) child.kill();
        await completed.catch(() => undefined);
      }
    }
    const refused = await authorize({ kind: "deny" });
    assert.equal(refused.error, "access_denied");
    assert.equal(refused.code, null);
    const approved = await authorize({
      kind: "approve",
      sources: [
        sonarrSearch || seriesAddition || episodeMonitoring ? sonarr : radarr,
      ],
      ...(mediaSearch ? { mediaSearch: true } : {}),
      ...(movieAddition ? { mediaAdd: true } : {}),
      ...(seriesAddition ? { seriesAdd: true } : {}),
      ...(episodeMonitoring ? { seriesMonitor: true } : {}),
      ...(movieMonitoring ? { movieMonitor: true } : {}),
    });
    assert.ok(approved.code);
    function exchange(code, verifier) {
      return fetch(issuer + "/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
          resource: resource.href,
        }),
      });
    }
    const issued = await exchange(approved.code, approved.verifier);
    assert.equal(issued.status, 200);
    const tokens = await issued.json();
    assert.ok(tokens.access_token);
    assert.equal(tokens.refresh_token, undefined);
    const sdk = new Client({ name: clientId, version: "1.0.0" });
    t.after(() => sdk.close());
    await sdk.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => tokens.access_token },
      }),
    );
    assert.equal(
      sdk.getServerVersion()?.version,
      (await import("../../../packages/core/dist/index.js")).productVersion,
    );
    if (movieBatch) {
      const tools = (await sdk.listTools()).tools;
      for (const name of [
        "review_movie_addition_batch",
        "add_movies",
        "get_movie_addition_batch_receipts",
      ])
        assert.ok(
          tools.some((t) => t.name === name),
          name,
        );
      const selection = {
        profileId: 11,
        folderId: 31,
        tagIds: [12],
        minimumAvailability: "announced",
        mode: "unmonitored",
      };
      const existing = { source: radarr, tmdbId: 401, selection },
        fresh = { source: radarr, tmdbId: 420, selection };
      const plan = {
        items: movieAdditionResponseLost
          ? [fresh, existing]
          : [existing, fresh],
      };
      const reviewed = (
        await sdk.callTool({
          name: "review_movie_addition_batch",
          arguments: plan,
        })
      ).structuredContent;
      assert.equal(reviewed.state, "batch-review");
      assert.equal(reviewed.confirmable, true);
      assert.deepEqual(
        reviewed.entries.map((e) => e.outcome),
        movieAdditionResponseLost
          ? ["ready", "already-registered"]
          : ["already-registered", "ready"],
      );
      assert.equal(r.countMoviePosts(), 0);
      const index = movieAdditionResponseLost ? 0 : 1;
      const child = movieAdditionBatchChildId(reviewed.batchRef, plan, index);
      assert.ok(child);
      // A child operation ID is known deterministically to the owner, but
      // cannot be used with the singleton confirmation endpoint.
      const wrong = (
        await sdk.callTool({
          name: "add_movie",
          arguments: { source: radarr, proof: child },
        })
      ).structuredContent;
      assert.equal(wrong.state, "not-submitted");
      assert.equal(r.countMoviePosts(), 0);
      const confirm = {
        batchRef: reviewed.batchRef,
        planDigest: reviewed.planDigest,
        confirmedByUser: true,
      };
      const result = (
        await sdk.callTool({ name: "add_movies", arguments: confirm })
      ).structuredContent;
      assert.equal(result.state, "batch-result");
      assert.deepEqual(
        result.entries.map((e) => e.outcome),
        movieAdditionResponseLost
          ? ["outcome-unknown", "not-attempted"]
          : ["already-registered", "accepted"],
      );
      assert.equal(result.entries[index].operationId, child);
      assert.equal(r.countMoviePosts(), 1);
      const replay = (
        await sdk.callTool({ name: "add_movies", arguments: confirm })
      ).structuredContent;
      assert.equal(replay.state, "not-submitted");
      assert.equal(r.countMoviePosts(), 1);
      const snapshot = (
        await sdk.callTool({
          name: "get_movie_addition_batch_receipts",
          arguments: { batchRef: reviewed.batchRef, plan },
        })
      ).structuredContent;
      assert.equal(snapshot.state, "batch-receipts");
      assert.equal(
        snapshot.entries[index].receipt.state,
        movieAdditionResponseLost ? "outcome-unknown" : "accepted",
      );
      assert.equal(snapshot.entries[1 - index].state, "not-visible");
      assert.equal(snapshot.absence, "not-established");
      if (movieAdditionResponseLost) {
        const reconciled = (
          await sdk.callTool({
            name: "reconcile_movie_addition_receipt",
            arguments: { source: radarr, operationId: child },
          })
        ).structuredContent;
        assert.equal(reconciled.receipt.state, "registration-observed");
        assert.equal(r.countMoviePosts(), 1);
      }
      fixtures.get(radarr).revision = "r2";
      await assert.rejects(
        sdk.callTool({
          name: "get_movie_addition_batch_receipts",
          arguments: { batchRef: reviewed.batchRef, plan },
        }),
        /401|unauthorized|invalid token/iu,
      );
      assert.equal(r.countMoviePosts(), 1);
      await sdk.close();
      return;
    }
    if (radarrCollections) {
      const tool = "read_local_radarr_collections";
      const names = (await sdk.listTools()).tools.map((x) => x.name);
      assert.ok(names.includes(tool));
      assert.ok(!names.includes("search_local_radarr_titles"));
      assert.ok(!names.includes("add_movie"));
      const call = (source, selection) =>
        sdk.callTool({ name: tool, arguments: { source, selection } });
      assert.equal((await call(sonarr, { mode: "known" })).isError, true);
      assert.equal(s.countReads().received, 0);
      assert.equal(r.countReads().received, 0);
      const known = (await call(radarr, { mode: "known" })).structuredContent;
      assert.equal(known.state, "known");
      assert.deepEqual(
        known.collections.map((c) => [
          c.tmdbId,
          c.knownMemberCount,
          c.registeredCount,
          c.notRegisteredCount,
        ]),
        [[777, 2, 1, 1]],
      );
      const exact = (await call(radarr, { mode: "tmdb", id: 777 }))
        .structuredContent;
      assert.equal(exact.state, "detail");
      assert.deepEqual(
        exact.collection.members.map((m) => [
          m.tmdbId,
          m.registration,
          m.releaseState,
          m.file,
        ]),
        [
          [401, "reported-registered", "released", "not-checked"],
          [402, "reported-not-registered", "announced", "not-checked"],
        ],
      );
      assert.doesNotMatch(JSON.stringify(exact), /not-exposed/u);
      const unknown = (await call(radarr, { mode: "tmdb", id: 778 }))
        .structuredContent;
      assert.equal(unknown.state, "not-reported");
      assert.equal(unknown.collectionTmdbId, 778);
      assert.equal(r.countReads().received, 6);
      assert.equal(r.countMoviePosts(), 0);
      fixtures.get(radarr).revision = "r2";
      await assert.rejects(
        call(radarr, { mode: "known" }),
        /401|unauthorized|invalid token/iu,
      );
      assert.equal(r.countReads().received, 6);
      await sdk.close();
      return;
    }
    if (movieMonitoring) {
      const names = (await sdk.listTools()).tools.map((x) => x.name);
      for (const name of [
        "inspect_movie_monitoring",
        "review_movie_monitoring",
        "set_movie_monitoring",
        "get_movie_monitoring_receipt",
        "reconcile_movie_monitoring_receipt",
      ])
        assert.ok(names.includes(name), name);
      for (const name of [
        "add_series",
        "add_movie",
        "search_local_radarr_titles",
        "search_local_sonarr_titles",
        "review_series_addition",
        "review_movie_addition",
        "set_episode_monitoring",
      ])
        assert.ok(!names.includes(name), name);
      if (monitoringAutomation) {
        assert.ok(names.includes("get_monitoring_summary"));
        const overview = async (source) =>
          sdk.callTool({
            name: "get_monitoring_summary",
            arguments: {
              source,
              kind: "radarr",
              seriesSamples: [],
              recommendations: true,
            },
          });
        const monitored = await overview(radarr);
        assert.equal(monitored.isError, undefined);
        assert.equal(monitored.structuredContent.state, "observed");
        assert.deepEqual(monitored.structuredContent.copies, {
          total: 1,
          monitored: 1,
          unmonitored: 0,
        });
        assert.deepEqual(monitored.structuredContent.recommendations, {
          state: "preferences-not-authorized",
        });
        assert.equal((await overview(sonarr)).isError, true);
        assert.equal(r.countMovieMonitoringPuts(), 0);
        const name = "manage_persistent_monitoring_rule";
        assert.ok(names.includes(name));
        const call = async (command) =>
          sdk.callTool({ name, arguments: { command } });
        const q = {
          source: radarr,
          target: { kind: "radarr-movie", nativeMovieId: 21, tmdbId: 401 },
          startAtMs: Date.now() + 60000,
          desiredMonitored: true,
          finalPolicy: {
            kind: "condition",
            condition: { kind: "movie-profile-cutoff" },
            pollMs: 900000,
          },
        };
        const wrong = await call({
          action: "prepare",
          query: {
            ...q,
            source: sonarr,
            target: { kind: "sonarr-series", seriesId: 21, tvdbId: 401 },
          },
        });
        assert.equal(wrong.isError, true);
        const preview = (await call({ action: "prepare", query: q }))
          .structuredContent;
        assert.equal(preview.state, "monitoring-rule-preview");
        assert.deepEqual(preview.qualityTarget, {
          profileId: 11,
          cutoffId: 1001,
          cutoffResolved: true,
          basis: "configured-quality-order",
          state: "not-satisfied",
          customFormatsEvaluated: false,
          diskEvidence: "not-checked",
        });
        assert.ok(savedRule === null);
        assert.equal(r.countMovieMonitoringPuts(), 0);
        const confirm = {
          source: radarr,
          targetKind: "radarr-movie",
          ruleId: preview.ruleId,
          proof: preview.proof,
          confirmedByUser: true,
        };
        const bad = await call({
          action: "confirm",
          query: { ...confirm, confirmedByUser: false },
        }).catch(() => ({ isError: true }));
        assert.equal(bad.isError, true);
        assert.equal(savedRule, null);
        const recorded = (await call({ action: "confirm", query: confirm }))
          .structuredContent;
        assert.equal(recorded.state, "rule-recorded");
        assert.equal(recorded.status, "scheduled");
        assert.equal(recorded.channel, "mcp");
        const replay = (await call({ action: "confirm", query: confirm }))
          .structuredContent;
        assert.equal(replay.state, "stale-review");
        const listed = (
          await call({
            action: "list",
            query: {
              source: radarr,
              targetKind: "radarr-movie",
              limit: 10,
              before: null,
            },
          })
        ).structuredContent;
        assert.equal(listed.entries.length, 1);
        assert.equal(listed.entries[0].ruleId, recorded.ruleId);
        const revisedQuery = {
          ...q,
          startAtMs: q.startAtMs + 60000,
          replacesRuleId: recorded.ruleId,
        };
        const replacement = (
          await call({ action: "prepare", query: revisedQuery })
        ).structuredContent;
        assert.equal(replacement.state, "monitoring-rule-preview");
        assert.equal(replacement.replaces.ruleId, recorded.ruleId);
        assert.equal(savedRule.ruleId, recorded.ruleId);
        const revisionConfirmation = {
          ...confirm,
          ruleId: replacement.ruleId,
          proof: replacement.proof,
          replacesRuleId: recorded.ruleId,
        };
        const missing = (
          await call({
            action: "confirm",
            query: {
              ...confirm,
              ruleId: replacement.ruleId,
              proof: replacement.proof,
            },
          })
        ).structuredContent;
        assert.equal(missing.state, "stale-review");
        const revised = (
          await call({ action: "confirm", query: revisionConfirmation })
        ).structuredContent;
        assert.equal(revised.state, "rule-recorded");
        assert.equal(revised.supersedes, recorded.ruleId);
        assert.equal(replacedRules[0].supersededBy, revised.ruleId);
        assert.equal(r.countMovieMonitoringPuts(), 0);
        const paused = (
          await call({
            action: "pause",
            query: {
              source: radarr,
              targetKind: "radarr-movie",
              ruleId: revised.ruleId,
              confirmedByUser: true,
            },
          })
        ).structuredContent;
        assert.equal(paused.status, "suspended");
        assert.equal(r.countMovieMonitoringPuts(), 0);
        granted = false;
        await assert.rejects(
          call({
            action: "list",
            query: {
              source: radarr,
              targetKind: "radarr-movie",
              limit: 10,
              before: null,
            },
          }),
          /401|unauthorized|invalid token/iu,
        );
        return;
      }
      if (movieMonitoringBatch) {
        for (const name of [
          "review_movie_monitoring_batch",
          "set_movie_monitoring_batch",
          "get_movie_monitoring_batch_receipts",
          "cancel_movie_monitoring_batch_review",
        ])
          assert.ok(names.includes(name), name);
        const plan = {
          items: [
            { source: radarr, nativeMovieId: 22, tmdbId: 402, monitored: true },
            { source: radarr, nativeMovieId: 21, tmdbId: 401, monitored: true },
            { source: radarr, nativeMovieId: 23, tmdbId: 403, monitored: true },
            { source: radarr, nativeMovieId: 24, tmdbId: 404, monitored: true },
          ],
        };
        const review = (
          await sdk.callTool({
            name: "review_movie_monitoring_batch",
            arguments: plan,
          })
        ).structuredContent;
        assert.equal(review.state, "batch-review");
        assert.deepEqual(
          review.entries.map((e) => e.outcome),
          ["already-configured", "ready", "ready", "ready"],
        );
        assert.ok(review.entries.every((e) => !("proof" in e)));
        const child = movieMonitoringBatchChildId(review.batchRef, plan, 1);
        assert.equal(
          (
            await sdk.callTool({
              name: "set_movie_monitoring",
              arguments: {
                source: radarr,
                proof: child,
                confirmedByUser: true,
              },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        const confirm = {
          batchRef: review.batchRef,
          planDigest: review.planDigest,
        };
        assert.equal(
          (
            await sdk.callTool({
              name: "set_movie_monitoring_batch",
              arguments: confirm,
            })
          ).isError,
          true,
        );
        assert.equal(r.countMovieMonitoringPuts(), 0);
        const result = (
          await sdk.callTool({
            name: "set_movie_monitoring_batch",
            arguments: { ...confirm, confirmedByUser: true },
          })
        ).structuredContent;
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
        assert.equal(r.countMovieMonitoringPuts(), 2);
        assert.equal(
          (
            await sdk.callTool({
              name: "set_movie_monitoring_batch",
              arguments: { ...confirm, confirmedByUser: true },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        const before = r.countMovieMonitoringGets();
        const recovered = (
          await sdk.callTool({
            name: "get_movie_monitoring_batch_receipts",
            arguments: { batchRef: review.batchRef, plan },
          })
        ).structuredContent;
        assert.deepEqual(
          recovered.entries.map((e) => e.state),
          ["not-visible", "visible", "visible", "not-visible"],
        );
        assert.equal(r.countMovieMonitoringGets(), before);
        const rec = (
          await sdk.callTool({
            name: "reconcile_movie_monitoring_receipt",
            arguments: {
              source: radarr,
              operationId: recovered.entries[2].operationId,
            },
          })
        ).structuredContent;
        assert.equal(rec.receipt.state, "change-observed");
        assert.equal(r.countMovieMonitoringPuts(), 2);
        assert.deepEqual(
          r.movieMonitoringSnapshot().map((e) => [e.id, e.monitored]),
          [
            [21, true],
            [22, true],
            [23, true],
            [24, false],
          ],
        );
        assert.equal(s.countReads().received, 0);
        const next = (
          await sdk.callTool({
            name: "review_movie_monitoring_batch",
            arguments: {
              items: [
                { ...plan.items[0], monitored: false },
                { ...plan.items[1], monitored: false },
              ],
            },
          })
        ).structuredContent;
        const cancelled = await sdk.callTool({
          name: "cancel_movie_monitoring_batch_review",
          arguments: { batchRef: next.batchRef, planDigest: next.planDigest },
        });
        assert.equal(cancelled.structuredContent.state, "batch-cancelled");
        assert.equal(
          (
            await sdk.callTool({
              name: "set_movie_monitoring_batch",
              arguments: {
                batchRef: next.batchRef,
                planDigest: next.planDigest,
                confirmedByUser: true,
              },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(r.countMovieMonitoringPuts(), 2);
        return;
      }
      const identity = { source: radarr, nativeMovieId: 21, tmdbId: 401 };
      const inspect = await sdk.callTool({
        name: "inspect_movie_monitoring",
        arguments: identity,
      });
      assert.equal(
        inspect.structuredContent.state,
        "movie-monitoring-inspection",
      );
      assert.equal(inspect.structuredContent.monitored, false);
      assert.doesNotMatch(JSON.stringify(inspect), /private-name/u);
      const query = { ...identity, monitored: true };
      const reviewOther = await sdk.callTool({
        name: "review_movie_monitoring",
        arguments: { ...query, source: sonarr },
      });
      assert.equal(reviewOther.isError, true);
      const mismatch = await sdk.callTool({
        name: "review_movie_monitoring",
        arguments: { ...query, nativeMovieId: 22 },
      });
      assert.equal(mismatch.isError, true);
      const review = (
        await sdk.callTool({
          name: "review_movie_monitoring",
          arguments: query,
        })
      ).structuredContent;
      assert.equal(review.state, "movie-monitoring-review");
      assert.equal(review.before, false);
      assert.equal(review.after, true);
      assert.equal(review.searchRequested, false);
      assert.equal(review.otherSettingsChanged, false);
      const missingConfirmation = await sdk.callTool({
        name: "set_movie_monitoring",
        arguments: { source: radarr, proof: review.proof },
      });
      assert.equal(missingConfirmation.isError, true);
      assert.equal(r.countMovieMonitoringPuts(), 0);
      const args = {
        source: radarr,
        proof: review.proof,
        confirmedByUser: true,
      };
      const result = (
        await sdk.callTool({ name: "set_movie_monitoring", arguments: args })
      ).structuredContent;
      const expectedState = movieMonitoringResponseLost
        ? "outcome-unknown"
        : "change-observed";
      assert.equal(result.result.receipt.state, expectedState);
      assert.equal(r.countMovieMonitoringPuts(), 1);
      const receiptQuery = { source: radarr, operationId: review.proof };
      const before = r.countMovieMonitoringGets();
      const reread = await sdk.callTool({
        name: "get_movie_monitoring_receipt",
        arguments: receiptQuery,
      });
      assert.equal(reread.structuredContent.receipt.state, expectedState);
      assert.equal(r.countMovieMonitoringGets(), before);
      if (movieMonitoringResponseLost) {
        const recovered = await sdk.callTool({
          name: "reconcile_movie_monitoring_receipt",
          arguments: receiptQuery,
        });
        assert.equal(
          recovered.structuredContent.receipt.state,
          "change-observed",
        );
        assert.ok(r.countMovieMonitoringGets() > before);
      }
      assert.equal(
        (await sdk.callTool({ name: "set_movie_monitoring", arguments: args }))
          .structuredContent.state,
        "not-submitted",
      );
      assert.equal(r.countMovieMonitoringPuts(), 1);
      assert.deepEqual(
        r
          .movieMonitoringSnapshot()
          .map((e) => [
            e.id,
            e.tmdbId,
            e.monitored,
            e.qualityProfileId,
            e.path,
            e.tags,
          ]),
        [
          [21, 401, true, 11, "/fixture/private-name", [12]],
          [22, 402, true, 11, "/fixture/private-other", [12]],
        ],
      );
      if (movieMonitoringUndo) {
        assert.ok(names.includes("get_movie_monitoring_history"));
        assert.ok(names.includes("prepare_movie_monitoring_undo"));
        const hArgs = { source: radarr, limit: 10, before: null };
        const before = r.countMovieMonitoringGets();
        const history = (
          await sdk.callTool({
            name: "get_movie_monitoring_history",
            arguments: hArgs,
          })
        ).structuredContent;
        assert.equal(history.entries.length, 1);
        assert.equal(history.entries[0].receipt.operationId, review.proof);
        assert.equal(r.countMovieMonitoringGets(), before);
        const undo = (
          await sdk.callTool({
            name: "prepare_movie_monitoring_undo",
            arguments: receiptQuery,
          })
        ).structuredContent;
        assert.equal(undo.state, "movie-monitoring-undo-review");
        assert.equal(undo.undoOf, review.proof);
        assert.equal(undo.before, true);
        assert.equal(undo.after, false);
        assert.equal(undo.downloadCancellation, false);
        assert.equal(r.countMovieMonitoringPuts(), 1);
        assert.equal(
          (
            await sdk.callTool({
              name: "set_movie_monitoring",
              arguments: { source: radarr, proof: undo.proof },
            })
          ).isError,
          true,
        );
        const uArgs = {
          source: radarr,
          proof: undo.proof,
          confirmedByUser: true,
        };
        const inverse = (
          await sdk.callTool({ name: "set_movie_monitoring", arguments: uArgs })
        ).structuredContent;
        assert.equal(inverse.result.receipt.state, "change-observed");
        assert.equal(inverse.result.receipt.monitored, false);
        assert.equal(r.countMovieMonitoringPuts(), 2);
        const after = (
          await sdk.callTool({
            name: "get_movie_monitoring_history",
            arguments: hArgs,
          })
        ).structuredContent;
        assert.deepEqual(
          after.entries.map((e) => [e.receipt.operationId, e.undoOf]),
          [
            [undo.proof, review.proof],
            [review.proof, null],
          ],
        );
        assert.equal(
          (
            await sdk.callTool({
              name: "set_movie_monitoring",
              arguments: uArgs,
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(
          (
            await sdk.callTool({
              name: "prepare_movie_monitoring_undo",
              arguments: receiptQuery,
            })
          ).isError,
          true,
        );
        assert.equal(r.countMovieMonitoringPuts(), 2);
        assert.deepEqual(
          r
            .movieMonitoringSnapshot()
            .map((e) => [
              e.id,
              e.monitored,
              e.qualityProfileId,
              e.path,
              e.tags,
            ]),
          [
            [21, false, 11, "/fixture/private-name", [12]],
            [22, true, 11, "/fixture/private-other", [12]],
          ],
        );
      }
      assert.equal(s.countReads().received, 0);
      granted = false;
      await assert.rejects(
        sdk.callTool({
          name: "get_movie_monitoring_receipt",
          arguments: receiptQuery,
        }),
        /401|unauthorized|invalid token/iu,
      );
      granted = true;
      writeEpoch = "77777777-8888-4999-aaaa-bbbbbbbbbbbb";
      await assert.rejects(
        sdk.callTool({
          name: "get_movie_monitoring_receipt",
          arguments: receiptQuery,
        }),
        /401|unauthorized|invalid token/iu,
      );
      return;
    }
    if (episodeMonitoring) {
      const names = (await sdk.listTools()).tools.map((x) => x.name);
      for (const name of [
        "inspect_series_episode_monitoring",
        "review_episode_monitoring",
        "set_episode_monitoring",
        "get_episode_monitoring_receipt",
        "reconcile_episode_monitoring_receipt",
      ])
        assert.ok(names.includes(name), name);
      for (const name of [
        "add_series",
        "add_movie",
        "search_local_radarr_titles",
        "search_local_sonarr_titles",
        "review_series_addition",
        "review_movie_addition",
      ])
        assert.ok(!names.includes(name), name);
      if (episodeMonitoringMode) {
        for (const name of [
          "review_episode_monitoring_mode",
          "set_episode_monitoring_mode",
          "cancel_episode_monitoring_mode_review",
        ])
          assert.ok(names.includes(name), name);
        const query = {
          source: sonarr,
          seriesId: 21,
          tvdbId: 401,
          strategy: "replacement",
          includeSpecials: false,
          mode: { kind: "missing-file" },
        };
        const review = (
          await sdk.callTool({
            name: "review_episode_monitoring_mode",
            arguments: query,
          })
        ).structuredContent;
        assert.equal(review.state, "episode-mode-review");
        assert.deepEqual(
          review.steps.map((x) => [x.operation, x.count]),
          [
            ["remove-only", 1],
            ["add-only", 1],
          ],
        );
        assert.deepEqual(
          review.changes.map((x) => [
            x.seasonNumber,
            x.episodeNumber,
            x.before,
            x.after,
          ]),
          [
            [1, 1, true, false],
            [1, 2, false, true],
          ],
        );
        assert.equal(
          review.changes.some((x) => "id" in x),
          false,
        );
        assert.equal("decisionFence" in review, false);
        const args = {
          source: sonarr,
          reviewId: review.reviewId,
          planDigest: review.planDigest,
        };
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring_mode",
              arguments: args,
            })
          ).isError,
          true,
        );
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring",
              arguments: { source: sonarr, proof: review.steps[0].operationId },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(s.countEpisodeMonitoringPuts(), 0);
        const result = (
          await sdk.callTool({
            name: "set_episode_monitoring_mode",
            arguments: { ...args, confirmedByUser: true },
          })
        ).structuredContent;
        assert.equal(result.state, "mode-execution");
        assert.equal(
          result.finalObservation,
          episodeMonitoringResponseLost ? "not-complete" : "matched",
        );
        assert.deepEqual(
          result.steps.map((x) => x.outcome),
          episodeMonitoringResponseLost
            ? ["needs-reconciliation", "not-attempted"]
            : ["change-observed", "change-observed"],
        );
        assert.equal(
          s.countEpisodeMonitoringPuts(),
          episodeMonitoringResponseLost ? 1 : 2,
        );
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring_mode",
              arguments: { ...args, confirmedByUser: true },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        const receiptQuery = {
          source: sonarr,
          operationId: review.steps[0].operationId,
        };
        const receipt = (
          await sdk.callTool({
            name: "get_episode_monitoring_receipt",
            arguments: receiptQuery,
          })
        ).structuredContent.receipt;
        assert.equal(
          receipt.state,
          episodeMonitoringResponseLost ? "outcome-unknown" : "change-observed",
        );
        if (episodeMonitoringResponseLost) {
          const recovered = (
            await sdk.callTool({
              name: "reconcile_episode_monitoring_receipt",
              arguments: receiptQuery,
            })
          ).structuredContent;
          assert.equal(recovered.receipt.state, "change-observed");
          assert.equal(
            (
              await sdk.callTool({
                name: "get_episode_monitoring_receipt",
                arguments: {
                  source: sonarr,
                  operationId: review.steps[1].operationId,
                },
              })
            ).isError,
            true,
          );
        }
        assert.equal(
          s.countEpisodeMonitoringPuts(),
          episodeMonitoringResponseLost ? 1 : 2,
        );
        assert.deepEqual(
          s.episodeMonitoringSnapshot().map((x) => [x.id, x.monitored]),
          [
            [33, false],
            [34, false],
            [35, !episodeMonitoringResponseLost],
          ],
        );
        assert.equal(r.countReads().received, 0);
        granted = false;
        await assert.rejects(
          sdk.callTool({
            name: "get_episode_monitoring_receipt",
            arguments: receiptQuery,
          }),
          /401|unauthorized|invalid token/iu,
        );
        return;
      }
      if (episodeMonitoringBatch) {
        for (const name of [
          "review_episode_monitoring_batch",
          "set_episode_monitoring_batch",
          "get_episode_monitoring_batch_receipts",
          "cancel_episode_monitoring_batch_review",
        ])
          assert.ok(names.includes(name), name);
        const plan = {
          items: [22, 21, 23, 24].map((seriesId) => ({
            source: sonarr,
            seriesId,
            tvdbId: seriesId + 380,
            operation: "add-only",
            includeSpecials: true,
            positions: [
              { seasonNumber: 0, episodeNumber: 1 },
              { seasonNumber: 1, episodeNumber: 1 },
            ],
          })),
        };
        const review = (
          await sdk.callTool({
            name: "review_episode_monitoring_batch",
            arguments: plan,
          })
        ).structuredContent;
        assert.equal(review.state, "batch-review");
        assert.deepEqual(
          review.entries.map((e) => e.outcome),
          ["already-configured", "ready", "ready", "ready"],
        );
        assert.ok(review.entries.every((e) => !("proof" in e)));
        const child = episodeMonitoringBatchChildId(review.batchRef, plan, 1);
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring",
              arguments: {
                source: sonarr,
                proof: child,
              },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        const confirm = {
          batchRef: review.batchRef,
          planDigest: review.planDigest,
        };
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring_batch",
              arguments: confirm,
            })
          ).isError,
          true,
        );
        assert.equal(s.countEpisodeMonitoringPuts(), 0);
        const result = (
          await sdk.callTool({
            name: "set_episode_monitoring_batch",
            arguments: { ...confirm, confirmedByUser: true },
          })
        ).structuredContent;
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
        assert.equal(s.countEpisodeMonitoringPuts(), 2);
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring_batch",
              arguments: { ...confirm, confirmedByUser: true },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        const before = s.countReads().received;
        const recovered = (
          await sdk.callTool({
            name: "get_episode_monitoring_batch_receipts",
            arguments: { batchRef: review.batchRef, plan },
          })
        ).structuredContent;
        assert.deepEqual(
          recovered.entries.map((e) => e.state),
          ["not-visible", "visible", "visible", "not-visible"],
        );
        assert.equal(s.countReads().received, before);
        const rec = (
          await sdk.callTool({
            name: "reconcile_episode_monitoring_receipt",
            arguments: {
              source: sonarr,
              operationId: recovered.entries[2].operationId,
            },
          })
        ).structuredContent;
        assert.equal(rec.receipt.state, "change-observed");
        assert.equal(s.countEpisodeMonitoringPuts(), 2);
        assert.deepEqual(
          s
            .episodeMonitoringSnapshot()
            .map((e) => [e.id, e.monitored, e.hasFile]),
          [
            [33, true, false],
            [34, true, true],
            [35, false, false],
            [220, true, false],
            [221, true, true],
            [222, true, false],
            [230, true, false],
            [231, true, true],
            [232, false, false],
            [240, false, false],
            [241, true, true],
            [242, false, false],
          ],
        );
        assert.equal(r.countReads().received, 0);
        const next = (
          await sdk.callTool({
            name: "review_episode_monitoring_batch",
            arguments: {
              items: [
                { ...plan.items[0], operation: "remove-only" },
                { ...plan.items[1], operation: "remove-only" },
              ],
            },
          })
        ).structuredContent;
        const cancelled = await sdk.callTool({
          name: "cancel_episode_monitoring_batch_review",
          arguments: { batchRef: next.batchRef, planDigest: next.planDigest },
        });
        assert.equal(cancelled.structuredContent.state, "batch-cancelled");
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring_batch",
              arguments: {
                batchRef: next.batchRef,
                planDigest: next.planDigest,
                confirmedByUser: true,
              },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(s.countEpisodeMonitoringPuts(), 2);
        return;
      }
      const identity = { source: sonarr, seriesId: 21, tvdbId: 401 };
      const identityRead = await sdk.callTool({
        name: "inspect_series_episode_monitoring",
        arguments: identity,
      });
      assert.equal(
        identityRead.structuredContent.state,
        "episode-monitoring-inspection",
      );
      assert.deepEqual(
        identityRead.structuredContent.episodes.map((e) => [
          e.seasonNumber,
          e.episodeNumber,
          e.monitored,
        ]),
        [
          [0, 1, false],
          [1, 1, true],
          [1, 2, false],
        ],
      );
      const query = {
        ...identity,
        operation: "add-only",
        includeSpecials: true,
        positions: [{ seasonNumber: 0, episodeNumber: 1 }],
      };
      assert.equal(
        (
          await sdk.callTool({
            name: "review_episode_monitoring",
            arguments: { ...query, includeSpecials: false },
          })
        ).isError,
        true,
      );
      assert.equal(
        (
          await sdk.callTool({
            name: "review_episode_monitoring",
            arguments: { ...query, source: radarr },
          })
        ).isError,
        true,
      );
      const review = (
        await sdk.callTool({
          name: "review_episode_monitoring",
          arguments: query,
        })
      ).structuredContent;
      assert.equal(review.state, "episode-monitoring-review");
      assert.deepEqual(review.episodes, [
        {
          seasonNumber: 0,
          episodeNumber: 1,
          before: false,
          after: true,
          hasFile: false,
        },
      ]);
      assert.equal(s.countEpisodeMonitoringPuts(), 0);
      const result = (
        await sdk.callTool({
          name: "set_episode_monitoring",
          arguments: { source: sonarr, proof: review.proof },
        })
      ).structuredContent;
      const expectedState = episodeMonitoringResponseLost
        ? "outcome-unknown"
        : "change-observed";
      assert.equal(result.result.receipt.state, expectedState);
      assert.equal(s.countEpisodeMonitoringPuts(), 1);
      const reread = await sdk.callTool({
        name: "get_episode_monitoring_receipt",
        arguments: { source: sonarr, operationId: review.proof },
      });
      assert.equal(reread.structuredContent.receipt.state, expectedState);
      if (episodeMonitoringResponseLost) {
        const before = s.countReads().received;
        const recovered = await sdk.callTool({
          name: "reconcile_episode_monitoring_receipt",
          arguments: { source: sonarr, operationId: review.proof },
        });
        assert.equal(
          recovered.structuredContent.receipt.state,
          "change-observed",
        );
        assert.equal(s.countReads().received, before + 4);
      }
      assert.equal(
        (
          await sdk.callTool({
            name: "set_episode_monitoring",
            arguments: { source: sonarr, proof: review.proof },
          })
        ).structuredContent.state,
        "not-submitted",
      );
      assert.equal(s.countEpisodeMonitoringPuts(), 1);
      assert.deepEqual(
        s
          .episodeMonitoringSnapshot()
          .map((e) => [e.id, e.monitored, e.hasFile]),
        [
          [33, true, false],
          [34, true, true],
          [35, false, false],
        ],
      );
      if (episodeMonitoringUndo) {
        assert.ok(names.includes("get_episode_monitoring_history"));
        assert.ok(names.includes("prepare_episode_monitoring_undo"));
        assert.ok(names.includes("undo_episode_monitoring"));
        const hArgs = { source: sonarr, limit: 10, before: null },
          uArgs = { source: sonarr, operationId: review.proof };
        const before = s.countReads().received;
        const history = (
          await sdk.callTool({
            name: "get_episode_monitoring_history",
            arguments: hArgs,
          })
        ).structuredContent;
        assert.equal(history.entries.length, 1);
        assert.equal(history.entries[0].receipt.operationId, review.proof);
        assert.equal(s.countReads().received, before);
        const undo = (
          await sdk.callTool({
            name: "prepare_episode_monitoring_undo",
            arguments: uArgs,
          })
        ).structuredContent;
        assert.equal(undo.state, "episode-monitoring-undo-review");
        assert.equal(undo.undoOf, review.proof);
        assert.deepEqual(
          undo.episodes.map((e) => [
            e.seasonNumber,
            e.episodeNumber,
            e.before,
            e.after,
          ]),
          [[0, 1, true, false]],
        );
        assert.equal(undo.downloadCancellation, false);
        assert.equal(s.countEpisodeMonitoringPuts(), 1);
        assert.equal(
          (
            await sdk.callTool({
              name: "set_episode_monitoring",
              arguments: { source: sonarr, proof: undo.proof },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(
          (
            await sdk.callTool({
              name: "undo_episode_monitoring",
              arguments: { source: sonarr, proof: undo.proof },
            })
          ).isError,
          true,
        );
        const args = {
          source: sonarr,
          proof: undo.proof,
          confirmedByUser: true,
        };
        const inverse = (
          await sdk.callTool({
            name: "undo_episode_monitoring",
            arguments: args,
          })
        ).structuredContent;
        assert.equal(inverse.result.receipt.state, "change-observed");
        assert.deepEqual(inverse.result.receipt.changedIds, [33]);
        const after = (
          await sdk.callTool({
            name: "get_episode_monitoring_history",
            arguments: hArgs,
          })
        ).structuredContent;
        assert.deepEqual(
          after.entries.map((e) => [e.receipt.operationId, e.undoOf]),
          [
            [undo.proof, review.proof],
            [review.proof, null],
          ],
        );
        assert.equal(
          (
            await sdk.callTool({
              name: "undo_episode_monitoring",
              arguments: args,
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(s.countEpisodeMonitoringPuts(), 2);
        assert.deepEqual(
          s
            .episodeMonitoringSnapshot()
            .map((e) => [e.id, e.monitored, e.hasFile]),
          [
            [33, false, false],
            [34, true, true],
            [35, false, false],
          ],
        );
      }
      assert.equal(r.countReads().received, 0);
      granted = false;
      await assert.rejects(
        sdk.callTool({
          name: "get_episode_monitoring_receipt",
          arguments: { source: sonarr, operationId: review.proof },
        }),
        /401|unauthorized|invalid token/iu,
      );
      granted = true;
      writeEpoch = "77777777-8888-4999-aaaa-bbbbbbbbbbbb";
      await assert.rejects(
        sdk.callTool({
          name: "get_episode_monitoring_receipt",
          arguments: { source: sonarr, operationId: review.proof },
        }),
        /401|unauthorized|invalid token/iu,
      );
      return;
    }
    if (seriesAddition) {
      const tools = (await sdk.listTools()).tools,
        names = tools.map((x) => x.name);
      for (const name of [
        "search_local_sonarr_titles",
        "prepare_series_addition",
        "review_series_addition",
        "add_series",
        "get_series_addition_receipt",
        "reconcile_series_addition_receipt",
      ])
        assert.ok(names.includes(name), name);
      for (const name of [
        "add_movie",
        "review_movie_addition",
        "search_local_radarr_titles",
        "prepare_movie_addition",
      ])
        assert.ok(!names.includes(name), name);
      assert.equal(
        tools.find((x) => x.name === "add_series").annotations.readOnlyHint,
        false,
      );
      const selection = {
        profileId: 11,
        folderId: 31,
        tagIds: [12],
        seriesType: "anime",
        seasonFolder: true,
        mode: "unmonitored",
        seasonSelection: { kind: "none" },
        includeSpecials: false,
        futureSeasons: false,
      };
      const reviewTool = "review_series_addition",
        addTool = "add_series",
        receiptTool = "get_series_addition_receipt",
        reconcileTool = "reconcile_series_addition_receipt";
      const request = { source: sonarr, tvdbId: 420, selection };
      assert.equal(
        (
          await sdk.callTool({
            name: reviewTool,
            arguments: { ...request, source: radarr },
          })
        ).isError,
        true,
      );
      assert.equal(
        (
          await sdk.callTool({
            name: reviewTool,
            arguments: {
              ...request,
              selection: {
                ...selection,
                mode: "monitor-only",
                seasonSelection: { kind: "all" },
              },
            },
          })
        ).isError,
        true,
      );
      assert.equal(s.countReads().received, 0);
      assert.equal(r.countReads().received, 0);
      const lookup = await sdk.callTool({
        name: "search_local_sonarr_titles",
        arguments: { source: sonarr, query: { mode: "tvdb", id: 420 } },
      });
      assert.equal(lookup.structuredContent.state, "observed");
      assert.equal(s.countSeriesPosts(), 0);
      const prepared = await sdk.callTool({
        name: "prepare_series_addition",
        arguments: request,
      });
      assert.equal(prepared.structuredContent.state, "prepared");
      assert.equal(prepared.structuredContent.authorization, "not-granted");
      assert.equal(s.countSeriesPosts(), 0);
      if (seriesBatch) {
        for (const name of [
          "review_series_addition_batch",
          "add_multiple_series",
          "get_series_addition_batch_receipts",
        ])
          assert.ok(names.includes(name), name);
        const plan = { items: [{ ...request, tvdbId: 401 }, request] };
        const grouped = (
          await sdk.callTool({
            name: "review_series_addition_batch",
            arguments: plan,
          })
        ).structuredContent;
        assert.equal(grouped.state, "batch-review");
        assert.deepEqual(
          grouped.entries.map((e) => e.outcome),
          ["already-registered", "ready"],
        );
        assert.equal(grouped.entries[0].nativeSeriesId, 21);
        assert.equal(grouped.entries[1].settings.mode, "unmonitored");
        assert.equal(grouped.entries[1].settings.futureSeasons, false);
        assert.equal(grouped.entries[1].settings.searchRequested, false);
        assert.ok(grouped.entries.every((e) => !("proof" in e)));
        assert.equal(s.countSeriesPosts(), 0);
        const child = seriesAdditionBatchChildId(grouped.batchRef, plan, 1);
        assert.ok(child);
        assert.equal(
          (
            await sdk.callTool({
              name: addTool,
              arguments: { source: sonarr, proof: child },
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(s.countSeriesPosts(), 0);
        const confirmation = {
          batchRef: grouped.batchRef,
          planDigest: grouped.planDigest,
          confirmedByUser: true,
        };
        const combined = (
          await sdk.callTool({
            name: "add_multiple_series",
            arguments: confirmation,
          })
        ).structuredContent;
        assert.equal(combined.state, "batch-result");
        assert.deepEqual(
          combined.entries.map((v) => v.outcome),
          ["already-registered", "accepted"],
        );
        assert.equal(combined.entries[1].operationId, child);
        assert.equal(combined.entries[1].nativeSeriesId, 81);
        assert.equal(s.countSeriesPosts(), 1);
        const receiptQuery = { batchRef: grouped.batchRef, plan };
        const beforeReads = s.countReads().received;
        const recovered = (
          await sdk.callTool({
            name: "get_series_addition_batch_receipts",
            arguments: receiptQuery,
          })
        ).structuredContent;
        assert.equal(recovered.state, "batch-receipts");
        assert.deepEqual(
          recovered.entries.map((e) => e.state),
          ["not-visible", "visible"],
        );
        assert.equal(recovered.entries[1].receipt.nativeSeriesId, 81);
        assert.equal(recovered.entries[1].receipt.searchRequested, false);
        assert.equal(recovered.entries[1].receipt.episodes, "not-verified");
        assert.equal(
          (
            await sdk.callTool({
              name: "add_multiple_series",
              arguments: confirmation,
            })
          ).structuredContent.state,
          "not-submitted",
        );
        assert.equal(s.countSeriesPosts(), 1);
        assert.equal(s.countReads().received, beforeReads);
        assert.equal(r.countReads().received, 0);
        granted = false;
        await assert.rejects(
          sdk.callTool({
            name: "get_series_addition_batch_receipts",
            arguments: receiptQuery,
          }),
          /401|unauthorized|invalid token/iu,
        );
        assert.equal(s.countSeriesPosts(), 1);
        await sdk.close();
        return;
      }
      const reviewed = await sdk.callTool({
        name: reviewTool,
        arguments: request,
      });
      assert.equal(reviewed.structuredContent.state, "series-addition-review");
      const review = reviewed.structuredContent;
      assert.equal(review.authorization, "confirmation-required");
      assert.deepEqual(
        review.settings.seasons,
        [0, 1, 2].map((seasonNumber) => ({ seasonNumber, monitored: false })),
      );
      assert.equal(review.settings.searchRequested, false);
      assert.equal(review.settings.futureSeasons, false);
      assert.doesNotMatch(JSON.stringify(review), /not-exposed|\/demo\//u);
      assert.equal(s.countSeriesPosts(), 0);
      const confirmed = await sdk.callTool({
        name: addTool,
        arguments: { source: sonarr, proof: review.proof },
      });
      const receipt = confirmed.structuredContent.result.receipt;
      assert.equal(
        receipt.state,
        seriesAdditionResponseLost ? "outcome-unknown" : "accepted",
      );
      assert.equal(
        receipt.nativeSeriesId,
        seriesAdditionResponseLost ? null : 81,
      );
      assert.equal(
        receipt.monitoring,
        seriesAdditionResponseLost
          ? "not-verified"
          : "series-reported-unmonitored",
      );
      assert.equal(receipt.episodes, "not-verified");
      assert.equal(receipt.download, "not-verified");
      assert.equal(s.countSeriesPosts(), 1);
      const args = { source: sonarr, operationId: review.proof };
      const before = s.countReads().received;
      assert.equal(
        (await sdk.callTool({ name: receiptTool, arguments: args }))
          .structuredContent.receipt.state,
        receipt.state,
      );
      assert.equal(
        (
          await sdk.callTool({
            name: addTool,
            arguments: { source: sonarr, proof: review.proof },
          })
        ).structuredContent.state,
        "not-submitted",
      );
      assert.equal(s.countReads().received, before);
      if (seriesAdditionResponseLost) {
        s.setReferenceScenario("registration-conflict");
        assert.equal(
          (await sdk.callTool({ name: reconcileTool, arguments: args }))
            .isError,
          true,
        );
        s.setReferenceScenario("normal");
        const reconcile = await sdk.callTool({
          name: reconcileTool,
          arguments: args,
        });
        assert.equal(
          reconcile.structuredContent.receipt.state,
          "registration-observed",
        );
        assert.equal(reconcile.structuredContent.receipt.nativeSeriesId, 81);
        assert.equal(
          reconcile.structuredContent.receipt.monitoring,
          "not-verified",
        );
        assert.equal(
          reconcile.structuredContent.receipt.episodes,
          "not-verified",
        );
        assert.equal(s.countReads().received, before + 4);
      }
      const after = s.countReads().received;
      assert.equal(
        (await sdk.callTool({ name: reconcileTool, arguments: args })).isError,
        true,
      );
      assert.equal(s.countReads().received, after);
      assert.equal(s.countSeriesPosts(), 1);
      assert.equal(r.countReads().received, 0);
      granted = false;
      await assert.rejects(
        sdk.callTool({
          name: addTool,
          arguments: { source: sonarr, proof: review.proof },
        }),
        /401|unauthorized|invalid token/iu,
      );
      granted = true;
      writeEpoch = "77777777-8888-4999-aaaa-bbbbbbbbbbbb";
      await assert.rejects(
        sdk.callTool({ name: receiptTool, arguments: args }),
        /401|unauthorized|invalid token/iu,
      );
      assert.equal(s.countReads().received, after);
      assert.equal(s.countSeriesPosts(), 1);
      await sdk.close();
      return;
    }
    if (sonarrSearch) {
      const tool = "search_local_sonarr_titles";
      const names = (await sdk.listTools()).tools.map((x) => x.name);
      assert.ok(names.includes(tool));
      assert.ok(!names.includes("add_movie"));
      assert.ok(!names.includes("reconcile_movie_addition_receipt"));
      assert.equal(
        (
          await sdk.callTool({
            name: tool,
            arguments: { source: radarr, query: { mode: "tvdb", id: 420 } },
          })
        ).isError,
        true,
      );
      assert.equal(s.countReads().received, 0);
      assert.equal(r.countReads().received, 0);
      let cachedLookup;
      for (const query of [
        { mode: "tvdb", id: 420 },
        { mode: "imdb", id: "tt0000420" },
        { mode: "title", title: "Série nouvelle", year: 2025 },
      ]) {
        const result = await sdk.callTool({
          name: tool,
          arguments: { source: sonarr, query },
        });
        cachedLookup = {
          source: sonarr,
          query,
          sessionId: result.structuredContent.pagination.sessionId,
          page: 1,
          pageSize: 10,
          verifyPresenceId: 420,
        };
        assert.equal(result.structuredContent.state, "observed");
        const row = result.structuredContent.candidates[0];
        assert.equal(row.tvdbId, 420);
        assert.equal(row.title, "Série nouvelle");
        assert.deepEqual(row.seasons, [0, 1, 2]);
        assert.equal(row.seriesType, "anime");
        assert.equal(row.status, "continuing");
        assert.equal(row.registration, "not-checked");
        assert.doesNotMatch(
          JSON.stringify(result),
          /not-exposed|fixture.invalid\/poster/u,
        );
      }
      assert.equal(s.countReads().received, 6);
      assert.equal(liveKeyReads.get(sonarr), 6);
      assert.ok(names.includes("prepare_series_addition"));
      const prep = "prepare_series_addition";
      const existing = (
        await sdk.callTool({
          name: prep,
          arguments: { source: sonarr, tvdbId: 401 },
        })
      ).structuredContent;
      assert.equal(existing.state, "existing");
      assert.equal(existing.series.nativeId, 21);
      assert.equal(s.countReads().received, 8);
      const choices = (
        await sdk.callTool({
          name: prep,
          arguments: { source: sonarr, tvdbId: 420 },
        })
      ).structuredContent;
      assert.equal(choices.state, "choose-settings");
      assert.deepEqual(choices.series.seasons, [0, 1, 2]);
      assert.equal(choices.references.folders[0].label, "sonarr-recette");
      const selection = {
        profileId: 11,
        folderId: 31,
        tagIds: [12],
        seriesType: "anime",
        seasonFolder: true,
        mode: "monitor-only",
        seasonSelection: { kind: "last-n", count: 2 },
        includeSpecials: false,
        futureSeasons: false,
      };
      const planned = (
        await sdk.callTool({
          name: prep,
          arguments: { source: sonarr, tvdbId: 420, selection },
        })
      ).structuredContent;
      assert.equal(planned.state, "prepared");
      assert.deepEqual(planned.settings.plan.selectedSeasons, [1, 2]);
      assert.equal(planned.settings.plan.monitorNewItems, "none");
      assert.equal(planned.settings.plan.searchForMissingEpisodes, false);
      assert.equal(planned.authorization, "not-granted");
      assert.doesNotMatch(JSON.stringify(planned), /not-exposed|\/demo\//u);
      const unsafe = (
        await sdk.callTool({
          name: prep,
          arguments: {
            source: sonarr,
            tvdbId: 420,
            selection: {
              ...selection,
              seasonSelection: {
                kind: "episodes",
                episodes: [{ seasonNumber: 1, episodeNumber: 3 }],
              },
            },
          },
        })
      ).structuredContent;
      assert.equal(unsafe.state, "selection-blocked");
      assert.equal(unsafe.reason, "episode-selection-not-qualified");
      assert.equal(s.countReads().received, 26);

      assert.equal(r.countReads().received, 0);
      assert.equal(s.countMoviePosts(), 0);
      assert.equal(
        (
          await sdk.callTool({
            name: tool,
            arguments: { ...cachedLookup, verifyPresenceId: 401 },
          })
        ).isError,
        true,
      );
      assert.equal(s.countReads().received, 26);
      const checked = (
        await sdk.callTool({ name: tool, arguments: cachedLookup })
      ).structuredContent;
      assert.deepEqual(checked.presenceCheck, {
        state: "not-observed",
        candidateId: 420,
        observedAtMs: checked.presenceCheck.observedAtMs,
      });
      assert.equal(s.countReads().received, 28);
      fixtures.get(sonarr).revision = "s2";
      await assert.rejects(
        sdk.callTool({
          name: tool,
          arguments: { source: sonarr, query: { mode: "tvdb", id: 420 } },
        }),
        /401|unauthorized|invalid token/iu,
      );
      assert.equal(s.countReads().received, 28);
      await sdk.close();
      return;
    }
    if (mediaSearch) {
      const tool = "search_local_radarr_titles";
      assert.ok((await sdk.listTools()).tools.some((x) => x.name === tool));
      assert.equal(
        (
          await sdk.callTool({
            name: tool,
            arguments: { source: sonarr, query: { mode: "tmdb", id: 420 } },
          })
        ).isError,
        true,
      );
      assert.deepEqual(s.countReads(), { received: 0, keyReads: 0 });
      const result = await sdk.callTool({
        name: tool,
        arguments: { source: radarr, query: { mode: "tmdb", id: 420 } },
      });
      assert.equal(result.structuredContent.state, "observed");
      assert.equal(result.structuredContent.candidates[0].tmdbId, 420);
      assert.equal(
        result.structuredContent.candidates[0].registration,
        "not-checked",
      );
      assert.doesNotMatch(
        JSON.stringify(result),
        /not-exposed|fixture.invalid\/poster/u,
      );
      assert.equal(r.countReads().received, 2);
      assert.equal(liveKeyReads.get(radarr), 2);
      assert.equal(liveKeyReads.has(sonarr), false);
      const prepare = "prepare_movie_addition";
      assert.ok(
        (await sdk.listTools()).tools.some(
          (x) => x.name === prepare && x.annotations?.readOnlyHint === true,
        ),
      );
      const existing = (
        await sdk.callTool({
          name: prepare,
          arguments: { source: radarr, tmdbId: 401 },
        })
      ).structuredContent;
      assert.equal(existing.state, "existing");
      assert.equal(existing.movie.nativeId, 21);
      assert.equal(r.countReads().received, 4);
      const choices = (
        await sdk.callTool({
          name: prepare,
          arguments: { source: radarr, tmdbId: 420 },
        })
      ).structuredContent;
      assert.equal(choices.state, "choose-settings");
      assert.equal(choices.references.folders[0].label, "radarr-recette");
      assert.equal(r.countReads().received, 10);
      const prepared = (
        await sdk.callTool({
          name: prepare,
          arguments: {
            source: radarr,
            tmdbId: 420,
            selection: {
              profileId: 11,
              folderId: 31,
              tagIds: [12],
              minimumAvailability: "announced",
              mode: "unmonitored",
            },
          },
        })
      ).structuredContent;
      assert.equal(prepared.state, "prepared");
      assert.equal(prepared.authorization, "not-granted");
      assert.equal(prepared.settings.monitored, false);
      assert.equal(prepared.settings.searchForMovie, false);
      assert.doesNotMatch(JSON.stringify(prepared), /not-exposed|\/demo\//u);
      assert.equal(r.countReads().received, 16);
      assert.equal(liveKeyReads.get(radarr), 16);
      const tools = (await sdk.listTools()).tools;
      assert.equal(
        tools.some((x) => x.name === "search_local_sonarr_titles"),
        !movieAddition,
      );
      assert.equal(
        tools.some((x) => x.name === "add_movie"),
        movieAddition,
      );
      assert.equal(
        tools.some((x) => x.name === "reconcile_movie_addition_receipt"),
        movieAddition,
      );
      let expectedReads = 16;
      if (movieAddition) {
        assert.equal(
          tools.find((x) => x.name === "add_movie").annotations.readOnlyHint,
          false,
        );
        assert.equal(r.countMoviePosts(), 0);
        const selection = {
          profileId: 11,
          folderId: 31,
          tagIds: [12],
          minimumAvailability: "announced",
          mode: "unmonitored",
        };
        const review = (
          await sdk.callTool({
            name: "review_movie_addition",
            arguments: { source: radarr, tmdbId: 420, selection },
          })
        ).structuredContent;
        assert.equal(review.state, "movie-addition-review");
        assert.equal(review.authorization, "confirmation-required");
        assert.equal(review.settings.monitored, false);
        assert.equal(r.countReads().received, 22);
        assert.equal(r.countMoviePosts(), 0);
        assert.doesNotMatch(JSON.stringify(review), /not-exposed|\/demo\//u);
        const confirmed = (
          await sdk.callTool({
            name: "add_movie",
            arguments: { source: radarr, proof: review.proof },
          })
        ).structuredContent;
        assert.equal(confirmed.state, "journal-result");
        assert.equal(
          confirmed.result.receipt.state,
          movieAdditionResponseLost ? "outcome-unknown" : "accepted",
        );
        assert.equal(
          confirmed.result.receipt.nativeMovieId,
          movieAdditionResponseLost ? null : 81,
        );
        assert.equal(confirmed.result.receipt.download, "not-verified");
        assert.equal(r.countMoviePosts(), 1);
        expectedReads = 35;
        assert.equal(r.countReads().received, expectedReads);
        const replay = (
          await sdk.callTool({
            name: "add_movie",
            arguments: { source: radarr, proof: review.proof },
          })
        ).structuredContent;
        assert.equal(replay.state, "not-submitted");
        const observed = (
          await sdk.callTool({
            name: "get_movie_addition_receipt",
            arguments: { source: radarr, operationId: review.proof },
          })
        ).structuredContent;
        assert.equal(observed.state, "movie-addition-receipt");
        assert.equal(
          observed.receipt.nativeMovieId,
          movieAdditionResponseLost ? null : 81,
        );
        const reconcileArgs = { source: radarr, operationId: review.proof };
        assert.ok(
          tools.some((x) => x.name === "reconcile_movie_addition_receipt"),
        );
        if (movieAdditionResponseLost) {
          r.setReferenceScenario("registration-conflict");
          assert.equal(
            (
              await sdk.callTool({
                name: "reconcile_movie_addition_receipt",
                arguments: reconcileArgs,
              })
            ).isError,
            true,
          );
          expectedReads += 2;
          assert.equal(r.countReads().received, expectedReads);
          assert.equal(
            (
              await sdk.callTool({
                name: "get_movie_addition_receipt",
                arguments: reconcileArgs,
              })
            ).structuredContent.receipt.state,
            "outcome-unknown",
          );
          r.setReferenceScenario("normal");
          const reconciled = (
            await sdk.callTool({
              name: "reconcile_movie_addition_receipt",
              arguments: reconcileArgs,
            })
          ).structuredContent;
          assert.equal(reconciled.receipt.state, "registration-observed");
          assert.equal(reconciled.receipt.nativeMovieId, 81);
          assert.equal(reconciled.receipt.searchRequested, false);
          assert.equal(reconciled.receipt.download, "not-verified");
          expectedReads += 2;
        }
        // Completed receipts never cause another native read.
        assert.equal(
          (
            await sdk.callTool({
              name: "reconcile_movie_addition_receipt",
              arguments: reconcileArgs,
            })
          ).isError,
          true,
        );
        assert.equal(r.countReads().received, expectedReads);
        assert.equal(r.countMoviePosts(), 1);
        granted = false;
        await assert.rejects(
          sdk.callTool({
            name: "add_movie",
            arguments: { source: radarr, proof: review.proof },
          }),
          /401|unauthorized|invalid token/iu,
        );
        assert.equal(r.countMoviePosts(), 1);
        // A newly authorized epoch cannot revive the old consent.
        granted = true;
        writeEpoch = "77777777-8888-4999-aaaa-bbbbbbbbbbbb";
        await assert.rejects(
          sdk.callTool({
            name: "add_movie",
            arguments: { source: radarr, proof: review.proof },
          }),
          /401|unauthorized|invalid token/iu,
        );
      }
      if (!movieAddition) {
        const cached = {
          source: radarr,
          query: { mode: "tmdb", id: 420 },
          sessionId: result.structuredContent.pagination.sessionId,
          page: 1,
          pageSize: 10,
          verifyPresenceId: 420,
        };
        assert.equal(
          (
            await sdk.callTool({
              name: tool,
              arguments: { ...cached, verifyPresenceId: 401 },
            })
          ).isError,
          true,
        );
        assert.equal(r.countReads().received, expectedReads);
        const checked = (await sdk.callTool({ name: tool, arguments: cached }))
          .structuredContent;
        assert.equal(checked.presenceCheck.state, "not-observed");
        assert.equal(checked.presenceCheck.candidateId, 420);
        expectedReads += 2;
        assert.equal(r.countReads().received, expectedReads);
      }
      fixtures.get(radarr).revision = "r2";
      await assert.rejects(
        sdk.callTool({
          name: tool,
          arguments: { source: radarr, query: { mode: "tmdb", id: 420 } },
        }),
        /401|unauthorized|invalid token/iu,
      );
      assert.equal(r.countReads().received, expectedReads);
      assert.equal(r.countMoviePosts(), movieAddition ? 1 : 0);
      await sdk.close();
      return;
    }
    const guidanceBefore = [s.countReads(), r.countReads()];
    assert.match(sdk.getInstructions(), /ArrPilot assistant guidance v1/u);
    assert.deepEqual(
      (await sdk.listResources()).resources.map(({ uri }) => uri),
      ["arrpilot://help"],
    );
    const help = await sdk.readResource({ uri: "arrpilot://help" });
    assert.match(
      help.contents[0].text,
      /Une référence ne vaut pas autorisation/u,
    );
    assert.ok(!JSON.stringify(help).includes(tokens.access_token));
    assert.deepEqual(
      (await sdk.listPrompts()).prompts.map(({ name }) => name).sort(),
      [
        "check_system_health",
        "complete_my_collections",
        "diagnose_missing_episode",
        "discover_new_series",
        "find_something_to_watch",
        "library_quality_review",
        "review_download_queue",
        "storage_review",
        "upcoming_releases",
        "weekly_media_summary",
      ],
    );
    const prompt = await sdk.getPrompt({ name: "review_download_queue" });
    assert.match(prompt.messages[0].content.text, /do not write/u);
    assert.deepEqual([s.countReads(), r.countReads()], guidanceBefore);
    const tool = "read_local_arr_catalogue_page";
    assert.deepEqual(
      (await sdk.listTools()).tools.map(({ name }) => name),
      [
        tool,
        "get_upcoming_movies",
        "get_movie_release_dates",
        "list_local_sonarr_episodes",
        "read_local_sonarr_calendar",
        "get_upcoming_episodes",
        "preview_local_arr_destination",
        "search_local_arr_release_page",
        "get_release_rejections",
      ],
    );
    const call = (source) =>
      sdk.callTool({ name: tool, arguments: { source } });
    assert.equal((await call(sonarr)).isError, true);
    assert.equal((await call(radarr)).structuredContent.kind, "radarr");
    assert.deepEqual(s.countReads(), { received: 0, keyReads: 0 });
    assert.ok(r.countReads().received > 0);
    const releaseTool = "search_local_arr_release_page";
    const movieInput = {
      source: radarr,
      target: { kind: "film", movieId: 21 },
      filter: "all",
    };
    const movieReleases = (
      await sdk.callTool({ name: releaseTool, arguments: movieInput })
    ).structuredContent;
    assert.equal(movieReleases.status, "observed");
    assert.equal(movieReleases.rows[0].releaseGroup, "Fixture");
    assert.equal(movieReleases.rows[1].decision, "rejected");
    assert.deepEqual(movieReleases.rows[1].knownRejections, [
      "Release is blocklisted",
    ]);
    assert.doesNotMatch(
      JSON.stringify(movieReleases),
      /private.invalid|secret\/private/,
    );
    const beforeDiagnosis = r.countReads().received;
    const diagnosisInput = {
      source: radarr,
      target: movieInput.target,
      sessionId: movieReleases.sessionId,
    };
    const diagnosis = await sdk.callTool({
      name: "get_release_rejections",
      arguments: diagnosisInput,
    });
    assert.notEqual(diagnosis.isError, true);
    assert.deepEqual(diagnosis.structuredContent.summary.known, [
      { reason: "Release is blocklisted", candidates: 1 },
    ]);
    assert.equal(diagnosis.structuredContent.feedHealth, "unverified");
    assert.equal(
      (
        await sdk.callTool({
          name: "get_release_rejections",
          arguments: { source: radarr, target: movieInput.target },
        })
      ).isError,
      true,
    );
    assert.equal(
      (
        await sdk.callTool({
          name: "get_release_rejections",
          arguments: { ...diagnosisInput, source: sonarr },
        })
      ).isError,
      true,
    );
    assert.equal(r.countReads().received, beforeDiagnosis);
    const beforeCompare = r.countReads().received;
    const comparison = (
      await sdk.callTool({
        name: releaseTool,
        arguments: {
          ...movieInput,
          sessionId: movieReleases.sessionId,
          compareRanks: [1, 2],
        },
      })
    ).structuredContent;
    assert.deepEqual(comparison.comparison.difference, {
      sizeBytes: -60,
      customFormatScore: -7,
      resolution: -360,
    });
    assert.equal(r.countReads().received, beforeCompare);
    const prepareInput = {
      ...movieInput,
      sessionId: movieReleases.sessionId,
      prepareRank: 1,
    };
    const beforePrepare = r.countReads().received;
    const prepared = (
      await sdk.callTool({ name: releaseTool, arguments: prepareInput })
    ).structuredContent;
    assert.equal(prepared.preparation.status, "revalidated");
    assert.equal(prepared.preparation.execution, "not-authorized");
    assert.equal(prepared.preparation.duplicateCheck, "not-proven");
    assert.doesNotMatch(
      JSON.stringify(prepared),
      /private.invalid|guid-first|indexerId/u,
    );
    assert.equal(r.countReads().received, beforePrepare + 4);
    assert.equal(
      (
        await sdk.callTool({
          name: releaseTool,
          arguments: { ...prepareInput, prepareRank: 2 },
        })
      ).structuredContent.preparation.status,
      "ineligible",
    );
    assert.equal(r.countReads().received, beforePrepare + 4);
    const confirmationInput = {
      ...movieInput,
      sessionId: movieReleases.sessionId,
      confirmPreparationRef: prepared.preparation.preparationRef,
    };
    const beforeConfirm = r.countReads().received;
    const confirmed = (
      await sdk.callTool({ name: releaseTool, arguments: confirmationInput })
    ).structuredContent;
    assert.equal(confirmed.confirmation.status, "blocked-matching-evidence");
    assert.equal(confirmed.confirmation.command, "not-sent");
    assert.equal(
      confirmed.confirmation.duplicateEvidence.history.matches[0].basis,
      "reported-reference",
    );
    assert.doesNotMatch(
      JSON.stringify(confirmed),
      /private.invalid|guid-first|indexerId/u,
    );
    assert.equal(r.countReads().received, beforeConfirm + 5);
    assert.deepEqual(
      (await sdk.callTool({ name: releaseTool, arguments: confirmationInput }))
        .structuredContent,
      confirmed,
    );
    assert.equal(r.countReads().received, beforeConfirm + 5);
    const movieFileInput = {
      ...movieInput,
      sessionId: movieReleases.sessionId,
      compareFileRank: 1,
    };
    const beforeFile = r.countReads().received;
    const absentFile = (
      await sdk.callTool({ name: releaseTool, arguments: movieFileInput })
    ).structuredContent;
    assert.equal(absentFile.fileComparison.status, "no-file");
    assert.equal(r.countReads().received, beforeFile + 2);
    r.setCurrentFile(true);
    const currentFile = (
      await sdk.callTool({ name: releaseTool, arguments: movieFileInput })
    ).structuredContent;
    assert.equal(currentFile.fileComparison.status, "observed");
    assert.deepEqual(currentFile.fileComparison.difference, {
      sizeBytes: 45,
      customFormatScore: 7,
      resolution: 360,
      languagesOnlyInCandidate: ["English"],
      languagesOnlyInFile: ["French"],
    });
    assert.doesNotMatch(JSON.stringify(currentFile), /private-file-name/u);
    assert.equal(r.countReads().received, beforeFile + 6);
    r.setCurrentFile(false);
    const radarrReads = r.countReads().received;
    const seriesChoice = await authorize({
      kind: "approve",
      sources: [sonarr],
    });
    assert.ok(seriesChoice.code);
    const seriesExchange = await exchange(
      seriesChoice.code,
      seriesChoice.verifier,
    );
    assert.equal(seriesExchange.status, 200);
    const seriesTokens = await seriesExchange.json();
    const seriesSdk = new Client({ name: clientId, version: "1.0.0" });
    t.after(() => seriesSdk.close());
    await seriesSdk.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => seriesTokens.access_token },
      }),
    );
    const callSeries = (source) =>
      seriesSdk.callTool({ name: tool, arguments: { source } });
    assert.equal((await callSeries(radarr)).isError, true);
    assert.equal(
      (
        await seriesSdk.callTool({
          name: releaseTool,
          arguments: {
            ...movieInput,
            sessionId: movieReleases.sessionId,
            compareRanks: [1, 2],
          },
        })
      ).isError,
      true,
    );
    const episodeReleaseInput = {
      source: sonarr,
      target: {
        kind: "episode",
        seriesId: 21,
        seasonNumber: 1,
        episodeNumber: 1,
      },
      filter: "all",
    };
    const episodeRelease = (
      await seriesSdk.callTool({
        name: releaseTool,
        arguments: episodeReleaseInput,
      })
    ).structuredContent;
    assert.equal(episodeRelease.status, "observed");
    assert.equal(episodeRelease.packs, 1);
    const initialSonarrReads = s.countReads().received;
    assert.equal(
      (
        await sdk.callTool({
          name: releaseTool,
          arguments: {
            ...episodeReleaseInput,
            sessionId: episodeRelease.sessionId,
          },
        })
      ).isError,
      true,
    );
    assert.equal(s.countReads().received, initialSonarrReads);
    const episodePrepare = (
      await seriesSdk.callTool({
        name: releaseTool,
        arguments: {
          ...episodeReleaseInput,
          sessionId: episodeRelease.sessionId,
          prepareRank: 1,
        },
      })
    ).structuredContent;
    assert.equal(episodePrepare.preparation.status, "revalidated");
    assert.equal(episodePrepare.preparation.execution, "not-authorized");
    assert.equal(s.countReads().received, initialSonarrReads + 4);
    const confirmedEpisode = (
      await seriesSdk.callTool({
        name: releaseTool,
        arguments: {
          ...episodeReleaseInput,
          sessionId: episodeRelease.sessionId,
          confirmPreparationRef: episodePrepare.preparation.preparationRef,
        },
      })
    ).structuredContent;
    assert.equal(
      confirmedEpisode.confirmation.status,
      "blocked-matching-evidence",
    );
    assert.equal(
      confirmedEpisode.confirmation.duplicateEvidence.history.matches[0].basis,
      "reported-reference",
    );
    assert.equal(s.countReads().received, initialSonarrReads + 9);
    s.setCurrentFile(true);
    const episodeFileInput = {
      ...episodeReleaseInput,
      sessionId: episodeRelease.sessionId,
      compareFileRank: 1,
    };
    const episodeFile = (
      await seriesSdk.callTool({
        name: releaseTool,
        arguments: episodeFileInput,
      })
    ).structuredContent;
    assert.equal(episodeFile.fileComparison.status, "observed");
    assert.equal(episodeFile.fileComparison.file.fileId, 71);
    assert.equal(episodeFile.fileComparison.difference.sizeBytes, 45);
    assert.equal(s.countReads().received, initialSonarrReads + 13);
    assert.equal(
      (
        await seriesSdk.callTool({
          name: releaseTool,
          arguments: { ...episodeFileInput, compareFileRank: 2 },
        })
      ).structuredContent.fileComparison.status,
      "pack",
    );
    assert.equal(s.countReads().received, initialSonarrReads + 13);
    s.setCurrentFile(false);
    const episodeTool = "list_local_sonarr_episodes";
    const choices = await seriesSdk.callTool({
      name: tool,
      arguments: { source: sonarr, includeEpisodeRefs: true },
    });
    assert.equal(choices.structuredContent.kind, "sonarr");
    const ref = choices.structuredContent.rows[0].episodeRef;
    assert.match(ref, /^eps_[A-Za-z0-9_-]{43}$/u);
    const beforeEpisodeRead = s.countReads().received;
    const episodeArgs = { source: sonarr, episodeRef: ref, season: 0 };
    assert.equal(
      (await sdk.callTool({ name: episodeTool, arguments: episodeArgs }))
        .isError,
      true,
    );
    assert.equal(
      (
        await seriesSdk.callTool({
          name: episodeTool,
          arguments: { ...episodeArgs, source: radarr },
        })
      ).isError,
      true,
    );
    assert.equal(s.countReads().received, beforeEpisodeRead);
    const episodes = await seriesSdk.callTool({
      name: episodeTool,
      arguments: episodeArgs,
    });
    assert.equal(episodes.isError ?? false, false);
    assert.deepEqual(episodes.structuredContent, {
      state: "observed",
      season: 0,
      seasons: [0, 1],
      seasonCoverage: [
        {
          seasonNumber: 0,
          total: 1,
          reported: 0,
          noFileAired: 0,
          noFileFuture: 0,
          noFileDateUnknown: 0,
          unknown: 1,
        },
        {
          seasonNumber: 1,
          total: 3,
          reported: 0,
          noFileAired: 1,
          noFileFuture: 1,
          noFileDateUnknown: 1,
          unknown: 0,
        },
      ],
      page: 1,
      totalMatches: 1,
      nextPage: null,
      rows: [
        {
          seasonNumber: 0,
          episodeNumber: 1,
          title: "Bonus fictif",
          monitored: false,
          hasFile: null,
          airDate: null,
          airDateUtc: null,
        },
      ],
    });
    assert.equal(s.countReads().received, beforeEpisodeRead + 1);
    const withFiles = { ...episodeArgs, includeFileDetails: true };
    assert.equal(
      (await sdk.callTool({ name: episodeTool, arguments: withFiles })).isError,
      true,
    );
    assert.equal(s.countReads().received, beforeEpisodeRead + 1);
    const fileDetails = await seriesSdk.callTool({
      name: episodeTool,
      arguments: withFiles,
    });
    assert.equal(fileDetails.isError ?? false, false);
    assert.deepEqual(fileDetails.structuredContent.rows[0].declaredFile, {
      sizeBytes: 345_678_901,
      resolution: "1920x1080",
    });
    assert.doesNotMatch(
      JSON.stringify(fileDetails),
      /private-name|episodeFileId/u,
    );
    assert.equal(s.countReads().received, beforeEpisodeRead + 2);
    const preview = await seriesSdk.callTool({
      name: episodeTool,
      arguments: {
        ...episodeArgs,
        seasonChoice: { mode: "latest", count: 1 },
      },
    });
    assert.equal(preview.isError ?? false, false);
    assert.deepEqual(preview.structuredContent.seasonPreview, {
      state: "observed",
      rows: [episodes.structuredContent.seasonCoverage[1]],
    });
    assert.equal(preview.structuredContent.rows[0].seasonNumber, 0);
    assert.equal(s.countReads().received, beforeEpisodeRead + 3);

    assert.equal((await call(sonarr)).isError, true);
    assert.equal(r.countReads().received, radarrReads);

    const previewTool = "preview_local_arr_destination";
    const film = {
      source: radarr,
      kind: "radarr",
      candidate: { service: "tmdb", id: 402 },
    };
    const plan = (client, args) =>
      client.callTool({ name: previewTool, arguments: args });
    const beforeDestination = r.countReads().received;
    assert.equal((await plan(seriesSdk, film)).isError, true);
    assert.equal(r.countReads().received, beforeDestination);
    const duplicate = await plan(sdk, {
      ...film,
      candidate: { service: "tmdb", id: 401 },
    });
    assert.equal(duplicate.structuredContent.state, "blocked");
    assert.equal(duplicate.structuredContent.registration.state, "existing");
    assert.equal(r.countReads().received, beforeDestination + 1);
    const selection = await plan(sdk, film);
    assert.equal(selection.structuredContent.state, "references");
    const references = selection.structuredContent.references;
    const choice = {
      proof: selection.structuredContent.proof,
      profile: references.profiles.rows[0],
      folder: references.folders.rows[0],
    };
    const previewed = await plan(sdk, { ...film, choice });
    assert.equal(previewed.structuredContent.state, "preview");
    assert.equal(previewed.structuredContent.destination.state, "confirmed");
    assert.equal(previewed.structuredContent.mode, "read-only");
    const beforeWrongProof = r.countReads().received;
    const wrongProof = await plan(sdk, {
      ...film,
      candidate: { service: "tmdb", id: 403 },
      choice,
    });
    assert.equal(wrongProof.structuredContent.state, "selection-changed");
    assert.equal(r.countReads().received, beforeWrongProof);

    if (!viaProxy) {
      const initialSonarrReads = s.countReads().received;
      const initialRadarrReads = r.countReads().received;
      const packaged = await bundledClient(sonarr, {
        kind: "approve",
        sources: [sonarr],
      });
      assert.equal(packaged.page, 1);
      assert.ok(packaged.rows.length > 0);
      assert.ok(s.countReads().received > initialSonarrReads);
      assert.equal(r.countReads().received, initialRadarrReads);
      const refusedByClient = await bundledClient(
        radarr,
        { kind: "approve", sources: [sonarr] },
        ["--year", "2025", "--summary", "--expect-kind", "radarr"],
      );
      assert.match(refusedByClient, /catalogue n.est pas accessible/u);
      assert.equal(r.countReads().received, initialRadarrReads);
      const deniedByUser = await bundledClient(radarr, { kind: "deny" });
      assert.match(deniedByUser, /autorisation n.a pas été accordée/u);
      assert.equal(r.countReads().received, initialRadarrReads);

      const packagedMovie = await bundledClient(radarr, {
        kind: "approve",
        sources: [radarr],
      });
      assert.equal(packagedMovie.page, 1);
      assert.ok(packagedMovie.rows.length > 0);
      const summary = await bundledClient(
        radarr,
        { kind: "approve", sources: [radarr] },
        ["--summary", "--expect-kind", "radarr", "--title", "tmdb:401"],
      );
      assert.deepEqual(summary, {
        mode: "catalogue",
        state: "observed",
        page: 1,
        rowCount: 1,
        hasNextPage: false,
        sourceKind: "radarr",
      });
      const filtered = await bundledClient(
        radarr,
        { kind: "approve", sources: [radarr] },
        [
          "--summary",
          "--expect-kind",
          "radarr",
          "--year",
          "2025",
          "--monitoring",
          "monitored",
          "--file-state",
          "none",
        ],
      );
      assert.deepEqual(filtered, { ...summary, totalMatches: 1 });
      const unknownFile = await bundledClient(
        radarr,
        { kind: "approve", sources: [radarr] },
        ["--summary", "--expect-kind", "radarr", "--file-state", "unknown"],
      );
      assert.deepEqual(unknownFile, {
        ...summary,
        rowCount: 0,
        totalMatches: 0,
      });
      const wrongKind = await bundledClient(
        radarr,
        { kind: "approve", sources: [radarr] },
        ["--summary", "--expect-kind", "sonarr"],
      );
      assert.match(wrongKind, /Type de source inattendu/u);
      const specialSummary = await bundledClient(
        sonarr,
        { kind: "approve", sources: [sonarr] },
        [
          "--episodes-tvdb",
          "401",
          "--season",
          "0",
          "--season-status",
          "--summary",
        ],
      );
      assert.deepEqual(specialSummary, {
        mode: "episodes",
        state: "observed",
        page: 1,
        rowCount: 1,
        hasNextPage: false,
        sourceKind: "sonarr",
        seasonStatus: [
          {
            seasonNumber: 0,
            total: 1,
            reported: 0,
            noFileAired: 0,
            noFileFuture: 0,
            noFileDateUnknown: 0,
            unknown: 1,
          },
        ],
      });
      const missing = await bundledClient(
        sonarr,
        { kind: "approve", sources: [sonarr] },
        [
          "--episodes-tvdb",
          "401",
          "--season",
          "1",
          "--missing-aired",
          "--season-status",
        ],
      );
      assert.equal(missing.filter, "aired-without-file");
      assert.equal(missing.totalMatches, 1);
      assert.deepEqual(missing.rows, [
        {
          seasonNumber: 1,
          episodeNumber: 2,
          title: "Épisode diffusé",
          monitored: true,
          hasFile: false,
        },
      ]);
      assert.deepEqual(missing.seasonStatus, [
        episodes.structuredContent.seasonCoverage[1],
      ]);
      const releases = await bundledClient(
        radarr,
        { kind: "approve", sources: [radarr] },
        [
          "--release-dates",
          "--from",
          "2025-03-01",
          "--to",
          "2025-03-01",
          "--release-kind",
          "digital",
          "--title",
          "tmdb:401",
        ],
      );
      assert.equal(releases.totalMatches, 1);
      assert.deepEqual(releases.releaseCoverage, {
        considered: 1,
        outside: 0,
        missing: 0,
      });
      assert.deepEqual(
        releases.rows.map((row) => row.releaseDates),
        [{ digitalOn: "2025-03-01" }],
      );
      const emptyWindow = await bundledClient(
        radarr,
        { kind: "approve", sources: [radarr] },
        [
          "--release-dates",
          "--from",
          "2025-03-01",
          "--to",
          "2025-03-01",
          "--release-kind",
          "physical",
          "--summary",
        ],
      );
      assert.deepEqual(emptyWindow, {
        mode: "catalogue",
        state: "observed",
        page: 1,
        rowCount: 0,
        hasNextPage: false,
        sourceKind: "radarr",
        totalMatches: 0,
        releaseCoverage: { considered: 1, outside: 0, missing: 1 },
      });
      const finalRadarrReads = r.countReads().received;
      assert.ok(finalRadarrReads > initialRadarrReads);
    }
    const expectedFinalRadarrReads = r.countReads().received;

    const refusedAgain = await authorize({ kind: "deny" });
    assert.equal(refusedAgain.error, "access_denied");
    assert.equal(refusedAgain.code, null);

    const digest = readWebSessionDigest(
      session.slice("arrpilot-dev-session=".length),
    );
    try {
      assert.equal(
        f.withDb(
          (db) =>
            db
              .prepare("DELETE FROM web_sessions WHERE token_digest = ?")
              .run(digest).changes,
        ),
        1,
      );
    } finally {
      digest.fill(0);
    }
    await assert.rejects(call(radarr), /401|unauthorized|invalid token/iu);
    assert.equal(
      (await exchange(approved.code, approved.verifier)).status,
      400,
    );
    await assert.rejects(
      callSeries(sonarr),
      /401|unauthorized|invalid token/iu,
    );
    assert.equal(r.countReads().received, expectedFinalRadarrReads);
  } finally {
    try {
      await runtime?.close();
    } finally {
      try {
        await edge?.close();
      } finally {
        stopping.abort();
        assert.equal(await previewTask, 0);
      }
    }
  }
}

test("verified Web 2FA binds separate source approvals to real PKCE exchanges and SDK reads over pinned TLS", (t) =>
  verifyWebConsentAndCatalogue(t, false));

test("real SQLite Web consent controls the same private MCP catalogue through loopback HTTPS", (t) =>
  verifyWebConsentAndCatalogue(t, true));

test("separately approved media:search scope reaches Radarr over pinned TLS without writes", (t) =>
  verifyWebConsentAndCatalogue(t, false, true));

test("actual SDK movie addition uses explicit separate OAuth consent and exactly one pinned fixture POST", (t) =>
  verifyWebConsentAndCatalogue(t, false, true, true));

test("actual SDK reconciles a lost movie addition response with GET only and no retry", (t) =>
  verifyWebConsentAndCatalogue(t, false, true, true, true));

test("actual SDK Sonarr metadata lookup is explicitly approved per source and uses pinned TLS GET only", (t) =>
  verifyWebConsentAndCatalogue(t, false, true, false, false, true));

test("actual SDK Sonarr addition uses its own explicit OAuth consent and one pinned POST", (t) =>
  verifyWebConsentAndCatalogue(t, false, true, false, false, false, true));
test("actual SDK Sonarr group addition rechecks an existing series, confirms one fresh child and reads durable receipts", (t) =>
  verifyWebConsentAndCatalogue(t, false, true, false, false, false, "batch"));
test("actual SDK Sonarr lost addition response reconciles by exact GET and cannot replay", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    true,
    false,
    false,
    false,
    true,
    true,
  ));

test("actual SDK Sonarr exact episode monitoring separate scope and single pinned PUT, observed receipt", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    false,
  ));
test("actual SDK Sonarr exact episode monitoring lost response reconciles by GET without replay", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
  ));

test("actual SDK reads known Radarr collections with library consent over pinned TLS, exact identity and no writes", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ));

for (const unknown of [false, true])
  test(
    "actual SDK grouped Radarr film addition reuses durable singleton receipts and never retries: " +
      (unknown ? "unknown" : "accepted"),
    (t) =>
      verifyWebConsentAndCatalogue(
        t,
        false,
        true,
        true,
        unknown,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      ),
  );

for (const unknown of [false, true])
  test(
    "actual SDK Radarr exact movie monitoring, pinned TLS and no replay: " +
      (unknown ? "unknown" : "observed"),
    (t) =>
      verifyWebConsentAndCatalogue(
        t,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
        unknown,
      ),
  );

test("actual SDK Radarr owner history and explicit linked undo via pinned TLS", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    false,
    true,
  ));

test("actual SDK Sonarr owner history and explicit linked undo via pinned TLS", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ));

test("actual SDK grouped Radarr movie monitoring stops ambiguous child and recovers exact receipts", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    true,
  ));

for (const lost of [false, true])
  test(
    "actual SDK Sonarr mode replacement with " +
      (lost
        ? "lost first response, GET-only recovery"
        : "two exact observed steps"),
    (t) =>
      verifyWebConsentAndCatalogue(
        t,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
        lost,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      ),
  );

test("actual SDK grouped Sonarr episode monitoring preserves exact scope and recovers stopped tail", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ));

test("actual SDK series policy OAuth consent is independent and confirmation is explicit", async (t) => {
  const { createLocalMcpPrivateConsent } =
    await import("../dist/application/local-mcp-private-consent.js");
  const f = await localPreviewFixture(t),
    policyScope = "library:read series:policy";
  const binding = {
    id: sonarr,
    revision: "a".repeat(64),
    activationId: "activation1",
    writeEpoch: "epoch1",
  };
  let active = true,
    submitted = 0,
    reviewed = 0;
  const approvals = createLocalMcpPrivateConsent({
    readBinding: async (actor, id) =>
      actor === f.adminId && id === sonarr ? binding : null,
    readSeriesMonitoringPolicyBinding: async (actor, id, digest) =>
      active && actor === f.adminId && id === sonarr && digest.length === 32
        ? binding
        : null,
  });
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async (actor) =>
      actor === f.adminId ? new Set([sonarr]) : null,
    readSeriesMonitoringPolicyScope: async (actor) =>
      active && actor === f.adminId ? new Set([sonarr]) : null,
    enableSeriesPolicy: true,
  });
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map(),
    redirectUri,
    scope: policyScope,
  });
  const stopping = new AbortController(),
    address = Promise.withResolvers();
  const previewTask = runLocalPreviewServe(
    f.file,
    f.env,
    { stdout: (out) => address.resolve(out.trim()), stderr: () => undefined },
    stopping.signal,
    "source-setup",
    pending,
  );
  let runtime, sdk;
  try {
    const webOrigin = await Promise.race([
      address.promise,
      previewTask.then(() => {
        throw Error("missing web route");
      }),
    ]);
    const proof = "11111111-2222-4333-8444-555555555555",
      identity = { source: sonarr, seriesId: 21, tvdbId: 401 },
      before = {
        seriesMonitored: false,
        monitorNewItems: "none",
        configuredEpisodes: 1,
        effectiveEpisodes: 0,
        configuredSeasons: 1,
        totalEpisodes: 3,
      },
      after = { ...before, monitorNewItems: "all" };
    const change = { kind: "future-seasons", monitorNewItems: "all" },
      receipt = {
        operationId: proof,
        ...identity,
        channel: "mcp",
        policyKind: "future-seasons",
        beforeEnabled: false,
        enabled: true,
        state: "change-observed",
        reason: "change-observed",
        createdAtMs: 1000,
        updatedAtMs: 1001,
        searchRequested: false,
        download: "not-verified",
      };
    function authorized(auth, q, signal) {
      const d = approvals.seriesMonitoringPolicyDigest(auth, q.source, signal);
      try {
        return !!d && d.length === 32;
      } finally {
        d?.fill(0);
      }
    }
    runtime = await startLocalPrivateOAuthRuntime({
      createProvider: (authority, configuration) =>
        new Provider(authority, configuration),
      clientId,
      redirectUri,
      accountId: f.adminId,
      sourceIds: [sonarr],
      pending,
      approvals,
      isKnownAccount: async (actor) => actor === f.adminId,
      invalidResource: () =>
        new errors.InvalidTarget("Unknown private resource"),
      invalidToken: () =>
        new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
      onPending(handle, res) {
        res.writeHead(202, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ handle }));
      },
      readPage: async () => null,
      inspectSeriesMonitoringPolicy: async (auth, q, signal) =>
        authorized(auth, q, signal)
          ? {
              state: "series-policy-inspection",
              ...identity,
              flags: before,
              searchRequested: false,
            }
          : null,
      prepareSeriesMonitoringPolicy: async (auth, q, signal) => {
        if (!authorized(auth, q, signal)) return null;
        reviewed++;
        return {
          state: "series-policy-review",
          ...identity,
          change,
          proof,
          expiresInMs: 120000,
          before,
          after,
          searchRequested: false,
          fileMoveRequested: false,
          episodeFlagsChanged: false,
          seasonFlagsChanged: false,
          authorization: "confirmation-required",
        };
      },
      executeSeriesMonitoringPolicy: async (auth, q, signal) => {
        if (!authorized(auth, q, signal) || q.proof !== proof || submitted)
          return { state: "not-submitted" };
        submitted++;
        return {
          state: "journal-result",
          result: { state: "recorded", receipt },
        };
      },
      readSeriesMonitoringPolicyReceipt: async (auth, q, signal) =>
        authorized(auth, q, signal)
          ? { state: "series-policy-receipt", receipt }
          : null,
      reconcileSeriesMonitoringPolicyReceipt: async () => null,
      readSeriesMonitoringPolicyHistory: async () => null,
      prepareSeriesMonitoringPolicyUndo: async () => null,
      executeSeriesMonitoringPolicyUndo: async () => null,
    });
    const { issuer, resource } = runtime;
    const web = (path, cookie, body, csrf) =>
      fetch(webOrigin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined
            ? {}
            : { Origin: webOrigin, "Content-Type": "application/json" }),
          ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(6000),
      });
    const cookie = (r, name) =>
      r.headers
        .getSetCookie()
        .find((e) => e.startsWith(name + "="))
        ?.split(";")[0];
    const pw = await web("/api/v1/demo/login/password", undefined, {
        email: f.email,
        password: f.password,
      }),
      pendingCookie = cookie(pw, "arrpilot-dev-challenge");
    assert.ok(pendingCookie);
    const login = await web("/api/v1/demo/login/totp", pendingCookie, {
        code: localPreviewFixtureCode(),
      }),
      session = cookie(login, "arrpilot-dev-session");
    assert.ok(session);
    const approve = await protocol.callIssuerForCode(
      new URL("/auth", issuer),
      issuer,
      resource,
      clientId,
      async (handle) => {
        const path = "/api/v1/local-mcp/consent/" + handle;
        const res = await web(path, session);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.scope, policyScope);
        assert.deepEqual(data.sources, [sonarr]);
        assert.equal(
          (
            await web(
              path,
              session,
              { kind: "approve", sources: [sonarr], seriesMonitor: true },
              data.csrf,
            )
          ).status,
          404,
        );
        const second = await web(path, session);
        const fresh = await second.json();
        assert.equal(
          (
            await web(
              path,
              session,
              { kind: "approve", sources: [sonarr], seriesPolicy: true },
              fresh.csrf,
            )
          ).status,
          204,
        );
      },
      protocol.cookieJar(),
    );
    assert.ok(approve.code);
    const issued = await fetch(issuer + "/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code: approve.code,
        code_verifier: approve.verifier,
        redirect_uri: redirectUri,
        resource: resource.href,
      }),
    });
    assert.equal(issued.status, 200);
    const tokens = await issued.json();
    assert.ok(tokens.access_token);
    assert.equal(tokens.scope, policyScope);
    assert.equal(tokens.refresh_token, undefined);
    sdk = new Client({ name: clientId, version: "1.0.0" });
    await sdk.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => tokens.access_token },
      }),
    );
    const names = (await sdk.listTools()).tools.map((x) => x.name);
    assert.ok(names.includes("set_series_monitoring_policy"));
    assert.ok(!names.includes("set_episode_monitoring"));
    assert.ok(!names.includes("add_series"));
    const reviewedResult = await sdk.callTool({
      name: "review_series_monitoring_policy",
      arguments: { ...identity, change },
    });
    assert.equal(
      reviewedResult.structuredContent.state,
      "series-policy-review",
    );
    assert.equal(reviewed, 1);
    assert.equal(submitted, 0);
    await sdk.callTool({
      name: "set_series_monitoring_policy",
      arguments: { source: sonarr, proof },
    });
    assert.equal(submitted, 0);
    const actual = await sdk.callTool({
      name: "set_series_monitoring_policy",
      arguments: { source: sonarr, proof, confirmedByUser: true },
    });
    assert.equal(
      actual.structuredContent.result.receipt.state,
      "change-observed",
    );
    assert.equal(submitted, 1);
    const duplicate = await sdk.callTool({
      name: "set_series_monitoring_policy",
      arguments: { source: sonarr, proof, confirmedByUser: true },
    });
    assert.equal(duplicate.structuredContent.state, "not-submitted");
    assert.equal(submitted, 1);
    active = false;
    assert.equal(await runtime.revalidate(tokens.access_token), null);
    active = true;
    assert.equal(await runtime.revalidate(tokens.access_token), null);
  } finally {
    await sdk?.close();
    await runtime?.close();
    approvals.close();
    stopping.abort();
    assert.equal(await previewTask, 0);
  }
});

test("actual SDK season policy OAuth consent is independent and confirmation is explicit", async (t) => {
  const { createLocalMcpPrivateConsent } =
    await import("../dist/application/local-mcp-private-consent.js");
  const f = await localPreviewFixture(t),
    policyScope = "library:read season:policy";
  const binding = {
    id: sonarr,
    revision: "a".repeat(64),
    activationId: "activation1",
    writeEpoch: "epoch1",
  };
  let active = true,
    submitted = 0,
    reviewed = 0;
  const approvals = createLocalMcpPrivateConsent({
    readBinding: async (actor, id) =>
      actor === f.adminId && id === sonarr ? binding : null,
    readSeasonMonitoringPolicyBinding: async (actor, id, digest) =>
      active && actor === f.adminId && id === sonarr && digest.length === 32
        ? binding
        : null,
  });
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async (actor) =>
      actor === f.adminId ? new Set([sonarr]) : null,
    readSeasonMonitoringPolicyScope: async (actor) =>
      active && actor === f.adminId ? new Set([sonarr]) : null,
    enableSeasonPolicy: true,
  });
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map(),
    redirectUri,
    scope: policyScope,
  });
  const stopping = new AbortController(),
    address = Promise.withResolvers();
  const previewTask = runLocalPreviewServe(
    f.file,
    f.env,
    { stdout: (out) => address.resolve(out.trim()), stderr: () => undefined },
    stopping.signal,
    "source-setup",
    pending,
  );
  let runtime, sdk;
  try {
    const webOrigin = await Promise.race([
      address.promise,
      previewTask.then(() => {
        throw Error("missing web route");
      }),
    ]);
    const proof = "11111111-2222-4333-8444-555555555555",
      identity = { source: sonarr, seriesId: 21, tvdbId: 401 },
      before = {
        seriesMonitored: false,
        seasonNumber: 0,
        seasonConfigured: false,
        seasonEffective: false,
        monitorNewItems: "none",
        configuredEpisodes: 1,
        effectiveEpisodes: 0,
        totalEpisodes: 3,
      },
      after = { ...before, seasonConfigured: true };
    const change = { seasonNumber: 0, monitored: true, includeSpecials: true },
      receipt = {
        operationId: proof,
        ...identity,
        channel: "mcp",
        seasonNumber: 0,
        beforeEnabled: false,
        enabled: true,
        state: "change-observed",
        reason: "change-observed",
        createdAtMs: 1000,
        updatedAtMs: 1001,
        searchRequested: false,
        download: "not-verified",
      };
    function authorized(auth, q, signal) {
      const d = approvals.seasonMonitoringPolicyDigest(auth, q.source, signal);
      try {
        return !!d && d.length === 32;
      } finally {
        d?.fill(0);
      }
    }
    runtime = await startLocalPrivateOAuthRuntime({
      createProvider: (authority, configuration) =>
        new Provider(authority, configuration),
      clientId,
      redirectUri,
      accountId: f.adminId,
      sourceIds: [sonarr],
      pending,
      approvals,
      isKnownAccount: async (actor) => actor === f.adminId,
      invalidResource: () =>
        new errors.InvalidTarget("Unknown private resource"),
      invalidToken: () =>
        new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
      onPending(handle, res) {
        res.writeHead(202, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ handle }));
      },
      readPage: async () => null,
      inspectSeasonMonitoringPolicy: async (auth, q, signal) =>
        authorized(auth, q, signal)
          ? {
              state: "season-policy-inspection",
              seasonNumber: 0,
              ...identity,
              flags: before,
              searchRequested: false,
            }
          : null,
      prepareSeasonMonitoringPolicy: async (auth, q, signal) => {
        if (!authorized(auth, q, signal)) return null;
        reviewed++;
        return {
          state: "season-policy-review",
          ...identity,
          change,
          proof,
          expiresInMs: 120000,
          before,
          after,
          searchRequested: false,
          fileMoveRequested: false,
          episodeFlagsChanged: false,
          seriesFlagChanged: false,
          futureSeasonPolicyChanged: false,
          authorization: "confirmation-required",
        };
      },
      executeSeasonMonitoringPolicy: async (auth, q, signal) => {
        if (!authorized(auth, q, signal) || q.proof !== proof || submitted)
          return { state: "not-submitted" };
        submitted++;
        return {
          state: "journal-result",
          result: { state: "recorded", receipt },
        };
      },
      readSeasonMonitoringPolicyReceipt: async (auth, q, signal) =>
        authorized(auth, q, signal)
          ? { state: "season-policy-receipt", receipt }
          : null,
      reconcileSeasonMonitoringPolicyReceipt: async () => null,
      readSeasonMonitoringPolicyHistory: async () => null,
      prepareSeasonMonitoringPolicyUndo: async () => null,
      executeSeasonMonitoringPolicyUndo: async () => null,
    });
    const { issuer, resource } = runtime;
    const web = (path, cookie, body, csrf) =>
      fetch(webOrigin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined
            ? {}
            : { Origin: webOrigin, "Content-Type": "application/json" }),
          ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(6000),
      });
    const cookie = (r, name) =>
      r.headers
        .getSetCookie()
        .find((e) => e.startsWith(name + "="))
        ?.split(";")[0];
    const pw = await web("/api/v1/demo/login/password", undefined, {
        email: f.email,
        password: f.password,
      }),
      pendingCookie = cookie(pw, "arrpilot-dev-challenge");
    assert.ok(pendingCookie);
    const login = await web("/api/v1/demo/login/totp", pendingCookie, {
        code: localPreviewFixtureCode(),
      }),
      session = cookie(login, "arrpilot-dev-session");
    assert.ok(session);
    const approve = await protocol.callIssuerForCode(
      new URL("/auth", issuer),
      issuer,
      resource,
      clientId,
      async (handle) => {
        const path = "/api/v1/local-mcp/consent/" + handle;
        const res = await web(path, session);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.scope, policyScope);
        assert.deepEqual(data.sources, [sonarr]);
        assert.equal(
          (
            await web(
              path,
              session,
              { kind: "approve", sources: [sonarr], seriesMonitor: true },
              data.csrf,
            )
          ).status,
          404,
        );
        const second = await web(path, session);
        const fresh = await second.json();
        assert.equal(
          (
            await web(
              path,
              session,
              { kind: "approve", sources: [sonarr], seasonPolicy: true },
              fresh.csrf,
            )
          ).status,
          204,
        );
      },
      protocol.cookieJar(),
    );
    assert.ok(approve.code);
    const issued = await fetch(issuer + "/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code: approve.code,
        code_verifier: approve.verifier,
        redirect_uri: redirectUri,
        resource: resource.href,
      }),
    });
    assert.equal(issued.status, 200);
    const tokens = await issued.json();
    assert.ok(tokens.access_token);
    assert.equal(tokens.scope, policyScope);
    assert.equal(tokens.refresh_token, undefined);
    sdk = new Client({ name: clientId, version: "1.0.0" });
    await sdk.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => tokens.access_token },
      }),
    );
    const names = (await sdk.listTools()).tools.map((x) => x.name);
    assert.ok(names.includes("set_season_monitoring_policy"));
    assert.ok(!names.includes("set_episode_monitoring"));
    assert.ok(!names.includes("set_series_monitoring_policy"));
    assert.ok(!names.includes("add_series"));
    const reviewedResult = await sdk.callTool({
      name: "review_season_monitoring_policy",
      arguments: { ...identity, change },
    });
    assert.equal(
      reviewedResult.structuredContent.state,
      "season-policy-review",
    );
    assert.equal(reviewed, 1);
    assert.equal(submitted, 0);
    await sdk.callTool({
      name: "set_season_monitoring_policy",
      arguments: { source: sonarr, proof },
    });
    assert.equal(submitted, 0);
    const actual = await sdk.callTool({
      name: "set_season_monitoring_policy",
      arguments: { source: sonarr, proof, confirmedByUser: true },
    });
    assert.equal(
      actual.structuredContent.result.receipt.state,
      "change-observed",
    );
    assert.equal(submitted, 1);
    const duplicate = await sdk.callTool({
      name: "set_season_monitoring_policy",
      arguments: { source: sonarr, proof, confirmedByUser: true },
    });
    assert.equal(duplicate.structuredContent.state, "not-submitted");
    assert.equal(submitted, 1);
    active = false;
    assert.equal(await runtime.revalidate(tokens.access_token), null);
    active = true;
    assert.equal(await runtime.revalidate(tokens.access_token), null);
  } finally {
    await sdk?.close();
    await runtime?.close();
    approvals.close();
    stopping.abort();
    assert.equal(await previewTask, 0);
  }
});

test("actual SDK persistent monitoring rule: configured cutoff, exact OAuth consent, explicit unattended approval, no native write before scheduler", (t) =>
  verifyWebConsentAndCatalogue(
    t,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ));

test("actual SDK release grab scope: explicit MFA consent, separate confirmation and no replay after revocation", async (t) => {
  const { createLocalMcpPrivateConsent } =
    await import("../dist/application/local-mcp-private-consent.js");
  const f = await localPreviewFixture(t),
    grabScope = "library:read release:grab";
  const binding = {
    id: radarr,
    revision: "a".repeat(64),
    activationId: "activation1",
    writeEpoch: "epoch1",
  };
  let active = true,
    submitted = 0,
    observations = 0;
  const approvals = createLocalMcpPrivateConsent({
    readBinding: async (actor, id) =>
      actor === f.adminId && id === radarr ? binding : null,
    readReleaseGrabBinding: async (actor, id, digest) =>
      active && actor === f.adminId && id === radarr && digest.length === 32
        ? binding
        : null,
  });
  const pending = createLocalPrivateWebConsentRequests({
    readScope: async (actor) =>
      actor === f.adminId ? new Set([radarr]) : null,
    readReleaseGrabScope: async (actor) =>
      active && actor === f.adminId ? new Set([radarr]) : null,
    enableReleaseGrab: true,
  });
  const protocol = createLocalOAuthFixtureProtocol({
    accounts: new Map(),
    redirectUri,
    scope: grabScope,
  });
  const stopping = new AbortController(),
    address = Promise.withResolvers();
  const previewTask = runLocalPreviewServe(
    f.file,
    f.env,
    { stdout: (out) => address.resolve(out.trim()), stderr: () => undefined },
    stopping.signal,
    "source-setup",
    pending,
  );
  let runtime, sdk;
  try {
    const webOrigin = await Promise.race([
      address.promise,
      previewTask.then(() => {
        throw Error("missing web route");
      }),
    ]);
    const query = {
      source: radarr,
      target: { kind: "film", movieId: 8, tmdbId: 401 },
      sessionId: "11111111-2222-4333-8444-555555555555",
      preparationRef: "22222222-3333-4444-8555-666666666666",
      confirmed: true,
    };
    const operationId = "33333333-4444-4555-8666-777777777777",
      time = new Date().toISOString();
    const receipt = {
      operationId,
      sourceId: radarr,
      target: query.target,
      channel: "mcp",
      operation: "release-grab",
      state: "accepted",
      reason: "adapter-accepted",
      createdAt: time,
      updatedAt: time,
      dispatchAdmittedAt: time,
      nativeCommandId: null,
      transfer: "not-checked",
      file: "not-checked",
      events: [
        {
          sequence: 3,
          state: "accepted",
          reason: "adapter-accepted",
          origin: "adapter",
          observedAt: time,
        },
      ],
    };
    runtime = await startLocalPrivateOAuthRuntime({
      createProvider: (authority, configuration) =>
        new Provider(authority, configuration),
      clientId,
      redirectUri,
      accountId: f.adminId,
      sourceIds: [radarr],
      pending,
      approvals,
      isKnownAccount: async (actor) => actor === f.adminId,
      invalidResource: () =>
        new errors.InvalidTarget("Unknown private resource"),
      invalidToken: () =>
        new OAuthError(OAuthErrorCode.InvalidToken, "Invalid access token"),
      onPending(handle, res) {
        res.writeHead(202, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify({ handle }));
      },
      readPage: async () => null,
      readReleases: async () => null,
      readCommandJournal: async () => null,
      readCommandStatus: async (auth, q, signal) => {
        if (
          signal.aborted ||
          q.source !== radarr ||
          q.operationId !== operationId ||
          submitted !== 1 ||
          !(await approvals.read(auth.extra.consentId))
        )
          return null;
        observations++;
        return {
          state: "release-history-context",
          source: radarr,
          operationId,
          receiptState: "accepted",
          observedAt: time,
          windowStart: new Date(Date.parse(time) - 120000).toISOString(),
          timeToleranceSeconds: 120,
          identity: "current-activation-target-only",
          receiptCorrelation: "not-established",
          releaseEvidence: {
            state: "observed",
            basis: "reported-result-not-receipt-correlation",
            examinedGrabEvents: 1,
            torrentMatches: 0,
            referenceMatches: 1,
            conflicting: 0,
            unverifiable: 0,
            nonmatching: 0,
          },
          lifecycle: {
            state: "observed",
            basis: "reported-transfer-and-target-not-receipt",
            queue: {
              state: "observed",
              observedAt: time,
              reportedState: "downloading",
              progress: 25,
            },
            history: {
              state: "observed",
              coverage: "complete-first-page",
              observedAt: time,
              examined: 1,
              totalRecords: 1,
              grabs: 1,
              imports: 0,
              failures: 0,
              other: 0,
              datesUnverified: 0,
            },
            targetFile: "none-declared",
            diskFileVerified: false,
          },
          transfer: "not-checked",
          file: "not-checked",
          history: {
            coverage: "complete-first-page",
            totalRecords: 1,
            examined: 1,
            grabRecordedInWindow: 1,
            importRecordedInWindow: 0,
            failureRecordedInWindow: 0,
            otherEventsInWindow: 0,
            beforeWindow: 0,
            timeUnverified: 0,
          },
        };
      },
      enableReleaseGrab: true,
      executeReleaseGrab: async (auth, q, signal) => {
        const d = approvals.releaseGrabDigest(auth, q.source, signal);
        try {
          if (
            !d ||
            !(await approvals.read(auth.extra.consentId)) ||
            JSON.stringify(q) !== JSON.stringify(query)
          )
            return { state: "not-qualified" };
          if (submitted) return { state: "already-staged", operationId };
          submitted++;
          return {
            state: "staged",
            operationId,
            outcome: {
              state: "journal-result",
              result: { state: "recorded", receipt },
            },
          };
        } finally {
          d?.fill(0);
        }
      },
    });
    const { issuer, resource } = runtime;
    const web = (path, cookie, body, csrf) =>
      fetch(webOrigin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined
            ? {}
            : { Origin: webOrigin, "Content-Type": "application/json" }),
          ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(6000),
      });
    const cookie = (r, name) =>
      r.headers
        .getSetCookie()
        .find((e) => e.startsWith(name + "="))
        ?.split(";")[0];
    const pw = await web("/api/v1/demo/login/password", undefined, {
      email: f.email,
      password: f.password,
    });
    const pendingCookie = cookie(pw, "arrpilot-dev-challenge");
    assert.ok(pendingCookie);
    const login = await web("/api/v1/demo/login/totp", pendingCookie, {
      code: localPreviewFixtureCode(),
    });
    const session = cookie(login, "arrpilot-dev-session");
    assert.ok(session);
    const approve = await protocol.callIssuerForCode(
      new URL("/auth", issuer),
      issuer,
      resource,
      clientId,
      async (handle) => {
        const path = "/api/v1/local-mcp/consent/" + handle,
          res = await web(path, session);
        assert.equal(res.status, 200);
        const data = await res.json();
        assert.equal(data.scope, grabScope);
        assert.deepEqual(data.sources, [radarr]);
        assert.equal(
          (
            await web(
              path,
              session,
              { kind: "approve", sources: [radarr], movieMonitor: true },
              data.csrf,
            )
          ).status,
          404,
        );
        const fresh = await (await web(path, session)).json();
        assert.equal(
          (
            await web(
              path,
              session,
              { kind: "approve", sources: [radarr], releaseGrab: true },
              fresh.csrf,
            )
          ).status,
          204,
        );
      },
      protocol.cookieJar(),
    );
    assert.ok(approve.code);
    const issued = await fetch(issuer + "/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code: approve.code,
        code_verifier: approve.verifier,
        redirect_uri: redirectUri,
        resource: resource.href,
      }),
    });
    assert.equal(issued.status, 200);
    const tokens = await issued.json();
    assert.equal(tokens.scope, grabScope);
    assert.equal(tokens.refresh_token, undefined);
    sdk = new Client({ name: clientId, version: "1.0.0" });
    await sdk.connect(
      new StreamableHTTPClientTransport(resource, {
        authProvider: { token: async () => tokens.access_token },
      }),
    );
    const names = (await sdk.listTools()).tools.map((x) => x.name);
    assert.ok(names.includes("grab_local_arr_release"));
    assert.ok(names.includes("search_local_arr_release_page"));
    assert.ok(names.includes("read_local_arr_command_status"));
    assert.ok(!names.includes("launch_targeted_search"));
    assert.ok(!names.includes("add_movie"));
    assert.ok(!names.includes("set_movie_monitoring"));
    const { confirmed, ...unconfirmed } = query;
    assert.equal(confirmed, true);
    await sdk.callTool({
      name: "grab_local_arr_release",
      arguments: unconfirmed,
    });
    await sdk.callTool({
      name: "grab_local_arr_release",
      arguments: { ...query, source: sonarr },
    });
    assert.equal(submitted, 0);
    const sent = await sdk.callTool({
      name: "grab_local_arr_release",
      arguments: query,
    });
    assert.deepEqual(sent.structuredContent, {
      state: "staged",
      operationId,
      acknowledgment: "accepted",
      transfer: "not-checked",
      file: "not-checked",
    });
    assert.equal(submitted, 1);
    const repeat = await sdk.callTool({
      name: "grab_local_arr_release",
      arguments: query,
    });
    assert.deepEqual(repeat.structuredContent, {
      state: "already-staged",
      operationId,
    });
    assert.equal(submitted, 1);
    const context = await sdk.callTool({
      name: "read_local_arr_command_status",
      arguments: { source: radarr, operationId },
    });
    assert.equal(context.structuredContent?.state, "release-history-context");
    assert.equal(
      context.structuredContent?.receiptCorrelation,
      "not-established",
    );
    assert.equal(context.structuredContent?.history.grabRecordedInWindow, 1);
    assert.equal(
      context.structuredContent?.releaseEvidence.referenceMatches,
      1,
    );
    assert.equal(
      context.structuredContent?.lifecycle?.queue?.reportedState,
      "downloading",
    );
    assert.equal(context.structuredContent?.lifecycle?.diskFileVerified, false);
    await sdk.callTool({
      name: "read_local_arr_command_status",
      arguments: { source: sonarr, operationId },
    });
    assert.equal(observations, 1);
    assert.equal(submitted, 1);
    active = false;
    assert.equal(await runtime.revalidate(tokens.access_token), null);
    active = true;
    assert.equal(await runtime.revalidate(tokens.access_token), null);
  } finally {
    await sdk?.close();
    await runtime?.close();
    approvals.close();
    stopping.abort();
    assert.equal(await previewTask, 0);
  }
});
