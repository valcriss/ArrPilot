import { expect, test } from "vitest";
import {
  readDemoMissingFilms,
  summarizeDemoMissingFilms,
} from "./demo-missing-films.js";
import type { DemoLibraryResult } from "./demo-library.js";

const asOf = "2026-12-09";
const base = {
  id: 1,
  title: "Test",
  year: 2026,
  hasFile: false,
  monitored: true,
};
const sources: DemoLibraryResult["sources"] = [
  { id: "series", kind: "sonarr", status: "unavailable" },
  { id: "offline", kind: "radarr", status: "unavailable" },
  {
    id: "movies",
    kind: "radarr",
    status: "available",
    library: {
      movies: [
        base,
        { ...base, id: 2, monitored: false },
        { ...base, id: 3 },
        { ...base, id: 4 },
        { ...base, id: 5 },
        { ...base, id: 6, hasFile: true },
        { ...base, id: 7 },
        { ...base, id: 8 },
      ],
    },
  },
];

test("uses source-specific declared copies, minimum availability and current date", () => {
  const result = summarizeDemoMissingFilms({ sources }, asOf, (source, id) => {
    expect(source).toBe("movies");
    if (id === 1)
      return {
        minimum: "released",
        theatricalOn: "2026-02-01",
        physicalOn: asOf,
        digitalOn: "2026-12-19",
      };
    if (id === 3)
      return {
        minimum: "released",
        theatricalOn: "2026-03-01",
        digitalOn: "2026-12-10",
      };
    if (id === 4)
      return { minimum: "theatrical", theatricalOn: asOf, inProgress: true };
    if (id === 5) return { minimum: "released", theatricalOn: "2026-02-01" };
    if (id === 8) return { minimum: "theatrical", theatricalOn: "2026-02-31" };
    return undefined;
  });
  expect(result?.sources).toEqual([
    { id: "offline", status: "unavailable" },
    { id: "movies", status: "available" },
  ]);
  expect(
    result?.rows.map(({ film, state, eligibleOn }) => [
      film.id,
      state,
      eligibleOn,
    ]),
  ).toEqual([
    [1, "eligible", asOf],
    [2, "unmonitored", null],
    [3, "upcoming", "2026-12-10"],
    [4, "in-progress", asOf],
    [5, "unknown", null],
    [7, "unknown", null],
    [8, "unknown", null],
  ]);
  expect(readDemoMissingFilms(result)).toEqual(result);
  expect(
    summarizeDemoMissingFilms({ sources }, "2026-02-29", () => undefined),
  ).toBeNull();
});

test("rejects malformed, unauthorized, stale or inconsistent missing-film projections", () => {
  const row = {
    source: "movies",
    film: base,
    state: "eligible",
    eligibleOn: asOf,
    minimum: "released",
    dateSources: ["digital"],
    genres: null,
  };
  const projection = {
    asOf,
    sources: [
      { id: "offline", status: "unavailable" },
      { id: "movies", status: "available" },
    ],
    rows: [row],
    collections: [],
    quality: [],
  };
  expect(
    readDemoMissingFilms({
      ...projection,
      rows: [{ ...row, internal: "exclude" }],
    }),
  ).toEqual(projection);
  for (const bad of [
    null,
    {},
    { ...projection, asOf: 12 },
    { ...projection, sources: [null] },
    { ...projection, sources: [{ id: "bad!" }] },
    { ...projection, sources: [projection.sources[1], projection.sources[1]] },
    { ...projection, rows: [row, row] },
    { ...projection, rows: Array(161).fill(row) },
  ])
    expect(readDemoMissingFilms(bad)).toBeNull();
  for (const bad of [
    {},
    null,
    { ...row, source: "offline" },
    { ...row, film: { ...base, hasFile: true } },
    { ...row, state: "bogus" },
    { ...row, eligibleOn: "2026-12-10" },
    { ...row, eligibleOn: "bad" },
    { ...row, state: "unmonitored" },
    { ...row, state: "upcoming" },
    { ...row, state: "unknown" },
  ])
    expect(readDemoMissingFilms({ ...projection, rows: [bad] })).toBeNull();
});

test("collection members are observations scoped to their Radarr source", () => {
  const available = sources[2];
  if (
    !available ||
    available.status !== "available" ||
    available.kind !== "radarr"
  )
    throw new Error("Missing test source");
  const report = summarizeDemoMissingFilms(
    {
      sources: [
        ...sources,
        {
          ...available,
          id: "mirror",
          library: {
            movies: [
              { ...base, hasFile: true },
              { ...base, id: 2 },
            ],
          },
        },
      ],
    },
    asOf,
    (source, id) => ({
      minimum: "theatrical",
      theatricalOn: source === "mirror" && id === 2 ? "2026-12-11" : asOf,
    }),
    (source) => {
      expect(source).not.toBe("offline");
      return [
        {
          id: "retro",
          title: "Rétrospective",
          members: [
            { title: "Test", movieId: 1 },
            { title: "Test", movieId: 2 },
            { title: "Known outside catalog", movieId: 97 },
          ],
        },
      ];
    },
  );
  expect(
    report?.collections.map((row) => [
      row.source,
      row.members.map((m) => m.state),
    ]),
  ).toEqual([
    ["movies", ["eligible", "unmonitored", "unobserved"]],
    ["mirror", ["present", "upcoming", "unobserved"]],
  ]);
  if (!report) throw new Error("Expected collection report");
  const [collection] = report.collections;
  if (!collection) throw new Error("Expected first collection");
  const [member] = collection.members;
  expect(readDemoMissingFilms(report)).toEqual(report);
  const variants = [
    null,
    {},
    { ...collection, source: "offline" },
    { ...collection, id: "invalid!" },
    { ...collection, title: "" },
    { ...collection, members: [] },
    { ...collection, members: Array(13).fill(member) },
    { ...collection, members: [null] },
    { ...collection, members: [member, member] },
    { ...collection, members: [{ ...member, state: "present" }] },
    { ...collection, members: [{ ...member, state: "unobserved" }] },
    { ...collection, members: [{ ...member, title: "Wrong title" }] },
    { ...collection, members: [{ ...member, movieId: 100 }] },
  ];
  for (const bad of variants)
    expect(readDemoMissingFilms({ ...report, collections: [bad] })).toBeNull();
  expect(
    readDemoMissingFilms({ ...report, collections: [collection, collection] }),
  ).toBeNull();
});

