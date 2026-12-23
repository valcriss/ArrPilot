import {
  correlateNativeRequestHistory,
  nativeHistoryTarget,
  projectIsolatedArrHistory,
  type AcceptedNativeRequest,
  type NativeHistoryTarget,
} from "../application/isolated-arr-history.js";
import {
  isolatedReleaseTarget,
  projectIsolatedArrReleases,
  type IsolatedReleaseTarget,
} from "../application/isolated-arr-release-projection.js";
import { demoFilmHistoryPath } from "../application/demo-film-history.js";
import { demoEpisodeFollowupFixturePath } from "../application/demo-episode-followup.js";
import { demoHistoryPath } from "../application/demo-episode-history.js";

export type LocalArrOptions = Readonly<{
  port: number;
  key: string;
  basePath?: string;
  timeoutMs?: number;
}>;
const maxBytes = 256 * 1024;
const basePathPattern = /^(?:\/[A-Za-z0-9_-]+)*$/;

async function readJson(response: Response, limit: number): Promise<unknown> {
  const size = response.headers.get("content-length");
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > limit))
    throw new Error();
  const stream = response.body;
  if (stream === null) throw new Error();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > limit) throw new Error();
      chunks.push(result.value);
    }
    const joined = Buffer.concat(chunks, total);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(joined));
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Only configuration constructed by the isolated fixture runner, not user input. */
export function requireLocalArrFixtureOptions(
  kind: "Sonarr" | "Radarr",
  { port, key, basePath = "", timeoutMs = 2500 }: LocalArrOptions,
): Required<LocalArrOptions> {
  if (
    !Number.isSafeInteger(port) ||
    port < 1 ||
    port > 65_535 ||
    key.trim() !== key ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(key) ||
    basePath.length > 128 ||
    basePath.trim() !== basePath ||
    !basePathPattern.test(basePath) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 30_000
  ) {
    throw new Error("Invalid local " + kind + " fixture configuration");
  }
  return { port, key, basePath, timeoutMs };
}

/** Internal validation adapter: exact loopback peer, one hard-coded GET,
 * no default mount and never configurable by a browser or MCP client. */
export function createLocalArrReadFixture<T>(
  kind: "Sonarr" | "Radarr",
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    kind,
    kind === "Sonarr" ? "/api/v3/series" : "/api/v3/movie",
    project,
    options,
    maxBytes,
    kind === "Sonarr"
      ? "Local Sonarr series unavailable"
      : "Local Radarr movies unavailable",
  );
}

/** Read a fixture episode list for an already-known series, never a caller URL. */
export function createLocalSonarrEpisodeFixture<T>(
  seriesId: number,
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  if (!Number.isSafeInteger(seriesId) || seriesId < 1)
    throw new Error("Invalid local Sonarr series id");
  return createLoopbackReader(
    "Sonarr",
    `/api/v3/episode?seriesId=${seriesId}`,
    project,
    options,
    maxBytes,
    "Local Sonarr episodes unavailable",
  );
}

/** Read a fixture file list for an already-known movie, never a caller URL. */
export function createLocalRadarrMovieFileFixture<T>(
  movieId: number,
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  if (!Number.isSafeInteger(movieId) || movieId < 1)
    throw new Error("Invalid local Radarr movie id");
  return createLoopbackReader(
    "Radarr",
    `/api/v3/moviefile?movieId=${movieId}`,
    project,
    options,
    maxBytes,
    "Local Radarr movie files unavailable",
  );
}

/** GET native quality profiles from an isolated fixture. */
export function createLocalArrNativeProfileFixture<T>(
  kind: "Sonarr" | "Radarr",
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    kind,
    "/api/v3/qualityprofile",
    project,
    options,
    maxBytes,
    "Local fixture quality profiles unavailable",
  );
}

/** GET configured root folders without creating or accessing any files. */
export function createLocalArrRootFolderFixture<T>(
  kind: "Sonarr" | "Radarr",
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    kind,
    "/api/v3/rootfolder",
    project,
    options,
    maxBytes,
    "Local fixture root folders unavailable",
  );
}

/** Read the catalogue of collections from an isolated Radarr fixture. */
export function createLocalRadarrCollectionFixture<T>(
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    "Radarr",
    "/api/v3/collection",
    project,
    options,
    maxBytes,
    "Local Radarr collections unavailable",
  );
}

/** Read only an exact known collection in the disposable Radarr fixture. */
export function createLocalRadarrCollectionDetailFixture<T>(
  tmdbId: number,
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  if (!Number.isSafeInteger(tmdbId) || tmdbId < 1 || tmdbId > 2147483647)
    throw new Error("Invalid local Radarr collection id");
  return createLoopbackReader(
    "Radarr",
    `/api/v3/collection?tmdbId=${tmdbId}`,
    project,
    options,
    maxBytes,
    "Local Radarr collections unavailable",
  );
}

/** Read a bounded queue page from an isolated fixture, without an external URL. */
export function createLocalArrQueueFixture<T>(
  kind: "Sonarr" | "Radarr",
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    kind,
    "/api/v3/queue?page=1&pageSize=25",
    project,
    options,
    maxBytes,
    "Local fixture queue unavailable",
  );
}

/** Dedicated synthetic endpoint; never reads an actual Arr history endpoint. */
export function createLocalSonarrHistoryFixture<T>(
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    "Sonarr",
    demoHistoryPath,
    project,
    options,
    maxBytes,
    "Local fixture episode history unavailable",
  );
}

/** Local read of synthetic attempt evidence only. */
export function createLocalSonarrFollowupFixture<T>(
  project: (value: unknown) => T,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    "Sonarr",
    demoEpisodeFollowupFixturePath,
    project,
    options,
    maxBytes,
    "Local fixture episode followup unavailable",
  );
}

