import {
  previewPrivateSonarrSeasons,
  privateSonarrSeasonChoice,
  privateSonarrSeasonPreview,
} from "./private-sonarr-season-preview.js";
import { z } from "zod";
import {
  privateSonarrEpisodeQuickDiagnostic,
  projectPrivateSonarrEpisodeQuickDiagnostic,
  privateSonarrSeasonQuickDiagnostic,
  projectPrivateSonarrSeasonQuickDiagnostics,
} from "./private-sonarr-episode-diagnostics.js";
import {
  privateEpisodeFileStatistics,
  summarizePrivateEpisodeFiles,
} from "./private-sonarr-episode-file-statistics.js";
import { sonarrDeclaredAudioSummary } from "./private-sonarr-native-audio.js";
import {
  libraryFileMetadata,
  libraryFileQualityMetadata,
} from "./private-library-file-metadata.js";
import {
  classifyPrivateEpisodeAvailability,
  privateEpisodeAvailability,
  privateSonarrSeasonCoverage,
  type PrivateSonarrSeasonCoverage,
} from "./private-sonarr-season-coverage.js";
import {
  maxPrivateSonarrEpisodes,
  type projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";

import {
  classifyPrivateEpisodeFile,
  privateEpisodeFileFilter,
} from "./private-sonarr-episode-file-filter.js";

const pageSize = 20;
const episodeCount = z.int().min(0).max(maxPrivateSonarrEpisodes);
const fileFilterSummary = z
  .strictObject({
    candidates: episodeCount,
    matched: episodeCount,
    excluded: episodeCount,
    unknown: episodeCount,
  })
  .refine((s) => s.candidates === s.matched + s.excluded + s.unknown);
export const privateEpisodeRef = z.string().regex(/^eps_[A-Za-z0-9_-]{43}$/u);
export const privateEpisodePageInput = z
  .strictObject({
    source: z
      .string()
      .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    episodeRef: privateEpisodeRef,
    includeFileDetails: z.boolean().optional(),
    includeDiagnostics: z.boolean().optional(),
    fileFilter: privateEpisodeFileFilter.optional(),
    includeFileStatistics: z.boolean().optional(),
    seasonChoice: privateSonarrSeasonChoice.optional(),
    availability: privateEpisodeAvailability.optional(),
    season: z.int().min(0).max(2147483647).optional(),
    page: z
      .int()
      .min(1)
      .max(Math.ceil(maxPrivateSonarrEpisodes / pageSize))
      .default(1),
  })
  .refine(
    (q) =>
      (q.fileFilter === undefined && q.includeFileStatistics !== true) ||
      q.includeFileDetails === true,
  );
const episodeRow = z
  .strictObject({
    seasonNumber: z.int().min(0),
    episodeNumber: z.int().min(0),
    title: z.string().max(160).nullable(),
    monitored: z.boolean().nullable(),
    hasFile: z.boolean().nullable(),
    declaredFile: z
      .strictObject({
        sizeBytes: z.int().positive().nullable(),
        resolution: z
          .string()
          .regex(/^[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/u)
          .nullable(),
        technical: libraryFileMetadata.optional(),
        quality: libraryFileQualityMetadata.optional(),
        audioSummary: sonarrDeclaredAudioSummary.optional(),
      })
      .refine(
        (f) =>
          f.sizeBytes !== null ||
          f.resolution !== null ||
          f.technical !== undefined ||
          f.quality !== undefined ||
          f.audioSummary !== undefined,
      )
      .optional(),
    airDateUtc: z.iso.datetime({ offset: true }).nullable(),
    airDate: z.iso.date().nullable(),
    diagnostic: privateSonarrEpisodeQuickDiagnostic.optional(),
  })
  .refine((row) => row.declaredFile === undefined || row.hasFile === true);
export const privateEpisodePageOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    state: z.literal("observed"),
    season: z.int().min(0).nullable(),
    seasons: z.array(z.int().min(0)).max(maxPrivateSonarrEpisodes),
    seasonCoverage: z
      .array(privateSonarrSeasonCoverage)
      .max(maxPrivateSonarrEpisodes),
    seasonPreview: privateSonarrSeasonPreview.optional(),
    page: z.int().positive(),
    totalMatches: episodeCount,
    fileFilterSummary: fileFilterSummary.optional(),
    fileStatistics: privateEpisodeFileStatistics.optional(),
    nextPage: z.int().positive().nullable(),
    diagnosticsObservedAtMs: z
      .int()
      .nonnegative()
      .max(8640000000000000)
      .optional(),
    diagnosticSeasonSummary: z
      .array(privateSonarrSeasonQuickDiagnostic)
      .max(maxPrivateSonarrEpisodes)
      .optional(),
    rows: z.array(episodeRow).max(pageSize),
  }),
]);

