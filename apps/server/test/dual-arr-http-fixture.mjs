import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

/** Two disposable loopback HTTP sources, never a production connector. */
export async function startDualArrHttpFixture({
  populated = false,
  observe = false,
  expandedReleases = false,
} = {}) {
  const versions = { Sonarr: "4.0.20.3014", Radarr: "7.0.3.10918" };
  const id = 21;
  const series = { id, title: "Série fictive", year: 2024, monitored: true };
  const movie = {
    id,
    title: "Film fictif",
    year: 2024,
    monitored: true,
    hasFile: false,
  };
  const candidate = {
    approved: true,
    temporarilyRejected: false,
    rejected: false,
    downloadAllowed: true,
    quality: { quality: { id: 8 } },
    size: 125_000_000,
    customFormatScore: 18,
    rejections: [],
    guid: "not-an-action-reference",
    downloadUrl: "https://example.invalid/fixture-only",
  };
  const vendors = [];
  let identityChange;
  async function vendor(name) {
    const isSonarr = name === "Sonarr";
    const key = randomBytes(24).toString("base64url");
    const requests = [];
    const server = createServer((request, response) => {
      if (observe)
        requests.push([
          request.method,
          request.url,
          request.headers["x-api-key"],
        ]);
      if (request.method !== "GET" || request.headers["x-api-key"] !== key) {
        response.writeHead(401).end();
        return;
      }
      let payload;
      switch (request.url) {
        case "/compat/api/v3/system/status":
          payload = {
            appName: isSonarr && identityChange === "kind" ? "Radarr" : name,
            version:
              isSonarr && identityChange === "version"
                ? "0.0.0.1"
                : versions[name],
          };
          break;
        case "/compat/api/v3/series":
          if (isSonarr && identityChange === undefined)
            payload = populated ? [series] : [];
          break;
        case "/compat/api/v3/movie":
          if (!isSonarr)
            payload = populated
              ? [
                  {
                    ...movie,
                    tmdbId: 42,
                    minimumAvailability: "released",
                    digitalRelease: "2024-01-02",
                  },
                ]
              : [];
          break;
        case "/compat/api/v3/episode?seriesId=21":
          if (isSonarr && identityChange === undefined)
            payload = [
              {
                id: 8,
                seriesId: id,
                seasonNumber: 1,
                episodeNumber: 1,
                monitored: true,
                hasFile: false,
                airDate: "2024-01-02",
              },
            ];
          break;
        case "/compat/api/v3/release?episodeId=8":
          if (isSonarr && populated && identityChange === undefined) {
            const episode = {
              ...candidate,
              mappedSeriesId: id,
              mappedSeasonNumber: 1,
            };
            payload = [
              { ...episode, fullSeason: false, mappedEpisodeNumbers: [1] },
              {
                ...episode,
                fullSeason: true,
                mappedEpisodeNumbers: [1, 2],
                rejected: true,
              },
              { ...episode, fullSeason: false, mappedEpisodeNumbers: [2] },
              ...Array.from({ length: expandedReleases ? 10 : 0 }, (_, i) => ({
                ...episode,
                fullSeason: false,
                mappedEpisodeNumbers: [1],
                approved: false,
                size: episode.size + i + 1,
              })),
            ];
          }
          break;
        case "/compat/api/v3/release?movieId=21":
          if (!isSonarr && populated)
            payload = [{ ...candidate, mappedMovieId: id, tmdbId: 42 }];
          break;
        case "/compat/api/v3/queue?page=1&pageSize=25":
          if (!isSonarr || identityChange === undefined)
            payload = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
          break;
      }
      response
        .writeHead(payload === undefined ? 404 : 200, {
          "Content-Type": "application/json",
          Connection: "close",
        })
        .end(JSON.stringify(payload ?? null));
    });
    const stop = async () => {
      if (server.listening)
        await new Promise((resolve) => server.close(resolve));
    };
    vendors.push(stop);
    const ready = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await ready;
    return {
      config: {
        port: server.address().port,
        key,
        basePath: "/compat",
        pinnedVersion: versions[name],
      },
      requests,
      stop,
    };
  }
  const close = () => Promise.all(vendors.map((stop) => stop()));
  try {
    const sonarr = await vendor("Sonarr");
    const radarr = await vendor("Radarr");
    return {
      sonarr,
      radarr,
      close,
      populate: async () => {
        populated = true;
        return { series: { series: [series] }, movies: { movies: [movie] } };
      },
      changeSonarrIdentity: (change) => {
        identityChange = change;
        return () => {
          identityChange = undefined;
        };
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
