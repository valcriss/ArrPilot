/** Explicit observation-cache MCP benchmark with compiled production readers, an isolated
 * bearer-token verifier/consent store and a simulated Arr transport. The test
 * opens no real Arr connection and never exports request bodies or tokens. */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { arch, platform, availableParallelism, totalmem } from "node:os";
import { setInterval, clearInterval } from "node:timers";
import { setTimeout as sleep } from "node:timers/promises";
import process from "node:process";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
import { beginPrivateCatalogueMutation } from "../dist/application/private-catalogue-observation-cache.js";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";

const source = "arr-00000000-0000-0000-0000-000000000001";
const baseUrl = "https://synthetic-radarr.invalid:9444/arr";
const sonarr = "arr-00000000-0000-0000-0000-000000000002";
const sonarrUrl = "https://synthetic-sonarr.invalid:9445/arr";
const address = "10.8.4.2";
const key = randomBytes(32).toString("base64url");
const digest = createHash("sha256").update(key).digest();
const revision = "synthetic-http-benchmark-v1";
const users = Array.from({ length: 5 }, (_, i) => ({
  accountId: `fixture-admin-${i}`,
  clientId: `fixture-sdk-${i}`,
  consentId: `fixture-consent-${i}`,
  token: randomBytes(32).toString("base64url"),
}));
const activeTokens = new Map();
const accounts = new Set(users.map((u) => u.accountId));
const approval = {
  admit: createArrPrivateTargetPolicy([
    { instanceId: source, baseUrl, addresses: [address] },
    { instanceId: sonarr, baseUrl: sonarrUrl, addresses: [address] },
  ]),
  find(id) {
    return id === source
      ? { draftId: source, baseUrl, address, keySha256: digest.toString("hex") }
      : id === sonarr
        ? {
            draftId: sonarr,
            baseUrl: sonarrUrl,
            address,
            keySha256: digest.toString("hex"),
          }
        : null;
  },
};
const bindingMatches = (owner, id, url, candidate) =>
  accounts.has(owner) &&
  ((id === source && url === baseUrl) ||
    (id === sonarr && url === sonarrUrl)) &&
  digest.equals(candidate);
const store = {
  async readPrivateArrDraftBinding(owner, id, url, candidate) {
    return bindingMatches(owner, id, url, candidate)
      ? {
          id,
          kind: id === source ? "radarr" : "sonarr",
          baseUrl: url,
          revision,
        }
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
      ? Buffer.from(key)
      : null;
  },
};
let movies;
let qualityReads = 0,
  calendarReads = 0,
  statusReads = 0,
  upstreamReads = 0,
  upstreamConcurrency = 0,
  maxUpstreamConcurrency = 0,
  upstreamBytes = 0;
