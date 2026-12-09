import { expect, test } from "vitest";
import { queryDemoLibrary, readDemoLibraryPage } from "./demo-library-query.js";
import type { DemoLibraryResult } from "./demo-library.js";

const series = (id: number, title: string) => ({
  id,
  title,
  year: 2020,
  monitored: true,
});
const snapshot: DemoLibraryResult = {
  sources: [
    {
      id: "west",
      kind: "sonarr",
      status: "available",
      library: { series: [series(6, "L’Éclipse"), series(2, "Étoile")] },
    },
    { id: "out", kind: "sonarr", status: "unavailable" },
    {
      id: "east",
      kind: "sonarr",
      status: "available",
      library: { series: [series(2, "Lumière")] },
    },
    {
      id: "films",
      kind: "radarr",
      status: "available",
      library: { movies: [{ ...series(8, "Éclipse"), hasFile: false }] },
    },
  ],
};

test("paginates deterministically without conflating native IDs across sources", () => {
  const first = queryDemoLibrary(snapshot, { kind: "sonarr", limit: 1 });
  expect(first?.rows.map(({ source, media }) => [source, media.id])).toEqual([
    ["east", 2],
  ]);
  expect(first?.nextCursor).toBe("east:2");
  const second = queryDemoLibrary(snapshot, {
    kind: "sonarr",
    limit: 2,
    after: "east:2",
  });
  expect(second?.rows.map(({ source, media }) => [source, media.id])).toEqual([
    ["west", 2],
    ["west", 6],
  ]);
  expect(second?.nextCursor).toBeNull();
  expect(second?.sources).toContainEqual({ id: "out", status: "unavailable" });
});

test("combines accent-insensitive title and explicit source without fallback", () => {
  expect(
    queryDemoLibrary(snapshot, {
      kind: "sonarr",
      source: "west",
      title: " ECLIPSE ",
    })?.rows.map((x) => x.media.id),
  ).toEqual([6]);
  const out = queryDemoLibrary(snapshot, { kind: "sonarr", source: "out" });
  expect(out?.rows).toEqual([]);
  expect(out?.sources).toContainEqual({ id: "out", status: "unavailable" });
  expect(
    queryDemoLibrary(snapshot, { kind: "sonarr", source: "films" }),
  ).toBeNull();
  expect(
    queryDemoLibrary(snapshot, { kind: "radarr", title: "éclipse" })?.rows[0],
  ).toMatchObject({ kind: "radarr", media: { hasFile: false } });
});

test("rejects malformed or out-of-selection cursors, invalid limits and unknown sources", () => {
  for (const query of [
    { after: "invalid" },
    { after: "east:999" },
    { source: "west", after: "east:2" },
    { title: "Lumière", after: "west:2" },
    { source: "somewhere" },
    { source: "../west" },
    { limit: 0 },
    { limit: 1.5 },
    { limit: 101 },
    { title: "a".repeat(161) },
  ])
    expect(queryDemoLibrary(snapshot, { kind: "sonarr", ...query })).toBeNull();
});

test("validates and projects a page before the browser renders it", () => {
  const page = queryDemoLibrary(snapshot, { kind: "sonarr", limit: 1 })!;
  const filmPage = queryDemoLibrary(snapshot, { kind: "radarr" })!;
  expect(
    readDemoLibraryPage({
      ...page,
      rows: page.rows.map((row) => ({
        ...row,
        media: { ...row.media, secret: "ignore" },
      })),
      sources: page.sources.map((row) => ({ ...row, secret: "ignore" })),
    }),
  ).toEqual(page);
  expect(readDemoLibraryPage(filmPage)).toEqual(filmPage);
  const [row] = page.rows;
  const [source] = page.sources;
  for (const value of [
    null,
    {},
    { ...page, sources: [] },
    { ...page, rows: [row, row] },
    { ...page, nextCursor: "a:99" },
    { ...page, rows: [], nextCursor: "a:99" },
    { ...page, rows: [{ ...row, kind: "other" }] },
    { ...page, rows: [{ ...row, media: {} }] },
    { ...filmPage, rows: [{ ...filmPage.rows[0], media: {} }] },
    { ...page, sources: [source, source] },
    { ...page, sources: [{ ...source, status: "unknown" }] },
    { ...page, rows: [{ ...row, source: "out" }] },
  ])
    expect(readDemoLibraryPage(value)).toBeNull();
});
