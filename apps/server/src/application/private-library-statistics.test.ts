import { expect, test } from "vitest";
import {
  projectPrivateLibraryStatistics,
  privateLibraryStatistics,
  matchesPrivateCatalogueStatistics,
} from "./private-library-statistics.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const observedAt = "2026-12-28T12:00:00.000Z";
const input = { source, includeStatistics: true as const };
test("source, kind, requested flag and matching counts are enforced at response boundary", () => {
  const stats = projectPrivateLibraryStatistics(
    "radarr",
    source,
    [
      {
        year: 2026,
        monitored: true,
        files: "reported",
        reportedFileBytes: 123,
        reportedResolution: 2160,
      },
      { year: 0, monitored: false, files: "none", reportedFileBytes: 999 },
    ],
    observedAt,
  );
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
  if (stats.kind !== "radarr") throw new Error("Wrong kind");
  const reply = {
    state: "observed" as const,
    kind: "radarr" as const,
    totalMatches: 2,
    statistics: stats,
    fileCounts: stats.files,
  };
  expect(matchesPrivateCatalogueStatistics(reply, input)).toBe(true);
  expect(matchesPrivateCatalogueStatistics(reply, { source })).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(reply, { ...input, source: "other" }),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics({ ...reply, kind: "sonarr" }, input),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics({ ...reply, totalMatches: 3 }, input),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      { ...reply, fileCounts: { reported: 0, none: 2, unknown: 0 } },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: { ...stats, years: { ...stats.years, unknown: 0 } },
      },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: {
          ...stats,
          storage: { ...stats.storage, declaredBytes: "0" },
        },
      },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: {
          ...stats,
          resolution: {
            ...stats.resolution,
            buckets: Array(5).fill({ resolution: 2160, count: 0 }),
          },
        },
      },
      input,
    ),
  ).toBe(false);
  expect(
    matchesPrivateCatalogueStatistics({ state: "unavailable" }, input),
  ).toBe(true);
  expect(matchesPrivateCatalogueStatistics({ state: "observed" }, input)).toBe(
    false,
  );
});
test("unknown and zero declared Sonarr counts cannot be conflated", () => {
  const stats = projectPrivateLibraryStatistics(
    "sonarr",
    source,
    [{ year: 0, monitored: false, files: "unknown" }],
    observedAt,
  );
  expect(privateLibraryStatistics.safeParse(stats).success).toBe(true);
  if (stats.kind !== "sonarr") throw new Error("Wrong kind");
  const reply = {
    state: "observed" as const,
    kind: "sonarr" as const,
    totalMatches: 1,
    statistics: stats,
  };
  expect(matchesPrivateCatalogueStatistics(reply, input)).toBe(true);
  expect(
    matchesPrivateCatalogueStatistics(
      {
        ...reply,
        statistics: {
          ...stats,
          episodeFiles: { ...stats.episodeFiles, declaredCount: "0" },
        },
      },
      input,
    ),
  ).toBe(false);
});
