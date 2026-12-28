/** Reproducible, bounded local benchmark of the compiled verified readers.
 * Transport is simulated and never opens a socket or uses an actual Arr key.
 * Reports contain only aggregate numbers; no media IDs/names or secrets. */
import assert from "node:assert/strict";
import { cpus, platform, arch, totalmem, availableParallelism } from "node:os";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import process from "node:process";
import { Buffer } from "node:buffer";
import { setInterval, clearInterval } from "node:timers";
import { createArrPrivateTargetPolicy } from "../../apps/server/dist/network/arr-private-target.js";
import {
  createVerifiedPrivateWebCatalogue,
  createVerifiedPrivateSonarrEpisodeReader,
  createVerifiedRadarrStreamProbe,
} from "../../apps/server/dist/application/verified-arr-status.js";
import { projectPrivateCataloguePage } from "../../apps/server/dist/application/local-mcp-private-catalogue-page.js";

function argumentsOf(args) {
  if (args.length > 1 || (args.length && !/^--users=[1-5]$/u.test(args[0])))
    throw Error(
      "Usage: node tests/performance/library-benchmark.mjs [--users=1..5]",
    );
  return args.length ? Number(args[0].slice(8)) : 5;
}
const users = argumentsOf(process.argv.slice(2));
const address = "10.8.4.2";
const inputs = {
  sonarr: {
    kind: "Sonarr",
    instanceId: "arr-00000000-0000-0000-0000-000000000001",
    storedBaseUrl: "https://synthetic-sonarr.invalid:9443/arr",
    addresses: [address],
  },
  radarr: {
    kind: "Radarr",
    instanceId: "arr-00000000-0000-0000-0000-000000000002",
    storedBaseUrl: "https://synthetic-radarr.invalid:9444/arr",
    addresses: [address],
  },
};
const movieCount = 10000,
  seriesCount = 100,
  episodesPerSeries = 500;
const movies = Buffer.from(
  JSON.stringify(
    Array.from({ length: movieCount }, (_, i) => ({
      id: i + 1,
      tmdbId: i + 1,
      title: "Fixture " + String(i + 1).padStart(5, "0"),
      year: 2026,
      monitored: true,
      hasFile: i % 2 === 0,
      unprojected: "x".repeat(150),
    })),
  ),
);
const series = Buffer.from(
  JSON.stringify(
    Array.from({ length: seriesCount }, (_, i) => ({
      id: i + 1,
      title: "Fixture series " + i,
      year: 2026,
      monitored: true,
      ...(i % 5 === 0 ? {} : { statistics: { episodeFileCount: i % 2 } }),
    })),
  ),
);
let bytes = 0,
  calls = { movies: 0, series: 0, episodes: 0 },
  revocationMode = false,
  revoked = false,
  offline = false;
const connect = async ({ identity, port }) => {
  assert.ok(
    identity === "synthetic-sonarr.invalid" ||
      identity === "synthetic-radarr.invalid",
  );
  if (offline && identity === "synthetic-radarr.invalid")
    throw Error("simulated peer unavailable");
  return {
    peer: () => ({
      address,
      port,
      tls: { identity, authorized: true, protocol: "TLSv1.3" },
    }),
    close: () => undefined,
    async exchange(request) {
      assert.equal(identity, "synthetic-sonarr.invalid");
      assert.equal(request.method, "GET");
      const match = /^\/arr\/api\/v3\/episode\?seriesId=(\d+)$/u.exec(
        request.path,
      );
      let body;
      if (match) {
        const id = Number(match[1]);
        assert.ok(id >= 1 && id <= seriesCount);
        calls.episodes++;
        body = Buffer.from(
          JSON.stringify(
            Array.from({ length: episodesPerSeries }, (_, i) => ({
              id: (id - 1) * episodesPerSeries + i + 1,
              seriesId: id,
              seasonNumber: Math.floor(i / 100) + 1,
              episodeNumber: (i % 100) + 1,
              title: "Fixture episode",
              ...(i % 5 === 0 ? {} : { hasFile: i % 2 === 0 }),
            })),
          ),
        );
      } else {
        assert.equal(request.path, "/arr/api/v3/series");
        calls.series++;
        body = series;
      }
      bytes += body.length;
      return { status: 200, contentType: "application/json", body };
    },
    async exchangeMovieStream(request, signal, receive) {
      assert.equal(identity, "synthetic-radarr.invalid");
      assert.equal(request.method, "GET");
      assert.equal(request.path, "/arr/api/v3/movie");
      calls.movies++;
      bytes += movies.length;
      return receive(
        (async function* () {
          for (let i = 0; i < movies.length; i += 16384) {
            signal.throwIfAborted();
            if (revocationMode && i > 65536) revoked = true;
            yield movies.subarray(i, Math.min(i + 16384, movies.length));
          }
        })(),
        "application/json",
      );
    },
  };
};
const options = {
  connect,
  admit: createArrPrivateTargetPolicy(
    Object.values(inputs).map(({ instanceId, storedBaseUrl, addresses }) => ({
      instanceId,
      baseUrl: storedBaseUrl,
      addresses,
    })),
  ),
  readKey: async () => Buffer.from("synthetic-key-for-fixture"),
};
const permit = (kind) => ({
  signal: globalThis.AbortSignal.timeout(30000),
  canContinue: async () => kind !== "radarr" || !revoked,
});
const readMovies = createVerifiedRadarrStreamProbe(options),
  readSeries = createVerifiedPrivateWebCatalogue(options),
  readEpisodes = createVerifiedPrivateSonarrEpisodeReader(options);
