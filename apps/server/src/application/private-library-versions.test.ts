import { expect, test } from "vitest";
import {
  projectMediaVersions,
  matchesMediaVersions,
  privateMediaVersionsInput,
  privateMediaVersionsOutput,
} from "./private-library-versions.js";
import type {
  LibrarySourceData,
  NativeLibraryVersion,
} from "./private-library-overview.js";
import { projectPrivateLibraryStatistics } from "./private-library-statistics.js";
const a = "arr-00000000-0000-0000-0000-000000000001",
  b = "arr-00000000-0000-0000-0000-000000000002",
  now = "2026-12-28T15:00:00.000Z";
const q = privateMediaVersionsInput.parse({
  sources: [a, b],
  kind: "film",
  canonicalId: 42,
});
function movie(
  nativeId: number,
  canonicalId: number | null,
  resolution: NativeLibraryVersion["resolution"] = 1080,
): NativeLibraryVersion {
  return {
    nativeId,
    canonicalId,
    title: "Film " + nativeId,
    year: 2026,
    monitored: true,
    fileState: "reported",
    resolution,
    declaredBytes: 100,
    declaredEpisodeFiles: null,
    addedAt: now,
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
    observedAt: now,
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
      now,
    ),
  };
}
test("exact identity keeps source-local copies, distinct resolutions, unknown identities and missing data", () => {
  const first = source(a, "radarr", [
    movie(4, 42, 2160),
    movie(1, 42),
    movie(3, null),
    movie(2, 43),
  ]);
  const second = source(b, "radarr", [
    {
      ...movie(1, 42),
      fileState: "none",
      resolution: null,
      declaredBytes: null,
    },
  ]);
  const out = projectMediaVersions(q, [first, second], now)!;
  expect(out).toMatchObject({
    total: 3,
    partial: true,
    physicalFileEvidence: "not-checked",
    physicalStorageTotal: null,
    sources: [
      { matchingCopies: 2, unknownIdentityCopies: 1 },
      { matchingCopies: 1, unknownIdentityCopies: 0 },
    ],
  });
  expect(
    out.rows.map((r) => [r.source, r.nativeId, r.resolution, r.fileState]),
  ).toEqual([
    [a, 1, 1080, "reported"],
    [a, 4, 2160, "reported"],
    [b, 1, null, "none"],
  ]);
  expect(matchesMediaVersions(out, q)).toBe(true);
  expect(matchesMediaVersions(out, { ...q, canonicalId: 43 })).toBe(false);
  expect(matchesMediaVersions(out, { ...q, sources: [b, a] })).toBe(false);
  expect(
    privateMediaVersionsOutput.safeParse({ ...out, physicalStorageTotal: 200 })
      .success,
  ).toBe(false);
  expect(projectMediaVersions(q, [first, null], now)).toMatchObject({
    total: 2,
    partial: true,
    sources: [{ state: "observed" }, { state: "unavailable" }],
  });
  expect(projectMediaVersions(q, [second, first], now)).toBeNull();
  expect(projectMediaVersions(q, [null, null], now)).toBeNull();
});
test("TVDB never matches TMDB numeric identity; source-declared series counts/bytes only", () => {
  const s: NativeLibraryVersion = {
    ...movie(1, 42),
    title: "Series",
    resolution: null,
    declaredEpisodeFiles: 3,
    declaredBytes: 999,
  };
  const sonarr = source(a, "sonarr", [s]),
    radarr = source(b, "radarr", [movie(1, 42)]);
  const series = projectMediaVersions(
    { ...q, kind: "series" },
    [sonarr, radarr],
    now,
  )!;
  expect(series).toMatchObject({
    partial: false,
    total: 1,
    sources: [{ state: "observed" }, { state: "not-applicable" }],
    rows: [{ source: a, declaredEpisodeFiles: 3, declaredBytes: 999 }],
  });
  const film = projectMediaVersions(q, [sonarr, radarr], now)!;
  expect(film.rows).toHaveLength(1);
  expect(film.rows[0]!.source).toBe(b);
  expect(
    projectMediaVersions(
      { ...q, kind: "series" },
      [source(a, "sonarr", [{ ...s, declaredEpisodeFiles: null }]), null],
      now,
    ),
  ).toBeNull();
});
test("sort before pagination; no matching known identity does not assert universal absence", () => {
  const first = source(
    a,
    "radarr",
    Array.from({ length: 25 }, (_, i) => movie(25 - i, 42)),
  );
  expect(
    projectMediaVersions(q, [first, source(b, "radarr", [])], now),
  ).toMatchObject({
    total: 25,
    nextPage: 2,
    rows: Array.from({ length: 20 }, (_, i) => ({ nativeId: i + 1 })),
  });
  expect(
    projectMediaVersions({ ...q, page: 2 }, [first, null], now),
  ).toMatchObject({
    total: 25,
    nextPage: null,
    rows: Array.from({ length: 5 }, (_, i) => ({ nativeId: i + 21 })),
  });
  expect(
    projectMediaVersions(
      { ...q, canonicalId: 99 },
      [source(a, "radarr", [movie(1, null)]), null],
      now,
    ),
  ).toMatchObject({ total: 0, partial: true });
});
