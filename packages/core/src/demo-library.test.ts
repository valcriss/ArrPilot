import { expect, test } from "vitest";
import { readDemoLibraryResult } from "./demo-library.js";

test("keeps unavailable sources distinct from empty libraries and drops private fields", () => {
  const sources = [
    {
      id: "east",
      kind: "sonarr",
      status: "available",
      library: { series: [] },
    },
    {
      id: "main",
      kind: "radarr",
      status: "available",
      library: { movies: [] },
    },
    { id: "offline", kind: "sonarr", status: "unavailable" },
  ];
  expect(
    readDemoLibraryResult({
      sources: sources.map((source) => ({ ...source, secret: "private" })),
    }),
  ).toEqual({ sources });
});

test("rejects malformed, oversize, duplicate and mismatched sources", () => {
  const valid = {
    id: "east",
    kind: "sonarr",
    status: "available",
    library: { series: [] },
  };
  for (const value of [
    null,
    {},
    { sources: null },
    { sources: Array(9).fill(valid) },
    { sources: [null] },
    { sources: [valid, valid] },
    { sources: [{ ...valid, id: "https://not-an-id" }] },
    { sources: [{ ...valid, kind: "unknown" }] },
    { sources: [{ ...valid, kind: "radarr" }] },
    { sources: [{ ...valid, status: "pending" }] },
    { sources: [{ ...valid, library: null }] },
    { sources: [{ id: "main", kind: "radarr", status: "available" }] },
  ])
    expect(readDemoLibraryResult(value)).toBeNull();
});
