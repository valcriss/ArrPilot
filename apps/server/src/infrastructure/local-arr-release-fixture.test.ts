import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { createLocalArrReleaseFixture } from "./local-arr-read-fixture.js";

const key = "public-fixture-key";
const targetFilm = { kind: "film", movieId: 7, tmdbId: 21 } as const;
const targetEpisode = {
  kind: "episode",
  episodeId: 3,
  seriesId: 9,
  seasonNumber: 1,
  episodeNumber: 4,
} as const;
const row = {
  approved: true,
  rejected: false,
  temporarilyRejected: false,
  downloadAllowed: true,
  customFormatScore: -3,
  size: 10,
  quality: { quality: { id: 8 } },
  rejections: [],
  downloadUrl: "https://example.invalid/private",
  guid: "private-guid",
  title: "not returned",
};
const mapped = {
  ...row,
  mappedSeriesId: 9,
  mappedSeasonNumber: 1,
  mappedEpisodeNumbers: [4],
  fullSeason: false,
};

test("reads only exact film and episode paths, with no links or selection references", async () => {
  const calls: unknown[] = [];
  const server = createServer((req, res) => {
    calls.push([req.method, req.url, req.headers["x-api-key"]]);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify(
        req.url?.includes("movieId")
          ? [
              { ...row, mappedMovieId: 7, tmdbId: 21 },
              { ...row, mappedMovieId: 7, tmdbId: 99 },
            ]
          : [
              mapped,
              {
                ...mapped,
                mappedEpisodeNumbers: [4, 5],
                temporarilyRejected: true,
                rejections: ["private upstream rejection"],
              },
              { ...mapped, mappedSeasonNumber: 2 },
              { ...mapped, approved: false, rejected: true },
              { ...mapped, downloadAllowed: false },
            ],
      ),
    );
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const options = { port: (server.address() as AddressInfo).port, key };
    const movie = await createLocalArrReleaseFixture(targetFilm, options)();
    const episode = await createLocalArrReleaseFixture(
      targetEpisode,
      options,
    )();
    expect(movie).toEqual({
      status: "partial",
      omitted: 1,
      rows: [
        {
          rank: 1,
          scope: "film",
          decision: "approved",
          qualityId: 8,
          sizeBytes: 10,
          customFormatScore: -3,
          rejectionCount: 0,
        },
      ],
    });
    expect(
      episode.rows.map(({ rank, scope, decision }) => [rank, scope, decision]),
    ).toEqual([
      [1, "episode", "approved"],
      [2, "pack", "temporary"],
      [4, "episode", "rejected"],
      [5, "episode", "unverified"],
    ]);
    expect(episode.omitted).toBe(1);
    expect(JSON.stringify({ movie, episode })).not.toMatch(
      /https|guid|private|reviewRef/iu,
    );
    expect(() =>
      createLocalArrReleaseFixture({ ...targetFilm, movieId: 0 }, options),
    ).toThrow();
    expect(calls).toEqual([
      ["GET", "/api/v3/release?movieId=7", key],
      ["GET", "/api/v3/release?episodeId=3", key],
    ]);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("distinguishes empty, unverified, malformed, and unavailable", async () => {
  let payload: unknown = [];
  let status = 200;
  const server = createServer((_req, res) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const get = createLocalArrReleaseFixture(targetFilm, {
      port: (server.address() as AddressInfo).port,
      key,
    });
    expect(await get()).toEqual({ status: "empty", rows: [], omitted: 0 });
    payload = [null];
    expect(await get()).toEqual({ status: "partial", rows: [], omitted: 1 });
    payload = Array(121).fill(row);
    await expect(get()).rejects.toThrow(
      "Local fixture release search unavailable",
    );
    status = 503;
    payload = [];
    await expect(get()).rejects.toThrow(
      "Local fixture release search unavailable",
    );
    await expect(get(AbortSignal.abort())).rejects.toThrow(
      "Local fixture release search unavailable",
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
