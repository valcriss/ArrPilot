/** Invoked by the loopback-only native rehearsal; issuer is a test double. */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";

export async function rehearseNativeCatalogueSdk(
  fixture,
  radarr,
  { admit, connect },
) {
  const accountId = "fixture-admin";
  const clientId = "arrpilot-native-sdk";
  const consentId = "fixture-consent";
  const revision = "native-fixture-revision";
  const token = randomBytes(32).toString("base64url");
  const source = radarr.instanceId;
  const digest = createHash("sha256").update(fixture.key).digest();
  const approval = {
    admit,
    find(id) {
      return id === source
        ? {
            draftId: source,
            baseUrl: radarr.storedBaseUrl,
            address: radarr.addresses[0],
            keySha256: digest.toString("hex"),
          }
        : null;
    },
  };
  const bindingMatches = (owner, id, url, candidate) =>
    owner === accountId &&
    id === source &&
    url === radarr.storedBaseUrl &&
    digest.equals(candidate);
  const store = {
    async readPrivateArrDraftBinding(owner, id, url, candidate) {
      return bindingMatches(owner, id, url, candidate)
        ? { id, kind: "radarr", baseUrl: url, revision }
        : null;
    },
    async readApprovedArrDraftKey(
      owner,
      id,
      url,
      candidate,
      open,
      observedRevision,
    ) {
      assert.equal(typeof open, "function");
      return bindingMatches(owner, id, url, candidate) &&
        observedRevision === revision
        ? Buffer.from(fixture.key)
        : null;
    },
  };
  let auth;
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { approval, store, connect, openEnvelope: () => null },
    [source],
    async ({ token: presented }) => (presented === token ? auth : null),
    true,
  );
  const client = new Client({ name: clientId, version: "1.0.0" });
  let listener;
  try {
    listener = await startLocalMcpPrivateCatalogueListener((resourceOrigin) => {
      auth = {
        token,
        clientId,
        resource: new URL("/mcp", resourceOrigin),
        scopes: ["library:read"],
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        extra: { accountId, consentId },
      };
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        verifier: {
          async verifyAccessToken(presented) {
            if (presented !== token)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid fixture token",
              );
            return auth;
          },
        },
        readPage: catalogue.readPage,
        readQueue: catalogue.readPage.readQueue,
        readHistory: catalogue.readPage.readHistory,
        readMediaEvidence: catalogue.readPage.readMediaEvidence,
        readReleases: catalogue.readPage.readReleases,
        readQueuePair: catalogue.readPage.readQueuePair,
      });
    });
    await client.connect(
      new StreamableHTTPClientTransport(auth.resource, {
        authProvider: { token: async () => token },
      }),
    );
    const call = (extra) =>
      client.callTool({
        name: "read_local_arr_catalogue_page",
        arguments: { source, extendedRadarr: true, page: 500, ...extra },
      });
    const checkDenied = async () => {
      const result = await call();
      assert.equal(result.isError, true);
      assert.ok(
        !result.structuredContent,
        "Denied SDK read returned structured data",
      );
    };
    await checkDenied();
    const queueResourceUri = "arrpilot://downloads/queue/" + source;
    await assert.rejects(client.readResource({ uri: queueResourceUri }));
    assert.equal(
      await catalogue.consent.activate({
        id: consentId,
        accountId,
        clientId,
        sources: [source],
        stillSignedIn: async () => true,
      }),
      true,
    );
    const page = (await call({ includeStatistics: true })).structuredContent;
    assert.equal(page?.kind, "radarr");
    assert.equal(page.totalMatches, 10_000);
    assert.equal(page.page, 500);
    assert.equal(page.nextPage, null);
    assert.equal(page.rows.length, 20);
    assert.deepEqual(page.statistics.source, source);
    assert.equal(page.statistics.scope, "filtered-source-copies");
    assert.equal(page.statistics.titles, 10000);
    assert.equal(
      page.statistics.monitoring.monitored +
        page.statistics.monitoring.unmonitored,
      10000,
    );
    assert.equal(
      Object.values(page.statistics.files).reduce((a, b) => a + b, 0),
      10000,
    );
    assert.equal(
      page.statistics.storage.basis,
      "source-declared-not-physical-or-deduplicated",
    );
    const filtered = (
      await call({
        title: "tmdb:2000002002",
        page: 1,
        resolution: 2160,
        includeNativeIds: true,
        includeStatistics: true,
      })
    ).structuredContent;
    assert.equal(filtered?.totalMatches, 1);
    assert.equal(filtered.rows.length, 1);
    assert.equal(filtered.nextPage, null);
    assert.equal(filtered.rows[0].files, "reported");
    assert.equal(filtered.rows[0].reportedResolution, 2160);
    assert.equal(
      filtered.statistics.resolution.buckets.find(
        (row) => row.resolution === 2160,
      ).count,
      1,
    );
    assert.equal(filtered.statistics.storage.knownReportedFiles, 1);
    assert.equal(filtered.statistics.storage.unknownReportedFiles, 0);
    assert.equal(filtered.statistics.storage.declaredBytes, "5368709120");
    assert.deepEqual(filtered.statistics.genres.buckets, [
      { genre: "action", count: 1 },
      { genre: "science-fiction", count: 1 },
      { genre: "other", count: 1 },
    ]);
    assert.equal(filtered.statistics.genres.taggedTitles, 1);
    assert.doesNotMatch(JSON.stringify(filtered), /Synthetic-Unclassified/u);

    const queueCall = () =>
      client.callTool({
        name: "read_local_arr_download_queue",
        arguments: { source },
      });
    const queue = (await queueCall()).structuredContent;
    assert.equal(queue?.kind, "radarr");
    assert.equal(queue.state, "observed");
    assert.equal(queue.totalRecords, 0);
    assert.deepEqual(queue.rows, []);
    const observedResource = await client.readResource({
      uri: queueResourceUri,
    });
    assert.equal(observedResource.contents[0].uri, queueResourceUri);
    const resourceQueue = JSON.parse(observedResource.contents[0].text);
    assert.equal(resourceQueue.kind, "radarr");
    assert.equal(resourceQueue.state, "observed");
    assert.equal(resourceQueue.totalRecords, 0);
    assert.deepEqual(resourceQueue.rows, []);
    assert.equal(resourceQueue.comparison, undefined);
    assert.ok(!JSON.stringify(observedResource).includes(fixture.key));
    assert.equal(
      queue.pageSummary.scope,
      "current-page-entries-not-deduplicated",
    );
    assert.equal(queue.pageSummary.entries, 0);
    assert.equal(queue.pageSummary.sizeBytes, null);
    assert.equal(queue.pageSummary.remainingBytes, null);
    assert.equal(
      Object.values(queue.pageSummary.states).reduce((a, b) => a + b, 0),
      0,
    );
    const queueFilters = { nativeStatus: "downloading", protocol: "torrent" };
    const filteredQueue = (
      await client.callTool({
        name: "read_local_arr_download_queue",
        arguments: { source, filters: queueFilters, comparison: {} },
      })
    ).structuredContent;
    assert.equal(filteredQueue?.state, "observed");
    assert.deepEqual(filteredQueue.appliedFilters, queueFilters);
    assert.equal(filteredQueue.totalRecords, 0);
    assert.equal(filteredQueue.comparison.state, "baseline-captured");
    assert.equal(filteredQueue.comparison.scope, "two-observed-queue-pages");
    assert.equal(filteredQueue.comparison.baselineObservedAt, null);
    assert.deepEqual(filteredQueue.comparison.rows, []);
    assert.match(filteredQueue.comparison.observationRef, /^qobs1[.]/);
    assert.equal(queue.comparison, undefined);
    const other =
      source === "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1"
        ? "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2"
        : "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
    const pairCall = () =>
      client.callTool({
        name: "read_local_arr_download_queues",
        arguments: {
          firstSource: source,
          secondSource: other,
          filters: queueFilters,
        },
      });
    const pair = (await pairCall()).structuredContent;
    assert.equal(pair?.state, "partial");
    assert.equal(pair.observedSources, 1);
    assert.deepEqual(pair.second, { state: "unavailable" });
    assert.equal(pair.first.totalRecords, 0);
    assert.deepEqual(pair.first.appliedFilters, queueFilters);
    assert.equal(pair.first.comparison, undefined);
    const historyCall = () =>
      client.callTool({
        name: "read_local_arr_download_history",
        arguments: { source },
      });
    const history = (await historyCall()).structuredContent;
    assert.equal(history?.kind, "radarr");
    assert.equal(history.state, "observed");
    assert.equal(history.totalRecords, 0);
    assert.deepEqual(history.rows, []);
    assert.equal(history.pageSummary.scope, "current-page-events");
    assert.equal(history.pageSummary.entries, 0);
    assert.equal(history.pageSummary.datedEntries, 0);
    assert.equal(history.pageSummary.earliestOccurredAt, null);
    assert.equal(
      Object.values(history.pageSummary.events).reduce((a, b) => a + b, 0),
      0,
    );
    assert.equal(history.fileEvidence, "not-checked");
    const emptyGroups = {
      scope: "current-history-page",
      eligibleEvents: 0,
      identityKnownEvents: 0,
      singletonIdentityEvents: 0,
      groups: [],
    };
    assert.deepEqual(history.nativeEventGroups, emptyGroups);
    const filteredHistory = (
      await client.callTool({
        name: "read_local_arr_download_history",
        arguments: { source, filters: { event: "file-removal-recorded" } },
      })
    ).structuredContent;
    assert.equal(filteredHistory?.state, "observed");
    assert.deepEqual(filteredHistory.appliedFilters, {
      event: "file-removal-recorded",
    });
    assert.equal(filteredHistory.totalRecords, 0);
    assert.deepEqual(filteredHistory.nativeEventGroups, emptyGroups);
    assert.equal(filtered.rows[0].nativeId, fixture.evidenceId);
    const evidenceCall = () =>
      client.callTool({
        name: "read_local_arr_media_download_evidence",
        arguments: {
          source,
          kind: "radarr",
          nativeId: fixture.evidenceId,
          queueFilters,
          historyFilters: { event: "ignored-recorded" },
        },
      });
    const evidence = (await evidenceCall()).structuredContent;
    assert.equal(evidence?.state, "observed");
    assert.equal(evidence.source, source);
    assert.equal(evidence.media.nativeId, fixture.evidenceId);
    assert.equal(evidence.media.fileState, "reported");
    assert.equal(evidence.queue.totalRecords, 0);
    assert.equal(evidence.history.totalRecords, 0);
    assert.deepEqual(evidence.history.nativeEventGroups, emptyGroups);
    assert.deepEqual(evidence.queue.appliedFilters, queueFilters);
    assert.deepEqual(evidence.history.appliedFilters, {
      event: "ignored-recorded",
    });
    assert.equal(evidence.transferCorrelation, "not-established");
    assert.deepEqual(evidence.nativeTransferLinks, {
      scope: "current-queue-and-history-pages",
      linkableQueueEntries: 0,
      linkableHistoryEvents: 0,
      ambiguousQueueEntries: 0,
      links: [],
    });

    const releaseCall = (extra = {}) =>
      client.callTool({
        name: "search_local_arr_release_page",
        arguments: { source, target: fixture.releaseTarget, ...extra },
      });
    const releases = (await releaseCall()).structuredContent;
    assert.equal(releases?.status, "empty");
    assert.equal(releases.feedHealth, "unverified");
    assert.deepEqual(releases.target, fixture.releaseTarget);
    assert.deepEqual(releases.rows, []);
    const cached = (
      await releaseCall({ sessionId: releases.sessionId, filter: "all" })
    ).structuredContent;
    assert.equal(cached?.status, "empty");
    assert.equal(cached.sessionId, releases.sessionId);
    assert.equal(cached.observedAt, releases.observedAt);

    const diagnosisCall = () =>
      client.callTool({
        name: "get_release_rejections",
        arguments: {
          source,
          target: fixture.releaseTarget,
          sessionId: releases.sessionId,
        },
      });
    const diagnosis = await diagnosisCall();
    assert.notEqual(diagnosis.isError, true);
    assert.equal(diagnosis.structuredContent.status, "empty");
    assert.equal(diagnosis.structuredContent.summary.rejectedCandidates, 0);
    assert.equal(diagnosis.structuredContent.feedHealth, "unverified");
    assert.equal(
      catalogue.consent.revokeSource(accountId, consentId, source),
      true,
    );
    await checkDenied();
    assert.equal((await diagnosisCall()).isError, true);
    assert.equal((await queueCall()).isError, true);
    await assert.rejects(client.readResource({ uri: queueResourceUri }));
    assert.equal((await pairCall()).isError, true);
    assert.equal((await historyCall()).isError, true);
    assert.equal((await evidenceCall()).isError, true);
    assert.equal(
      (await releaseCall({ sessionId: releases.sessionId })).isError,
      true,
    );
    return {
      sdkRadarr: "verified",
      total: page.totalMatches,
      page: page.page,
      rows: page.rows.length,
      filtered: filtered.totalMatches,
      revoked: "denied",
    };
  } finally {
    catalogue.consent.close();
    try {
      await client.close();
    } finally {
      await listener?.close();
    }
  }
}
