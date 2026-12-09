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
    genres: null,
    state: "eligible",
  };
  const report = {
    asOf,
    sources: [
      { id: "series", status: "available" },
      { id: "offline", status: "unavailable" },
    ],
    rows: [row],
    seasons: [],
    seriesStates: [
      {
        source: "series",
        series,
        lifecycle: "unknown",
        episodesObservation: "observed",
        endedWithKnownGaps: false,
      },
    ],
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
    { ...row, genres: ["drama", "drama"] },
    { ...row, genres: ["sent-from-untrusted-catalogue"] },
  ])
    expect(readDemoMissingEpisodes({ ...report, rows: [bad] })).toBeNull();
});

test("season completeness is bounded to known aired facts and separate per source", () => {
  const mirror = {
    id: "mirror",
    kind: "sonarr",
    status: "available",
    library: { series: [series] },
  } as const;
  const report = summarizeDemoMissingEpisodes(
    { sources: [...sources, { ...mirror, library: { series: [series] } }] },
    asOf,
    (source, id) => {
      if (id !== series.id) return [];
      if (source === "mirror") return [{ ...first, hasFile: true }];
      return [
        { ...first, hasFile: true },
        { ...first, episode: 3 },
        { ...first, episode: 5, hasFile: true, monitored: false },
        { ...first, episode: 7, airedOn: "2026-12-10" },
        { ...first, episode: 8, airedOn: "bad" },
        { ...first, season: 2, airedOn: "2026-12-10" },
        { ...first, season: 0 },
      ];
    },
  );
  expect(report?.seasons).toEqual([
    {
      source: "series",
      series,
      season: 1,
      aired: 3,
      present: 2,
      monitoredAired: 2,
      monitoredPresent: 1,
      upcoming: 1,
      unknown: 1,
      holes: [3],
    },
    {
      source: "series",
      series,
      season: 2,
      aired: 0,
      present: 0,
      monitoredAired: 0,
      monitoredPresent: 0,
      upcoming: 1,
      unknown: 0,
      holes: [],
    },
    {
      source: "mirror",
      series,
      season: 1,
      aired: 1,
      present: 1,
      monitoredAired: 1,
      monitoredPresent: 1,
      upcoming: 0,
      unknown: 0,
      holes: [],
    },
  ]);
  if (!report) throw new Error("Expected a valid fixture report");
  const season = report.seasons[0];
  expect(readDemoMissingEpisodes(report)).toEqual(report);
  for (const bad of [
    null,
    {},
    { ...season, source: "offline" },
    { ...season, season: 0 },
    { ...season, present: 4 },
    { ...season, monitoredAired: 4 },
    { ...season, monitoredPresent: 3 },
    { ...season, monitoredPresent: 0 },
    { ...season, series: { ...series, monitored: false } },
    { ...season, aired: 26, monitoredAired: 0, monitoredPresent: 0 },
    { ...season, holes: [3, 5] },
    { ...season, holes: [0] },
    {
      ...season,
      aired: 0,
      present: 0,
      monitoredAired: 0,
      monitoredPresent: 0,
      upcoming: 0,
      unknown: 0,
      holes: [],
    },
  ])
    expect(readDemoMissingEpisodes({ ...report, seasons: [bad] })).toBeNull();
  expect(
    readDemoMissingEpisodes({ ...report, seasons: [season, season] }),
  ).toBeNull();
});