test("keeps all earliest matching date sources without crossing the configured threshold", () => {
  const report = summarizeDemoMissingFilms({ sources }, asOf, (_, id) => {
    if (id === 1)
      return {
        minimum: "released",
        theatricalOn: asOf,
        digitalOn: asOf,
        physicalOn: asOf,
      };
    if (id === 2)
      return {
        minimum: "theatrical",
        theatricalOn: asOf,
        digitalOn: asOf,
        physicalOn: asOf,
      };
    if (id === 3)
      return {
        minimum: "released",
        theatricalOn: "2026-12-01",
        digitalOn: "2026-12-12",
        physicalOn: "2026-12-11",
      };
    return undefined;
  });
  expect(
    report?.rows
      .slice(0, 3)
      .map(({ minimum, eligibleOn, dateSources }) => [
        minimum,
        eligibleOn,
        dateSources,
      ]),
  ).toEqual([
    ["released", asOf, ["digital", "physical"]],
    ["theatrical", asOf, ["theatrical"]],
    ["released", "2026-12-11", ["physical"]],
  ]);
  if (!report) throw new Error("Missing test report");
  const [row] = report.rows;
  expect(readDemoMissingFilms(report)).toEqual(report);
  for (const change of [
    { minimum: "other" },
    { minimum: null },
    { dateSources: "digital" },
    { genres: ["Drama"] },
    { genres: ["drama", "drama"] },
    { dateSources: [] },
    { dateSources: ["theatrical"] },
    { dateSources: ["digital", "digital"] },
    { dateSources: ["physical", "digital"] },
  ])
    expect(
      readDemoMissingFilms({ ...report, rows: [{ ...row, ...change }] }),
    ).toBeNull();
});

test("an inaccessible queue blocks only otherwise eligible films, without creating media gaps", () => {
  const film = {
    id: 41,
    title: "Test",
    year: 2020,
    monitored: true,
    hasFile: false,
  };
  const report = summarizeDemoMissingFilms(
    {
      sources: [
        {
          id: "local",
          kind: "radarr",
          status: "available",
          library: {
            movies: [
              film,
              { ...film, id: 42, hasFile: true },
              { ...film, id: 43 },
            ],
          },
        },
      ],
    },
    "2026-12-09",
    (_, id) => ({
      minimum: "released",
      digitalOn: id === 43 ? "2026-12-10" : "2026-12-08",
      inProgress: true,
    }),
    undefined,
    undefined,
    undefined,
    () => "unavailable",
  );
  expect(report?.rows.map(({ state }) => state)).toEqual([
    "transfer-unknown",
    "upcoming",
  ]);
  expect(readDemoMissingFilms(report)).toEqual(report);
  if (!report || !report.rows[0]) throw new Error("Missing test report");
  expect(
    readDemoMissingFilms({
      ...report,
      rows: [{ ...report.rows[0], state: "eligible" }],
    }),
  ).toBeNull();
  expect(
    readDemoMissingFilms({
      ...report,
      sources: [
        { id: "local", status: "available", queueObservation: "observed" },
      ],
    }),
  ).toBeNull();
});

test("distinguishes empty collection evidence from an unavailable read", () => {
  const available = sources[2];
  if (!available) throw new Error("Missing test source");
  const report = summarizeDemoMissingFilms(
    { sources: [...sources, { ...available, id: "mirror" }] },
    asOf,
    () => undefined,
    (id) => (id === "movies" ? null : []),
  );
  expect(report?.sources).toEqual([
    { id: "offline", status: "unavailable" },
    {
      id: "movies",
      status: "available",
      collectionsObservation: "unavailable",
    },
    { id: "mirror", status: "available", collectionsObservation: "empty" },
  ]);
  if (!report) throw new Error("Missing test report");
  expect(report.collections).toEqual([]);
  expect(report.rows.some(({ source }) => source === "movies")).toBe(true);
  expect(readDemoMissingFilms(report)).toEqual(report);
  const collection = {
    source: "movies",
    id: "fixture",
    title: "Test",
    members: [{ movieId: null, title: "Test", state: "unobserved" }],
  };
  expect(
    readDemoMissingFilms({ ...report, collections: [collection] }),
  ).toBeNull();
  for (const [source, observation] of [
    ["offline", "empty"],
    ["movies", "observed"],
    ["movies", "refused"],
  ]) {
    expect(
      readDemoMissingFilms({
        ...report,
        sources: report.sources.map((row) =>
          row.id === source
            ? { ...row, collectionsObservation: observation }
            : row,
        ),
      }),
    ).toBeNull();
  }
});
