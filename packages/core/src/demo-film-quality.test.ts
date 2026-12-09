import { expect, test } from "vitest";
import {
  projectDemoFilmQuality,
  readDemoFilmQuality,
  type DemoFilmQualityFacts,
} from "./demo-film-quality.js";
import type { DemoLibraryResult } from "./demo-library.js";

const film = {
  id: 31,
  title: "Test",
  year: 2026,
  hasFile: true,
  monitored: true,
};
const sources: DemoLibraryResult["sources"] = [
  {
    id: "main",
    kind: "radarr",
    status: "available",
    library: { movies: [film, { ...film, id: 32, hasFile: false }] },
  },
  {
    id: "west",
    kind: "radarr",
    status: "available",
    library: { movies: [film, { ...film, id: 33 }, { ...film, id: 34 }] },
  },
  { id: "outage", kind: "radarr", status: "unavailable" },
  { id: "series", kind: "sonarr", status: "unavailable" },
];
const scope = new Map([
  ["main", "available"],
  ["west", "available"],
  ["outage", "unavailable"],
] as const);

test("a present HD file only satisfies the explicit target of its own copy", () => {
  const facts = new Map<string, DemoFilmQualityFacts>([
    ["main:31", { target: 1080, observed: 1080 }],
    ["main:32", { target: 2160, observed: 2160 }],
    ["west:31", { target: 2160, observed: 1080 }],
    ["west:33", { target: 2160 }],
  ]);
  const input = projectDemoFilmQuality({ sources }, (source, id) => {
    expect(source).not.toBe("outage");
    return facts.get(source + ":" + id);
  });
  expect(
    input.map(({ source, film, state, observed }) => [
      source,
      film.id,
      state,
      observed,
    ]),
  ).toEqual([
    ["main", 31, "meets-target", 1080],
    ["west", 31, "below-target", 1080],
    ["west", 33, "unknown", null],
  ]);
  expect(readDemoFilmQuality(input, scope, new Set(["main:32"]))).toEqual(
    input,
  );
  const known = input[1];
  if (!known) throw new Error("Missing test fixture");
  for (const bad of [
    null,
    {},
    [{ ...known, source: "outage" }],
    [{ ...known, source: "hidden" }],
    [{ ...known, film: { ...film, hasFile: false } }],
    [{ ...known, observed: 999 }],
    [{ ...known, target: 999 }],
    [{ ...known, state: "meets-target" }],
    [{ ...known, observed: null }],
    [known, known],
  ])
    expect(readDemoFilmQuality(bad, scope, new Set())).toBeNull();
  expect(readDemoFilmQuality([known], scope, new Set(["west:31"]))).toBeNull();
});

const cinema = {
  id: 7,
  name: "Cinema",
  cutoff: 1000,
  cutoffName: null,
  upgradeAllowed: true,
  minFormatScore: -10,
  cutoffFormatScore: 60,
};

test.each([
  [-11, false, false],
  [-10, true, false],
  [-5, true, false],
  [0, true, false],
  [60, true, true],
  [2147483647, true, true],
  [null, null, null],
] as const)(
  "compares declared format score %s against both Radarr thresholds",
  (score, meetsMinimum, meetsTarget) => {
    for (const upgradeAllowed of [true, false]) {
      const rows = projectDemoFilmQuality({ sources }, (source, id) =>
        source === "main" && id === 31
          ? {
              target: 2160,
              declaredFormatScore: score,
              nativeProfile: { ...cinema, upgradeAllowed },
            }
          : undefined,
      );
      expect(rows[0]?.formatScore).toEqual({
        observed: score,
        meetsMinimum,
        meetsTarget,
        meetsEffectiveCutoff: upgradeAllowed ? meetsTarget : meetsMinimum,
      });
      expect(readDemoFilmQuality(rows, scope, new Set())).toEqual(rows);
    }
  },
);

test("keeps a score without proof of a profile and rejects tampered comparisons", () => {
  const rows = projectDemoFilmQuality({ sources }, (source, id) =>
    id === 31
      ? {
          target: 2160,
          declaredFormatScore: 0,
          nativeProfile: source === "west" ? cinema : null,
        }
      : undefined,
  );
  expect(rows.map((row) => row.formatScore)).toEqual([
    {
      observed: 0,
      meetsMinimum: null,
      meetsTarget: null,
      meetsEffectiveCutoff: null,
    },
    {
      observed: 0,
      meetsMinimum: true,
      meetsTarget: false,
      meetsEffectiveCutoff: false,
    },
  ]);
  expect(readDemoFilmQuality(rows, scope, new Set())).toEqual(rows);
  const known = rows[0];
  if (!known) throw new Error("Missing test fixture");
  for (const formatScore of [
    null,
    { observed: 0 },
    { ...known.formatScore, observed: 2.5 },
    { ...known.formatScore, meetsMinimum: true },
    { ...known.formatScore, meetsTarget: false },
    { ...known.formatScore, meetsEffectiveCutoff: true },
  ]) {
    expect(
      readDemoFilmQuality([{ ...known, formatScore }], scope, new Set()),
    ).toBeNull();
  }
});

test("preserves observed, empty and unknown format lists independently of score and profile", () => {
  const formats = [{ id: 4, name: "WEB" }];
  const rows = projectDemoFilmQuality({ sources }, (source, id) =>
    id === 31
      ? {
          target: 2160,
          matchedFormats: source === "main" ? formats : [],
          nativeProfile: null,
        }
      : id === 33
        ? { target: 1080, matchedFormats: null }
        : undefined,
  );
  expect(rows.map((row) => row.matchedFormats)).toEqual([formats, [], null]);
  expect(rows[0]?.formatScore).toBeUndefined();
  expect(readDemoFilmQuality(rows, scope, new Set())).toEqual(rows);
  for (const bad of [
    false,
    [{ id: -1, name: "x" }],
    [...formats, ...formats],
    [{ id: 42, name: "x".repeat(161) }],
  ]) {
    expect(
      readDemoFilmQuality(
        [{ ...rows[0], matchedFormats: bad }],
        scope,
        new Set(),
      ),
    ).toBeNull();
  }
});

test("validates configured points without changing the declared total", () => {
  const matchedFormats = [
    { id: 4, name: "WEB", configuredPoints: -6 },
    { id: 8, name: "Audio", configuredPoints: 0 },
  ];
  const reports = projectDemoFilmQuality({ sources }, (source, id) =>
    source === "main" && id === 31
      ? {
          target: 2160,
          nativeProfile: cinema,
          matchedFormats,
          declaredFormatScore: -5,
        }
      : undefined,
  );
  expect(reports[0]?.matchedFormats).toEqual(matchedFormats);
  expect(reports[0]?.formatScore?.observed).toBe(-5);
  expect(readDemoFilmQuality(reports, scope, new Set())).toEqual(reports);
  expect(
    readDemoFilmQuality(
      [{ ...reports[0], nativeProfile: null }],
      scope,
      new Set(),
    ),
  ).toBeNull();
  expect(
    readDemoFilmQuality(
      [
        {
          ...reports[0],
          matchedFormats: [{ id: 3, name: "WEB", configuredPoints: "0" }],
        },
      ],
      scope,
      new Set(),
    ),
  ).toBeNull();
});
