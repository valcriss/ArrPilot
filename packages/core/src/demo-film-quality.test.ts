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