export function projectLocalFixtureHealth(
  value: unknown,
): "clear" | "indexer-degraded" | null {
  if (!Array.isArray(value) || value.length > 8) return null;
  let degraded = false;
  for (const row of value as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !("code" in row && "severity" in row) ||
      row.code !== "fixture-indexer-unreachable" ||
      row.severity !== "warning"
    )
      return null;
    degraded = true;
  }
  return degraded ? "indexer-degraded" : "clear";
}

/** Synthetic diagnostics only. Never pass a browser URL or speak to an indexer. */
export function createLocalArrHealthFixture(
  kind: "Sonarr" | "Radarr",
  options: LocalArrOptions,
) {
  return createLoopbackReader(
    kind,
    "/api/v3/health",
    projectLocalFixtureHealth,
    options,
    4096,
    "Local fixture diagnostic unavailable",
  );
}

/** Exact, read-only release query for a known fixture target. No RSS fallback. */
export function createLocalArrReleaseFixture(
  target: IsolatedReleaseTarget,
  options: LocalArrOptions,
) {
  const selected = isolatedReleaseTarget.parse(target);
  return createLoopbackReader(
    selected.kind === "episode" ? "Sonarr" : "Radarr",
    selected.kind === "episode"
      ? `/api/v3/release?episodeId=${selected.episodeId}`
      : `/api/v3/release?movieId=${selected.movieId}`,
    (value) => projectIsolatedArrReleases(selected, value),
    options,
    maxBytes,
    "Local fixture release search unavailable",
  );
}

/** Native history of a catalogue item on the pinned loopback fixtures only. */
export function createLocalArrNativeHistoryFixture(
  target: NativeHistoryTarget,
  options: LocalArrOptions,
): (
  signal?: AbortSignal,
) => Promise<ReturnType<typeof projectIsolatedArrHistory>> {
  const selected = nativeHistoryTarget.parse(target);
  return createLoopbackReader(
    selected.kind === "episode" ? "Sonarr" : "Radarr",
    nativeHistoryPath(selected),
    (value) => projectIsolatedArrHistory(selected, value),
    options,
    maxBytes,
    "Local native history unavailable",
  );
}

/** Proof-only reader: the bound loopback source is independent of the
 * supplied synthetic request identity. No credentials or raw history escape. */
export function createLocalArrRequestHistoryProof(
  request: AcceptedNativeRequest,
  boundSource: string,
  options: LocalArrOptions,
) {
  const target = nativeHistoryTarget.parse(request.target);
  if (request.source !== boundSource)
    return async () =>
      correlateNativeRequestHistory(request, {
        source: boundSource,
        payload: null,
      });
  return createLoopbackReader(
    target.kind === "episode" ? "Sonarr" : "Radarr",
    nativeHistoryPath(target),
    (payload) =>
      correlateNativeRequestHistory(request, { source: boundSource, payload }),
    options,
    maxBytes,
    "Local native history unavailable",
  );
}

function nativeHistoryPath(target: NativeHistoryTarget) {
  return target.kind === "episode"
    ? (`/api/v3/history?page=1&pageSize=25&seriesIds=${target.seriesId}&episodeId=${target.episodeId}` as const)
    : (`/api/v3/history?page=1&pageSize=25&movieIds=${target.movieId}` as const);
}

function createLoopbackReader<T>(
  kind: "Sonarr" | "Radarr",
  path:
    | "/api/v3/series"
    | "/api/v3/movie"
    | "/api/v3/collection"
    | `/api/v3/collection?tmdbId=${number}`
    | "/api/v3/qualityprofile"
    | "/api/v3/rootfolder"
    | "/api/v3/health"
    | "/api/v3/queue?page=1&pageSize=25"
    | typeof demoHistoryPath
    | typeof demoFilmHistoryPath
    | typeof demoEpisodeFollowupFixturePath
    | `/api/v3/episode?seriesId=${number}`
    | `/api/v3/moviefile?movieId=${number}`
    | `/api/v3/release?episodeId=${number}`
    | `/api/v3/release?movieId=${number}`
    | `/api/v3/history?page=1&pageSize=25&seriesIds=${number}&episodeId=${number}`
    | `/api/v3/history?page=1&pageSize=25&movieIds=${number}`,
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
  limit: number,
  safeError: string,
): (signal?: AbortSignal) => Promise<T> {
  const { port, key, basePath, timeoutMs } = requireLocalArrFixtureOptions(
    kind,
    options,
  );
  const endpoint = "http://127.0.0.1:" + port + basePath + path;
  return async (signal) => {
    let response: Response | undefined;
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      response = await fetch(endpoint, {
        method: "GET",
        headers: { Accept: "application/json", "X-Api-Key": key },
        redirect: "error",
        signal:
          signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      });
      if (
        response.status !== 200 ||
        !/^application\/json(?:\s*;|$)/i.test(
          response.headers.get("content-type") ?? "",
        )
      )
        throw new Error();
      const result = project(await readJson(response, limit));
      if (result === null) throw new Error();
      return result;
    } catch {
      void response?.body?.cancel().catch(() => undefined);
      // Do not surface the URL, headers, upstream response, or request errors.
      throw new Error(safeError);
    }
  };
}

/** A separate synthetic Radarr history read, never a native Arr history query. */
export function createLocalRadarrHistoryFixture<T>(
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  return createLoopbackReader(
    "Radarr",
    demoFilmHistoryPath,
    project,
    options,
    maxBytes,
    "Local fixture film history unavailable",
  );
}
