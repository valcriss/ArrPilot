import { expect, test } from "vitest";
import {
  readDemoMissingEpisodes,
  summarizeDemoMissingEpisodes,
} from "./demo-missing-episodes.js";
import type { DemoLibraryResult } from "./demo-library.js";

const asOf = "2026-12-09";
const series = { id: 1, title: "Test", year: 2026, monitored: true };
const sources: DemoLibraryResult["sources"] = [
  { id: "movies", kind: "radarr", status: "unavailable" },
  { id: "offline", kind: "sonarr", status: "unavailable" },
  {
    id: "series",
    kind: "sonarr",
    status: "available",
    library: {
      series: [series, { ...series, id: 2, monitored: false }],
    },
  },
];
const first = {
  season: 1,
  episode: 1,
  monitored: true,
  hasFile: false,
  inProgress: false,
  airedOn: asOf,
};

test("episodes respect actual source, date, transfers and effective monitoring", () => {
  const result = summarizeDemoMissingEpisodes(
    { sources },
    asOf,
    (source, id) => {
      expect(source).toBe("series");
      if (id === 2) return [first];
      return [
        first,
        { ...first, episode: 2, airedOn: "2026-12-10" },
        { ...first, episode: 3, airedOn: "2026-02-31" },
        { ...first, episode: 4, inProgress: true },
        { ...first, episode: 5, monitored: false },
        { ...first, episode: 6, hasFile: true },
        { ...first, season: 0 },
      ];
    },
  );
  expect(result?.sources).toEqual([
    { id: "offline", status: "unavailable" },
    { id: "series", status: "available" },
  ]);
  expect(result?.rows.map(({ state }) => state)).toEqual([
    "eligible",
    "upcoming",
    "unknown",
    "in-progress",
    "unmonitored",
    "special",
    "unmonitored",
  ]);
  expect(readDemoMissingEpisodes(result)).toEqual(result);
  expect(
    summarizeDemoMissingEpisodes({ sources }, "2026-02-29", () => []),
  ).toBeNull();
  for (const episodes of [
    [{ ...first, season: -1 }],
    [{ ...first, episode: 0 }],
    [first, first],
    Array.from({ length: 25 }, (_, n) => ({ ...first, episode: n + 1 })),
  ])
    expect(
      summarizeDemoMissingEpisodes({ sources }, asOf, () => episodes),
    ).toBeNull();
});

test("episode projections reject inconsistent state, scopes and malformed rows", () => {
  const row = {
    source: "series",
    series,
    season: 1,
    episode: 1,
    monitored: true,
    inProgress: false,
    airedOn: asOf,
    state: "eligible",
  };
  const report = {
    asOf,
    sources: [
      { id: "series", status: "available" },
      { id: "offline", status: "unavailable" },
    ],
    rows: [row],
  };
  expect(
    readDemoMissingEpisodes({
      ...report,
      rows: [{ ...row, private: "excluded" }],
    }),
  ).toEqual(report);
  const expanded = {
    ...report,
    rows: Array.from({ length: 25 }, (_, n) => ({ ...row, episode: n + 1 })),
  };
  for (const value of [
    null,
    {},
    { ...report, asOf: "bad" },
    expanded,
    { ...report, rows: [row, row] },
    { ...report, sources: [null] },
    { ...report, sources: [{ id: "bad!", status: "available" }] },
    { ...report, sources: [report.sources[0], report.sources[0]] },
  ])
    expect(readDemoMissingEpisodes(value)).toBeNull();
  for (const bad of [
    null,
    {},
    { ...row, series: {} },
    { ...row, source: "offline" },
    { ...row, source: "unknown" },
    { ...row, monitored: "true" },
    { ...row, inProgress: null },
    { ...row, airedOn: "bad" },
    { ...row, season: 0 },
    { ...row, state: "upcoming" },
  ])
    expect(readDemoMissingEpisodes({ ...report, rows: [bad] })).toBeNull();
});
