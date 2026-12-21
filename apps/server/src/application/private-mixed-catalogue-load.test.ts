import { expect, test } from "vitest";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createVerifiedPrivateWebCatalogue,
  createVerifiedPrivateSonarrEpisodeReader,
  createVerifiedRadarrStreamProbe,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import {
  privateMixedCatalogueRequest,
  projectPrivateMixedCatalogue,
} from "./private-mixed-catalogue.js";

const address = "10.8.4.2";
const inputs = {
  sonarr: {
    kind: "Sonarr",
    instanceId: "arr-00000000-0000-0000-0000-000000000001",
    storedBaseUrl: "https://sonarr.lan:9443/arr",
    addresses: [address],
  },
  radarr: {
    kind: "Radarr",
    instanceId: "arr-00000000-0000-0000-0000-000000000002",
    storedBaseUrl: "https://radarr.lan:9444/arr",
    addresses: [address],
  },
} as const;

test.each([
  "available",
  "offline-radarr",
  "revoked-radarr",
  "offline-sonarr",
] as const)(
  "projects only authorized observations from the mixed load fixture: %s",
  async (mode) => {
    const claims = { sonarr: true, radarr: true };
    const seen: string[] = [];
    const connect: VerifiedArrConnect = async ({ identity, port }) => {
      if (
        (mode === "offline-radarr" && identity === "radarr.lan") ||
        (mode === "offline-sonarr" && identity === "sonarr.lan")
      )
        throw new Error("Fixture peer unavailable");
      return {
        peer: () => ({
          address,
          port,
          tls: { identity, authorized: true, protocol: "TLSv1.3" },
        }),
        close: () => undefined,
        async exchange(request) {
          expect(identity).toBe("sonarr.lan");
          seen.push(request.path);
          const episodeRequest =
            /^\/arr\/api\/v3\/episode\?seriesId=(\d+)$/u.exec(request.path);
          if (episodeRequest) {
            const id = Number(episodeRequest[1]);
            expect(id).toBeGreaterThanOrEqual(1);
            expect(id).toBeLessThanOrEqual(100);
            const body = Buffer.from(
              JSON.stringify(
                Array.from({ length: 500 }, (_, i) => ({
                  id: (id - 1) * 500 + i + 1,
                  seriesId: id,
                  seasonNumber: Math.floor(i / 100) + 1,
                  episodeNumber: (i % 100) + 1,
                  title: "Synthetic " + i,
                  ...(i % 5 === 0 ? {} : { hasFile: i % 2 === 0 }),
                })),
              ),
            );
            expect(body.byteLength).toBeLessThan(1024 * 1024);
            return { status: 200, contentType: "application/json", body };
          }
          expect(request.path).toBe("/arr/api/v3/series");
          return {
            status: 200,
            contentType: "application/json",
            body: Buffer.from(
              JSON.stringify(
                Array.from({ length: 100 }, (_, i) => ({
                  id: i + 1,
                  title: "Series " + String(i + 1).padStart(3, "0"),
                  year: 2026,
                  monitored: true,
                  ...(i % 5 === 0
                    ? {}
                    : { statistics: { episodeFileCount: i % 2 } }),
                })),
              ),
            ),
          };
        },
        async exchangeMovieStream(request, signal, receive) {
          signal.throwIfAborted();
          expect(identity).toBe("radarr.lan");
          seen.push(request.path);
          return receive(
            (async function* () {
              yield Buffer.from("[");
              for (let i = 1; i <= 10_000; i++) {
                if (i === 501 && mode === "revoked-radarr")
                  claims.radarr = false;
                yield Buffer.from(
                  (i === 1 ? "" : ",") +
                    JSON.stringify({
                      id: i,
                      title: "Film " + String(i).padStart(5, "0"),
                      year: 2026,
                      monitored: true,
                      hasFile: i % 2 === 0,
                      unprojected: "x".repeat(150),
                    }),
                );
              }
              yield Buffer.from("]");
            })(),
            "application/json",
          );
        },
      };
    };
    const options = {
      connect,
      admit: createArrPrivateTargetPolicy(
        Object.values(inputs).map(
          ({ instanceId, storedBaseUrl, addresses }) => ({
            instanceId,
            baseUrl: storedBaseUrl,
            addresses,
          }),
        ),
      ),
      readKey: async () => Buffer.from("synthetic-key-for-fixture"),
    };
    const permit = (kind: keyof typeof claims) => ({
      signal: new AbortController().signal,
      canContinue: async () => claims[kind],
    });
    const [series, movies] = await Promise.all([
      createVerifiedPrivateWebCatalogue(options)(
        inputs.sonarr,
        permit("sonarr"),
      ),
      createVerifiedRadarrStreamProbe(options)(inputs.radarr, permit("radarr")),
    ]);
    const result = projectPrivateMixedCatalogue(
      { seriesPage: 1, filmsPage: 500 },
      series && "kind" in series && series.kind === "sonarr"
        ? { state: "observed", catalogue: series }
        : { state: "unavailable" },
      movies.state === "movies-streamed"
        ? {
            state: "observed",
            catalogue: { kind: "radarr", library: { movies: movies.movies } },
          }
        : { state: "unavailable" },
    );
    expect(result.state).toBe(mode === "available" ? "observed" : "partial");
    if (mode === "offline-sonarr")
      expect(result.series).toEqual({ state: "unavailable" });
    else
      expect(result.series).toMatchObject({
        state: "observed",
        totalMatches: 100,
        fileCounts: { none: 40, reported: 40, unknown: 20 },
      });
    if (mode === "offline-radarr" || mode === "revoked-radarr")
      expect(result.films).toEqual({ state: "unavailable" });
    else
      expect(result.films).toMatchObject({
        state: "observed",
        totalMatches: 10_000,
        page: 500,
        nextPage: null,
        rows: expect.arrayContaining([
          expect.objectContaining({ title: "Film 10000" }),
        ]),
        fileCounts: { none: 5000, reported: 5000, unknown: 0 },
      });
    expect(seen.sort()).toEqual([
      ...(mode === "offline-radarr" ? [] : ["/arr/api/v3/movie"]),
      ...(mode === "offline-sonarr" ? [] : ["/arr/api/v3/series"]),
    ]);
    if (series && "kind" in series && series.kind === "sonarr") {
      const readEpisodes = createVerifiedPrivateSonarrEpisodeReader(options);
      let total = 0;
      let unknown = 0;
      const start = seen.length;
      const expectedPaths: string[] = [];
      for (const { id } of series.library.series) {
        expectedPaths.push("/arr/api/v3/episode?seriesId=" + id);
        const episodes = await readEpisodes(
          inputs.sonarr,
          permit("sonarr"),
          id,
        );
        expect(episodes).toHaveLength(500);
        total += episodes?.length ?? 0;
        unknown +=
          episodes?.filter((episode) => episode.hasFile === null).length ?? 0;
      }
      expect(total).toBe(50_000);
      expect(unknown).toBe(10_000);
      expect(seen.slice(start)).toEqual(expectedPaths);
      claims.sonarr = false;
      expect(await readEpisodes(inputs.sonarr, permit("sonarr"), 1)).toBeNull();
      expect(seen.slice(start)).toEqual(expectedPaths);
    }
    expect(
      privateMixedCatalogueRequest.safeParse({
        sonarrSource: inputs.sonarr.instanceId,
        radarrSource: inputs.radarr.instanceId,
        filmsPage: 500,
      }).success,
    ).toBe(false);
  },
);
