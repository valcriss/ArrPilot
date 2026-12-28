import type { LibraryRowMetadata } from "./private-library-metadata.js";
import { privateObservationEvidence } from "./private-observation-contract.js";
import {
  privateMovieReleaseDates,
  privateMovieReleaseWindow,
  movieDatesInWindow,
  type PrivateMovieReleaseDates,
} from "./private-movie-release-dates.js";
import { z } from "zod";
import { privateEpisodeRef } from "./local-mcp-private-episode-page.js";
import {
  maxPrivateCatalogueRows,
  maxStreamedRadarrCatalogueRows,
} from "./private-arr-catalogue-limits.js";
import { parsePrivateCatalogueIdentity } from "./private-catalogue-identity.js";
import {
  privateLibraryStatistics,
  projectPrivateLibraryStatistics,
} from "./private-library-statistics.js";

const pageSize = 20;
export const privateCataloguePageInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  title: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => parsePrivateCatalogueIdentity(value).type !== "invalid")
    .optional(),
  year: z.int().min(1).max(9999).optional(),
  monitoring: z.literal(["monitored", "unmonitored"]).optional(),
  fileState: z.literal(["reported", "none", "unknown"]).optional(),
  includeEpisodeRefs: z.boolean().optional(),
  includeNativeIds: z.boolean().optional(),
  includeReleaseDates: z.boolean().optional(),
  releaseWindow: privateMovieReleaseWindow.optional(),
  includeReleaseCoverage: z.boolean().optional(),
  includeFileCounts: z.boolean().optional(),
  includeStatistics: z.literal(true).optional(),
  page: z
    .int()
    .min(1)
    .max(Math.ceil(maxPrivateCatalogueRows / pageSize))
    .default(1),
});
const radarrResolution = z.literal([480, 576, 720, 1080, 2160, "unknown"]);
const maxOrdinaryPage = Math.ceil(maxPrivateCatalogueRows / pageSize);
export const privateSingleCataloguePageInput = privateCataloguePageInput
  .extend({
    extendedRadarr: z.literal(true).optional(),
    reuseObservation: z.literal(true).optional(),
    resolution: radarrResolution.optional(),
    includeResolution: z.literal(true).optional(),
    page: z
      .int()
      .min(1)
      .max(Math.ceil(maxStreamedRadarrCatalogueRows / pageSize))
      .default(1),
  })
  .refine(
    ({
      extendedRadarr,
      reuseObservation,
      page,
      includeEpisodeRefs,
      resolution,
      includeResolution,
      includeStatistics,
    }) =>
      extendedRadarr
        ? !includeEpisodeRefs && !(reuseObservation && includeStatistics)
        : reuseObservation === undefined &&
          page <= maxOrdinaryPage &&
          resolution === undefined &&
          includeResolution === undefined,
  );
// The private browser route supplies only these filters for its Radarr page.
export const privateWebRadarrPageInput = privateCataloguePageInput
  .pick({
    source: true,
    title: true,
    year: true,
    monitoring: true,
    fileState: true,
    releaseWindow: true,
    includeStatistics: true,
  })
  .extend({
    resolution: radarrResolution.optional(),
    page: z
      .int()
      .min(1)
      .max(Math.ceil(maxStreamedRadarrCatalogueRows / pageSize))
      .default(1),
  });

const pageRow = z.strictObject({
  title: z.string(),
  year: z.int(),
  monitored: z.boolean(),
  files: z.literal(["reported", "none", "unknown"]),
  episodeRef: privateEpisodeRef.optional(),
  nativeId: z.int().positive().max(2_147_483_647).optional(),
  releaseDates: privateMovieReleaseDates.optional(),
  reportedResolution: z.literal([480, 576, 720, 1080, 2160]).optional(),
});
const cataloguePageOutput = (countLimit: number, allowObservation = false) =>
  z.discriminatedUnion("state", [
    z.strictObject({
      state: z.literal("unavailable"),
      reason: z.literal("catalogue-too-large").optional(),
    }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.literal(["sonarr", "radarr"]),
      page: z.int().positive(),
      totalMatches: z.int().min(0).max(countLimit),
      nextPage: z.int().positive().nullable(),
      observation: (allowObservation
        ? privateObservationEvidence
        : z.never()
      ).optional(),
      rows: z.array(pageRow).max(pageSize),
      statistics: privateLibraryStatistics.optional(),
      fileCounts: z
        .strictObject({
          reported: z.int().min(0).max(countLimit),
          none: z.int().min(0).max(countLimit),
          unknown: z.int().min(0).max(countLimit),
        })
        .optional(),
      releaseCoverage: z
        .strictObject({
          considered: z.int().min(0).max(countLimit),
          outside: z.int().min(0).max(countLimit),
          missing: z.int().min(0).max(countLimit),
        })
        .optional(),
    }),
  ]);

export const privateCataloguePageOutput = cataloguePageOutput(
  maxPrivateCatalogueRows,
);
export const privateSingleCataloguePageOutput = cataloguePageOutput(
  maxStreamedRadarrCatalogueRows,
  true,
);

type Row = Pick<z.infer<typeof pageRow>, "title" | "year" | "monitored"> &
  LibraryRowMetadata & {
    id: number;
    canonicalId?: number;
  };
