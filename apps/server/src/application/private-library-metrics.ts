import { z } from "zod";
import {
  privateLibraryOverviewInput,
  privateLibraryOverviewOutput,
} from "./private-library-overview.js";
import { privateLibraryStatistics } from "./private-library-statistics.js";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const count = z.int().min(0).max(20000);
const storage = z.strictObject({
  declaredBytes: z
    .string()
    .regex(/^(0|[1-9][0-9]{0,20})$/u)
    .nullable(),
  known: count,
  unknown: count,
  coverage: z.literal(["reported-movie-files", "registered-series"]),
  basis: z.literal("source-declared-not-physical-or-deduplicated"),
});
const unavailable = z.strictObject({ source, state: z.literal("unavailable") });
const statisticsEntry = z.discriminatedUnion("state", [
  unavailable,
  z
    .strictObject({
      source,
      state: z.literal("observed"),
      statistics: privateLibraryStatistics,
    })
    .refine((v) => v.statistics.source === v.source),
]);
const storageEntry = z.discriminatedUnion("state", [
  unavailable,
  z
    .strictObject({
      source,
      state: z.literal("observed"),
      kind: z.literal(["sonarr", "radarr"]),
      observedAt: z.iso.datetime(),
      storage,
    })
    .refine((v) =>
      v.kind === "radarr"
        ? v.storage.coverage === "reported-movie-files"
        : v.storage.coverage === "registered-series",
    ),
]);
export const privateLibraryMetricsInput = z.strictObject({
  sources: privateLibraryOverviewInput.shape.sources,
});
const common = {
  observedAt: z.iso.datetime(),
  basis: z.literal("selected-source-declared-observations"),
  partial: z.boolean(),
  physicalStorageTotal: z.null(),
  sharedVolumeRelationship: z.literal("not-established"),
};
export const privateLibraryMetricsOutput = z
  .discriminatedUnion("view", [
    z.strictObject({
      ...common,
      view: z.literal("statistics"),
      sources: z.array(statisticsEntry).min(1).max(2),
    }),
    z.strictObject({
      ...common,
      view: z.literal("storage"),
      sources: z.array(storageEntry).min(1).max(2),
    }),
  ])
  .refine(
    (v) =>
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      v.partial === v.sources.some((s) => s.state === "unavailable") &&
      v.sources.some((s) => s.state === "observed"),
  );
export function projectLibraryMetrics(
  out: z.infer<typeof privateLibraryOverviewOutput>,
  view: "statistics" | "storage",
) {
  const sources =
    view === "statistics"
      ? out.sources.map((s) =>
          s.state === "unavailable"
            ? s
            : { source: s.source, state: "observed", statistics: s.statistics },
        )
      : out.sources.map((s) => {
          if (s.state === "unavailable") return s;
          const stats = s.statistics;
          const storage =
            stats.kind === "radarr"
              ? {
                  declaredBytes: stats.storage.declaredBytes,
                  known: stats.storage.knownReportedFiles,
                  unknown: stats.storage.unknownReportedFiles,
                  coverage: "reported-movie-files",
                  basis: stats.storage.basis,
                }
              : {
                  declaredBytes: stats.seriesStorage.declaredBytes,
                  known: stats.seriesStorage.knownSeries,
                  unknown: stats.seriesStorage.unknownSeries,
                  coverage: "registered-series",
                  basis: stats.seriesStorage.basis,
                };
          return {
            source: s.source,
            state: "observed",
            kind: s.kind,
            observedAt: s.observedAt,
            storage,
          };
        });
  const result = privateLibraryMetricsOutput.safeParse({
    observedAt: out.observedAt,
    basis: "selected-source-declared-observations",
    view,
    sources,
    partial: out.partial,
    physicalStorageTotal: null,
    sharedVolumeRelationship: "not-established",
  });
  return result.success ? result.data : null;
}
