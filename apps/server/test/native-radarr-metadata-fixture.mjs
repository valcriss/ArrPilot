import { createServer } from "node:https";
import { once } from "node:events";

// Fictional only; contract from Radarr v7.0.3.10918 SkyHookProxy,
// MovieResource, RatingResource and RadarrCloudRequestBuilder.
export const metadataHost = "api.radarr.video";
export const fictionalMovies = Object.freeze([
  Object.freeze({
    tmdbId: 2000000101,
    title: "The Paper Coast",
    mode: "unmonitored",
  }),
  Object.freeze({
    tmdbId: 2000000102,
    title: "The Cardboard Lighthouse",
    mode: "manual-later",
  }),
  Object.freeze({
    tmdbId: 2000000103,
    title: "The Glass Ferry",
    mode: "monitor-only",
  }),
  Object.freeze({
    tmdbId: 2000000104,
    title: "The Fictional Horizon",
    mode: "automatic-search",
  }),
]);
export const fictionalBatchMovies = Object.freeze([
  Object.freeze({
    tmdbId: 2000000105,
    title: "The Lantern Archive",
    mode: "unmonitored",
  }),
  Object.freeze({
    tmdbId: 2000000106,
    title: "The Ink Harbor",
    mode: "monitor-only",
  }),
  Object.freeze({
    tmdbId: 2000000107,
    title: "The Painted Atlas",
    mode: "unmonitored",
  }),
]);
const allFictionalMovies = [...fictionalMovies, ...fictionalBatchMovies];
export function metadataPath(tmdbId) {
  return "/v1/movie/" + tmdbId;
}
export function makeSyntheticRadarrMetadata(tmdbId) {
  const film = allFictionalMovies.find((row) => row.tmdbId === tmdbId);
  if (!film) throw Error("Unknown synthetic movie");
  const future = film.mode === "manual-later";
  return {
    tmdbId: film.tmdbId,
    title: film.title,
    originalTitle: film.title,
    titleSlug: film.title.toLowerCase().replaceAll(" ", "-"),
    overview: "An entirely invented compatibility fixture.",
    originalLanguage: "en",
    runtime: 92,
    year: future ? 2099 : 2020,
    inCinema: future ? "2099-01-03T00:00:00Z" : "2020-01-03T00:00:00Z",
    digitalRelease: future ? null : "2020-04-03T00:00:00Z",
    ratings: [{ count: 10, value: 7 }],
    alternativeTitles: [],
    translations: [],
    certifications: [],
    images: [],
    genres: ["Drama"],
    keywords: [],
    credits: { cast: [], crew: [] },
    recommendations: [],
  };
}

/** HTTPS only, exact phantom TMDB paths, no forwarding. */
export async function startSyntheticRadarrMetadata({ key, cert, port = 443 }) {
  const paths = new Map(
    allFictionalMovies.map((row) => [metadataPath(row.tmdbId), row.tmdbId]),
  );
  const journal = [];
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      const boundPort = server.address().port;
      const host =
        boundPort === 443 ? metadataHost : metadataHost + ":" + boundPort;
      const id = paths.get(req.url);
      const valid =
        req.method === "GET" && req.headers.host === host && id !== undefined;
      journal.push(valid ? id : "refused");
      res.writeHead(valid ? 200 : 404, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(valid ? makeSyntheticRadarrMetadata(id) : {}));
    },
  );
  const ready = once(server, "listening");
  server.listen(port, "127.0.0.1");
  await ready;
  return {
    port: server.address().port,
    requestKinds: () => [...journal],
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