test("an ended series needs known aired gaps, independently per source", () => {
  const available = sources[2];
  if (!available || available.status !== "available")
    throw new Error("Missing test source");
  const report = summarizeDemoMissingEpisodes(
    { sources: [...sources, { ...available, id: "mirror" }] },
    asOf,
    (source, id) => {
      if (id === 2)
        return [
          { ...first, airedOn: "2026-12-10" },
          { ...first, season: 0 },
        ];
      return [{ ...first, hasFile: source === "mirror" }];
    },
    (source, id) => (source === "mirror" && id === 2 ? "continuing" : "ended"),
  );
  expect(
    report?.seriesStates.map((row) => [
      row.source,
      row.series.id,
      row.lifecycle,
      row.endedWithKnownGaps,
    ]),
  ).toEqual([
    ["series", 1, "ended", true],
    ["series", 2, "ended", false],
    ["mirror", 1, "ended", false],
    ["mirror", 2, "continuing", false],
  ]);
  if (!report) throw new Error("Expected a valid fixture report");
  const [ended, noAired] = report.seriesStates;
  expect(readDemoMissingEpisodes(report)).toEqual(report);
  const variants = [
    null,
    {},
    { ...ended, source: "offline" },
    { ...ended, series: {} },
    { ...ended, lifecycle: "guessed" },
    { ...ended, endedWithKnownGaps: false },
    { ...noAired, endedWithKnownGaps: true },
    { ...ended, lifecycle: "continuing" },
    { ...ended, series: { ...series, title: "Not the same copy" } },
  ];
  for (const row of variants)
    expect(
      readDemoMissingEpisodes({
        ...report,
        seriesStates: [row, ...report.seriesStates.slice(1)],
      }),
    ).toBeNull();
  expect(readDemoMissingEpisodes({ ...report, seriesStates: [] })).toBeNull();
});

test("distinguishes empty, unavailable and specials-only catalogues without manufacturing rows", () => {
  const available = sources[2];
  if (
    !available ||
    available.status !== "available" ||
    available.kind !== "sonarr"
  )
    throw new Error("Missing test source");
  const report = summarizeDemoMissingEpisodes(
    {
      sources: [
        {
          ...available,
          library: {
            series: [
              series,
              { ...series, id: 2 },
              { ...series, id: 3 },
              { ...series, id: 4 },
            ],
          },
        },
      ],
    },
    asOf,
    (_, id) =>
      id === 1
        ? [first]
        : id === 2
          ? []
          : id === 3
            ? undefined
            : [{ ...first, hasFile: true, season: 0 }],
    () => "ended",
  );
  expect(
    report?.seriesStates.map((row) => [
      row.episodesObservation,
      row.endedWithKnownGaps,
    ]),
  ).toEqual([
    ["observed", true],
    ["empty", false],
    ["unavailable", false],
    ["observed", false],
  ]);
  expect(report?.rows.map(({ series }) => series.id)).toEqual([1]);
  expect(report?.seasons.map(({ series }) => series.id)).toEqual([1]);
  expect(readDemoMissingEpisodes(report)).toEqual(report);
  if (!report || !report.rows[0] || !report.seasons[0])
    throw new Error("Missing report");
  const [present, ...rest] = report.seriesStates;
  for (const state of ["empty", "unavailable", "unknown", undefined]) {
    expect(
      readDemoMissingEpisodes({
        ...report,
        seriesStates: [{ ...present, episodesObservation: state }, ...rest],
      }),
    ).toBeNull();
    expect(
      readDemoMissingEpisodes({
        ...report,
        seasons: [],
        seriesStates: [
          { ...present, episodesObservation: state, endedWithKnownGaps: false },
          ...rest,
        ],
      }),
    ).toBeNull();
  }
  expect(
    readDemoMissingEpisodes({ ...report, seasons: [], seriesStates: rest }),
  ).toBeNull();
  expect(
    readDemoMissingEpisodes({
      ...report,
      rows: [{ ...report.rows[0], series: { ...series, title: "Mismatch" } }],
    }),
  ).toBeNull();
});

test("an unobserved queue is not an eligible result or a confirmed transfer", () => {
  const report = summarizeDemoMissingEpisodes(
    { sources },
    asOf,
    () => [first, { ...first, inProgress: true, episode: 2 }],
    undefined,
    undefined,
    () => "unavailable",
  );
  expect(
    report?.rows
      .slice(0, 2)
      .map(({ state, inProgress }) => [state, inProgress]),
  ).toEqual([
    ["transfer-unknown", false],
    ["transfer-unknown", false],
  ]);
  expect(readDemoMissingEpisodes(report)).toEqual(report);
  if (!report || !report.rows[0]) throw new Error("Missing test report");
  expect(
    readDemoMissingEpisodes({
      ...report,
      rows: [{ ...report.rows[0], inProgress: true }],
    }),
  ).toBeNull();
  expect(
    readDemoMissingEpisodes({
      ...report,
      rows: [{ ...report.rows[0], state: "eligible" }],
    }),
  ).toBeNull();
});