const connect = async ({ identity, port }) => {
  const isSonarr = identity === "synthetic-sonarr.invalid";
  assert.ok(isSonarr || identity === "synthetic-radarr.invalid");
  assert.equal(port, isSonarr ? 9445 : 9444);
  return {
    peer: () => ({
      address,
      port,
      tls: { identity, authorized: true, protocol: "TLSv1.3" },
    }),
    close: () => undefined,
    async exchange(request) {
      assert.equal(request.method, "GET");
      let data;
      if (request.path === "/arr/api/v3/system/status") {
        statusReads++;
        data = {
          appName: isSonarr ? "Sonarr" : "Radarr",
          version: isSonarr ? "4.0.17.2952" : "7.0.3.10918",
        };
      } else if (request.path === "/arr/api/v3/qualityprofile") {
        assert.equal(isSonarr, false);
        qualityReads++;
        data = Array.from({ length: 64 }, (_, i) => ({
          id: i + 1,
          name: "Synthetic quality " + (i + 1),
          upgradeAllowed: true,
          cutoff: 1,
          items: [{ quality: { id: 1, name: "HD" }, allowed: true, items: [] }],
        }));
      } else {
        assert.equal(isSonarr, true);
        assert.equal(
          request.path,
          "/arr/api/v3/calendar?start=2027-01-02T00%3A00%3A00.000Z&end=2027-01-02T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false",
        );
        calendarReads++;
        data = Array.from({ length: 60 }, (_, i) => ({
          seriesId: 8,
          seasonNumber: 1,
          episodeNumber: i + 1,
          title: "Synthetic episode " + (i + 1),
          airDateUtc: "2027-01-02T18:00:00Z",
          monitored: true,
          hasFile: false,
          series: { id: 8, title: "Synthetic series", monitored: true },
        }));
      }
      return {
        status: 200,
        contentType: "application/json",
        body: Buffer.from(JSON.stringify(data)),
      };
    },
    async exchangeMovieStream(request, signal, receive) {
      assert.equal(isSonarr, false);
      assert.equal(request.method, "GET");
      assert.equal(request.path, "/arr/api/v3/movie");
      upstreamReads++;
      upstreamConcurrency++;
      maxUpstreamConcurrency = Math.max(
        maxUpstreamConcurrency,
        upstreamConcurrency,
      );
      upstreamBytes += movies.length;
      try {
        return await receive(
          (async function* () {
            // Known simulated latency, deliberately separated from real network latency.
            await sleep(10, undefined, { signal });
            for (let i = 0; i < movies.length; i += 16384) {
              signal.throwIfAborted();
              yield movies.subarray(i, Math.min(i + 16384, movies.length));
            }
          })(),
          "application/json",
        );
      } finally {
        upstreamConcurrency--;
      }
    },
  };
};
const catalogue = createLocalMcpAdminConsentCatalogue(
  { approval, store, connect, openEnvelope: () => null },
  [source, sonarr],
  async ({ token }) => activeTokens.get(token) ?? null,
  true,
);
function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rounded = (x) => Math.round(x * 100) / 100;
  const percentile = (q) =>
    rounded(sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]);
  return {
    samples: values.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: rounded(sorted.at(-1)),
  };
}
function syntheticMovies(count) {
  return Buffer.from(
    JSON.stringify(
      Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        tmdbId: i + 1,
        title: "Synthetic film " + String(i + 1).padStart(5, "0"),
        year: 2026,
        monitored: true,
        hasFile: i % 2 === 0,
        unprojected: "x".repeat(150),
      })),
    ),
  );
}
const listener = await startLocalMcpPrivateCatalogueListener(
  (resourceOrigin) => {
    const resource = new URL("/mcp", resourceOrigin);
    for (const u of users)
      activeTokens.set(u.token, {
        token: u.token,
        clientId: u.clientId,
        resource,
        scopes: ["library:read"],
        expiresAt: Math.floor(Date.now() / 1000) + 600,
        extra: { accountId: u.accountId, consentId: u.consentId },
      });
    return createLocalMcpPrivateCatalogueEndpoint({
      resourceOrigin,
      issuer: resourceOrigin,
      verifier: {
        async verifyAccessToken(token) {
          const auth = activeTokens.get(token);
          if (!auth)
            throw new OAuthError(
              OAuthErrorCode.InvalidToken,
              "Invalid synthetic token",
            );
          return auth;
        },
      },
      readPage: catalogue.readPage,
      readQualityProfiles: catalogue.readPage.readQualityProfiles,
      readSonarrCalendar: catalogue.readPage.readSonarrCalendar,
    });
  },
);
const clients = [];
const delay = monitorEventLoopDelay({ resolution: 10 });
let peakRss = process.memoryUsage().rss;
const sampleMemory = () => {
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
};
const timer = setInterval(sampleMemory, 10);
timer.unref();
delay.enable();
const cpuStart = process.cpuUsage();
const start = performance.now();
const call = (client, reuse = true, page = 500) =>
  client.callTool({
    name: "read_local_arr_catalogue_page",
    arguments: {
      source,
      extendedRadarr: true,
      page,
      ...(reuse ? { reuseObservation: true } : {}),
    },
  });
