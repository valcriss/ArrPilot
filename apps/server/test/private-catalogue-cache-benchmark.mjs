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
  ]),
  find(id) {
    return id === source
      ? { draftId: source, baseUrl, address, keySha256: digest.toString("hex") }
      : null;
  },
};
const bindingMatches = (owner, id, url, candidate) =>
  accounts.has(owner) &&
  id === source &&
  url === baseUrl &&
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
      ? Buffer.from(key)
      : null;
  },
};
let movies;
let statusReads = 0,
  upstreamReads = 0,
  upstreamConcurrency = 0,
  maxUpstreamConcurrency = 0,
  upstreamBytes = 0;
const connect = async ({ identity, port }) => {
  assert.equal(identity, "synthetic-radarr.invalid");
  assert.equal(port, 9444);
  return {
    peer: () => ({
      address,
      port,
      tls: { identity, authorized: true, protocol: "TLSv1.3" },
    }),
    close: () => undefined,
    async exchange(request) {
      assert.equal(request.method, "GET");
      assert.equal(request.path, "/arr/api/v3/system/status");
      statusReads++;
      return {
        status: 200,
        contentType: "application/json",
        body: Buffer.from(
          JSON.stringify({ appName: "Radarr", version: "7.0.3.10918" }),
        ),
      };
    },
    async exchangeMovieStream(request, signal, receive) {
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
  [source],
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
        sources: [source],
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
  const endMutation = beginPrivateCatalogueMutation();
  const priorMutation = upstreamReads;
  try {
    const during = await call(clients[0]);
    assert.equal(during.isError, true);
    assert.equal(during.structuredContent, undefined);
    assert.equal(upstreamReads, priorMutation);
  } finally {
    endMutation();
  }
  await timed(clients[0], true, "fresh");
  assert.equal(upstreamReads, priorMutation + 1);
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
  const cpu = process.cpuUsage(cpuStart);
  sampleMemory();
  process.stdout.write(
    JSON.stringify(
      {
        format: "arrpilot-private-mcp-scoped-cache-benchmark-v1",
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
