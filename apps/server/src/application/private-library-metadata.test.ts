import { expect, test } from "vitest";
import {
  parseLibraryGenres,
  readLibraryRowMetadata,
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
