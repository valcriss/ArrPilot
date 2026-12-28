/** Loopback MCP HTTP benchmark with compiled production readers, an isolated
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
const call = (client, page) =>
  client.callTool({
    name: "read_local_arr_catalogue_page",
    arguments: { source, extendedRadarr: true, page },
  });
try {
  for (const u of users) {
    const client = new Client({ name: u.clientId, version: "1.0.0" });
    clients.push(client);
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", listener.origin), {
        authProvider: { token: async () => u.token },
      }),
    );
  }
  movies = syntheticMovies(5000);
  // Before an explicit consent, no source read or structured data is allowed.
  const denied = await call(clients[0], 1);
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
  const results = [];
  for (const count of [5000, 10000]) {
    movies = syntheticMovies(count);
    for (const concurrency of [1, 2, 5]) {
      const previousStatusReads = statusReads,
        previousReads = upstreamReads,
        previousBytes = upstreamBytes;
      maxUpstreamConcurrency = 0;
      const successes = [],
        refusals = [],
        unavailable = [];
      const scenarioStart = performance.now();
      // 4 bounded batches across separate identities. No retry/flood or bypass.
      for (let batch = 0; batch < 4; batch++) {
        await Promise.all(
          Array.from({ length: concurrency }, async (_, i) => {
            const client = clients[i];
            const page = (i + batch) % 2 ? count / 20 : 1;
            const began = performance.now();
            const result = await call(client, page);
            const elapsed = performance.now() - began;
            if (result.isError) {
              assert.equal(result.structuredContent, undefined);
              refusals.push(elapsed);
            } else if (result.structuredContent?.state === "unavailable") {
              assert.equal(result.structuredContent.rows, undefined);
              unavailable.push(elapsed);
            } else {
              const out = result.structuredContent;
              assert.equal(out?.kind, "radarr");
              assert.equal(out.totalMatches, count);
              assert.equal(out.page, page);
              assert.equal(out.rows.length, 20);
              assert.equal(out.nextPage, page === count / 20 ? null : page + 1);
              successes.push(elapsed);
            }
            sampleMemory();
          }),
        );
      }

      assert.ok(successes.length > 0);
      assert.equal(
        successes.length + refusals.length + unavailable.length,
        4 * concurrency,
      );
      // At most one upstream read per invocation, never an N+1 query fan-out.
      assert.ok(statusReads - previousStatusReads <= 4 * concurrency);
      assert.ok(
        upstreamReads - previousReads <= statusReads - previousStatusReads,
      );
      assert.ok(successes.length <= upstreamReads - previousReads);
      assert.ok(maxUpstreamConcurrency <= concurrency);
      if (concurrency === 1) assert.equal(successes.length, 4);
      results.push({
        movies: count,
        actors: concurrency,
        attempts: 4 * concurrency,
        elapsedMs: Math.round(performance.now() - scenarioStart),
        completed: stats(successes),
        refused: stats(refusals),
        unavailable: stats(unavailable),
        statusReads: statusReads - previousStatusReads,
        upstreamReads: upstreamReads - previousReads,
        upstreamBytes: upstreamBytes - previousBytes,
        maxUpstreamConcurrency,
      });
    }
  }
  const revokedUser = users[0];
  assert.equal(
    catalogue.consent.revokeSource(
      revokedUser.accountId,
      revokedUser.consentId,
      source,
    ),
    true,
  );
  const before = upstreamReads;
  const beforeStatus = statusReads;
  const revoked = await call(clients[0], 1);
  assert.equal(revoked.isError, true);
  assert.equal(revoked.structuredContent, undefined);
  assert.equal(upstreamReads, before);
  assert.equal(statusReads, beforeStatus);
  const totalCpu = process.cpuUsage(cpuStart);
  sampleMemory();
  process.stdout.write(
    JSON.stringify(
      {
        format: "arrpilot-private-mcp-http-benchmark-v1",
        basis:
          "actual-loopback-mcp-sdk-http-compiled-endpoint-synthetic-verifier-consent-bindings-and-arr-transport",
        environment: {
          node: process.version,
          os: platform(),
          architecture: arch(),
          logicalCpus: availableParallelism(),
          totalMemoryMiB: Math.round(totalmem() / 1048576),
        },
        fixedSimulatedUpstreamDelayMs: 10,
        profiles: results,
        negativeControls: {
          unconsented: "refused-no-upstream-read",
          revoked: "refused-no-upstream-read",
        },
        elapsedMs: Math.round(performance.now() - start),
        cpuUserMs: Math.round(totalCpu.user / 1000),
        cpuSystemMs: Math.round(totalCpu.system / 1000),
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
  try {
    await Promise.allSettled(clients.map((client) => client.close()));
  } finally {
    await listener.close();
  }
}
