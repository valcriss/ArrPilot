import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test } from "vitest";
import { createLocalDualArrReaders } from "./local-dual-arr-readers.js";

async function localSource(
  id: string,
  pinnedVersion: string,
  bodyFor: (path: string) => unknown,
) {
  const calls: string[] = [];
  const key = "read-only-fixture-" + id;
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    calls.push(path);
    const payload =
      request.method === "GET" && request.headers["x-api-key"] === key
        ? bodyFor(path)
        : undefined;
    response
      .writeHead(payload === undefined ? 503 : 200, {
        "Content-Type": "application/json",
      })
      .end(JSON.stringify(payload ?? null));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("Cannot start test server");
  return {
    calls,
    config: { id, pinnedVersion, key, port: address.port },
    async [Symbol.asyncDispose]() {
      await new Promise<void>((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      );
    },
  };
}

const queuePath = "/api/v3/queue?page=1&pageSize=25";
const statusPath = "/api/v3/system/status";
const sonarrVersion = "4.0.20.3014";
const radarrVersion = "7.0.3.10918";
const queue = (records: unknown[]) => ({
  page: 1,
  pageSize: 25,
  totalRecords: records.length,
  records,
});
const episode = (id: number) => ({
  id: 8,
  seriesId: id,
  seasonNumber: 1,
  episodeNumber: 2,
  monitored: true,
  hasFile: false,
  airDate: "2024-01-02",
});
const media = { id: 21, title: "Test", year: 2024, monitored: true };

test("validates the fixture configuration before a request", () => {
  const sonarr = {
    id: "s",
    port: 43201,
    key: "secret",
    pinnedVersion: sonarrVersion,
  };
  const radarr = {
    id: "r",
    port: 43202,
    key: "secret",
    pinnedVersion: radarrVersion,
  };
  expect(() =>
    createLocalDualArrReaders({
      sonarr,
      radarr: { ...radarr, port: sonarr.port },
    }),
  ).toThrow("Invalid isolated dual Arr connection");
  expect(() =>
    createLocalDualArrReaders({
      sonarr: { ...sonarr, pinnedVersion: "latest" },
      radarr,
    }),
  ).toThrow("Invalid isolated dual Arr connection");
});

test("interprets independent media evidence, respecting identity and live permission", async () => {
  let wrongVersion = false;
  let missingData = false;
  const secondSeries = { ...media, id: 22 };
  await using sonarr = await localSource("s", sonarrVersion, (path) => {
    if (path === statusPath)
      return {
        appName: "Sonarr",
        version: wrongVersion ? "1.0.0.1" : sonarrVersion,
      };
    if (path === "/api/v3/series") return [media, secondSeries];
    if (path === queuePath)
      return missingData
        ? undefined
        : queue([{ id: 1, seriesId: 21, episodeId: 8, status: "downloading" }]);
    if (path === "/api/v3/episode?seriesId=21") return [episode(21)];
    if (path === "/api/v3/episode?seriesId=22" && !missingData) return [];
    return undefined;
  });
  await using radarr = await localSource("r", radarrVersion, (path) => {
    if (path === statusPath)
      return { appName: "Radarr", version: radarrVersion };
    if (path === "/api/v3/movie")
      return [
        {
          ...media,
          hasFile: false,
          minimumAvailability: "released",
          digitalRelease: "2024-01-02",
        },
      ];
    if (path === queuePath)
      return missingData
        ? { ...queue([]), totalRecords: 26 }
        : queue([{ id: 1, movieId: 21, status: "downloading" }]);
    return undefined;
  });
  const read = createLocalDualArrReaders({
    sonarr: sonarr.config,
    radarr: radarr.config,
  });
  const controller = new AbortController();
  const allow = { signal: controller.signal, canContinue: async () => true };
  const observed = await read.sonarr.read(allow);
  expect(observed.catalogue.series).toEqual([media, secondSeries]);
  expect(observed.queue).toBe("observed");
  expect(observed.episodes.get(21)).toEqual([
    expect.objectContaining({ inProgress: true }),
  ]);
  expect(observed.episodes.get(22)).toEqual([]);
  const film = await read.radarr.read(allow);
  expect(film.queue).toBe("observed");
  expect(film.films.get(21)).toEqual(
    expect.objectContaining({ inProgress: true, digitalOn: "2024-01-02" }),
  );

  missingData = true;
  const uncertain = await read.sonarr.read(allow);
  expect(uncertain.queue).toBe("unavailable");
  expect(uncertain.episodes.get(21)).toEqual([
    expect.objectContaining({ inProgress: false }),
  ]);
  expect(uncertain.episodes.has(22)).toBe(false);
  expect((await read.radarr.read(allow)).queue).toBe("unavailable");

  wrongVersion = true;
  const before = sonarr.calls.length;
  await expect(read.sonarr.read(allow)).rejects.toThrow(
    "Isolated Arr source unavailable",
  );
  expect(sonarr.calls.slice(before)).toEqual([statusPath]);
  wrongVersion = false;
  const after = sonarr.calls.length;
  let checks = 0;
  await expect(
    read.sonarr.read({ ...allow, canContinue: async () => ++checks === 1 }),
  ).rejects.toThrow("Isolated Arr source unavailable");
  expect(sonarr.calls.slice(after)).toEqual([statusPath]);

  const prior = sonarr.calls.length;
  await expect(
    read.sonarr.read({
      ...allow,
      canContinue: async () => {
        controller.abort();
        return true;
      },
    }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(sonarr.calls).toHaveLength(prior);
});

test("stops ancillary reads when the common deadline expires", async () => {
  const controller = new AbortController();
  await using sonarr = await localSource("s", sonarrVersion, (path) => {
    if (path === statusPath)
      return { appName: "Sonarr", version: sonarrVersion };
    if (path === "/api/v3/series") return [media, { ...media, id: 22 }];
    if (path === queuePath) return queue([]);
    if (path === "/api/v3/episode?seriesId=21") controller.abort();
    return undefined;
  });
  await using radarr = await localSource("r", radarrVersion, () => undefined);
  const read = createLocalDualArrReaders({
    sonarr: sonarr.config,
    radarr: radarr.config,
  });
  expect(
    (
      await read.sonarr.read({
        signal: controller.signal,
        canContinue: async () => true,
      })
    ).episodes.size,
  ).toBe(0);
  expect(sonarr.calls).not.toContain("/api/v3/episode?seriesId=22");
});

test("release evidence is returned only while the exact identity, version and grant still match", async () => {
  let allowed = true;
  let revokeOnResults = false;
  let changeIdentityOnResults = false;
  let filmTmdbId = 42;
  let version = radarrVersion;
  await using sonarr = await localSource("s", sonarrVersion, (path) => {
    if (path === statusPath)
      return { appName: "Sonarr", version: sonarrVersion };
    if (path === "/api/v3/series") return [media];
    if (path === "/api/v3/episode?seriesId=21") return [episode(21)];
    if (path === "/api/v3/release?episodeId=8") return [];
    return undefined;
  });
  await using radarr = await localSource("r", radarrVersion, (path) => {
    if (path === statusPath) return { appName: "Radarr", version };
    if (path === "/api/v3/movie")
      return [{ ...media, hasFile: false, tmdbId: filmTmdbId }];
    if (path === "/api/v3/release?movieId=21") {
      if (revokeOnResults) allowed = false;
      if (changeIdentityOnResults) filmTmdbId = 43;
      return [];
    }
    return undefined;
  });
  const reader = createLocalDualArrReaders({
    sonarr: sonarr.config,
    radarr: radarr.config,
  });
  const admit = {
    signal: new AbortController().signal,
    canContinue: async () => allowed,
  };
  const film = { kind: "film", movieId: 21, tmdbId: 42 } as const;
  const exactEpisode = {
    kind: "episode",
    seriesId: 21,
    episodeId: 8,
    seasonNumber: 1,
    episodeNumber: 2,
  } as const;

  expect(await reader.readReleases(film, admit)).toMatchObject({
    status: "empty",
  });
  expect(await reader.readReleases(exactEpisode, admit)).toMatchObject({
    status: "empty",
  });
  expect(radarr.calls).toEqual([
    statusPath,
    "/api/v3/movie",
    "/api/v3/release?movieId=21",
    statusPath,
    "/api/v3/movie",
  ]);
  expect(sonarr.calls).toEqual([
    statusPath,
    "/api/v3/series",
    "/api/v3/episode?seriesId=21",
    "/api/v3/release?episodeId=8",
    statusPath,
    "/api/v3/series",
    "/api/v3/episode?seriesId=21",
  ]);

  radarr.calls.length = 0;
  version = "1.0.0.1";
  await expect(reader.readReleases(film, admit)).rejects.toThrow(
    "Isolated Arr source unavailable",
  );
  expect(radarr.calls).toEqual([statusPath]);
  radarr.calls.length = 0;
  version = radarrVersion;
  filmTmdbId = 43;
  await expect(reader.readReleases(film, admit)).rejects.toThrow(
    "Isolated release target unavailable",
  );
  expect(radarr.calls).toEqual([statusPath, "/api/v3/movie"]);
  radarr.calls.length = 0;
  filmTmdbId = 42;
  changeIdentityOnResults = true;
  await expect(
    reader.readReleases({ kind: "film", movieId: 21 }, admit),
  ).rejects.toThrow("Isolated release target unavailable");
  expect(radarr.calls).toEqual([
    statusPath,
    "/api/v3/movie",
    "/api/v3/release?movieId=21",
    statusPath,
    "/api/v3/movie",
  ]);
  radarr.calls.length = 0;
  changeIdentityOnResults = false;
  filmTmdbId = 42;
  revokeOnResults = true;
  await expect(reader.readReleases(film, admit)).rejects.toThrow(
    "Isolated Arr source unavailable",
  );
  expect(radarr.calls).toEqual([
    statusPath,
    "/api/v3/movie",
    "/api/v3/release?movieId=21",
  ]);
  radarr.calls.length = 0;
  await expect(reader.readReleases(film, admit)).rejects.toThrow(
    "Isolated Arr source unavailable",
  );
  expect(radarr.calls).toEqual([]);
});
