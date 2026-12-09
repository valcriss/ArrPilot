import { expect, test } from "vitest";
import {
  projectDemoMissingFilmWorks,
  readDemoMissingFilmWorks,
} from "./demo-missing-film-works.js";
import type { DemoMissingFilm } from "./demo-missing-films.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";

const film = {
  id: 1,
  title: "Test",
  year: 2026,
  hasFile: false,
  monitored: true,
};
const missing: DemoMissingFilm = {
  source: "west",
  film,
  state: "eligible",
  genres: null,
  eligibleOn: "2026-12-09",
  minimum: "theatrical",
  dateSources: ["theatrical"],
};
const scope = new Map([
  ["main", "available"],
  ["west", "available"],
  ["offline", "unavailable"],
] as const);
const available = new Set(["main", "west"]);
const copy = (
  source: string,
  id: number,
  canonicalId?: number,
  imdbId?: string,
  hasFile = true,
): DemoWorkCopy => ({
  source,
  kind: "radarr",
  media: { ...film, id, hasFile },
  ...(canonicalId === undefined ? {} : { canonicalId }),
  ...(imdbId === undefined ? {} : { imdbId }),
});
const evidence = [
  copy("main", 21, 100),
  copy("main", 22, 200),
  copy("west", 1, 100, undefined, false),
  copy("hidden", 23, 100),
  copy("offline", 24, 100),
];

test("groups one work by TMDB and preserves present and missing states by source", () => {
  const groups = projectDemoMissingFilmWorks([missing], evidence, available);
  expect(groups).toEqual([
    {
      tmdbId: 100,
      unresolved: null,
      copies: [
        {
          source: "main",
          film: { ...film, id: 21, hasFile: true },
          state: "present",
        },
        { source: "west", film, state: "eligible" },
      ],
    },
  ]);
  expect(readDemoMissingFilmWorks(groups, [missing], scope)).toEqual(groups);
});

test("never infers identity or presence from titles, missing or conflicting identifiers", () => {
  expect(
    projectDemoMissingFilmWorks(
      [missing],
      [copy("main", 21, 100), copy("west", 1, undefined, undefined, false)],
      available,
    ),
  ).toEqual([
    {
      tmdbId: null,
      unresolved: "missing-id",
      copies: [{ source: "west", film, state: "eligible" }],
    },
  ]);
  expect(
    projectDemoMissingFilmWorks(
      [missing],
      [
        copy("main", 21, 100, "tt0000210"),
        copy("west", 1, 100, "tt0000200", false),
      ],
      available,
    ),
  ).toEqual([
    {
      tmdbId: null,
      unresolved: "conflicting-ids",
      copies: [{ source: "west", film, state: "eligible" }],
    },
  ]);
});

test("rejects foreign, contradictory, incomplete and duplicate group evidence", () => {
  const [work] = projectDemoMissingFilmWorks([missing], evidence, available);
  if (!work) throw new Error("Missing test work");
  const [present, absent] = work.copies;
  if (!present || !absent) throw new Error("Missing copies");
  for (const bad of [
    {},
    [],
    [null],
    [work, work],
    [{ ...work, tmdbId: 0 }],
    [{ ...work, tmdbId: null, unresolved: "missing-id" }],
    [{ ...work, tmdbId: null, unresolved: "unknown", copies: [absent] }],
    [{ ...work, copies: [] }],
    [{ ...work, copies: [present] }],
    [{ ...work, copies: [present, absent, absent] }],
    [{ ...work, copies: [null, absent] }],
    [{ ...work, copies: [{ ...present, source: "offline" }, absent] }],
    [{ ...work, copies: [{ ...present, source: "hidden" }, absent] }],
    [{ ...work, copies: [{ ...present, state: "eligible" }, absent] }],
    [
      {
        ...work,
        copies: [
          { ...present, film: { ...present.film, hasFile: false } },
          absent,
        ],
      },
    ],
    [{ ...work, copies: [present, { ...absent, state: "upcoming" }] }],
    [
      {
        ...work,
        copies: [present, { ...absent, film: { ...film, title: "Other" } }],
      },
    ],
  ])
    expect(readDemoMissingFilmWorks(bad, [missing], scope)).toBeNull();
});