type SeriesRow = Row & { reportedEpisodeFiles?: number };
type MovieRow = Row & {
  hasFile: boolean;
  reportedFileBytes?: number;
  reportedResolution?: z.infer<typeof pageRow>["reportedResolution"];
  releaseDates?: PrivateMovieReleaseDates;
};
type Catalogue =
  | { kind: "sonarr"; library: { series: SeriesRow[] } }
  | { kind: "radarr"; library: { movies: MovieRow[] } };

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** One bounded read is projected in memory; no cursor, cache or vendor paths. */
export function projectPrivateCataloguePage(
  catalogue: Catalogue,
  input: Omit<z.infer<typeof privateCataloguePageInput>, "source"> & {
    source?: string;
    resolution?: z.infer<typeof privateWebRadarrPageInput>["resolution"];
    includeReportedResolution?: boolean;
  },
  issueEpisodeRef?: (seriesId: number) => string | undefined,
): z.infer<typeof privateCataloguePageOutput> {
  const inputTitle = input.title ?? "";
  const query = parsePrivateCatalogueIdentity(inputTitle);
  const title = query.type === "title" ? fold(inputTitle) : "";

  const rows =
    catalogue.kind === "sonarr"
      ? catalogue.library.series.map((row) => ({
          ...row,
          releaseDates: undefined,
          reportedResolution: undefined,
          files:
            row.reportedEpisodeFiles === undefined
              ? ("unknown" as const)
              : row.reportedEpisodeFiles === 0
                ? ("none" as const)
                : ("reported" as const),
        }))
      : catalogue.library.movies.map((row) => ({
          ...row,
          files: row.hasFile ? ("reported" as const) : ("none" as const),
        }));
  const period = input.releaseWindow;
  const coverage =
    period && input.includeReleaseCoverage && catalogue.kind === "radarr"
      ? { considered: 0, outside: 0, missing: 0 }
      : undefined;
  const matches = rows
    .flatMap((row) => {
      const folded = fold(row.title);
      const matchesTitle =
        query.type === "title"
          ? folded.includes(title)
          : query.type === "identity" &&
            query.kind === catalogue.kind &&
            row.canonicalId === query.id;
      if (
        !matchesTitle ||
        (input.year !== undefined && row.year !== input.year) ||
        (input.monitoring !== undefined &&
          row.monitored !== (input.monitoring === "monitored")) ||
        (input.fileState !== undefined && row.files !== input.fileState) ||
        (input.resolution !== undefined &&
          (catalogue.kind !== "radarr" ||
            row.files !== "reported" ||
            (input.resolution === "unknown"
              ? row.reportedResolution !== undefined
              : row.reportedResolution !== input.resolution)))
      )
        return [];
      const match =
        period && catalogue.kind === "radarr"
          ? movieDatesInWindow(row.releaseDates, period)
          : undefined;
      if (coverage) {
        coverage.considered++;
        const hasDate =
          period?.kind === undefined
            ? row.releaseDates !== undefined
            : row.releaseDates?.[period.kind] !== undefined;
        if (!hasDate) coverage.missing++;
        else if (!match) coverage.outside++;
      }
      return period && !match ? [] : [{ row, folded, match }];
    })
    .sort((a, b) => {
      if (a.match && b.match && a.match.first !== b.match.first)
        return a.match.first < b.match.first ? -1 : 1;
      return a.folded < b.folded
        ? -1
        : a.folded > b.folded
          ? 1
          : a.row.year - b.row.year || a.row.id - b.row.id;
    });
  const offset = (input.page - 1) * pageSize;
  const fileCounts = input.includeFileCounts
    ? { reported: 0, none: 0, unknown: 0 }
    : undefined;
  if (fileCounts) for (const { row } of matches) fileCounts[row.files]++;
  const statistics =
    input.includeStatistics && input.source
      ? projectPrivateLibraryStatistics(
          catalogue.kind,
          input.source,
          matches.map(({ row }) => row),
          new Date().toISOString(),
        )
      : undefined;
  return {
    state: "observed",
    kind: catalogue.kind,
    page: input.page,
    totalMatches: matches.length,
    ...(fileCounts === undefined ? {} : { fileCounts }),
    ...(statistics === undefined ? {} : { statistics }),
    ...(coverage === undefined ? {} : { releaseCoverage: coverage }),
    nextPage: offset + pageSize < matches.length ? input.page + 1 : null,
    rows: matches.slice(offset, offset + pageSize).map(({ row, match }) => {
      const { id, title, year, monitored, files } = row;
      const releaseDates =
        match?.dates ??
        (input.includeReleaseDates && catalogue.kind === "radarr"
          ? row.releaseDates
          : undefined);
      const episodeRef =
        input.includeEpisodeRefs && catalogue.kind === "sonarr"
          ? issueEpisodeRef?.(id)
          : undefined;
      return {
        title,
        year,
        monitored,
        files,
        ...(catalogue.kind === "radarr" &&
        input.includeReportedResolution &&
        files === "reported" &&
        row.reportedResolution !== undefined
          ? { reportedResolution: row.reportedResolution }
          : {}),
        ...(input.includeNativeIds &&
        Number.isSafeInteger(id) &&
        id > 0 &&
        id <= 2_147_483_647
          ? { nativeId: id }
          : {}),
        ...(episodeRef === undefined ? {} : { episodeRef }),
        ...(releaseDates === undefined ? {} : { releaseDates }),
      };
    }),
  };
}
