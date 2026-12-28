/** TST-009 report-only pressure benchmark. A separate child owns the actual
 * loopback MCP listener, compiled readers, synthetic grants and Arr transport;
 * the parent drives paced JSON-RPC requests. No real Arr or user data.
 * ARC-023 RSS is measured for the listener process, not the load driver. */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { getHeapStatistics } from "node:v8";
import { arch, platform, availableParallelism, totalmem } from "node:os";
import { fileURLToPath, URL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { setInterval, clearInterval } from "node:timers";
import { randomBytes, createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";

const { AbortSignal } = globalThis;
const source = "arr-00000000-0000-0000-0000-000000000001";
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
async function serve() {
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
    address = "10.8.4.2";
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
    ]),
    find(id) {
      return id === source
        ? {
            draftId: source,
            baseUrl,
            address,
            keySha256: digest.toString("hex"),
          }
        : null;
    },
  };
  const binding = (owner, id, url, candidate) =>
    accounts.has(owner) &&
    id === source &&
    url === baseUrl &&
    digest.equals(candidate);
  const store = {
    async readPrivateArrDraftBinding(owner, id, url, candidate) {
      return binding(owner, id, url, candidate)
        ? { id, kind: "radarr", baseUrl: url, revision }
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
  let movies = fixtureMovies(5000),
    active = 0,
    maximum = 0,
    statusReads = 0,
    upstreamReads = 0,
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
        sample();
        return {
          status: 200,
          contentType: "application/json",
          body: Buffer.from('{"appName":"Radarr","version":"7.0.3.10918"}'),
        };
      },
      async exchangeMovieStream(request, signal, receive) {
        assert.equal(request.method, "GET");
        assert.equal(request.path, "/arr/api/v3/movie");
        upstreamReads++;
        active++;
        maximum = Math.max(maximum, active);
        upstreamBytes += movies.length;
        sample();
        try {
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
    [source],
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
      });
    },
  );
  // The actual consent capacity is deliberately not relaxed for stress.
  for (const user of users)
    user.granted = await catalogue.consent.activate({
      id: user.consentId,
      accountId: user.accountId,
      clientId: user.clientId,
      sources: [source],
      stillSignedIn: async () => true,
    });
  assert.equal(users.filter((u) => u.granted).length, 32);
  process.send({
    kind: "ready",
    origin: listener.origin,
    users: users.map(({ token, granted }) => ({ token, granted })),
    idleRssMiB: mib(process.memoryUsage().rss),
    heapLimitMiB: mib(getHeapStatistics().heap_size_limit),
  });
  let commands = Promise.resolve();
  process.on("message", (message) => {
    commands = commands
      .then(async () => {
        if (message.kind === "reset") {
          assert.equal(active, 0);
          if (message.movies !== undefined) {
            assert.ok([5000, 10000].includes(message.movies));
            movies = fixtureMovies(message.movies);
          }
          await sleep(100);
          beforeRss = process.memoryUsage().rss;
          peak = beforeRss;
          cpuStart = process.cpuUsage();
          delay.reset();
          maximum = 0;
          statusReads = 0;
          upstreamReads = 0;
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
    "Use --baseline=5000 or --baseline=10000, or no arguments",
  );
  const modeArg = args[0];
  const baseline =
    modeArg === undefined
      ? null
      : Number(/^--baseline=(5000|10000)$/u.exec(modeArg)?.[1]);
  assert.ok(
    baseline === null || [5000, 10000].includes(baseline),
    "Invalid pressure profile",
  );
  const child = fork(fileURLToPath(import.meta.url), ["--worker"], {
    stdio: ["ignore", "ignore", "ignore", "ipc"],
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
    const ready = await Promise.race([
      once(child, "message").then(([v]) => v),
      once(child, "exit").then(() => {
        throw Error("Fixture startup failed");
      }),
      sleep(12000, undefined, { ref: false }).then(() => {
        throw Error("Fixture startup timed out");
      }),
    ]);
    assert.equal(ready.kind, "ready");
    assert.match(ready.origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
    const users = ready.users;
    assert.equal(users.length, 50);
    let rpcId = 0;
    async function request(user, page, reuse = false) {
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
          params: {
            name: "read_local_arr_catalogue_page",
            arguments: {
              source,
              extendedRadarr: true,
              page,
              ...(reuse ? { reuseObservation: true } : {}),
            },
          },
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
      assert.equal(result?.state, "observed");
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
    // Zero upstream reads from known denied and revoked identities.
    await message("reset", { movies: 5000 });
    assert.equal((await request(users[49], 1)).state, "refused");
    let negative = (await message("snapshot")).metrics;
    assert.equal(negative.upstreamReads, 0);
    assert.equal(negative.statusReads, 0);
    const results = [];
    const scenarios =
      baseline !== null
        ? [{ movies: baseline, actors: 5, rate: 5, mode: "fresh" }]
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
    let cacheWarmup;
    for (const { movies, actors, rate, mode } of scenarios) {
      const reuse = mode === "warmed-cache";
      if (reuse && !cacheWarmup) {
        await message("reset", { movies });
        const warmed = [];
        for (const user of users.filter((u) => u.granted)) {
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
        slots = Math.round((rate * profileDurationMs) / 1000),
        busy = new Set(),
        pending = new Set();
      const completed = [],
        refused = [],
        unavailable = [],
        transportRefused = [],
        transportError = [];
      let invalidResponse;
      let skippedBusy = 0,
        attempted = 0,
        grantedAttempts = 0,
        ungrantedAttempts = 0;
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
        const page = reuse ? 1 : slot % 2 ? movies / 20 : 1,
          began = performance.now();
        const work = request(user, page, reuse)
          .then(
            (out) => {
              const elapsed = performance.now() - began;
              if (out.state === "completed") {
                assert.equal(out.total, movies);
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
        refused: stats(refused),
        unavailable: stats(unavailable),
        transportRefused: stats(transportRefused),
        transportError: stats(transportError),
        listener: metrics,
      });
    }
    await message("revoke");
    users[0].granted = false;
    await message("reset");
    assert.equal((await request(users[0], 1)).state, "refused");
    negative = (await message("snapshot")).metrics;
    assert.equal(negative.upstreamReads, 0);
    assert.equal(negative.statusReads, 0);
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
          profileSet:
            baseline === null ? "full-pressure" : "isolated-fresh-baseline",
          durationPerProfileMs: profileDurationMs,
          simulatedUpstreamDelayMs: 10,
          consentCapacity: 32,
          idleListenerRssMiB: ready.idleRssMiB,
          listenerHeapLimitMiB: ready.heapLimitMiB,
          profiles: results,
          cacheWarmup,
          negativeControls: {
            unconsented: "refused-zero-upstream",
            revoked: "refused-zero-upstream",
          },
          acceptance:
            "report-only; listener process excludes load driver but includes synthetic Arr buffer; no native Arr network, no real production load",
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    if (!stopped) child.kill();
  }
}
if (process.argv.includes("--worker")) await serve();
else await drive();
