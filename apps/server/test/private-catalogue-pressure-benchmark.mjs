/** TST-009 report-only pressure benchmark. A separate child owns the actual
 * loopback MCP listener, compiled readers, synthetic grants and Arr transport;
 * the parent drives paced JSON-RPC requests. No real Arr or user data.
 * ARC-023 RSS is measured for the listener process, not the load driver. */
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { createServer } from "node:http";
import { admitReferenceChild, referenceMemory } from "./reference-cgroup.mjs";
import { once } from "node:events";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { arch, platform, availableParallelism, totalmem } from "node:os";
import { fileURLToPath, URL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import {
  setInterval,
  clearInterval,
  setTimeout,
  clearTimeout,
} from "node:timers";
import { randomBytes, createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";

const { AbortSignal } = globalThis;
const source = "arr-00000000-0000-0000-0000-000000000001";
const sonarrSource = "arr-00000000-0000-0000-0000-000000000002";
const referenceSeriesCount = 500,
  referenceEpisodesPerSeries = 100;
const profileDurationMs = 5000;
const profiles = [
  [5, 5],
  [10, 20],
  [25, 50],
  [50, 100],
];
const mib = (bytes) => Math.round(bytes / 1048576);
function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) =>
    Math.round(sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] * 100) /
    100;
  return {
    samples: values.length,
    p50Ms: at(0.5),
    p95Ms: at(0.95),
    p99Ms: at(0.99),
    maxMs: at(1),
  };
}
function fixtureMovies(count) {
  return Buffer.from(
    JSON.stringify(
      Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        tmdbId: i + 1,
        title: "Fixture film " + String(i + 1).padStart(5, "0"),
        year: 2026,
        monitored: true,
        hasFile: i % 2 === 0,
        unprojected: "x".repeat(150),
      })),
    ),
  );
}
async function startReferenceFixture(count) {
  const bytes = fixtureMovies(count),
    token = randomBytes(32).toString("base64url");
  const mixed = count === 5000;
  const series = mixed
    ? Buffer.from(
        JSON.stringify(
          Array.from({ length: referenceSeriesCount }, (_, i) => ({
            id: i + 1,
            tvdbId: 100000 + i,
            title: "Fixture series " + String(i + 1).padStart(4, "0"),
            year: 2026,
            monitored: true,
            statistics: {
              episodeFileCount: 50,
              episodeCount: 100,
              totalEpisodeCount: 100,
            },
          })),
        ),
      )
    : null;
  function episodeBytes(id) {
    return Buffer.from(
      JSON.stringify(
        Array.from({ length: referenceEpisodesPerSeries }, (_, i) => ({
          id: id * 100 + i + 1,
          seriesId: id,
          seasonNumber: Math.floor(i / 10) + 1,
          episodeNumber: (i % 10) + 1,
          title: "Fixture episode " + (i + 1),
          monitored: true,
          hasFile: i % 2 === 0,
          airDateUtc: "2026-01-01T00:00:00Z",
        })),
      ),
    );
  }
  const server = createServer((req, res) => {
    if (
      req.method !== "GET" ||
      req.headers.authorization !== "Bearer " + token
    ) {
      res.writeHead(404).end();
      return;
    }
    const episodeId = Number(
      /^\/episodes\/([1-9][0-9]{0,3})$/u.exec(req.url)?.[1],
    );
    const data =
      req.url === "/movies"
        ? bytes
        : req.url === "/series"
          ? series
          : mixed &&
              Number.isInteger(episodeId) &&
              episodeId <= referenceSeriesCount
            ? episodeBytes(episodeId)
            : null;
    if (!data) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Content-Length": String(data.length),
      "Cache-Control": "no-store",
    });
    const timer = setTimeout(() => res.end(data), 10);
    res.once("close", () => clearTimeout(timer));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port + "/movies",
    token,
    bytes: bytes.length,
    seriesBytes: series?.length ?? 0,
    episodes: mixed ? referenceSeriesCount * referenceEpisodesPerSeries : 0,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
function referenceFixtureFromEnvironment() {
  if (!process.argv.includes("--reference-worker")) return null;
  const url = new URL(process.env.ARRPILOT_REFERENCE_FIXTURE_URL);
  const token = process.env.ARRPILOT_REFERENCE_FIXTURE_TOKEN;
  const count = Number(process.env.ARRPILOT_REFERENCE_FIXTURE_COUNT);
  assert.ok(
    url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      url.pathname === "/movies" &&
      url.port &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password,
  );
  assert.ok(
    /^[A-Za-z0-9_-]{43}$/u.test(token) && [5000, 10000].includes(count),
  );
  return { url, token, count, mixed: count === 5000 };
}
async function serve() {
  const reference = referenceFixtureFromEnvironment();
  const { createLocalMcpAdminConsentCatalogue } =
    await import("../dist/application/local-mcp-private-arr.js");
  const { createLocalMcpPrivateCatalogueEndpoint } =
    await import("../dist/http/local-mcp-private-catalogue-endpoint.js");
  const { startLocalMcpPrivateCatalogueListener } =
    await import("../dist/http/local-mcp-private-catalogue-listener.js");
  const { createArrPrivateTargetPolicy } =
    await import("../dist/network/arr-private-target.js");
  const { OAuthError, OAuthErrorCode } =
    await import("@modelcontextprotocol/server");
  const baseUrl = "https://synthetic-radarr.invalid:9444/arr",
    address = "10.8.4.2",
    sonarrUrl = "https://synthetic-sonarr.invalid:9444/arr",
    sonarrAddress = "10.8.4.3";
  const revision = "pressure-benchmark-fixture",
    key = randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(key).digest();
  const users = Array.from({ length: 50 }, (_, i) => ({
    accountId: "pressure-account-" + i,
    clientId: "pressure-client-" + i,
    consentId: "pressure-consent-" + i,
    token: randomBytes(32).toString("base64url"),
    granted: false,
  }));
  const accounts = new Set(users.map((u) => u.accountId)),
    tokens = new Map();
  const approval = {
    admit: createArrPrivateTargetPolicy([
      { instanceId: source, baseUrl, addresses: [address] },
      ...(reference?.mixed
        ? [
            {
              instanceId: sonarrSource,
              baseUrl: sonarrUrl,
              addresses: [sonarrAddress],
            },
          ]
        : []),
    ]),
    find(id) {
      return id === source
        ? {
            draftId: source,
            baseUrl,
            address,
            keySha256: digest.toString("hex"),
          }
        : reference?.mixed && id === sonarrSource
          ? {
              draftId: sonarrSource,
              baseUrl: sonarrUrl,
              address: sonarrAddress,
              keySha256: digest.toString("hex"),
            }
          : null;
    },
  };
  const binding = (owner, id, url, candidate) =>
    accounts.has(owner) &&
    ((id === source && url === baseUrl) ||
      (reference?.mixed && id === sonarrSource && url === sonarrUrl)) &&
    digest.equals(candidate);
  const store = {
    async readPrivateArrDraftBinding(owner, id, url, candidate) {
      return binding(owner, id, url, candidate)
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
      _open,
      observedRevision,
    ) {
      return binding(owner, id, url, candidate) && observedRevision === revision
        ? Buffer.from(key)
        : null;
    },
  };
  let movies = reference ? null : fixtureMovies(5000),
    active = 0,
    maximum = 0,
    statusReads = 0,
    upstreamReads = 0,
    movieReads = 0,
    seriesReads = 0,
    episodeReads = 0,
    upstreamBytes = 0;
  let peak = process.memoryUsage().rss,
    beforeRss = peak,
    cpuStart = process.cpuUsage();
  const delay = monitorEventLoopDelay({ resolution: 10 });
  const sample = () => {
    peak = Math.max(peak, process.memoryUsage().rss);
  };
  const timer = setInterval(sample, 10);
  timer.unref();
  delay.enable();
  const connect = async ({ identity, port }) => {
    const sonarr = reference?.mixed && identity === "synthetic-sonarr.invalid";
    assert.ok(sonarr || identity === "synthetic-radarr.invalid");
    assert.equal(port, 9444);
    return {
      peer: () => ({
        address: sonarr ? sonarrAddress : address,
        port,
        tls: { identity, authorized: true, protocol: "TLSv1.3" },
      }),
      close: () => undefined,
      async exchange(request, maxBytes = 1024 * 1024, signal) {
        assert.equal(request.method, "GET");
        if (request.path === "/arr/api/v3/system/status") {
          statusReads++;
          sample();
          return {
            status: 200,
            contentType: "application/json",
            body: Buffer.from(
              JSON.stringify(
                sonarr
                  ? { appName: "Sonarr", version: "4.0.20.3014" }
                  : { appName: "Radarr", version: "7.0.3.10918" },
              ),
            ),
          };
        }
        assert.ok(sonarr);
        const episode =
          /^\/arr\/api\/v3\/episode\?seriesId=([1-9][0-9]{0,3})$/u.exec(
            request.path,
          );
        assert.ok(request.path === "/arr/api/v3/series" || episode);
        const url = new URL(
          episode ? "/episodes/" + episode[1] : "/series",
          reference.url,
        );
        active++;
        maximum = Math.max(maximum, active);
        upstreamReads++;
        if (episode) episodeReads++;
        else seriesReads++;
        try {
          const response = await globalThis.fetch(url, {
            headers: {
              Authorization: "Bearer " + reference.token,
              Connection: "close",
            },
            signal,
            redirect: "error",
          });
          assert.equal(response.status, 200);
          assert.equal(
            response.headers.get("content-type"),
            "application/json",
          );
          const length = Number(response.headers.get("content-length"));
          assert.ok(
            Number.isSafeInteger(length) && length >= 0 && length <= maxBytes,
          );
          const body = Buffer.from(await response.arrayBuffer());
          assert.equal(body.length, length);
          upstreamBytes += body.length;
          return { status: 200, contentType: "application/json", body };
        } finally {
          active--;
          sample();
        }
      },
      async exchangeMovieStream(request, signal, receive) {
        assert.equal(request.method, "GET");
        assert.equal(request.path, "/arr/api/v3/movie");
        upstreamReads++;
        movieReads++;
        active++;
        maximum = Math.max(maximum, active);
        sample();
        try {
          if (reference) {
            const response = await globalThis.fetch(reference.url, {
              headers: {
                Authorization: "Bearer " + reference.token,
                Connection: "close",
              },
              signal,
              redirect: "error",
            });
            assert.equal(response.status, 200);
            assert.equal(
              response.headers.get("content-type"),
              "application/json",
            );
            assert.ok(response.body);
            const stream = response.body;
            return await receive(
              (async function* () {
                for await (const chunk of stream) {
                  signal.throwIfAborted();
                  upstreamBytes += chunk.byteLength;
                  yield Buffer.from(chunk);
                }
              })(),
              "application/json",
            );
          }
          upstreamBytes += movies.length;
          return await receive(
            (async function* () {
              await sleep(10, undefined, { signal });
              for (let offset = 0; offset < movies.length; offset += 16384) {
                signal.throwIfAborted();
                yield movies.subarray(
                  offset,
                  Math.min(offset + 16384, movies.length),
                );
              }
            })(),
            "application/json",
          );
        } finally {
          active--;
          sample();
        }
      },
    };
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { approval, store, connect, openEnvelope: () => null },
    reference?.mixed ? [source, sonarrSource] : [source],
    async ({ token }) => tokens.get(token) ?? null,
    true,
  );
  const listener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      const resource = new URL("/mcp", resourceOrigin);
      for (const user of users)
        tokens.set(user.token, {
          token: user.token,
          clientId: user.clientId,
          resource,
          scopes: ["library:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 600,
          extra: { accountId: user.accountId, consentId: user.consentId },
        });
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        verifier: {
          async verifyAccessToken(token) {
            const auth = tokens.get(token);
            if (!auth)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid synthetic token",
              );
            return auth;
          },
        },
        readPage: catalogue.readPage,
        ...(reference?.mixed
          ? { readEpisodes: catalogue.readPage.readEpisodes }
          : {}),
      });
    },
  );
  // The actual consent capacity is deliberately not relaxed for stress.
  for (const user of users)
    user.granted = await catalogue.consent.activate({
      id: user.consentId,
      accountId: user.accountId,
      clientId: user.clientId,
      sources: reference?.mixed ? [source, sonarrSource] : [source],
      stillSignedIn: async () => true,
    });
  assert.equal(users.filter((u) => u.granted).length, 32);
  process.send({
    kind: "ready",
    origin: listener.origin,
    users: users.map(({ token, granted }) => ({ token, granted })),
    idleRssMiB: mib(process.memoryUsage().rss),
    heapLimitMiB: mib(getHeapStatistics().heap_size_limit),
    availableParallelism: availableParallelism(),
  });
  let commands = Promise.resolve();
  process.on("message", (message) => {
    commands = commands
      .then(async () => {
        if (message.kind === "reset") {
          assert.equal(active, 0);
          if (message.movies !== undefined) {
            assert.ok([5000, 10000].includes(message.movies));
            if (reference) assert.equal(message.movies, reference.count);
            else movies = fixtureMovies(message.movies);
          }
          await sleep(100);
          beforeRss = process.memoryUsage().rss;
          peak = beforeRss;
          cpuStart = process.cpuUsage();
          delay.reset();
          maximum = 0;
          statusReads = 0;
          upstreamReads = 0;
          movieReads = seriesReads = episodeReads = 0;
          upstreamBytes = 0;
          process.send({ kind: "reset", id: message.id });
        } else if (message.kind === "snapshot") {
          // Parent drained every response. Allow abort cleanup to complete.
          const end = performance.now() + 8000;
          while (active && performance.now() < end) await sleep(20);
          assert.equal(active, 0);
          sample();
          const cpu = process.cpuUsage(cpuStart);
          process.send({
            kind: "snapshot",
            id: message.id,
            metrics: {
              beforeRssMiB: mib(beforeRss),
              peakRssMiB: mib(peak),
              endRssMiB: mib(process.memoryUsage().rss),
              endHeapUsedMiB: mib(process.memoryUsage().heapUsed),
              endHeapTotalMiB: mib(process.memoryUsage().heapTotal),
              statusReads,
              upstreamReads,
              movieReads,
              seriesReads,
              episodeReads,
              upstreamBytes,
              maxUpstreamConcurrency: maximum,
              cpuUserMs: Math.round(cpu.user / 1000),
              cpuSystemMs: Math.round(cpu.system / 1000),
              eventLoopP95Ms: Math.round(delay.percentile(95) / 1e4) / 100,
            },
          });
        } else if (message.kind === "revoke") {
          assert.equal(
            catalogue.consent.revokeSource(
              users[0].accountId,
              users[0].consentId,
              source,
            ),
            true,
          );
          process.send({ kind: "revoke", id: message.id });
        } else if (message.kind === "stop") {
          clearInterval(timer);
          delay.disable();
          await listener.close();
          process.send({ kind: "stop", id: message.id });
          process.disconnect();
        }
      })
      .catch(() => {
        process.exitCode = 1;
        process.disconnect();
        void listener.close();
        clearInterval(timer);
      });
  });
}
async function drive() {
  const args = process.argv.slice(2);
  assert.ok(
    args.length <= 1,
    "Use --baseline=5000/10000, --reference=5000/10000, or no arguments",
  );
  const modeArg = args[0];
  const baselineMatch = /^--baseline=(5000|10000)$/u.exec(modeArg ?? "");
  const referenceMatch =
    /^--reference=(5000|10000)(?::(fresh|warmed-cache|mixed-fresh))?$/u.exec(
      modeArg ?? "",
    );
  assert.ok(
    modeArg === undefined || baselineMatch || referenceMatch,
    "Invalid pressure profile",
  );
  const baseline =
    modeArg === undefined ? null : Number((baselineMatch ?? referenceMatch)[1]);
  const reference = referenceMatch !== null;
  const referenceMode = referenceMatch?.[2];
  assert.ok(referenceMode !== "mixed-fresh" || baseline === 5000);
  const durationMs = reference ? 10000 : profileDurationMs;
  const fixture = reference ? await startReferenceFixture(baseline) : null;
  const cgroup = reference ? process.env.ARRPILOT_REFERENCE_CGROUP : undefined;
  // Gate a new shell PID on stdin. The CI cgroup admission happens before
  // exec'ing Node, so even V8 initializes under the actual reference limits.
  const child = reference
    ? spawn(
        "bash",
        [
          "-ec",
          'IFS= read -r gate; test "$gate" = reference-start; exec "$@"',
          "arrpilot-reference-admission",
          process.execPath,
          fileURLToPath(import.meta.url),
          "--worker",
          "--reference-worker",
        ],
        {
          stdio: ["pipe", "ignore", "inherit", "ipc"],
          env: {
            ...process.env,
            ARRPILOT_REFERENCE_FIXTURE_URL: fixture.url,
            ARRPILOT_REFERENCE_FIXTURE_TOKEN: fixture.token,
            ARRPILOT_REFERENCE_FIXTURE_COUNT: String(baseline),
          },
        },
      )
    : fork(fileURLToPath(import.meta.url), ["--worker"], {
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
  let id = 0;
  function message(kind, payload = {}) {
    const sequence = ++id;
    return new Promise((resolve, reject) => {
      const timer = setInterval(() => {}, 1000);
      const signal = AbortSignal.timeout(12000);
      const finish = () => {
        clearInterval(timer);
        child.off("message", receive);
        child.off("exit", exited);
        signal.removeEventListener("abort", abort);
      };
      const abort = () => {
        finish();
        reject(Error("Fixture worker response timed out"));
      };
      const exited = () => {
        finish();
        reject(Error("Fixture worker exited"));
      };
      const receive = (value) => {
        if (value.kind === kind && value.id === sequence) {
          finish();
          resolve(value);
        }
      };
      child.on("message", receive);
      child.once("exit", exited);
      signal.addEventListener("abort", abort, { once: true });
      child.send({ kind, id: sequence, ...payload });
    });
  }
  let stopped = false;
  try {
    const limits = reference ? admitReferenceChild(cgroup, child.pid) : null;
    const readyPromise = Promise.race([
      once(child, "message").then(([v]) => v),
      once(child, "exit").then(() => {
        throw Error("Fixture startup failed");
      }),
      once(child, "error").then(([error]) => {
        throw error;
      }),
      sleep(12000, undefined, { ref: false }).then(() => {
        throw Error("Fixture startup timed out");
      }),
    ]);
    if (reference) child.stdin.end("reference-start\n");
    const ready = await readyPromise;
    assert.equal(ready.kind, "ready");
    assert.match(ready.origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
    const users = ready.users;
    assert.equal(users.length, 50);
    let rpcId = 0;
    async function rpc(user, name, args) {
      const requestId = ++rpcId;
      const response = await globalThis.fetch(ready.origin + "/mcp", {
        method: "POST",
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer " + user.token,
          Connection: "close",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: requestId,
          method: "tools/call",
          params: { name, arguments: args },
        }),
        signal: AbortSignal.timeout(7500),
      });
      const body = await response.text();
      if (!response.ok) return { state: "transport-refused" };
      let parsed;
      try {
        parsed = response.headers
          .get("content-type")
          ?.includes("text/event-stream")
          ? JSON.parse(
              body
                .split("\n")
                .find((l) => l.startsWith("data: "))
                ?.slice(6) ?? "null",
            )
          : JSON.parse(body);
      } catch {
        assert.fail("Malformed MCP response");
      }
      assert.equal(parsed?.id, requestId, "Mismatched JSON-RPC response ID");
      if (parsed?.error || parsed?.result?.isError) {
        assert.equal(parsed?.result?.structuredContent, undefined);
        return { state: "refused" };
      }
      const result = parsed?.result?.structuredContent;
      assert.equal(
        user.granted,
        true,
        "Unconsented actor received a structured result",
      );
      if (result?.state === "unavailable") {
        assert.equal(result.rows, undefined);
        return { state: "unavailable" };
      }
      return { state: "completed", result };
    }
    async function request(user, page, reuse = false) {
      const wrapped = await rpc(user, "read_local_arr_catalogue_page", {
        source,
        extendedRadarr: true,
        page,
        ...(reuse ? { reuseObservation: true } : {}),
      });
      if (wrapped.state !== "completed") return wrapped;
      const result = wrapped.result;
      assert.equal(result?.state, "observed");
      assert.equal(result.kind, "radarr");
      assert.equal(result.page, page);
      assert.equal(result.rows.length, 20);
      if (reuse) {
        assert.equal(result.observation?.warning, "not-current-state-proof");
        assert.ok(Number.isFinite(Date.parse(result.observation?.observedAt)));
      } else assert.equal(result.observation, undefined);
      return {
        state: "completed",
        total: result.totalMatches,
        reuse: result.observation?.reuse,
      };
    }
    async function seriesPage(user, page) {
      const wrapped = await rpc(user, "read_local_arr_catalogue_page", {
        source: sonarrSource,
        page,
        includeEpisodeRefs: true,
      });
      if (wrapped.state !== "completed") return wrapped;
      assert.equal(wrapped.result.kind, "sonarr");
      assert.equal(wrapped.result.totalMatches, referenceSeriesCount);
      assert.equal(wrapped.result.page, page);
      assert.equal(wrapped.result.rows.length, 20);
      assert.ok(
        wrapped.result.rows.every((row) => typeof row.episodeRef === "string"),
      );
      return wrapped;
    }
    async function requestEpisode(user, page) {
      const series = await seriesPage(user, page);
      if (series.state !== "completed") return series;
      const episode = await rpc(user, "list_local_sonarr_episodes", {
        source: sonarrSource,
        episodeRef: series.result.rows[0].episodeRef,
        page: 1,
      });
      if (episode.state !== "completed") return episode;
      assert.equal(episode.result.totalMatches, referenceEpisodesPerSeries);
      assert.equal(episode.result.rows.length, 20);
      return { state: "completed", total: referenceEpisodesPerSeries };
    }
    // Zero upstream reads from known denied and revoked identities.
    await message("reset", { movies: reference ? baseline : 5000 });
    assert.equal((await request(users[49], 1)).state, "refused");
    let negative = (await message("snapshot")).metrics;
    assert.equal(negative.upstreamReads, 0);
    assert.equal(negative.statusReads, 0);
    if (reference && baseline === 5000) {
      const positive = await requestEpisode(users[0], 1);
      assert.equal(
        positive.state,
        "completed",
        "same-user episode reference must work",
      );
      const series = await seriesPage(users[0], 1);
      assert.equal(series.state, "completed");
      await message("reset");
      assert.equal(
        (
          await rpc(users[1], "list_local_sonarr_episodes", {
            source: sonarrSource,
            episodeRef: series.result.rows[0].episodeRef,
            page: 1,
          })
        ).state,
        "refused",
      );
      const negativeCrossScope = (await message("snapshot")).metrics;
      assert.equal(negativeCrossScope.upstreamReads, 0);
      assert.equal(negativeCrossScope.statusReads, 0);
    }
    const results = [];
    const allScenarios =
      baseline !== null
        ? [
            { movies: baseline, actors: 5, rate: 5, mode: "fresh" },
            ...(reference
              ? [
                  {
                    movies: baseline,
                    actors: 5,
                    rate: 5,
                    mode: "warmed-cache",
                  },
                  ...(baseline === 5000
                    ? [
                        {
                          movies: baseline,
                          actors: 5,
                          rate: 5,
                          mode: "mixed-fresh",
                        },
                      ]
                    : []),
                ]
              : []),
          ]
        : [
            ...[5000, 10000].flatMap((movies) =>
              profiles.map(([actors, rate]) => ({
                movies,
                actors,
                rate,
                mode: "fresh",
              })),
            ),
            ...profiles.map(([actors, rate]) => ({
              movies: 10000,
              actors,
              rate,
              mode: "warmed-cache",
            })),
          ];
    const scenarios = referenceMode
      ? allScenarios.filter((p) => p.mode === referenceMode)
      : allScenarios;
    assert.ok(scenarios.length > 0);
    let cacheWarmup;
    for (const { movies, actors, rate, mode } of scenarios) {
      const reuse = mode === "warmed-cache";
      if (reuse && !cacheWarmup) {
        await message("reset", { movies });
        const warmed = [];
        for (const user of (reference ? users.slice(0, 5) : users).filter(
          (u) => u.granted,
        )) {
          const started = performance.now();
          const out = await request(user, 1, true);
          assert.equal(out.state, "completed");
          assert.equal(out.reuse, "fresh");
          warmed.push(performance.now() - started);
        }
        const metrics = (await message("snapshot")).metrics;
        assert.equal(metrics.upstreamReads, warmed.length);
        assert.equal(metrics.statusReads, warmed.length);
        cacheWarmup = { timings: stats(warmed), listener: metrics };
      }
      await message("reset", reuse ? {} : { movies });
      const start = performance.now(),
        slots = Math.round((rate * durationMs) / 1000),
        busy = new Set(),
        pending = new Set();
      const completed = [],
        movieTimes = [],
        episodeTimes = [],
        refused = [],
        unavailable = [],
        transportRefused = [],
        transportError = [];
      let invalidResponse;
      let skippedBusy = 0,
        attempted = 0,
        grantedAttempts = 0,
        ungrantedAttempts = 0,
        episodeAttempts = 0;
      for (let slot = 0; slot < slots; slot++) {
        const scheduled = start + (slot * 1000) / rate;
        const wait = scheduled - performance.now();
        if (wait > 0) await sleep(wait);
        const index = slot % actors;
        if (busy.has(index)) {
          skippedBusy++;
          continue;
        }
        const user = users[index];
        busy.add(index);
        attempted++;
        if (user.granted) grantedAttempts++;
        else ungrantedAttempts++;
        const isEpisode = mode === "mixed-fresh" && slot % 2 === 1;
        if (isEpisode && user.granted) episodeAttempts++;
        const page = isEpisode
            ? 1 + (slot % (referenceSeriesCount / 20))
            : reuse
              ? 1
              : slot % 2
                ? movies / 20
                : 1,
          began = performance.now();
        const work = (
          isEpisode ? requestEpisode(user, page) : request(user, page, reuse)
        )
          .then(
            (out) => {
              const elapsed = performance.now() - began;
              if (out.state === "completed") {
                assert.equal(
                  out.total,
                  isEpisode ? referenceEpisodesPerSeries : movies,
                );
                (isEpisode ? episodeTimes : movieTimes).push(elapsed);
                if (reuse) assert.equal(out.reuse, "cached");
                completed.push(elapsed);
              } else if (out.state === "refused") refused.push(elapsed);
              else if (out.state === "unavailable") unavailable.push(elapsed);
              else transportRefused.push(elapsed);
            },
            (error) => {
              if (error instanceof assert.AssertionError) throw error;
              // Expected bounded transport pressure or deadline; never retry.
              transportError.push(performance.now() - began);
            },
          )
          .catch((error) => {
            invalidResponse ??= error;
          })
          .finally(() => {
            busy.delete(index);
            pending.delete(work);
          });
        // Keep the rejection observable even if the work settles before drain.
        pending.add(work);
        if (invalidResponse) break;
      }
      await Promise.all(pending);
      if (invalidResponse) throw invalidResponse;
      const metrics = (await message("snapshot")).metrics;
      assert.equal(attempted + skippedBusy, slots);
      assert.equal(
        completed.length +
          refused.length +
          unavailable.length +
          transportRefused.length +
          transportError.length,
        attempted,
      );
      assert.ok(completed.length > 0);
      if (reuse) {
        assert.equal(metrics.upstreamReads, 0);
        assert.equal(metrics.statusReads, 0);
      } else assert.ok(completed.length <= metrics.upstreamReads);
      if (mode === "mixed-fresh") {
        assert.ok(
          movieTimes.length > 0 && episodeTimes.length > 0,
          "mixed profile must actually complete both operations",
        );
        // The authorized exact episode reference does not require the separate
        // catalogue status pre-read. Count that bounded GET independently.
        assert.equal(
          metrics.upstreamReads,
          metrics.movieReads + metrics.seriesReads + metrics.episodeReads,
        );
        assert.ok(
          metrics.movieReads <= grantedAttempts - episodeAttempts &&
            metrics.seriesReads <= episodeAttempts &&
            metrics.episodeReads <= metrics.seriesReads,
        );
        assert.ok(
          metrics.movieReads + metrics.seriesReads <= metrics.statusReads &&
            metrics.statusReads <= grantedAttempts * 2,
        );
      } else
        assert.ok(
          metrics.upstreamReads <= metrics.statusReads &&
            metrics.statusReads <= grantedAttempts,
        );
      assert.ok(metrics.maxUpstreamConcurrency <= 2);
      const elapsedMs = Math.round(performance.now() - start);
      results.push({
        mode,
        movies,
        actors,
        grantedActors: users.slice(0, actors).filter((u) => u.granted).length,
        targetRequestsPerSecond: rate,
        scheduled: slots,
        attempted,
        skippedBusy,
        grantedAttempts,
        ungrantedAttempts,
        elapsedMs,
        attemptedPerSecond: Math.round((attempted / elapsedMs) * 10000) / 10,
        completedPerSecond:
          Math.round((completed.length / elapsedMs) * 10000) / 10,
        completed: stats(completed),
        ...(reference
          ? {
              movie: stats(movieTimes),
              sonarrSeriesAndEpisode: stats(episodeTimes),
            }
          : {}),
        refused: stats(refused),
        unavailable: stats(unavailable),
        transportRefused: stats(transportRefused),
        transportError: stats(transportError),
        listener: metrics,
        ...(reference ? { referenceCgroup: referenceMemory(cgroup) } : {}),
      });
    }
    await message("revoke");
    users[0].granted = false;
    await message("reset");
    assert.equal((await request(users[0], 1)).state, "refused");
    negative = (await message("snapshot")).metrics;
    assert.equal(negative.upstreamReads, 0);
    assert.equal(negative.statusReads, 0);
    const finalReferenceMemory = reference ? referenceMemory(cgroup) : null;
    await message("stop");
    stopped = true;
    process.stdout.write(
      JSON.stringify(
        {
          format: "arrpilot-private-mcp-pressure-benchmark-v1",
          basis:
            "isolated-child-listener-raw-http-jsonrpc-compiled-readers-synthetic-arr-and-consent",
          environment: {
            node: process.version,
            os: platform(),
            architecture: arch(),
            cpus: availableParallelism(),
            totalMemoryMiB: mib(totalmem()),
          },
          profileSet: reference
            ? referenceMode
              ? "reference-" + referenceMode
              : baseline === 5000
                ? "reference-fresh-warm-and-mixed"
                : "reference-fresh-and-warm"
            : baseline === null
              ? "full-pressure"
              : "isolated-fresh-baseline",
          ...(reference
            ? {
                reference: {
                  limits,
                  fixtureProcess: "external-driver",
                  fixtureBytes: fixture.bytes,
                  seriesFixtureBytes: fixture.seriesBytes,
                  episodePopulation: fixture.episodes,
                  seriesPopulation: fixture.episodes ? referenceSeriesCount : 0,
                  finalReferenceMemory,
                  activeUsers: 5,
                  ...(referenceMode
                    ? { separateReferenceMode: referenceMode }
                    : {}),
                },
              }
            : {}),
          durationPerProfileMs: durationMs,
          simulatedUpstreamDelayMs: 10,
          consentCapacity: 32,
          idleListenerRssMiB: ready.idleRssMiB,
          listenerHeapLimitMiB: ready.heapLimitMiB,
          listenerAvailableParallelism: ready.availableParallelism,
          profiles: results,
          cacheWarmup,
          negativeControls: {
            unconsented: "refused-zero-upstream",
            revoked: "refused-zero-upstream",
            ...(reference && baseline === 5000
              ? { crossUserEpisodeRef: "refused-zero-upstream" }
              : {}),
          },
          acceptance: reference
            ? "report-only; listener excludes load driver and Arr fixture buffer; synthetic peer projection, no native Arr network or real production load; limits claimed only if verified"
            : "report-only; listener process excludes load driver but includes synthetic Arr buffer; no native Arr network, no real production load",
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    if (!stopped) child.kill();
    if (fixture) await fixture.close();
  }
}
if (process.argv.includes("--worker")) await serve();
else await drive();
