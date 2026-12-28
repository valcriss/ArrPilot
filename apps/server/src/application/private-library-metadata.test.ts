import { expect, test } from "vitest";
import {
  parseLibraryGenres,
  readLibraryRowMetadata,
  projectDeclaredSeriesCoverage,
} from "./private-library-metadata.js";
test("genres are closed, deduplicated and never return arbitrary source labels", () => {
  expect(
    parseLibraryGenres([
      " Action ",
      "action",
      "Science Fiction",
      "Sci-Fi",
      "WEIRD PRIVATE LABEL",
      "animation",
    ]),
  ).toEqual(["action", "animation", "science-fiction", "other"]);
  expect(parseLibraryGenres([])).toEqual([]);
  for (const raw of [
    null,
    undefined,
    [""],
    ["a".repeat(65)],
    ["\u0000bad"],
    ["action", 42],
    Array(33).fill("Drama"),
  ])
    expect(parseLibraryGenres(raw)).toBeUndefined();
  expect(
    JSON.stringify(
      readLibraryRowMetadata(
        {
          genres: ["/private/path"],
          statistics: {
            episodeFileCount: 2,
            sizeOnDisk: 123,
            secret: "PRIVATE",
          },
        },
        "sonarr",
      ),
    ),
  ).toBe('{"genreKeys":["other"],"reportedSeriesBytes":123}');
});
test("Sonarr size is a declared exact integer with compatible file count; unknown or contradictory remains absent", () => {
  for (const statistics of [
    { episodeFileCount: 2, sizeOnDisk: 0 },
    { episodeFileCount: 0, sizeOnDisk: 1 },
    { episodeFileCount: 1, sizeOnDisk: -1 },
    { episodeFileCount: 1, sizeOnDisk: Number.MAX_SAFE_INTEGER + 1 },
    { sizeOnDisk: 12 },
    { episodeFileCount: 1, sizeOnDisk: "12" },
  ])
    expect(readLibraryRowMetadata({ statistics }, "sonarr")).toEqual({});
  expect(
    readLibraryRowMetadata(
      { statistics: { episodeFileCount: 0, sizeOnDisk: 0 } },
      "sonarr",
    ),
  ).toEqual({ reportedSeriesBytes: 0 });
  expect(
    readLibraryRowMetadata(
      {
        statistics: {
          episodeFileCount: 1,
          sizeOnDisk: Number.MAX_SAFE_INTEGER,
        },
      },
      "sonarr",
    ),
  ).toEqual({ reportedSeriesBytes: Number.MAX_SAFE_INTEGER });
  expect(
    readLibraryRowMetadata(
      { statistics: { episodeFileCount: 1, sizeOnDisk: 10 } },
      "radarr",
    ),
  ).toEqual({});
});

test("explicit positive integer runtime is distinct from file or series statistics", () => {
  expect(readLibraryRowMetadata({ runtime: 42 }, "sonarr")).toEqual({
    runtimeMinutes: 42,
  });
  expect(readLibraryRowMetadata({ runtime: 90 }, "radarr")).toEqual({
    runtimeMinutes: 90,
  });
  for (const runtime of [null, 0, -1, 0.5, 1441, "90", Infinity])
    expect(
      readLibraryRowMetadata({ runtime, movieFile: { runtime: 90 } }, "radarr"),
    ).toEqual({});
});

test("optional native director, cast and tag/profile IDs reject non-metadata labels", () => {
  expect(
    readLibraryRowMetadata(
      {
        director: "Jeanne Durand",
        cast: ["Marie A"],
        tags: [1, 2],
        qualityProfileId: 3,
      },
      "radarr",
    ),
  ).toEqual({
    director: "Jeanne Durand",
    cast: ["Marie A"],
    tagIds: [1, 2],
    qualityProfileId: 3,
  });
  expect(
    readLibraryRowMetadata(
      {
        director: "/mnt/private",
        cast: ["https://private"],
        tags: [1, 1],
        qualityProfileId: 0,
      },
      "radarr",
    ),
  ).toEqual({});
});

test("Sonarr structure retains only bounded explicit season numbers and total episode declarations", () => {
  const raw = {
    statistics: { totalEpisodeCount: 20, episodeFileCount: 17 },
    seasons: [
      { seasonNumber: 2, monitored: false },
      { seasonNumber: 0 },
      { seasonNumber: 1 },
    ],
  };
  expect(readLibraryRowMetadata(raw, "sonarr").seriesStructure).toEqual({
    declaredTotalEpisodes: 20,
    seasonNumbers: [0, 1, 2],
  });
  expect(readLibraryRowMetadata(raw, "radarr").seriesStructure).toBeUndefined();
  expect(
    readLibraryRowMetadata(
      { ...raw, seasons: [{ seasonNumber: 1 }, { seasonNumber: 1 }] },
      "sonarr",
    ).seriesStructure,
  ).toEqual({ declaredTotalEpisodes: 20, seasonNumbers: null });
  expect(
    readLibraryRowMetadata(
      {
        statistics: { totalEpisodeCount: -1 },
        seasons: [{ seasonNumber: -1 }],
      },
      "sonarr",
    ).seriesStructure,
  ).toBeUndefined();
  expect(
    readLibraryRowMetadata({ seasons: [] }, "sonarr").seriesStructure,
  ).toEqual({ declaredTotalEpisodes: null, seasonNumbers: [] });
  expect([
    projectDeclaredSeriesCoverage(20, 17),
    projectDeclaredSeriesCoverage(20, 20),
    projectDeclaredSeriesCoverage(0, 0),
    projectDeclaredSeriesCoverage(20, 21),
    projectDeclaredSeriesCoverage(null, 17),
    projectDeclaredSeriesCoverage(20, null),
  ]).toEqual(["below", "equal", "empty", "unknown", "unknown", "unknown"]);
});