async function timed(client, reuse, expectedMode, page = 500) {
  const began = performance.now();
  const result = await call(client, reuse, page);
  const elapsed = performance.now() - began;
  assert.notEqual(result.isError, true);
  const out = result.structuredContent;
  assert.equal(out?.kind, "radarr");
  assert.equal(out.totalMatches, 10000);
  assert.equal(out.page, page);
  assert.equal(out.rows.length, 20);
  if (expectedMode) {
    assert.equal(out.observation?.reuse, expectedMode);
    assert.equal(out.observation.warning, "not-current-state-proof");
    assert.ok(Number.isFinite(Date.parse(out.observation.observedAt)));
  } else assert.equal(out.observation, undefined);
  sampleMemory();
  return elapsed;
}
try {
  movies = syntheticMovies(10_000);
  for (const u of users) {
    const client = new Client({ name: u.clientId, version: "1.0.0" });
    clients.push(client);
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", listener.origin), {
        authProvider: { token: async () => u.token },
      }),
    );
  }
  const denied = await call(clients[0]);
  assert.equal(denied.isError, true);
  assert.equal(denied.structuredContent, undefined);
  assert.equal(upstreamReads, 0);
  assert.equal(statusReads, 0);
  for (const u of users)
    assert.equal(
      await catalogue.consent.activate({
        id: u.consentId,
        accountId: u.accountId,
        clientId: u.clientId,
        sources: [source, sonarr],
        stillSignedIn: async () => true,
      }),
      true,
    );
  // Five distinct grants each load their own exact projection; no sharing of
  // private pages across actors even when the query happens to be identical.
  const initial = await Promise.all(
    clients.map((client) => timed(client, true, "fresh")),
  );
  assert.equal(upstreamReads, 5);
  assert.equal(statusReads, 5);
  const hits = [];
  const before = { reads: upstreamReads, status: statusReads };
  for (let batch = 0; batch < 20; batch++)
    hits.push(
      ...(await Promise.all(
        clients.map((client) => timed(client, true, "cached")),
      )),
    );
  assert.equal(hits.length, 100);
  assert.equal(upstreamReads, before.reads);
  assert.equal(statusReads, before.status);
  // Default semantics always read fresh and cannot silently use a saved page.
  const fresh = [];
  for (let batch = 0; batch < 2; batch++)
    fresh.push(
      ...(await Promise.all(
        clients.map((client) => timed(client, false, undefined)),
      )),
    );
  assert.equal(upstreamReads, before.reads + 10);
  assert.equal(statusReads, before.status + 10);
  const beforeDifferent = upstreamReads;
  await timed(clients[0], true, "fresh", 1);
  assert.equal(upstreamReads, beforeDifferent + 1);
  const qualityTool = "read_local_arr_quality_profiles";
  const calendarTool = "read_local_sonarr_calendar";
  const qualityList = { source };
  const qualityDetail = { source, profileId: 1 };
  const calendarPage = {
    source: sonarr,
    window: { from: "2027-01-02", to: "2027-01-02" },
    page: 1,
  };
  const readMetadata = (client, name, query, reuse = true) =>
    client.callTool({
      name,
      arguments: { ...query, ...(reuse ? { reuseObservation: true } : {}) },
    });
  async function timedMetadata(client, name, query, mode, reuse = true) {
    const began = performance.now();
    const result = await readMetadata(client, name, query, reuse);
    const elapsed = performance.now() - began;
    assert.notEqual(result.isError, true);
    const out = result.structuredContent;
    assert.equal(out?.state, "observed");
    if (name === qualityTool) {
      assert.equal(out.profiles.length, 64);
      assert.equal(out.compliance, "not-evaluated");
      if (query.profileId)
        assert.equal(out.selected.profile.id, query.profileId);
      else assert.equal(out.selected.state, "not-requested");
    } else {
      assert.equal(out.totalMatches, 60);
      assert.equal(out.rows.length, 20);
    }
    if (reuse) {
      assert.equal(out.observation?.reuse, mode);
      assert.equal(out.observation?.observedAt, out.observedAt);
      assert.equal(out.observation.warning, "not-current-state-proof");
    } else assert.equal(out.observation, undefined);
    sampleMemory();
    return elapsed;
  }
  const metadataResults = [];
  for (const [label, name, query, counter] of [
    ["quality-list", qualityTool, qualityList, () => qualityReads],
    ["quality-detail", qualityTool, qualityDetail, () => qualityReads],
    ["sonarr-calendar", calendarTool, calendarPage, () => calendarReads],
  ]) {
    const warm = [];
    const beforeWarm = counter();
    for (const client of clients)
      warm.push(await timedMetadata(client, name, query, "fresh"));
    assert.equal(counter(), beforeWarm + 5);
    const beforeHits = { reads: counter(), status: statusReads };
    const cached = [];
    for (let i = 0; i < 20; i++)
      cached.push(
        ...(await Promise.all(
          clients.map((client) => timedMetadata(client, name, query, "cached")),
        )),
      );
    assert.equal(cached.length, 100);
    assert.equal(counter(), beforeHits.reads);
    assert.equal(statusReads, beforeHits.status);
    const freshMetadata = [];
    for (const client of clients)
      freshMetadata.push(
        await timedMetadata(client, name, query, undefined, false),
      );
    assert.equal(counter(), beforeHits.reads + 5);
    metadataResults.push({
      category: label,
      warm: stats(warm),
      cached: stats(cached),
      defaultFresh: stats(freshMetadata),
      cacheHitSourceReads: 0,
    });
  }
  const endMutation = beginPrivateCatalogueMutation();
  const priorMutation = upstreamReads,
    priorQuality = qualityReads,
    priorCalendar = calendarReads;
  try {
    const during = await call(clients[0]);
    assert.equal(during.isError, true);
    assert.equal(during.structuredContent, undefined);
    assert.equal(upstreamReads, priorMutation);
    for (const [name, query] of [
      [qualityTool, qualityList],
      [calendarTool, calendarPage],
    ]) {
      const result = await readMetadata(clients[0], name, query);
      assert.equal(result.isError, true);
      assert.equal(result.structuredContent, undefined);
    }
    assert.equal(qualityReads, priorQuality);
    assert.equal(calendarReads, priorCalendar);
  } finally {
    endMutation();
  }
  await timed(clients[0], true, "fresh");
  assert.equal(upstreamReads, priorMutation + 1);
  await timedMetadata(clients[0], qualityTool, qualityList, "fresh");
  await timedMetadata(clients[0], calendarTool, calendarPage, "fresh");
  assert.equal(qualityReads, priorQuality + 1);
  assert.equal(calendarReads, priorCalendar + 1);
  const beforeRevocation = upstreamReads;
  assert.equal(
    catalogue.consent.revokeSource(
      users[0].accountId,
      users[0].consentId,
      source,
    ),
    true,
  );
  const revoked = await call(clients[0]);
  assert.equal(revoked.isError, true);
  assert.equal(revoked.structuredContent, undefined);
  assert.equal(upstreamReads, beforeRevocation);
  const beforeQualityRevoke = qualityReads;
  const revokedQuality = await readMetadata(
    clients[0],
    qualityTool,
    qualityList,
  );
  assert.equal(revokedQuality.isError, true);
  assert.equal(revokedQuality.structuredContent, undefined);
  assert.equal(qualityReads, beforeQualityRevoke);
  // Removing the Radarr binding cannot remove the still-authorized Sonarr grant.
  await timedMetadata(clients[0], calendarTool, calendarPage, "fresh");
  const cpu = process.cpuUsage(cpuStart);
  sampleMemory();
  process.stdout.write(
    JSON.stringify(
      {
        format: "arrpilot-private-mcp-scoped-cache-benchmark-v2",
        basis:
          "actual-loopback-sdk-http-compiled-endpoint-synthetic-verifier-consent-bindings-and-arr-transport",
        environment: {
          node: process.version,
          os: platform(),
          architecture: arch(),
          logicalCpus: availableParallelism(),
          totalMemoryMiB: Math.round(totalmem() / 1048576),
        },
        movies: 10000,
        syntheticActors: 5,
        fixedSimulatedUpstreamDelayMs: 10,
        initialOptIn: stats(initial),
        cached: stats(hits),
        defaultFresh: stats(fresh),
        cacheHitSourceReads: 0,
        metadata: metadataResults,
        qualityReads,
        calendarReads,
        negativeControls: {
          unconsented: "refused-no-upstream-read",
          differentQuery: "fresh-read",
          mutation: "refused-during-and-fresh-after",
          revoked: "refused-no-upstream-read",
        },
        upstreamReads,
        statusReads,
        upstreamBytes,
        maxUpstreamConcurrency,
        elapsedMs: Math.round(performance.now() - start),
        cpuUserMs: Math.round(cpu.user / 1000),
        cpuSystemMs: Math.round(cpu.system / 1000),
        peakRssMiB: Math.round(peakRss / 1048576),
        eventLoopP95Ms: Math.round(delay.percentile(95) / 1e4) / 100,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  clearInterval(timer);
  delay.disable();
  catalogue.consent.close();
  try {
    await Promise.allSettled(clients.map((client) => client.close()));
  } finally {
    await listener.close();
  }
}
