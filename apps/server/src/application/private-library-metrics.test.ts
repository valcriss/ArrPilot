import { expect, test } from "vitest";
import { projectLibraryMetrics } from "./private-library-metrics.js";
import {
  projectLibraryOverview,
  privateLibraryOverviewInput,
} from "./private-library-overview.js";
import { projectPrivateLibraryStatistics } from "./private-library-statistics.js";
const a = "arr-00000000-0000-0000-0000-000000000001",
  b = "arr-00000000-0000-0000-0000-000000000002",
  at = "2026-12-28T15:00:00.000Z";
test("statistics and storage reports never expose title rows or manufacture shared-volume totals", () => {
  const input = privateLibraryOverviewInput.parse({ sources: [a, b] });
  const rows = [
    {
      title: "Private title",
      canonicalId: 42,
      monitored: true,
      fileState: "reported" as const,
      resolution: 1080 as const,
    },
  ];
  const out = projectLibraryOverview(
    input,
    [
      {
        source: a,
        kind: "radarr",
        observedAt: at,
        rows,
        statistics: projectPrivateLibraryStatistics(
          "radarr",
          a,
          [
            {
              files: "reported",
              year: 2026,
              monitored: true,
              reportedFileBytes: 123,
              reportedResolution: 1080,
            },
          ],
          at,
        ),
      },
      null,
    ],
    at,
  )!;
  const stats = projectLibraryMetrics(out, "statistics")!;
  expect(stats).toMatchObject({
    view: "statistics",
    partial: true,
    physicalStorageTotal: null,
    sources: [
      { source: a, state: "observed", statistics: { titles: 1 } },
      { source: b, state: "unavailable" },
    ],
  });
  expect(JSON.stringify(stats)).not.toContain("Private title");
  const storage = projectLibraryMetrics(out, "storage")!;
  expect(storage).toMatchObject({
    view: "storage",
    sharedVolumeRelationship: "not-established",
    physicalStorageTotal: null,
    sources: [
      {
        source: a,
        state: "observed",
        storage: {
          known: 1,
          unknown: 0,
          declaredBytes: "123",
          coverage: "reported-movie-files",
        },
      },
      { source: b, state: "unavailable" },
    ],
  });
  expect(JSON.stringify(storage)).not.toContain("monitoring");
});
