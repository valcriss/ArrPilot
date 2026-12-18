import { summarizePrivateSonarrSeasons } from "./private-sonarr-season-coverage.js";
import { expect, test } from "vitest";
import {
  privateEpisodePageInput,
  projectPrivateEpisodePage,
} from "./local-mcp-private-episode-page.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const episodeRef = "eps_" + "a".repeat(43);
const unknowns = {
  title: null,
  monitored: null,
  hasFile: null,
  airDate: null,
  airDateUtc: null,
};

test("lists observed seasons, separates specials and paginates at 20", () => {
  const rows = [
    { ...unknowns, seasonNumber: 0, episodeNumber: 1 },
    ...Array.from({ length: 21 }, (_, i) => ({
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: i + 1,
    })),
  ];
  const query = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 1,
  });
  const coverage = summarizePrivateSonarrSeasons(rows, 0);
  const first = projectPrivateEpisodePage(rows, query, coverage, 0);
  expect(first).toMatchObject({
    state: "observed",
    totalMatches: 21,
    seasons: [0, 1],
    nextPage: 2,
  });
  if (first.state !== "observed") throw Error("missing results");
  expect(first.rows).toHaveLength(20);
  expect(
    projectPrivateEpisodePage(rows, { ...query, page: 2 }, coverage, 0),
  ).toMatchObject({
    rows: [{ ...unknowns, seasonNumber: 1, episodeNumber: 21 }],
    nextPage: null,
  });
  expect(
    projectPrivateEpisodePage(rows, { ...query, season: 0 }, coverage, 0),
  ).toMatchObject({
    rows: [{ ...unknowns, seasonNumber: 0, episodeNumber: 1 }],
    totalMatches: 1,
  });
  expect(
    projectPrivateEpisodePage(rows, { ...query, season: 2 }, coverage, 0),
  ).toMatchObject({
    state: "observed",
    totalMatches: 0,
    rows: [],
  });
});

test("counts aired, future and unknown states without turning incomplete information into missing files", () => {
  const asOf = Date.parse("2026-12-17T12:00:00Z");
  const rows = [
    { ...unknowns, seasonNumber: 1, episodeNumber: 1, hasFile: true },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: false,
      airDateUtc: "2026-12-17T12:00:00Z",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 3,
      hasFile: false,
      airDateUtc: "2026-12-17T12:00:01Z",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 4,
      hasFile: false,
      airDate: "2026-12-17",
    },
    {
      ...unknowns,
      seasonNumber: 1,
      episodeNumber: 5,
      airDateUtc: "2026-12-16T12:00:00Z",
    },
    { ...unknowns, seasonNumber: 0, episodeNumber: 1, hasFile: true },
  ];
  const coverage = summarizePrivateSonarrSeasons(rows, asOf);
  expect(coverage).toEqual([
    {
      seasonNumber: 0,
      total: 1,
      reported: 1,
      noFileAired: 0,
      noFileFuture: 0,
      noFileDateUnknown: 0,
      unknown: 0,
    },
    {
      seasonNumber: 1,
      total: 5,
      reported: 1,
      noFileAired: 1,
      noFileFuture: 1,
      noFileDateUnknown: 1,
      unknown: 1,
    },
  ]);
  const query = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 0,
  });
  expect(projectPrivateEpisodePage(rows, query, coverage, asOf)).toMatchObject({
    totalMatches: 1,
    seasonCoverage: coverage,
  });
  for (const [availability, number] of [
    ["reported", 1],
    ["noFileAired", 2],
    ["noFileFuture", 3],
    ["noFileDateUnknown", 4],
    ["unknown", 5],
  ] as const) {
    expect(
      projectPrivateEpisodePage(
        rows,
        { ...query, season: 1, availability },
        coverage,
        asOf,
      ),
    ).toMatchObject({
      totalMatches: 1,
      nextPage: null,
      rows: [{ episodeNumber: number }],
      seasonCoverage: coverage,
    });
  }
  expect(
    projectPrivateEpisodePage(
      rows,
      { ...query, availability: "noFileAired" },
      coverage,
      asOf,
    ),
  ).toMatchObject({ totalMatches: 0, rows: [] });
});

test("rejects raw selectors, arbitrary paths and pages outside the ceiling", () => {
  for (const fields of [
    { episodeRef: "21" },
    { seriesId: 21 },
    { availability: "expected-missing" },
    { url: "https://fixture.invalid" },
    { season: -1 },
    { page: 76 },
  ]) {
    expect(
      privateEpisodePageInput.safeParse({ source, episodeRef, ...fields })
        .success,
    ).toBe(false);
  }
});

test("the availability filter applies before pagination and leaves the full coverage intact", () => {
  const observedAt = Date.parse("2026-12-17T12:00:00Z");
  const rows = Array.from({ length: 42 }, (_, i) => ({
    ...unknowns,
    seasonNumber: 1,
    episodeNumber: i + 1,
    hasFile: i % 2 === 0,
    airDateUtc: "2026-12-16T12:00:00Z",
  }));
  const coverage = summarizePrivateSonarrSeasons(rows, observedAt);
  const input = privateEpisodePageInput.parse({
    source,
    episodeRef,
    season: 1,
    availability: "noFileAired",
  });
  const first = projectPrivateEpisodePage(rows, input, coverage, observedAt);
  expect(first).toMatchObject({
    nextPage: 2,
    totalMatches: 21,
    seasonCoverage: [{ total: 42, reported: 21, noFileAired: 21 }],
  });
  if (first.state !== "observed") throw Error("missing results");
  expect(first.rows.map(({ episodeNumber }) => episodeNumber)).toEqual(
    Array.from({ length: 20 }, (_, i) => 2 * (i + 1)),
  );
  expect(
    projectPrivateEpisodePage(
      rows,
      { ...input, page: 2 },
      coverage,
      observedAt,
    ),
  ).toMatchObject({ rows: [{ episodeNumber: 42 }], nextPage: null });
});
