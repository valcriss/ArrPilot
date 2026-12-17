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
  const first = projectPrivateEpisodePage(rows, query, coverage);
  expect(first).toMatchObject({
    state: "observed",
    totalMatches: 21,
    seasons: [0, 1],
    nextPage: 2,
  });
  if (first.state !== "observed") throw Error("missing results");
  expect(first.rows).toHaveLength(20);
  expect(
    projectPrivateEpisodePage(rows, { ...query, page: 2 }, coverage),
  ).toMatchObject({
    rows: [{ ...unknowns, seasonNumber: 1, episodeNumber: 21 }],
    nextPage: null,
  });
  expect(
    projectPrivateEpisodePage(rows, { ...query, season: 0 }, coverage),
  ).toMatchObject({
    rows: [{ ...unknowns, seasonNumber: 0, episodeNumber: 1 }],
    totalMatches: 1,
  });
  expect(
    projectPrivateEpisodePage(rows, { ...query, season: 2 }, coverage),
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
  expect(projectPrivateEpisodePage(rows, query, coverage)).toMatchObject({
    totalMatches: 1,
    seasonCoverage: coverage,
  });
});

test("rejects raw selectors, arbitrary paths and pages outside the ceiling", () => {
  for (const fields of [
    { episodeRef: "21" },
    { seriesId: 21 },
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
