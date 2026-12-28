import { expect, test } from "vitest";
import {
  createLibrarySearchCursors,
  privateLibrarySearchInput,
  projectLibrarySearch,
  privateLibrarySearchOutput,
  matchesLibrarySearch,
} from "./private-library-search.js";
import type {
  LibrarySourceData,
  NativeLibraryVersion,
} from "./private-library-overview.js";
import { projectPrivateLibraryStatistics } from "./private-library-statistics.js";
const a = "arr-00000000-0000-0000-0000-000000000001",
  b = "arr-00000000-0000-0000-0000-000000000002",
  at = "2026-12-28T15:00:00.000Z";
function movie(
  id: number,
  fields: Partial<NativeLibraryVersion> = {},
): NativeLibraryVersion {
  return {
    nativeId: id,
    canonicalId: id,
    title: "Film " + id,
    year: 2026,
    monitored: true,
    fileState: "reported",
    resolution: 1080,
    declaredBytes: 100,
    declaredEpisodeFiles: null,
    addedAt: at,
    genreKeys: ["drama"],
    rating: { provider: "tmdb", tenths: 85 },
    ...fields,
  };
}
function source(
  s: string,
  kind: "radarr" | "sonarr",
  versionRows: NativeLibraryVersion[],
): LibrarySourceData {
  return {
    source: s,
    kind,
    observedAt: at,
    rows: versionRows.map(
      ({ title, canonicalId, monitored, fileState, resolution }) => ({
        title,
        canonicalId,
        monitored,
        fileState,
        resolution,
      }),
    ),
    versionRows,
    statistics: projectPrivateLibraryStatistics(
      kind,
      s,
      versionRows.map((r) => ({ ...r, files: r.fileState })),
      at,
    ),
  };
}
const handle = "a".repeat(32);
test("combine filters; explicit mismatch beats unknown, incomplete metadata is separate, no catalogue titles from excluded copies", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a, b],
    kind: "film",
    filters: {
      title: "FiLm",
      yearFrom: 2026,
      genres: ["drama"],
      minRatingTenths: 70,
      resolution: 1080,
      addedFrom: "2026-12-01",
      minDeclaredBytes: 50,
      monitored: true,
    },
  });
  const r = projectLibrarySearch(
    q,
    [
      source(a, "radarr", [
        movie(1),
        movie(2, { year: 0 }),
        movie(3, { year: 0, monitored: false }),
        movie(4, { genreKeys: [] }),
        movie(5, { resolution: null }),
        movie(6, { title: "Secret excluded" }),
      ]),
      source(b, "sonarr", [
        movie(7, {
          declaredEpisodeFiles: 0,
          declaredBytes: 0,
          resolution: null,
          fileState: "none",
        }),
      ]),
    ],
    at,
    0,
    () => handle,
  )!;
  expect(r).toMatchObject({
    total: 1,
    partial: true,
    rows: [{ source: a, nativeId: 1 }],
    sources: [
      { scanned: 6, matched: 1, excluded: 3, unknownFilter: 2, otherKind: 0 },
      { scanned: 1, matched: 0, excluded: 0, otherKind: 1 },
    ],
  });
  expect(JSON.stringify(r)).not.toContain("Secret excluded");
  expect(matchesLibrarySearch(r, q)).toBe(true);
  expect(matchesLibrarySearch(r, { ...q, sort: "year" })).toBe(false);
  expect(
    privateLibrarySearchOutput.safeParse({
      ...r,
      rows: [{ ...r.rows[0], resolution: 2160 }],
    }).success,
  ).toBe(false);
});
test("sort before paging; missing sort values stay last in both directions; partial availability", () => {
  const q = privateLibrarySearchInput.parse({
    sources: [a, b],
    pageSize: 2,
    sort: "declared-size",
    sortDirection: "desc",
  });
  const data = source(a, "radarr", [
    movie(1, { declaredBytes: null }),
    movie(2, { declaredBytes: 1 }),
    movie(3, { declaredBytes: 900 }),
    movie(4, { declaredBytes: 22 }),
  ]);
  const first = projectLibrarySearch(q, [data, null], at, 0, () => handle)!;
  expect(first).toMatchObject({
    total: 4,
    partial: true,
    nextCursor: handle,
    rows: [{ nativeId: 3 }, { nativeId: 4 }],
  });
  const second = projectLibrarySearch(q, [data, null], at, 2, () => null)!;
  expect(second).toMatchObject({
    nextCursor: null,
    continuationUnavailable: false,
    rows: [{ nativeId: 2 }, { nativeId: 1 }],
  });
  expect(
    projectLibrarySearch(q, [data, null], at, 0, () => null),
  ).toMatchObject({ nextCursor: null, continuationUnavailable: true });
  expect(projectLibrarySearch(q, [null, null], at, 0, () => handle)).toBeNull();
  expect(
    privateLibrarySearchInput.safeParse({
      sources: [a],
      filters: { yearFrom: 2026, yearTo: 2025 },
    }).success,
  ).toBe(false);
});
test("cursor is actor/query bound, short-lived, and capacity-limited", () => {
  let t = 1000;
  const c = createLibrarySearchCursors(() => t),
    key = c.issue("actor", "query", 20)!;
  expect(c.read("actor", "query", key)).toBe(20);
  expect(c.read("other", "query", key)).toBeNull();
  expect(c.read("actor", "other-filter", key)).toBeNull();
  for (let i = 0; i < 15; i++)
    expect(c.issue("actor", "q" + i, i)).not.toBeNull();
  expect(c.issue("actor", "new", 1)).toBeNull();
  t += 120000;
  expect(c.read("actor", "query", key)).toBeNull();
  expect(c.issue("actor", "new", 1)).not.toBeNull();
});