function stats(values) {
  const n = values.length,
    sorted = [...values].sort((a, b) => a - b);
  const rounded = (x) => Math.round(x * 100) / 100;
  const percentile = (p) => rounded(sorted[Math.max(0, Math.ceil(p * n) - 1)]);
  return {
    samples: n,
    minMs: rounded(sorted[0]),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: rounded(sorted[n - 1]),
  };
}
const timings = { catalogue: [], episodes: [], projection: [] };
let peak = process.memoryUsage().rss;
const sampleMemory = () => {
  peak = Math.max(peak, process.memoryUsage().rss);
};
async function runTimed(key, fn) {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    timings[key].push(performance.now() - start);
    sampleMemory();
  }
}
async function bounded(items, n, fn) {
  let cursor = 0;
  const results = Array(items.length);
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}
const delay = monitorEventLoopDelay({ resolution: 10 });
const sampler = setInterval(sampleMemory, 10);
sampler.unref();
delay.enable();
const start = performance.now(),
  cpu = process.cpuUsage(),
  initialRss = process.memoryUsage().rss;
try {
  // Isolated, real compiled reader, one warm-up per source. No cache-hit
  // claim; every catalogue sample below is a fresh simulated read.
  const baseline = await readSeries(inputs.sonarr, permit("sonarr"));
  assert.equal(baseline.kind, "sonarr");
  assert.equal(baseline.library.series.length, seriesCount);
  const warm = await readMovies(inputs.radarr, permit("radarr"));
  assert.equal(warm.state, "movies-streamed");
  assert.equal(warm.movies.length, movieCount);
  const before = { ...calls };
  const pages = Array.from({ length: users * 2 }, (_, i) =>
    i % 2 === 0 ? 1 : 500,
  );
  await bounded(pages, users, async (page) => {
    const result = await runTimed("catalogue", () =>
      readMovies(inputs.radarr, permit("radarr")),
    );
    assert.equal(result.state, "movies-streamed");
    assert.equal(result.movies.length, movieCount);
    const out = await runTimed("projection", async () =>
      projectPrivateCataloguePage(
        { kind: "radarr", library: { movies: result.movies } },
        { page, includeFileCounts: true },
      ),
    );
    assert.equal(out.state, "observed");
    assert.equal(out.page, page);
    assert.equal(out.totalMatches, movieCount);
    assert.equal(out.rows.length, 20);
    assert.equal(out.fileCounts.reported, 5000);
    assert.equal(out.nextPage, page === 500 ? null : page + 1);
  });
  assert.equal(calls.movies - before.movies, pages.length);
  assert.equal(calls.series - before.series, 0);
  assert.equal(calls.episodes - before.episodes, 0); // no hidden per-series reads
  const observed = await bounded(
    Array.from({ length: seriesCount }, (_, i) => i + 1),
    users,
    async (id) => {
      const rows = await runTimed("episodes", () =>
        readEpisodes(inputs.sonarr, permit("sonarr"), id),
      );
      assert.equal(rows.length, episodesPerSeries);
      return {
        rows: rows.length,
        unknown: rows.filter((r) => r.hasFile === null).length,
      };
    },
  );
  assert.equal(
    observed.reduce((n, x) => n + x.rows, 0),
    50000,
  );
  assert.equal(
    observed.reduce((n, x) => n + x.unknown, 0),
    10000,
  );
  assert.equal(calls.episodes - before.episodes, seriesCount);
  // Negative controls, excluded from latency distributions.
  revocationMode = true;
  const revokedObservation = await readMovies(inputs.radarr, permit("radarr"));
  assert.notEqual(revokedObservation.state, "movies-streamed");
  revocationMode = false;
  revoked = false;
  offline = true;
  const [unavailable, stillAvailable] = await Promise.all([
    readMovies(inputs.radarr, permit("radarr")),
    readSeries(inputs.sonarr, permit("sonarr")),
  ]);
  assert.notEqual(unavailable.state, "movies-streamed");
  assert.equal(stillAvailable.kind, "sonarr");
  const elapsed = Math.round(performance.now() - start),
    used = process.cpuUsage(cpu);
  sampleMemory();
  const result = {
    format: "arrpilot-library-benchmark-v1",
    basis:
      "compiled-readers-simulated-transport-no-http-auth-cache-or-native-latency",
    environment: {
      node: process.version,
      platform: platform(),
      arch: arch(),
      logicalCpuCount: cpus().length,
      availableParallelism: availableParallelism(),
      hostMemoryMiB: Math.round(totalmem() / 1048576),
    },
    fixture: {
      films: movieCount,
      series: seriesCount,
      episodes: seriesCount * episodesPerSeries,
      unknownFileStates: 10000,
      parallelPermits: users,
      filmPageSamples: pages.length,
    },
    timing: {
      catalogueFresh: stats(timings.catalogue),
      pageProjection: stats(timings.projection),
      episodeReads: stats(timings.episodes),
      elapsedMs: elapsed,
      eventLoopDelayP95Ms:
        delay.count > 0 ? Math.round(delay.percentile(95) / 10000) / 100 : null,
    },
    process: {
      rssInitialMiB: Math.round(initialRss / 1048576),
      rssPeakSampledMiB: Math.round(peak / 1048576),
      rssProcessHighWaterMiB: Math.round(process.resourceUsage().maxRSS / 1024),
      cpuUserMs: Math.round(used.user / 1000),
      cpuSystemMs: Math.round(used.system / 1000),
    },
    transport: { calls, bodyBytes: bytes, externalRequests: 0 },
    controls: {
      revocationDenied: true,
      offlineIndependent: true,
      implicitEpisodeReads: 0,
    },
    thresholds: "report-only-no-claim-of-ARC-023-acceptance",
  };
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
} finally {
  clearInterval(sampler);
  delay.disable();
}