export function matchesEpisodePageDiagnostics(
  output: z.infer<typeof privateEpisodePageOutput>,
  includeDiagnostics: boolean | undefined,
): boolean {
  if (output.state !== "observed") return true;
  if (includeDiagnostics !== true)
    return (
      output.diagnosticsObservedAtMs === undefined &&
      output.diagnosticSeasonSummary === undefined &&
      output.rows.every((row) => row.diagnostic === undefined)
    );
  const observedAt = output.diagnosticsObservedAtMs;
  const summary = output.diagnosticSeasonSummary;
  if (
    observedAt === undefined ||
    summary === undefined ||
    summary.length !== output.seasonCoverage.length ||
    new Set(summary.map((s) => s.seasonNumber)).size !== summary.length ||
    !summary.every((s, i) => {
      const c = output.seasonCoverage[i]!;
      return (
        s.seasonNumber === c.seasonNumber &&
        s.total === c.total &&
        s.fileUnknown === c.unknown &&
        s.airTimeUnknown >= c.noFileDateUnknown &&
        s.airTimeUnknown + c.noFileAired + c.noFileFuture <= s.total &&
        s.pastWithoutFile.monitored +
          s.pastWithoutFile.unmonitored +
          s.pastWithoutFile.monitoringUnknown ===
          c.noFileAired
      );
    })
  )
    return false;
  // A filtered page is a subset of the full observed season summary.
  const pageSummary = projectPrivateSonarrSeasonQuickDiagnostics(
    output.rows,
    observedAt,
  );
  if (
    !pageSummary.every((p) => {
      const s = summary.find((v) => v.seasonNumber === p.seasonNumber);
      return (
        s !== undefined &&
        (
          [
            "total",
            "monitored",
            "unmonitored",
            "monitoringUnknown",
            "airTimeUnknown",
            "fileUnknown",
          ] as const
        ).every((k) => p[k] <= s[k]) &&
        (["monitored", "unmonitored", "monitoringUnknown"] as const).every(
          (k) => p.pastWithoutFile[k] <= s.pastWithoutFile[k],
        )
      );
    })
  )
    return false;
  return output.rows.every(
    (row) =>
      JSON.stringify(row.diagnostic) ===
      JSON.stringify(
        projectPrivateSonarrEpisodeQuickDiagnostic(row, observedAt),
      ),
  );
}

export function projectPrivateEpisodePage(
  episodes: NonNullable<ReturnType<typeof projectPrivateSonarrEpisodes>>,
  input: z.infer<typeof privateEpisodePageInput>,
  seasonCoverage: readonly PrivateSonarrSeasonCoverage[],
  observedAt: number,
): z.infer<typeof privateEpisodePageOutput> {
  const seasons = [
    ...new Set(episodes.map(({ seasonNumber }) => seasonNumber)),
  ];
  const candidates = episodes.filter(
    (episode) =>
      (input.season === undefined || episode.seasonNumber === input.season) &&
      (input.availability === undefined ||
        classifyPrivateEpisodeAvailability(episode, observedAt) ===
          input.availability),
  );
  const summary = {
    candidates: candidates.length,
    matched: 0,
    excluded: 0,
    unknown: 0,
  };
  const matches =
    input.fileFilter === undefined
      ? candidates
      : candidates.filter((row) => {
          const verdict = classifyPrivateEpisodeFile(row, input.fileFilter!);
          if (verdict === null) summary.unknown++;
          else if (verdict === false) summary.excluded++;
          else summary.matched++;
          return verdict === true;
        });
  const offset = (input.page - 1) * pageSize;
  return {
    state: "observed",
    season: input.season ?? null,
    seasons,
    seasonCoverage: [...seasonCoverage],
    ...(input.seasonChoice === undefined
      ? {}
      : {
          seasonPreview: previewPrivateSonarrSeasons(
            seasonCoverage,
            input.seasonChoice,
          ),
        }),
    page: input.page,
    totalMatches: matches.length,
    ...(input.includeFileStatistics === true
      ? { fileStatistics: summarizePrivateEpisodeFiles(matches) }
      : {}),
    ...(input.fileFilter === undefined ? {} : { fileFilterSummary: summary }),
    nextPage: offset + pageSize < matches.length ? input.page + 1 : null,
    ...(input.includeDiagnostics === true
      ? {
          diagnosticsObservedAtMs: observedAt,
          diagnosticSeasonSummary: projectPrivateSonarrSeasonQuickDiagnostics(
            episodes,
            observedAt,
          ),
        }
      : {}),
    rows: matches.slice(offset, offset + pageSize).map((row) => {
      const basic = { ...row };
      if (input.includeFileDetails !== true) delete basic.declaredFile;
      return episodeRow.parse({
        ...basic,
        ...(input.includeDiagnostics === true
          ? {
              diagnostic: projectPrivateSonarrEpisodeQuickDiagnostic(
                row,
                observedAt,
              ),
            }
          : {}),
      });
    }),
  };
}
