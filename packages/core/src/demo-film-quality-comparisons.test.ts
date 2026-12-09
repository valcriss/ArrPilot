import { expect, test } from "vitest";
import {
  projectDemoFilmQualityComparisons,
  readDemoFilmQualityComparisons,
} from "./demo-film-quality-comparisons.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoFilmQuality } from "./demo-film-quality.js";

const film = {
  id: 8,
  title: "Test",
  year: 2020,
  monitored: true,
  hasFile: true as const,
};
const east = {
  kind: "radarr",
  source: "east",
  canonicalId: 31,
  media: film,
} as const;
const west = { ...east, source: "west", media: { ...film, id: 9 } } as const;
const readable = new Set(["east", "west"]);
const quality: DemoFilmQuality[] = [east, west].map(({ source, media }) => ({
  source,
  film: media,
  state: "unknown",
  observed: null,
  target: 2160,
}));

test("compares eligible copies by confirmed work and scoped local references", () => {
  const match = projectDemoFilmQualityComparisons(
    [east, west],
    quality,
    readable,
  );
  expect(match).toEqual([
    {
      tmdbId: 31,
      copies: [
        { source: "east", filmId: 8 },
        { source: "west", filmId: 9 },
      ],
    },
  ]);
  expect(readDemoFilmQualityComparisons(match, quality)).toEqual(match);
  expect(
    projectDemoFilmQualityComparisons([east, west], quality, new Set(["east"])),
  ).toEqual([]);
  expect(
    projectDemoFilmQualityComparisons(
      [east, west],
      quality.slice(0, 1),
      readable,
    ),
  ).toEqual([]);
  for (const pair of [
    [east, { ...west, canonicalId: 32, media: film }],
    [east, { ...west, media: { ...film, hasFile: false } }],
    [east, { ...west, canonicalId: undefined }],
    [
      { ...east, imdbId: "tt1234567" },
      { ...west, imdbId: "tt7654321" },
    ],
    [east, west, { ...west, media: { ...film, id: 10 } }],
  ]) {
    // Drop missing canonicalId explicitly under exactOptionalPropertyTypes.
    const normalized = pair.map(({ canonicalId, ...copy }): DemoWorkCopy =>
      canonicalId === undefined ? copy : { ...copy, canonicalId },
    );
    expect(
      projectDemoFilmQualityComparisons(normalized, quality, readable),
    ).toEqual([]);
  }
  for (const malformed of [
    null,
    [null],
    [{ tmdbId: 0, copies: [] }],
    [
      {
        tmdbId: 31,
        copies: [
          { source: "east", filmId: 8 },
          { source: "east", filmId: 8 },
        ],
      },
    ],
    [
      {
        tmdbId: 31,
        copies: [
          { source: "east", filmId: 8 },
          { source: "hidden", filmId: 9 },
        ],
      },
    ],
    [...match, ...match],
    [match[0], { ...match[0], tmdbId: 45 }],
  ])
    expect(readDemoFilmQualityComparisons(malformed, quality)).toBeNull();
});
