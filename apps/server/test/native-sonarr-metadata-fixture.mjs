import { createServer } from "node:https";
import { once } from "node:events";

// Synthetic schema derived from Sonarr v4.0.20.3014 SkyHook ShowResource,
// SeasonResource, EpisodeResource and SkyHookProxy.MapSeries/MapEpisode.
// No fixture values are taken from a real catalogue.
export const fictionalTvdbId = 2000000911;
export const batchFictionalTvdbIds = Object.freeze([
  2000001011, 2000001111, 2000001211,
]);
export const additionBatchFictionalTvdbIds = Object.freeze([
  2000001311, 2000001411, 2000001511,
]);
export const fictionalSeriesTitle = "The Paper Observatory";
export const metadataHost = "skyhook.sonarr.tv";
export const metadataPath = "/v1/tvdb/shows/en/" + fictionalTvdbId;

export function makeSyntheticSonarrMetadata({
  newSeason = false,
  tvdbId = fictionalTvdbId,
} = {}) {
  if (
    tvdbId !== fictionalTvdbId &&
    !batchFictionalTvdbIds.includes(tvdbId) &&
    !additionBatchFictionalTvdbIds.includes(tvdbId)
  )
    throw Error("Unknown fictional series");
  if (tvdbId !== fictionalTvdbId) newSeason = false;
  const numbers = newSeason ? [0, 1, 2, 3] : [0, 1, 2];
  return {
    tvdbId,
    title:
      tvdbId === fictionalTvdbId
        ? fictionalSeriesTitle
        : "Fixture series " + tvdbId,
    slug:
      tvdbId === fictionalTvdbId
        ? "the-paper-observatory-fixture"
        : "fictional-monitoring-" + tvdbId,
    overview: "An entirely fictional compatibility test show.",
    firstAired: "2020-01-03",
    status: "continuing",
    runtime: 42,
    network: "Fixture Network",
    originalLanguage: "eng",
    malIds: [],
    aniListIds: [],
    actors: [],
    genres: ["Drama"],
    images: [],
    seasons: numbers.map((seasonNumber) => ({
      seasonNumber,
      images: [],
    })),
    episodes: numbers.map((seasonNumber) => ({
      tvdbId: tvdbId + 10 + seasonNumber,
      seasonNumber,
      episodeNumber: 1,
      title: "Synthetic episode " + seasonNumber,
      airDate: "2020-01-03",
      airDateUtc: "2020-01-03T20:00:00Z",
      runtime: 42,
      overview: "Fixture only.",
    })),
  };
}

/** HTTPS only, exact phantom TVDB request, no upstream or forwarding. */
export async function startSyntheticSonarrMetadata({
  key,
  cert,
  port = 443,
  includeBatchSeries = false,
}) {
  let phase = false;
  const journal = [];
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      const boundPort = server.address().port;
      const expectedHost =
        boundPort === 443 ? metadataHost : metadataHost + ":" + boundPort;
      const seriesId =
        req.url === metadataPath
          ? fictionalTvdbId
          : includeBatchSeries
            ? [...batchFictionalTvdbIds, ...additionBatchFictionalTvdbIds].find(
                (id) => req.url === "/v1/tvdb/shows/en/" + id,
              )
            : undefined;
      const valid =
        req.method === "GET" &&
        req.headers.host === expectedHost &&
        seriesId !== undefined;
      journal.push(
        valid
          ? seriesId === fictionalTvdbId
            ? phase
              ? "new-season"
              : "initial"
            : "batch-series"
          : "refused",
      );
      if (!valid) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end("{}");
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify(
          makeSyntheticSonarrMetadata({ newSeason: phase, tvdbId: seriesId }),
        ),
      );
    },
  );
  const ready = once(server, "listening");
  server.listen(port, "127.0.0.1");
  await ready;
  return {
    // When port=0 is used in the unit test, the actual port is supplied below.
    port: server.address().port,
    requestKinds: () => [...journal],
    revealNextSeason: () => {
      phase = true;
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
