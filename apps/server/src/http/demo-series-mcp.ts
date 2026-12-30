import { productVersion } from "@arrpilot/core";
import {
  demoFilmFollowupResult,
  type DemoFilmFollowupResult,
} from "../application/demo-film-followup.js";
import {
  isolatedReleasePage,
  isolatedReleasePageRequest,
  type IsolatedReleasePage,
  type IsolatedReleasePageRequest,
} from "../application/isolated-arr-release-pages.js";
import {
  isolatedReleaseComparisonRequest,
  isolatedReleaseComparison,
  type IsolatedReleaseComparison,
  type IsolatedReleaseComparisonRequest,
} from "../application/isolated-arr-release-projection.js";
import {
  demoReadInterruptionSchema,
  type DemoAdmitted,
} from "../application/demo-read-admission.js";
import {
  demoEpisodeBatchReceiptRequest,
  demoEpisodeBatchFollowupResult,
  type DemoEpisodeBatchFollowupResult,
  demoEpisodeBatchReceiptResult,
  type DemoEpisodeBatchReceiptRequest,
  type DemoEpisodeBatchReceiptResult,
} from "../application/demo-episode-batch-receipts.js";
import {
  demoEpisodeReleaseBatchRequest,
  demoEpisodeReleaseBatchResult,
  type DemoEpisodeReleaseBatchRequest,
  type DemoEpisodeReleaseBatchResult,
} from "../application/demo-episode-release-batch.js";
import {
  demoEpisodeReleaseRequest,
  demoEpisodeReleaseReviewRequest,
  demoEpisodeReleaseReceiptRequest,
  demoEpisodeReleaseReceiptResult,
  demoEpisodeReleaseFollowupResult,
  type DemoEpisodeReleaseFollowupResult,
  type DemoEpisodeReleaseReceiptRequest,
  type DemoEpisodeReleaseReceiptResult,
  demoEpisodeReleaseReviewResult,
  type DemoEpisodeReleaseReviewRequest,
  type DemoEpisodeReleaseReviewResult,
  demoEpisodeReleaseResult,
  type DemoEpisodeReleaseRequest,
  type DemoEpisodeReleaseResult,
} from "../application/demo-episode-release-pages.js";
import type { createLocalMcpLibraryBrowse } from "../application/local-mcp-library-browse.js";
import { fixtureLibraryPageHandle } from "../application/local-mcp-library-cursors.js";
import {
  fixtureAdditionBatchChoice,
  fixtureAdditionBatchResult,
} from "../application/fixture-addition-batch.js";
import {
  fixtureAdditionChoiceSchema,
  fixtureAdditionPreviewSchema,
} from "../application/fixture-addition-preview.js";
import {
  fixtureDestinationChoiceSchema,
  fixtureDestinationPreviewSchema,
} from "../application/fixture-destination-preview.js";
import {
  fixtureSourceReferencesSchema,
  type FixtureSourceReferences,
} from "../application/arr-default-references.js";
import {
  demoMonitoringHistoryOutput,
  demoMonitoringSimulationInput,
  demoMonitoringSimulationUndoBatchInput,
  demoMonitoringSimulationUndoBatchOutput,
  demoMonitoringSimulationReceipt,
  demoMonitoringSimulationUndoOutput,
  demoMonitoringUndoInput,
  demoMonitoringUndoOutput,
} from "./demo-monitoring-history-schema.js";
import type {
  DemoMonitoringSimulationReceipt,
  DemoMonitoringSimulationUndo,
} from "../application/demo-monitoring-simulation-journal.js";
import type {
  DemoMonitoringHistory,
  DemoMonitoringUndoPreview,
  DemoMonitoringUndoRequest,
} from "@arrpilot/core";
import {
  demoSeriesPauseInput,
  demoSeriesActivationInput,
  demoSeriesMonitoringBatchInput,
  demoMixedMonitoringBatchInput,
  demoMixedMonitoringBatchOutput,
  demoSeriesMonitoringBatchOutput,
  demoSeriesActivationOutput,
  demoSeriesPauseOutput,
} from "./demo-series-pause-schema.js";
import type {
  DemoSeriesPauseRequest,
  DemoSeriesActivationRequest,
  DemoSeriesMonitoringBatchRequest,
  DemoMixedMonitoringBatchRequest,
  DemoSeriesMonitoringBatchResult,
  DemoSeriesActivationResult,
  DemoSeriesPauseResult,
} from "@arrpilot/core";
import {
  demoSeriesBatchReviewInput,
  demoSeriesBatchReviewOutput,
  demoSeriesEpisodeInput,
  demoSeriesEpisodeOutput,
  demoSeriesSeasonInput,
  demoSeriesSettingsInput,
  demoSeriesSettingsOutput,
  demoSeriesSeasonOutput,
} from "./demo-series-seasons-schema.js";
import {
  previewDemoSeriesScope,
  withDemoSonarrIntent,
  withDemoEpisodeMonitoring,
  type DemoSeriesEpisodes,
  type DemoSeriesSettingsChoice,
  type DemoSeriesSettingsPreview,
  type DemoEpisodePosition,
  type DemoSeriesSelection,
  type DemoSeriesSeasons,
} from "@arrpilot/core";
import { demoReleaseSessionPattern } from "@arrpilot/core";
import {
  demoReleasePageMaximum,
  demoFilmReviewEvidence,
  type DemoFilmReview,
  type DemoFilmReviewInput,
  type DemoReleasePage,
  type DemoReleasePageInput,
} from "../application/demo-release-pages.js";
import { reviewDemoSeriesBatch } from "../application/demo-series-batch-review.js";
import {
  demoFilmReceiptInput,
  demoFilmReceiptSchema,
  type DemoFilmReceipt,
  type DemoFilmReceiptInput,
} from "../application/demo-film-receipts.js";
import {
  demoFilmReviewInput,
  demoReleasePageInput,
} from "./demo-release-page-schema.js";
import { registerDemoMoviePreview } from "./demo-movie-preview-mcp.js";
import type { DemoMoviePreviewReader } from "../application/demo-movie-preview.js";
import { registerDemoCalendar } from "./demo-calendar-mcp.js";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import {
  demoSourceIdPattern,
  demoMovieMatches,
  demoMovieSearchTitleLimit,
  searchDemoMovies,
  selectDemoHealthSource,
  demoMissingFilmStates,
  demoFilmMinimums,
  demoGenres,
  demoQueueObservations,
  demoFilmDateSources,
  demoMissingDateSources,
  demoMissingDecisionReasons,
  maxDemoMissingAgeDays,
  demoCollectionMemberStates,
  demoCollectionObservations,
  demoMissingWorkUnresolvedReasons,
  demoFilmResolutions,
  demoCandidateId,
  demoCandidateFilters,
  defaultDemoCandidateFilter,
  filterDemoFilmCandidates,
  demoCandidateDecisions,
  demoCandidateReasons,
  demoCandidateObservationStates,
  demoCandidateSourceStates,
  demoCandidateTimestampPattern,
  maxDemoCandidatesPerFilm,
  maxDemoFilmCandidateGroups,
  demoFilmQualityStates,
  demoNativeQualityStates,
  maxDemoMatchedRadarrFormats,
  demoMediaLabelPattern,
  maxDemoAudioStreams,
  maxDemoSubtitleStreams,
  demoTrackLanguagePattern,
  filterDemoMissingRows,
  projectDemoMissingFilms,
  projectDemoMissingEpisodes,
  maxDemoCollectionMembers,
  maxDemoCollectionsPerSource,
  demoSeasonSorts,
  filterDemoSeasons,
  demoMissingEpisodeStates,
  demoSeriesLifecycles,
  demoEpisodeObservations,
  demoEpisodePeerObservations,
  maxDemoEpisodesPerSource,
  demoEpisodeScopeKinds,
  demoEpisodeScopeMatches,
  maxDemoEpisodeScopeGroups,
  maxDemoDeclaredEpisodes,
  type DemoCalendar,
  type DemoComparison,
  type DemoMissingEpisodes,
  type DemoMonitoringSummary,
  type DemoMonitoringEvidence,
  demoMonitoringEvidenceStates,
  type DemoMissingFilms,
  demoLibraryCursorPattern,
  queryDemoLibrary,
  maxDemoSources,
  maxDemoHealthChanges,
  type DemoLibraryQuery,
  type DemoLibraryResult,
  type DemoHealthResult,
  type DemoMoviesResult,
  type DemoSeriesResult,
  type DemoWorksResult,
} from "@arrpilot/core";
import { demoLibraryQuerySchema } from "./demo-library-query-schema.js";
import { readDemoSeries } from "../application/demo-series.js";

const mediaRow = z.strictObject({
  id: z.int().positive(),
  title: z.string().min(1).max(160),
  year: z.int().min(1900).max(2200),
  monitored: z.boolean(),
});
const seriesResultSchema = z.strictObject({
  series: z.array(mediaRow).max(20),
});
const moviesResultSchema = z.strictObject({
  movies: z.array(mediaRow.extend({ hasFile: z.boolean() })).max(20),
});

const sourceId = z.string().regex(demoSourceIdPattern);
const contentCounts = z.strictObject({
  monitored: z.int().min(0).max(20),
  unmonitored: z.int().min(0).max(20),
});
const episodeCount = z
  .int()
  .min(0)
  .max(20 * maxDemoEpisodesPerSource);
const monitoringSummarySchema = z.strictObject({
  sources: z
    .array(
      z.union([
        z.strictObject({
          id: sourceId,
          kind: z.enum(["sonarr", "radarr"]),
          status: z.literal("unavailable"),
        }),
        z.strictObject({
          id: sourceId,
          kind: z.literal("radarr"),
          status: z.literal("available"),
          contents: contentCounts,
        }),
        z.strictObject({
          id: sourceId,
          kind: z.literal("sonarr"),
          status: z.literal("available"),
          contents: contentCounts,
          episodes: z.strictObject({
            state: z.enum(["observed", "empty", "partial", "unavailable"]),
            scope: z.literal("observed-only"),
            seriesWithEvidence: z.int().min(0).max(20),
            seriesWithoutEvidence: z.int().min(0).max(20),
            counts: z
              .strictObject({
                observed: episodeCount,
                configured: episodeCount,
                effective: episodeCount,
              })
              .nullable(),
          }),
        }),
      ]),
    )
    .max(maxDemoSources),
});
const observedCopy = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sonarr"),
    source: sourceId,
    media: mediaRow,
  }),
  z.strictObject({
    kind: z.literal("radarr"),
    source: sourceId,
    media: mediaRow.extend({ hasFile: z.boolean() }),
  }),
]);
const workResultSchema = z.strictObject({
  works: z
    .array(
      z.strictObject({
        identity: z.strictObject({
          service: z.enum(["tvdb", "tmdb"]),
          id: z.int().positive(),
        }),
        kind: z.enum(["sonarr", "radarr"]),
        copies: z.array(observedCopy).min(1).max(160),
      }),
    )
    .max(160),
  unresolved: z
    .array(
      z.strictObject({
        reason: z.enum(["missing-id", "conflicting-ids"]),
        copy: observedCopy,
      }),
    )
    .max(160),
  sources: z
    .array(
      z.strictObject({
        id: sourceId,
        kind: z.enum(["sonarr", "radarr"]),
        status: z.enum(["available", "unavailable"]),
      }),
    )
    .max(maxDemoSources),
});
const libraryPageSchema = z.strictObject({
  rows: z.array(observedCopy).max(100),
  sources: z
    .array(
      z.strictObject({
        id: sourceId,
        status: z.enum(["available", "unavailable"]),
      }),
    )
    .max(maxDemoSources),
  nextCursor: z.string().regex(demoLibraryCursorPattern).nullable(),
});
const libraryResultSchema = z.strictObject({
  sources: z
    .array(
      z.union([
        z.strictObject({
          id: sourceId,
          kind: z.enum(["sonarr", "radarr"]),
          status: z.literal("unavailable"),
        }),
        z.strictObject({
          id: sourceId,
          kind: z.literal("sonarr"),
          status: z.literal("available"),
          library: seriesResultSchema,
        }),
        z.strictObject({
          id: sourceId,
          kind: z.literal("radarr"),
          status: z.literal("available"),
          library: moviesResultSchema,
        }),
      ]),
    )
    .max(maxDemoSources),
});

const healthBase = { id: sourceId, kind: z.enum(["sonarr", "radarr"]) };
const healthChanges = z
  .array(
    z.strictObject({
      at: z.iso.datetime(),
      from: z.enum(["available", "unavailable"]).nullable(),
      to: z.enum(["available", "unavailable"]),
    }),
  )
  .min(1)
  .max(maxDemoHealthChanges);
const healthSchema = z.strictObject({
  sources: z
    .array(
      z.discriminatedUnion("state", [
        z.strictObject({
          ...healthBase,
          state: z.literal("unknown"),
          checkedAt: z.null(),
          itemCount: z.null(),
          changes: z.tuple([]),
          diagnostic: z.null(),
        }),
        z.strictObject({
          ...healthBase,
          state: z.literal("unavailable"),
          checkedAt: z.iso.datetime(),
          itemCount: z.null(),
          changes: healthChanges,
          diagnostic: z.null(),
        }),
        z.strictObject({
          ...healthBase,
          state: z.literal("available"),
          checkedAt: z.iso.datetime(),
          itemCount: z.int().min(0).max(20),
          changes: healthChanges,
          diagnostic: z.enum(["clear", "indexer-degraded", "unobserved"]),
        }),
      ]),
    )
    .max(maxDemoSources),
});

const missingGenres = z
  .array(z.enum(demoGenres))
  .max(demoGenres.length)
  .nullable();
const qualityCount = z.int().min(0).max(20);
const qualityAxis = z.strictObject({
  reached: qualityCount,
  below: qualityCount,
  unknown: qualityCount,
});
const candidateObservationSchema = z.strictObject({
  status: z.enum(demoCandidateObservationStates),
  capturedAt: z.string().regex(demoCandidateTimestampPattern),
  checkedAt: z.string().regex(demoCandidateTimestampPattern),
  sources: z
    .array(
      z.strictObject({
        id: sourceId,
        status: z.enum(demoCandidateSourceStates),
        count: z.int().nonnegative().nullable(),
      }),
    )
    .min(1)
    .max(maxDemoSources),
});
const reportedLanguageCodes = z
  .array(z.string().regex(demoTrackLanguagePattern))
  .max(maxDemoAudioStreams)
  .nullable();
const candidateRowsSchema = z
  .array(
    z.strictObject({
      id: z.string().regex(demoCandidateId),
      resolution: z.literal(demoFilmResolutions).nullable(),
      advertisedSizeBytes: z.int().positive().nullable().optional(),
      sizeDeltaBytes: z
        .int()
        .nullable()
        .optional()
        .describe(
          "Advertised minus present bytes, null if either value is unknown.",
        ),
      audioLanguages: z
        .strictObject({
          presentReported: reportedLanguageCodes,
          candidateAdvertised: reportedLanguageCodes,
          sharedReported: reportedLanguageCodes.describe(
            "Exact shared codes after case normalization, null when no comparison is possible. Not a track or absence claim.",
          ),
        })
        .optional(),
      customFormatScore: z.int().min(-2147483648).max(2147483647).nullable(),
      decision: z.enum(demoCandidateDecisions),
      reasons: z
        .array(z.enum(demoCandidateReasons))
        .max(demoCandidateReasons.length)
        .nullable(),
    }),
  )
  .min(1)
  .max(maxDemoCandidatesPerFilm);
const candidateGroupsSchema = z
  .array(
    z.strictObject({
      source: sourceId,
      filmId: z.int().positive(),
      provenance: z.literal("synthetic-release"),
      presentSizeBytes: z.int().positive().nullable().optional(),
      candidates: candidateRowsSchema,
    }),
  )
  .max(maxDemoFilmCandidateGroups);
const releasePageSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({
    status: z.literal("available"),
    sessionId: z.string().regex(demoReleaseSessionPattern),
    source: sourceId,
    filmId: z.int().positive(),
    page: z.int().positive(),
    pageSize: z.int().min(1).max(demoReleasePageMaximum),
    total: z.int().min(1).max(maxDemoCandidatesPerFilm),
    hasNext: z.boolean(),
    candidates: candidateRowsSchema,
    reviewRefs: z
      .array(
        z.strictObject({
          id: z.string().regex(demoCandidateId),
          reviewRef: z.string().regex(demoReleaseSessionPattern),
        }),
      )
      .min(1)
      .max(maxDemoCandidatesPerFilm)
      .optional(),
  }),
]);
const filmReviewSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({
    status: z.literal("reviewed"),
    source: sourceId,
    filmId: z.int().positive(),
    tmdbId: z.int().positive(),
    candidateId: z.string().regex(demoCandidateId),
    fileObserved: z.literal(true),
    evidence: z.enum(demoFilmReviewEvidence),
    provenance: z.literal("synthetic-release"),
  }),
]);
const candidateViewSchema = z.strictObject({
  filter: z.enum(demoCandidateFilters),
  counts: z.strictObject({
    compatible: z.int().nonnegative(),
    rejected: z.int().nonnegative(),
    unknown: z.int().nonnegative(),
  }),
  groups: candidateGroupsSchema,
  observation: candidateObservationSchema.nullable(),
});

const missingFilmsSchema = z.strictObject({
  asOf: z.iso.date(),
  sources: z
    .array(
      z.strictObject({
        id: sourceId,
        status: z.enum(["available", "unavailable"]),
        queueObservation: z.enum(demoQueueObservations).optional(),
        collectionsObservation: z.enum(demoCollectionObservations).optional(),
      }),
    )
    .max(maxDemoSources),
  rows: z
    .array(
      z.strictObject({
        source: sourceId,
        film: mediaRow.extend({ hasFile: z.literal(false) }),
        genres: missingGenres,
        state: z.enum(demoMissingFilmStates),
        eligibleOn: z.iso.date().nullable(),
        minimum: z.enum(demoFilmMinimums).nullable(),
        dateSources: z.array(z.enum(demoFilmDateSources)).max(2),
      }),
    )
    .max(maxDemoSources * 20),
  collections: z
    .array(
      z.strictObject({
        source: sourceId,
        id: sourceId,
        title: z.string().min(1).max(160),
        members: z
          .array(
            z.strictObject({
              title: z.string().min(1).max(160),
              movieId: z.int().positive().nullable(),
              state: z.enum(demoCollectionMemberStates),
            }),
          )
          .min(1)
          .max(maxDemoCollectionMembers),
      }),
    )
    .max(maxDemoSources * maxDemoCollectionsPerSource),
  works: z
    .array(
      z.strictObject({
        tmdbId: z.int().positive().nullable(),
        unresolved: z.enum(demoMissingWorkUnresolvedReasons).nullable(),
        copies: z
          .array(
            z.strictObject({
              source: sourceId,
              film: mediaRow.extend({ hasFile: z.boolean() }),
              state: z.enum([...demoMissingFilmStates, "present"]),
            }),
          )
          .min(1)
          .max(maxDemoSources * 20),
      }),
    )
    .max(maxDemoSources * 20)
    .optional(),
  candidateObservation: candidateObservationSchema.optional(),
  candidateComparisons: candidateGroupsSchema.optional(),
  qualityComparisons: z
    .array(
      z.strictObject({
        tmdbId: z.int().positive(),
        copies: z
          .array(
            z.strictObject({
              source: sourceId,
              filmId: z.int().positive(),
            }),
          )
          .min(2)
          .max(maxDemoSources),
      }),
    )
    .max(maxDemoSources * 10)
    .optional()
    .describe(
      "References to present quality rows for an unambiguous TMDB work. Compare the linked rows per source; no cross-profile ranking.",
    ),
  qualitySummary: z
    .array(
      z.strictObject({
        source: sourceId,
        observations: z
          .strictObject({
            covered: qualityCount,
            resolution: qualityAxis,
            nativeQuality: qualityAxis.extend({ notAllowed: qualityCount }),
            scoreMinimum: qualityAxis,
            scoreTarget: qualityAxis,
          })
          .nullable(),
      }),
    )
    .max(maxDemoSources)
    .optional()
    .describe(
      "Counts per authorized Radarr source for present film copies with a demo target only, not the entire catalogue. Null observations mean the source is unavailable. Each axis partitions the same covered set independently.",
    ),
  quality: z
    .array(
      z.strictObject({
        source: sourceId,
        film: mediaRow.extend({ hasFile: z.literal(true) }),
        target: z.literal(demoFilmResolutions),
        observed: z
          .literal(demoFilmResolutions)
          .nullable()
          .describe(
            "Resolution reported by the Radarr file catalogue; not measured. Null when unavailable or ambiguous.",
          ),
        state: z.enum(demoFilmQualityStates),
        fileSizeBytes: z.int().positive().nullable().optional(),
        nativeQuality: z
          .strictObject({
            id: z.int().min(1).max(2147483647).nullable(),
            state: z.enum(demoNativeQualityStates),
          })
          .optional(),

        mediaInfo: z
          .strictObject({
            videoCodec: z.string().regex(demoMediaLabelPattern).nullable(),
            videoDynamicRangeType: z
              .string()
              .regex(demoMediaLabelPattern)
              .nullable(),
            audioStreams: z
              .array(
                z.strictObject({
                  codec: z.string().regex(demoMediaLabelPattern).nullable(),
                  channels: z.number().positive().max(32).nullable(),
                  language: z
                    .string()
                    .regex(demoTrackLanguagePattern)
                    .nullable(),
                }),
              )
              .max(maxDemoAudioStreams)
              .nullable(),
            subtitleStreams: z
              .array(
                z.strictObject({
                  language: z
                    .string()
                    .regex(demoTrackLanguagePattern)
                    .nullable(),
                  format: z.string().regex(demoMediaLabelPattern).nullable(),
                  forced: z.boolean().nullable(),
                  hearingImpaired: z.boolean().nullable(),
                }),
              )
              .max(maxDemoSubtitleStreams)
              .nullable(),
          })
          .nullable()
          .optional()
          .describe(
            "Radarr-declared file media labels, not independently measured. Null fields are unverified. Empty audioStreams or subtitleStreams means Radarr listed no tracks of that type, not proof of absence from the file.",
          ),
        matchedFormats: z
          .array(
            z.strictObject({
              id: z.int().min(1).max(2147483647),
              name: z.string().min(1).max(160),
              configuredPoints: z
                .int()
                .min(-2147483648)
                .max(2147483647)
                .nullable()
                .optional(),
            }),
          )
          .max(maxDemoMatchedRadarrFormats)
          .nullable()
          .optional()
          .describe(
            "Formats declared for this file. Configured points come from its own linked Radarr profile and do not recalculate the file score; null means unverified. An empty list means no formats declared.",
          ),
        formatScore: z
          .strictObject({
            observed: z.int().min(-2147483648).max(2147483647).nullable(),
            meetsMinimum: z.boolean().nullable(),
            meetsTarget: z.boolean().nullable(),
            meetsEffectiveCutoff: z.boolean().nullable(),
          })
          .optional()
          .describe(
            "Score declared by the same Radarr movie file; null means unavailable or comparison not verified. Effective cutoff uses the minimum when upgrades are disabled.",
          ),
        nativeProfile: z
          .strictObject({
            id: z.int().min(1).max(2147483647),
            name: z.string().min(1).max(160),
            cutoff: z.int().min(0).max(2147483647),
            cutoffName: z.string().min(1).max(160).nullable(),
            upgradeAllowed: z.boolean(),
            minFormatScore: z.int().min(-2147483648).max(2147483647),
            cutoffFormatScore: z.int().min(-2147483648).max(2147483647),
          })
          .nullable()
          .optional(),
      }),
    )
    .max(maxDemoSources * 20),
});
const seasonCompletenessRows = z
  .array(
    z.strictObject({
      source: sourceId,
      series: mediaRow,
      season: z.int().min(1).max(9999),
      aired: z.int().min(0).max(maxDemoEpisodesPerSource),
      present: z.int().min(0).max(maxDemoEpisodesPerSource),
      monitoredAired: z.int().min(0).max(maxDemoEpisodesPerSource),
      monitoredPresent: z.int().min(0).max(maxDemoEpisodesPerSource),
      upcoming: z.int().min(0).max(maxDemoEpisodesPerSource),
      unknown: z.int().min(0).max(maxDemoEpisodesPerSource),
      holes: z.array(z.int().min(1).max(9999)).max(maxDemoEpisodesPerSource),
    }),
  )
  .max(maxDemoSources * maxDemoEpisodesPerSource);
const missingEpisodesSchema = z.strictObject({
  asOf: z.iso.date(),
  sources: z
    .array(
      z.strictObject({
        id: sourceId,
        status: z.enum(["available", "unavailable"]),
        queueObservation: z.enum(demoQueueObservations).optional(),
      }),
    )
    .max(maxDemoSources),
  rows: z
    .array(
      z.strictObject({
        source: sourceId,
        series: mediaRow,
        season: z.int().min(0).max(9999),
        episode: z.int().min(1).max(9999),
        monitored: z.boolean(),
        inProgress: z.boolean(),
        state: z.enum(demoMissingEpisodeStates),
        airedOn: z.iso.date().nullable(),
        genres: missingGenres,
      }),
    )
    .max(maxDemoSources * maxDemoEpisodesPerSource),
  seasons: seasonCompletenessRows,
  candidateScopes: z
    .array(
      z.strictObject({
        source: sourceId,
        seriesId: z.int().positive(),
        season: z.int().min(1).max(9999),
        episode: z.int().min(1).max(9999),
        provenance: z.literal("synthetic-sonarr-release"),
        candidates: z
          .array(
            z.strictObject({
              id: z.string().regex(demoCandidateId),
              fullSeason: z.boolean().nullable(),
              seasonNumber: z.int().min(1).max(9999).nullable(),
              episodeNumbers: z
                .array(z.int().min(1).max(9999))
                .max(maxDemoDeclaredEpisodes)
                .nullable(),
              kind: z.enum(demoEpisodeScopeKinds),
              match: z.enum(demoEpisodeScopeMatches),
            }),
          )
          .min(1)
          .max(maxDemoCandidatesPerFilm),
      }),
    )
    .max(maxDemoEpisodeScopeGroups)
    .optional()
    .describe(
      "Synthetic Sonarr episode scope evidence. Match classifies scope only, never availability or compatibility. Unlisted episodes are not assumed absent.",
    ),
  comparisons: z
    .array(
      z.strictObject({
        source: sourceId,
        seriesId: z.int().positive(),
        season: z.int().min(1).max(9999),
        episode: z.int().min(1).max(9999),
        tvdbId: z.int().positive(),
        peers: z
          .array(
            z.strictObject({
              source: sourceId,
              seriesId: z.int().positive(),
              observation: z.enum(demoEpisodePeerObservations),
            }),
          )
          .min(1)
          .max(maxDemoSources - 1),
      }),
    )
    .max(maxDemoSources * maxDemoEpisodesPerSource)
    .optional(),
  seriesStates: z
    .array(
      z.strictObject({
        source: sourceId,
        series: mediaRow,
        lifecycle: z.enum(demoSeriesLifecycles),
        episodesObservation: z.enum(demoEpisodeObservations),
        endedWithKnownGaps: z.boolean(),
      }),
    )
    .max(maxDemoSources * 20),
});
const missingSearchSchema = z.strictObject({
  asOf: z.iso.date(),
  sources: z
    .array(
      z.strictObject({
        id: sourceId,
        status: z.enum(["available", "unavailable"]),
        queueObservation: z.enum(demoQueueObservations).optional(),
        collectionsObservation: z.enum(demoCollectionObservations).optional(),
      }),
    )
    .max(maxDemoSources),
  rows: z
    .array(
      z.strictObject({
        source: sourceId,
        mediaId: z.int().positive(),
        title: z.string().min(1).max(160),
        genres: missingGenres,
        year: z.int().min(1900).max(2200),
        monitored: z.boolean(),
        state: z.enum(demoMissingEpisodeStates),
        date: z.iso.date().nullable(),
        dateSources: z.array(z.enum(demoMissingDateSources)).max(2),
        reason: z.enum(demoMissingDecisionReasons),
        daysSinceKnownDate: z.int().nonnegative().nullable(),
        season: z.int().min(0).max(9999).nullable(),
        episode: z.int().min(1).max(9999).nullable(),
      }),
    )
    .max(maxDemoSources * maxDemoEpisodesPerSource),
});
function unavailable() {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: "Demo library unavailable." }],
  };
}

type DemoReader<T> = () => T | null | Promise<T | null>;

export function registerDemoSeriesReadTool(
  server: McpServer,
  readSeries: DemoReader<DemoSeriesResult> = readDemoSeries,
) {
  server.registerTool(
    "list_library_series",
    {
      description:
        "List series in the fixed Sonarr demo fixture. Returns synthetic titles, years and monitoring status. Does not connect to a real Sonarr instance or change anything.",
      inputSchema: z.strictObject({}),
      outputSchema: seriesResultSchema,
      annotations: {
        title: "List Sonarr demo series",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const snapshot = await readSeries();
      if (snapshot === null) return unavailable();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(snapshot),
          },
        ],
        structuredContent: snapshot,
      };
    },
  );
}

/** Registers the bounded search only for an authorized local OAuth catalogue. */
export function registerLocalOAuthLibraryBrowseTool(
  server: McpServer,
  browse: (
    query: DemoLibraryQuery,
  ) => ReturnType<ReturnType<typeof createLocalMcpLibraryBrowse>>,
) {
  server.registerTool(
    "search_demo_library",
    {
      description:
        "Search approved local demo films or series by source, title and year. Read-only. Reuse the opaque nextCursor with the same filters; it expires quickly.",
      inputSchema: demoLibraryQuerySchema.extend({
        after: z.string().regex(fixtureLibraryPageHandle).optional(),
      }),
      outputSchema: libraryPageSchema.extend({
        nextCursor: z.string().regex(fixtureLibraryPageHandle).nullable(),
      }),
      annotations: {
        title: "Search the authorized demo library",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ kind, source, title, year, limit, after }) => {
      const result = await browse({
        kind,
        ...(source === undefined ? {} : { source }),
        ...(title === undefined ? {} : { title }),
        ...(year === undefined ? {} : { year }),
        ...(limit === undefined ? {} : { limit }),
        ...(after === undefined ? {} : { after }),
      });
      if (result.kind === "unavailable") return unavailable();
      if (result.kind === "invalid")
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Source or page unavailable for this selection. Check your filters or start a new search.",
            },
          ],
        };
      return {
        structuredContent: result.page,
        content: [{ type: "text", text: JSON.stringify(result.page) }],
      };
    },
  );
}

export function registerDemoMissingFilmsTool(
  server: McpServer,
  readMissingFilms: DemoReader<DemoMissingFilms>,
) {
  server.registerTool(
    "list_demo_missing_films",
    {
      description:
        "Read synthetic films with no file declared and eligibility evidence and authorized copies grouped by TMDB work, plus source-local resolution checks and observed Radarr profile settings on present files and collection read status and known members by source without assuming total membership. Scoped to the current account. Does not search for releases, download, or access real instances.",
      inputSchema: z.strictObject({}),
      outputSchema: missingFilmsSchema,
      annotations: {
        title: "List missing demo films",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const snapshot = await readMissingFilms();
      if (snapshot === null) return unavailable();
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        structuredContent: snapshot,
      };
    },
  );
}

export function registerDemoFixtureAdditionBatch(
  server: McpServer,
  previewFixtureAdditionBatch: (
    input: z.infer<typeof fixtureAdditionBatchChoice>,
  ) => Promise<z.infer<typeof fixtureAdditionBatchResult> | null>,
) {
  server.registerTool(
    "preview_demo_source_addition_batch",
    {
      description:
        "Preview up to eight fictional film or series additions with one result per item. Identical requests are rejected and no fallback, search, write or execution is allowed.",
      inputSchema: fixtureAdditionBatchChoice,
      outputSchema: fixtureAdditionBatchResult,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async (args) => {
      const preview = await previewFixtureAdditionBatch(args);
      if (!preview) return unavailable();
      return {
        content: [{ type: "text", text: JSON.stringify(preview) }],
        structuredContent: preview,
      };
    },
  );
}

export function registerDemoMissingEpisodesTool(
  server: McpServer,
  readMissingEpisodes: DemoReader<DemoMissingEpisodes>,
) {
  server.registerTool(
    "list_demo_missing_episodes",
    {
      description:
        "Read synthetic episodes with a declared missing file. Includes season completeness per source from known aired episodes, excluding specials, future and unknown dates from the denominator, plus series lifecycle, ended series with observed gaps, per-series episode observation (observed, empty or unavailable), comparison of observed season/episode positions across authorized copies of the same TVDB series, and optional synthetic candidate scope. Does not search for releases or download.",
      inputSchema: z.strictObject({}),
      outputSchema: missingEpisodesSchema,
      annotations: {
        title: "List missing demo episodes",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const snapshot = await readMissingEpisodes();
      if (snapshot === null) return unavailable();
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        structuredContent: snapshot,
      };
    },
  );
}

export function registerDemoLibrarySourcesReadTool(
  server: McpServer,
  readLibrary: DemoReader<DemoLibraryResult>,
) {
  server.registerTool(
    "list_demo_library_sources",
    {
      description:
        "Read synthetic films and series grouped by local fixture. An unavailable source is not an empty library. No real instance or writes.",
      inputSchema: z.strictObject({}),
      outputSchema: libraryResultSchema,
      annotations: {
        title: "List demo library sources",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const snapshot = await readLibrary();
      if (snapshot === null) return unavailable();
      return {
        content: [{ type: "text", text: JSON.stringify(snapshot) }],
        structuredContent: snapshot,
      };
    },
  );
}

/** Exact-source tool for the separately authenticated local OAuth recipe. */
export function registerLocalOAuthPrivateSourceTool(
  server: McpServer,
  read: (
    source: string,
    signal: AbortSignal,
  ) => ReturnType<
    ReturnType<
      typeof import("../application/local-mcp-private-arr.js").createLocalMcpPrivateArrRead
    >
  >,
) {
  server.registerTool(
    "read_private_arr_fixture_catalogue",
    {
      description:
        "Read one explicitly approved source in the local Arr recipe. An unavailable source is not an empty library. No activation or writes.",
      inputSchema: z.strictObject({
        source: z
          .string()
          .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
      }),
      outputSchema: z.union([
        z.strictObject({ state: z.literal("unavailable") }),
        z.strictObject({
          state: z.literal("available"),
          version: z.string(),
          kind: z.literal("sonarr"),
          library: seriesResultSchema,
        }),
        z.strictObject({
          state: z.literal("available"),
          version: z.string(),
          kind: z.literal("radarr"),
          library: moviesResultSchema,
        }),
      ]),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ source }) => {
      const result = await read(source, AbortSignal.timeout(6000));
      return result === null
        ? unavailable()
        : {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
    },
  );
}

/** Unmounted. Hosts must apply their own transport and authorization policy. */
export function createDemoSeriesMcpHandler(
  readSeries: DemoReader<DemoSeriesResult> = readDemoSeries,
  readMovies?: DemoReader<DemoMoviesResult>,
  readLibrary?: DemoReader<DemoLibraryResult>,
  readWorks?: DemoReader<DemoWorksResult>,
  readHealth?: DemoReader<DemoHealthResult>,
  readMissingFilms?: DemoReader<DemoMissingFilms>,
  readMissingEpisodes?: DemoReader<DemoMissingEpisodes>,
  readReleasePage?: (
    input: DemoReleasePageInput,
    signal: AbortSignal,
  ) => Promise<DemoAdmitted<DemoReleasePage>>,
  readCalendar?: DemoReader<DemoCalendar>,
  readComparisonHistory?: DemoReader<DemoComparison[]>,
  fixtureCapabilities?: Readonly<{
    readFilmFollowup?: (
      input: DemoFilmReceiptInput,
    ) => Promise<DemoFilmFollowupResult>;
    readFilmReceipt?: (input: DemoFilmReceiptInput) => Promise<DemoFilmReceipt>;
    reviewFilmRelease?: (
      input: DemoFilmReviewInput,
      signal: AbortSignal,
    ) => Promise<DemoAdmitted<DemoFilmReview>>;
    readDraftLibraryPreview?: DemoReader<DemoLibraryResult>;
    readEpisodeReleaseFollowup?: (
      input: DemoEpisodeReleaseReceiptRequest,
    ) => Promise<DemoEpisodeReleaseFollowupResult>;
    readEpisodeReleaseReceipt?: (
      input: DemoEpisodeReleaseReceiptRequest,
    ) => Promise<DemoEpisodeReleaseReceiptResult>;
    readEpisodeBatchFollowup?: (
      input: DemoEpisodeBatchReceiptRequest,
    ) => Promise<DemoEpisodeBatchFollowupResult>;
    readEpisodeBatchReceipt?: (
      input: DemoEpisodeBatchReceiptRequest,
    ) => Promise<DemoEpisodeBatchReceiptResult>;
    reviewEpisodeReleaseBatch?: (
      input: DemoEpisodeReleaseBatchRequest,
      signal: AbortSignal,
    ) => Promise<DemoEpisodeReleaseBatchResult>;
    reviewEpisodeRelease?: (
      input: DemoEpisodeReleaseReviewRequest,
      signal: AbortSignal,
    ) => Promise<DemoAdmitted<DemoEpisodeReleaseReviewResult>>;
    readIsolatedReleasePage?: (
      input: IsolatedReleasePageRequest,
      signal: AbortSignal,
    ) => Promise<DemoAdmitted<IsolatedReleasePage>>;
    readIsolatedReleaseComparison?: (
      input: IsolatedReleaseComparisonRequest,
      signal: AbortSignal,
    ) => Promise<DemoAdmitted<IsolatedReleaseComparison>>;
    readEpisodeReleasePage?: (
      input: DemoEpisodeReleaseRequest,
      signal: AbortSignal,
    ) => Promise<DemoAdmitted<DemoEpisodeReleaseResult>>;
    readFixtureReferences?: (
      source: string,
    ) =>
      FixtureSourceReferences | null | Promise<FixtureSourceReferences | null>;
    previewFixtureAdditionBatch?: (
      input: z.infer<typeof fixtureAdditionBatchChoice>,
    ) => Promise<z.infer<typeof fixtureAdditionBatchResult> | null>;
    previewFixtureAddition?: (
      input: z.infer<typeof fixtureAdditionChoiceSchema>,
    ) => Promise<z.infer<typeof fixtureAdditionPreviewSchema> | null>;
    previewFixtureDestination?: (
      input: z.infer<typeof fixtureDestinationChoiceSchema>,
    ) => Promise<z.infer<typeof fixtureDestinationPreviewSchema> | null>;
    monitoringSimulations?: {
      record: (
        input: z.infer<typeof demoMonitoringSimulationInput>,
      ) => Promise<DemoMonitoringSimulationReceipt | null>;
      read: () => Promise<DemoMonitoringHistory | null>;
      undo: (eventId: string) => Promise<DemoMonitoringSimulationUndo | null>;
      undoBatch?: (
        eventIds: readonly string[],
      ) => Promise<z.infer<
        typeof demoMonitoringSimulationUndoBatchOutput
      > | null>;
    };
    readMonitoringHistory?: () => Promise<DemoMonitoringHistory | null>;
    readMonitoringUndo?: (
      request: DemoMonitoringUndoRequest,
    ) => Promise<DemoMonitoringUndoPreview | null>;
    readMixedMonitoringBatch?: (
      request: DemoMixedMonitoringBatchRequest,
    ) => Promise<DemoSeriesMonitoringBatchResult | null>;
    readSeriesMonitoringBatch?: (
      request: DemoSeriesMonitoringBatchRequest,
    ) => Promise<DemoSeriesMonitoringBatchResult | null>;
    readSeriesActivation?: (
      request: DemoSeriesActivationRequest,
    ) => Promise<DemoSeriesActivationResult | null>;
    readSeriesPause?: (
      request: DemoSeriesPauseRequest,
    ) => Promise<DemoSeriesPauseResult | null>;
    readMonitoringEvidence?: (
      source: string,
    ) => Promise<DemoMonitoringEvidence | null>;
    readMonitoringSummary?: DemoReader<DemoMonitoringSummary>;
    canSearchMovieCatalogue?: () => Promise<boolean>;
    previewMovie?: DemoMoviePreviewReader;
    readSeriesEpisodes?: (
      selection: DemoSeriesSelection,
      positions?: readonly DemoEpisodePosition[],
    ) => Promise<DemoSeriesEpisodes | null>;
    readSeriesSettings?: (
      selection: DemoSeriesSelection,
      choice: DemoSeriesSettingsChoice,
    ) => Promise<DemoSeriesSettingsPreview | null>;
    readSeriesSeasons?: (
      selection: DemoSeriesSelection,
    ) => Promise<DemoSeriesSeasons | null>;
  }>,
) {
  return createMcpHandler(() => {
    const server = new McpServer({
      name: "arrpilot-sonarr-fixture",
      version: productVersion,
    });
    registerDemoSeriesReadTool(server, readSeries);
    const readDraftLibrary = fixtureCapabilities?.readDraftLibraryPreview;
    if (readDraftLibrary) {
      server.registerTool(
        "read_demo_validated_draft_library",
        {
          description:
            "Read the catalogue of the isolated demo draft after Web validation. No activation or changes.",
          inputSchema: z.strictObject({}),
          outputSchema: libraryResultSchema,
          annotations: {
            title: "Read validated demo catalogue",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async () => {
          const snapshot = await readDraftLibrary();
          if (snapshot === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    const readFixtureReferences = fixtureCapabilities?.readFixtureReferences;
    if (readFixtureReferences) {
      server.registerTool(
        "read_demo_source_destination_references",
        {
          description:
            "Read quality profiles and root folders for one exact authorized HTTPS test source. Empty and unavailable are different. No changes.",
          inputSchema: z.strictObject({
            source: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u),
          }),
          outputSchema: fixtureSourceReferencesSchema,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ source }) => {
          const report = fixtureSourceReferencesSchema.safeParse(
            await readFixtureReferences(source),
          );
          if (!report.success || report.data.source !== source)
            return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(report.data) }],
            structuredContent: report.data,
          };
        },
      );
    }
    const previewFixtureAdditionBatch =
      fixtureCapabilities?.previewFixtureAdditionBatch;
    if (previewFixtureAdditionBatch)
      registerDemoFixtureAdditionBatch(server, previewFixtureAdditionBatch);
    const previewFixtureAddition = fixtureCapabilities?.previewFixtureAddition;
    if (previewFixtureAddition) {
      server.registerTool(
        "preview_demo_source_addition",
        {
          description:
            "Preview a fixed fictional film (TMDB 401 or 402) or series (TVDB 401 or 402) on one selected HTTPS test source. Check the current profile, folder and registration, and optionally describe monitoring and the exact season scope. Never adds, changes or searches.",
          inputSchema: fixtureAdditionChoiceSchema,
          outputSchema: fixtureAdditionPreviewSchema,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await previewFixtureAddition(args);
          if (!preview) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const previewFixtureDestination =
      fixtureCapabilities?.previewFixtureDestination;
    if (previewFixtureDestination) {
      server.registerTool(
        "preview_demo_source_destination",
        {
          description:
            "Check an explicitly selected quality profile and root folder against current authorized references for one exact HTTPS test source. No changes or fallback.",
          inputSchema: fixtureDestinationChoiceSchema,
          outputSchema: fixtureDestinationPreviewSchema,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await previewFixtureDestination(args);
          if (!preview) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const readSeriesPause = fixtureCapabilities?.readSeriesPause;
    if (readSeriesPause) {
      server.registerTool(
        "preview_demo_series_pause",
        {
          description:
            "Stateless preview for one exact authorized fictional Sonarr copy. Choose the inclusive UTC pause day, earliest restore day and simulated day. Optionally require affirmative file evidence for every explicitly selected episode on that copy before simulated restoration; this does not prove a season is complete. With restoreAtProfileCutoff, require file qualities that reach the exact copy’s observed profile cutoff; missing files, below-cutoff files, and unknown quality are distinct. Distinguish observed from simulated monitoring. Never saves, schedules, changes settings or searches.",
          inputSchema: demoSeriesPauseInput,
          outputSchema: demoSeriesPauseOutput,
          annotations: {
            title: "Simulate a temporary series monitoring pause",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await readSeriesPause(args);
          if (preview === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const readSeriesActivation = fixtureCapabilities?.readSeriesActivation;
    if (readSeriesActivation) {
      server.registerTool(
        "preview_demo_series_activation",
        {
          description:
            "Stateless simulation for one exact authorized fictional Sonarr series expected not to be monitored. Supply an inclusive UTC activation day and the simulated day. Observed stays separate from simulated; does not change seasons, episodes or files, start a search, or save or schedule anything.",
          inputSchema: demoSeriesActivationInput,
          outputSchema: demoSeriesActivationOutput,
          annotations: {
            title: "Simulate dated series monitoring activation",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await readSeriesActivation(args);
          if (preview === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const readSeriesMonitoringBatch =
      fixtureCapabilities?.readSeriesMonitoringBatch;
    if (readSeriesMonitoringBatch) {
      server.registerTool(
        "preview_demo_series_monitoring_batch",
        {
          description:
            "Read-only preview for at most 20 explicitly identified fictional Sonarr copies. Each provided expected monitoring flag must still agree. Apply one target in the simulation only; output rows use input order. Unavailable rows disclose nothing beyond their index. No settings, season or episode updates, search, download or scheduled action.",
          inputSchema: demoSeriesMonitoringBatchInput,
          outputSchema: demoSeriesMonitoringBatchOutput,
          annotations: {
            title: "Preview a group monitoring change",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await readSeriesMonitoringBatch(args);
          if (preview === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const readMixedMonitoringBatch =
      fixtureCapabilities?.readMixedMonitoringBatch;
    if (readMixedMonitoringBatch) {
      server.registerTool(
        "preview_demo_mixed_monitoring_batch",
        {
          description:
            "Preview one explicit monitoring target for up to 20 exact fictional movies and series across Radarr and Sonarr. Each requested item has its own expected monitoring flag. Movie file presence is observed, not changed; series counts describe only observed episodes. No write, search, download or schedule.",
          inputSchema: demoMixedMonitoringBatchInput,
          outputSchema: demoMixedMonitoringBatchOutput,
          annotations: {
            title: "Preview a group monitoring change across movies and series",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await readMixedMonitoringBatch(args);
          if (preview === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const simulation = fixtureCapabilities?.monitoringSimulations;
    if (simulation) {
      function simulationResult(result: object | null) {
        return result === null
          ? unavailable()
          : {
              content: [
                { type: "text" as const, text: JSON.stringify(result) },
              ],
              structuredContent: { ...result },
            };
      }
      server.registerTool(
        "record_demo_monitoring_simulation",
        {
          description:
            "After explicit review and confirmation, record a fictional monitoring simulation in this account’s private demo journal. If the reply is lost, resend the exact same input and retry metadata (32 lowercase hex characters and an ISO UTC issue time) within ten minutes. No monitoring, external service, file or download changes.",
          inputSchema: demoMonitoringSimulationInput,
          outputSchema: demoMonitoringSimulationReceipt,
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
          },
        },
        async (args) => simulationResult(await simulation.record(args)),
      );
      server.registerTool(
        "get_demo_monitoring_simulations",
        {
          description:
            "Read this account’s most recent confirmed monitoring simulations in the private demo journal. Shows hypothetical values, not actual changes.",
          inputSchema: z.strictObject({}),
          outputSchema: demoMonitoringHistoryOutput,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async () => simulationResult(await simulation.read()),
      );
      server.registerTool(
        "preview_demo_monitoring_simulation_undo",
        {
          description:
            "Only preview reversing one saved hypothetical result. Requires current source access and unchanged observation. Does not undo or change anything.",
          inputSchema: demoMonitoringUndoInput,
          outputSchema: demoMonitoringSimulationUndoOutput,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ eventId }) => simulationResult(await simulation.undo(eventId)),
      );
      const undoBatch = simulation.undoBatch;
      if (undoBatch)
        server.registerTool(
          "preview_demo_monitoring_simulation_undo_batch",
          {
            description:
              "Explain which of up to eight selected private fictional entries can be previewed. One current account-scoped observation. Ordered redacted rows; no external effects or changes.",
            inputSchema: demoMonitoringSimulationUndoBatchInput,
            outputSchema: demoMonitoringSimulationUndoBatchOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async ({ eventIds }) => simulationResult(await undoBatch(eventIds)),
        );
    }
    const readMonitoringHistory = fixtureCapabilities?.readMonitoringHistory;
    if (readMonitoringHistory) {
      server.registerTool(
        "get_demo_monitoring_history",
        {
          description:
            "Read synthetic monitoring events for sources this account may currently read. Includes fictional actor and channel, UTC date, and before/after flags. Not a log of real changes.",
          inputSchema: z.strictObject({}),
          outputSchema: demoMonitoringHistoryOutput,
          annotations: {
            title: "Read fictional monitoring history",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async () => {
          const history = await readMonitoringHistory();
          if (history === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(history) }],
            structuredContent: history,
          };
        },
      );
    }
    const readMonitoringUndo = fixtureCapabilities?.readMonitoringUndo;
    if (readMonitoringUndo) {
      server.registerTool(
        "preview_demo_monitoring_undo",
        {
          description:
            "Only preview a reversal of one exact fictional monitoring event from the history. Check current authorization, the 30-day simulation window, exact identity, newer events and the observed flag. Does not undo anything, affect files, cancel downloads, or schedule a change.",
          inputSchema: demoMonitoringUndoInput,
          outputSchema: demoMonitoringUndoOutput,
          annotations: {
            title: "Preview a fictional monitoring reversal",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const preview = await readMonitoringUndo(args);
          if (preview === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(preview) }],
            structuredContent: preview,
          };
        },
      );
    }
    const readMonitoringEvidence = fixtureCapabilities?.readMonitoringEvidence;
    if (readMonitoringEvidence) {
      server.registerTool(
        "get_monitoring_recommendations",
        {
          description:
            "On request, explain observed monitoring discrepancies in one authorized synthetic Sonarr source: configured episodes in an inactive series and separately previously dated, missing, explicitly unmonitored episodes with an observed queue. Review the evidence only; never change settings or start a search.",
          inputSchema: z.strictObject({ source: sourceId }),
          outputSchema: z.strictObject({
            source: sourceId,
            state: z.enum(demoMonitoringEvidenceStates),
            airedMissing: z
              .strictObject({
                asOf: z.iso.date(),
                state: z.enum(demoMonitoringEvidenceStates),
                rows: z
                  .array(
                    z.strictObject({
                      series: mediaRow,
                      positions: z
                        .array(
                          z.strictObject({
                            season: z.int().min(1).max(9999),
                            episode: z.int().min(1).max(9999),
                            airedOn: z.iso.date(),
                          }),
                        )
                        .min(1)
                        .max(maxDemoEpisodesPerSource),
                    }),
                  )
                  .max(20),
              })
              .optional(),

            rows: z
              .array(
                z.strictObject({
                  series: mediaRow.extend({ monitored: z.literal(false) }),
                  reason: z.literal("series-disabled"),
                  positions: z
                    .array(
                      z.strictObject({
                        season: z.int().min(0).max(9999),
                        episode: z.int().min(1).max(9999),
                      }),
                    )
                    .min(1)
                    .max(maxDemoEpisodesPerSource),
                }),
              )
              .max(20),
          }),
          annotations: {
            title: "Review observed monitoring discrepancies",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ source }) => {
          const snapshot = await readMonitoringEvidence(source);
          if (snapshot === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    const readMonitoringSummary = fixtureCapabilities?.readMonitoringSummary;
    if (readMonitoringSummary) {
      server.registerTool(
        "get_monitoring_summary",
        {
          description:
            "Summarize configured and effective monitoring by authorized fictional source. Episode counts cover observed records only, not future episodes. No configuration is applied.",
          inputSchema: z.strictObject({}),
          outputSchema: monitoringSummarySchema,
          annotations: {
            title: "Read demo monitoring summary",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async () => {
          const snapshot = await readMonitoringSummary();
          if (snapshot === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    if (readMovies !== undefined) {
      server.registerTool(
        "list_library_movies",
        {
          description:
            "List films from the fixed Radarr demo fixture. No real instance or writes.",
          inputSchema: z.strictObject({}),
          outputSchema: moviesResultSchema,
          annotations: {
            title: "List Radarr demo movies",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async () => {
          const snapshot = await readMovies();
          if (snapshot === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    if (readLibrary !== undefined) {
      registerDemoLibrarySourcesReadTool(server, readLibrary);
      server.registerTool(
        "search_demo_library",
        {
          description:
            "Search the authorized synthetic snapshot by kind, title, optional exact year and source. Reuse nextCursor with the same filters. An unavailable source is not an empty library.",
          inputSchema: demoLibraryQuerySchema,
          outputSchema: libraryPageSchema,
          annotations: {
            title: "Search demo library",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ kind, source, title, year, after, limit }) => {
          const library = await readLibrary();
          if (library === null) return unavailable();
          const snapshot = queryDemoLibrary(library, {
            kind,
            ...(source === undefined ? {} : { source }),
            ...(title === undefined ? {} : { title }),
            ...(year === undefined ? {} : { year }),
            ...(after === undefined ? {} : { after }),
            ...(limit === undefined ? {} : { limit }),
          });
          if (snapshot === null)
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: "Unknown source or invalid cursor for this demo selection.",
                },
              ],
            };
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    const canSearchMovieCatalogue =
      fixtureCapabilities?.canSearchMovieCatalogue;
    if (canSearchMovieCatalogue !== undefined) {
      server.registerTool(
        "search_demo_movie_catalogue",
        {
          description:
            "Find titles in the fixed fictional film catalogue by partial title and optional exact year. These are demo work identities, not library copies or release candidates. Returns matches only; selects, adds and downloads nothing.",
          inputSchema: z.strictObject({
            title: z
              .string()
              .min(1)
              .max(demoMovieSearchTitleLimit)
              .refine((title) => title.trim().length > 0),
            year: z.int().min(1000).max(9999).optional(),
          }),
          outputSchema: z.strictObject({
            source: z.literal("fictional-catalogue"),
            matches: z
              .array(
                z.strictObject({
                  id: z
                    .string()
                    .max(64)
                    .regex(/^demo-[a-z0-9-]+$/u),
                  title: z.string().min(1).max(160),
                  year: z.int().min(1000).max(9999),
                }),
              )
              .max(demoMovieMatches.length),
          }),
          annotations: {
            title: "Search the fictional film catalogue",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ title, year }) => {
          if (!(await canSearchMovieCatalogue().catch(() => false)))
            return unavailable();
          const result = {
            source: "fictional-catalogue" as const,
            matches: [...searchDemoMovies(title, year)],
          };
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    }
    if (fixtureCapabilities?.previewMovie !== undefined)
      registerDemoMoviePreview(server, fixtureCapabilities.previewMovie);
    if (readWorks !== undefined) {
      server.registerTool(
        "list_demo_library_works",
        {
          description:
            "Read synthetic works grouped by TVDB or TMDB ID and their observed copies. Copies with missing or conflicting evidence remain unresolved. Check source status before treating the inventory as complete.",
          inputSchema: z.strictObject({}),
          outputSchema: workResultSchema,
          annotations: {
            title: "List demo library works",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async () => {
          const snapshot = await readWorks();
          if (snapshot === null) return unavailable();
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    if (readHealth !== undefined) {
      server.registerTool(
        "list_demo_source_health",
        {
          description:
            "Read the last check of authorized synthetic sources, or filter by exact source ID. Unlisted and unauthorized IDs both return an empty list. No refresh, writes, or real instance connectivity.",
          inputSchema: z.strictObject({ source: sourceId.optional() }),
          outputSchema: healthSchema,
          annotations: {
            title: "List demo source health",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ source }) => {
          const snapshot = await readHealth();
          if (snapshot === null) return unavailable();
          const selected = selectDemoHealthSource(snapshot, source);
          return {
            content: [{ type: "text", text: JSON.stringify(selected) }],
            structuredContent: selected,
          };
        },
      );
    }
    if (readMissingFilms !== undefined) {
      registerDemoMissingFilmsTool(server, readMissingFilms);
      server.registerTool(
        "list_demo_film_candidates",
        {
          description:
            "Filter already-observed synthetic film candidates by recorded decision and optionally source. Defaults to compatible; rejection and unknown counts include hidden rows within that source scope. Observation status covers all authorized fixture sources. No new search, download, scoring or profile changes.",
          inputSchema: z.strictObject({
            filter: z
              .enum(demoCandidateFilters)
              .default(defaultDemoCandidateFilter),
            source: sourceId.optional(),
          }),
          outputSchema: candidateViewSchema,
          annotations: {
            title: "List synthetic film candidates",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ filter, source }) => {
          const snapshot = await readMissingFilms();
          if (snapshot === null) return unavailable();
          const observation = snapshot.candidateObservation ?? null;
          const groups =
            observation && observation.status !== "expired"
              ? (snapshot.candidateComparisons ?? [])
              : [];
          const result = {
            ...filterDemoFilmCandidates(groups, filter, source),
            observation,
          };
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    }
    if (readReleasePage !== undefined) {
      server.registerTool(
        "read_demo_release_page",
        {
          description:
            "Open or continue a short-lived view of existing synthetic candidates for one exact source and film. Page size defaults to 10; continue with the same size and session ID. Includes rejected rows in native order. No real search, selection or download.",
          inputSchema: demoReleasePageInput,
          outputSchema: z.union([
            releasePageSchema,
            demoReadInterruptionSchema,
          ]),
          annotations: {
            title: "Read a synthetic release page",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await readReleasePage(input, ctx.mcpReq.signal);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    }
    const readFilmReceipt = fixtureCapabilities?.readFilmReceipt;
    if (readFilmReceipt)
      server.registerTool(
        "read_demo_film_release_receipt",
        {
          description:
            "Retrieve an existing fictional Radarr confirmation for this account and request ID. Never creates a receipt or starts a transfer.",
          inputSchema: demoFilmReceiptInput,
          outputSchema: demoFilmReceiptSchema,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input) => {
          const result = await readFilmReceipt(input);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readFilmFollowup = fixtureCapabilities?.readFilmFollowup;
    if (readFilmFollowup)
      server.registerTool(
        "read_demo_film_release_followup",
        {
          description:
            "Read fictional queue, timeline and independent file evidence for one owned Radarr simulation receipt. This does not start or confirm a real transfer.",
          inputSchema: demoFilmReceiptInput,
          outputSchema: demoFilmFollowupResult,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input) => {
          const result = await readFilmFollowup(input);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const reviewFilmRelease = fixtureCapabilities?.reviewFilmRelease;
    if (reviewFilmRelease)
      server.registerTool(
        "review_demo_film_release",
        {
          description:
            "Review one displayed synthetic film result by session and reference. Reads exact fixture queue and bounded history; never searches or starts a transfer.",
          inputSchema: demoFilmReviewInput,
          outputSchema: z.union([filmReviewSchema, demoReadInterruptionSchema]),
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await reviewFilmRelease(input, ctx.mcpReq.signal);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readEpisodeReleaseReceipt =
      fixtureCapabilities?.readEpisodeReleaseReceipt;
    if (readEpisodeReleaseReceipt)
      server.registerTool(
        "read_demo_episode_release_receipt",
        {
          description:
            "Read a prior fictional confirmation receipt for this account, exact episode and request ID. Never creates a receipt, queues anything or writes to Arr.",
          inputSchema: demoEpisodeReleaseReceiptRequest,
          outputSchema: demoEpisodeReleaseReceiptResult,
          annotations: {
            readOnlyHint: true,
            idempotentHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input) => {
          const result = await readEpisodeReleaseReceipt(input);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readEpisodeReleaseFollowup =
      fixtureCapabilities?.readEpisodeReleaseFollowup;
    if (readEpisodeReleaseFollowup)
      server.registerTool(
        "read_demo_episode_release_followup",
        {
          description:
            "Read bounded fictional followup for an existing simulation receipt, same account and exact episode and request ID. Milestones are independent evidence. Missing events do not prove failure or absence, and an import does not prove a file. The file signal is from the fixture, never a native file check. No transfer or writes.",
          inputSchema: demoEpisodeReleaseReceiptRequest,
          outputSchema: demoEpisodeReleaseFollowupResult,
          annotations: {
            readOnlyHint: true,
            idempotentHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input) => {
          const result = await readEpisodeReleaseFollowup(input);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readBatchFollowup = fixtureCapabilities?.readEpisodeBatchFollowup;
    if (readBatchFollowup)
      server.registerTool(
        "read_demo_episode_batch_followup",
        {
          description:
            "Read fictional follow-up evidence in the original order of an owned group receipt. Queue, import and independent file evidence are distinct. Never creates a receipt or starts a transfer.",
          inputSchema: demoEpisodeBatchReceiptRequest,
          outputSchema: demoEpisodeBatchFollowupResult,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input) => {
          const result = await readBatchFollowup(input);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readEpisodeBatchReceipt =
      fixtureCapabilities?.readEpisodeBatchReceipt;
    if (readEpisodeBatchReceipt)
      server.registerTool(
        "read_demo_episode_batch_receipt",
        {
          description:
            "Read an existing fictional group receipt using its original request ID, only for the same account permitted to read every source. It proves a simulation only. This tool cannot prepare, confirm or start a transfer.",
          inputSchema: demoEpisodeBatchReceiptRequest,
          outputSchema: demoEpisodeBatchReceiptResult,
          annotations: {
            readOnlyHint: true,
            idempotentHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input) => {
          const result = await readEpisodeBatchReceipt(input);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const reviewEpisodeReleaseBatch =
      fixtureCapabilities?.reviewEpisodeReleaseBatch;
    if (reviewEpisodeReleaseBatch)
      server.registerTool(
        "review_demo_episode_release_batch",
        {
          description:
            "Read a bounded recap of up to eight displayed fictional results, at most one per source and exact episode. Supply each unchanged page-issued session and review reference. Rows map to input positions; blocked, expired, duplicate, unavailable, limited, timed-out and cancelled are separate. No confirmation reference, native action or receipt is returned.",
          inputSchema: demoEpisodeReleaseBatchRequest,
          outputSchema: demoEpisodeReleaseBatchResult,
          annotations: {
            readOnlyHint: true,
            idempotentHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await reviewEpisodeReleaseBatch(
            input,
            ctx.mcpReq.signal,
          );
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const reviewEpisodeRelease = fixtureCapabilities?.reviewEpisodeRelease;
    if (reviewEpisodeRelease)
      server.registerTool(
        "review_demo_episode_release",
        {
          description:
            "Read a consultative recap of an explicitly shown fictional episode result. Use the same episode, session ID, candidate ID and opaque reviewRef from its page. Rejections, packs, uncertain scope and other accounts are refused. Re-reads an isolated queue for this episode and bounded fixture history for the exact result. An active transfer, previous request or import, or unusable evidence blocks a new simulation. A failed event alone is reported, not equated with a request or import. Never reads a native queue or history or starts any action.",
          inputSchema: demoEpisodeReleaseReviewRequest,
          outputSchema: z.union([
            demoEpisodeReleaseReviewResult,
            demoReadInterruptionSchema,
          ]),
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await reviewEpisodeRelease(input, ctx.mcpReq.signal);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readIsolatedReleaseComparison =
      fixtureCapabilities?.readIsolatedReleaseComparison;
    if (readIsolatedReleaseComparison)
      server.registerTool(
        "compare_isolated_arr_releases",
        {
          description:
            "Compare read-only release evidence for one exact movie or episode in a disposable Sonarr or Radarr test fixture. It never uses an indexer or downloads. An empty response reports returned rows only; it does not verify upstream health.",
          inputSchema: isolatedReleaseComparisonRequest,
          outputSchema: z.union([
            isolatedReleaseComparison,
            demoReadInterruptionSchema,
          ]),
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await readIsolatedReleaseComparison(
            input,
            ctx.mcpReq.signal,
          );
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readIsolatedReleasePage =
      fixtureCapabilities?.readIsolatedReleasePage;
    if (readIsolatedReleasePage)
      server.registerTool(
        "read_isolated_arr_release_page",
        {
          description:
            "Read a filtered page of read-only release evidence in the disposable Sonarr or Radarr fixture. Start on page one without a session ID, then reuse the returned session ID with the same target to filter or paginate without a new search. The ID cannot select or transfer anything. A native empty response does not verify the feed; it can also occur during an outage.",
          inputSchema: isolatedReleasePageRequest,
          outputSchema: z.union([
            isolatedReleasePage,
            demoReadInterruptionSchema,
          ]),
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await readIsolatedReleasePage(
            input,
            ctx.mcpReq.signal,
          );
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readEpisodeReleasePage = fixtureCapabilities?.readEpisodeReleasePage;
    if (readEpisodeReleasePage)
      server.registerTool(
        "read_demo_episode_release_page",
        {
          description:
            "Compare fictional Sonarr candidates for an exact episode. Filter exact compatible offers by default or read all in fixture order, including rejection reasons and broader packs. If the exact episode has a fixture file, include known differences against that file without implying an upgrade. No native search, queue, or download.",
          inputSchema: demoEpisodeReleaseRequest,
          outputSchema: z.union([
            demoEpisodeReleaseResult,
            demoReadInterruptionSchema,
          ]),
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async (input, ctx) => {
          const result = await readEpisodeReleasePage(input, ctx.mcpReq.signal);
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        },
      );
    const readSeriesSettings = fixtureCapabilities?.readSeriesSettings;
    if (readSeriesSettings !== undefined) {
      server.registerTool(
        "preview_demo_series_settings",
        {
          description:
            "Read profiles and root folders for the exact authorized Sonarr fixture copy. Optional explicit seriesType (standard, anime, daily), profileId and folderId are previewed without defaults. Current series type was not observed. Optional reviewSeasons (an exact observed selection, or [] to show missing choices) combines these checks in a consultative review with optional future, monitor and search intentions; nothing is scheduled. The series is already observed in this fixture; no real capability is verified. Never applies settings.",
          inputSchema: demoSeriesSettingsInput,
          outputSchema: demoSeriesSettingsOutput,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({
          seriesType,
          profileId,
          folderId,
          reviewSeasons,
          future,
          monitor,
          search,
          ...selection
        }) => {
          const result = await readSeriesSettings(selection, {
            seriesType,
            profileId,
            folderId,
            reviewSeasons,
            future,
            monitor,
            search,
          });
          return result === null
            ? unavailable()
            : {
                content: [{ type: "text", text: JSON.stringify(result) }],
                structuredContent: result,
              };
        },
      );
    }
    if (readSeriesSettings !== undefined && readLibrary !== undefined) {
      server.registerTool(
        "preview_demo_series_batch",
        {
          description:
            "Review 1 to 20 explicit, already-observed Sonarr fixture copies. Pass each source, seriesId, title, year and reviewSeasons (empty if not chosen) with that item's optional settings and intentions. Duplicate source and seriesId is refused. Results preserve input order and use a zero-based index. An unavailable row has no preview or identity details. Reviewed means read-only appraisal, not added or authorized to execute. No new or deferred operation.",
          inputSchema: demoSeriesBatchReviewInput,
          outputSchema: demoSeriesBatchReviewOutput,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ items }) => {
          const result = await reviewDemoSeriesBatch(
            items,
            readSeriesSettings,
            readLibrary,
          );
          return result === null
            ? unavailable()
            : {
                content: [{ type: "text", text: JSON.stringify(result) }],
                structuredContent: result,
              };
        },
      );
    }
    const readSeriesSeasons = fixtureCapabilities?.readSeriesSeasons;
    if (readSeriesSeasons !== undefined) {
      server.registerTool(
        "list_demo_series_seasons",
        {
          description:
            "Read observed seasons for one exact authorized Sonarr fixture result selected from search_demo_library. Pass its source, seriesId, title and year. Optional choice previews all observed, latest N regular seasons, or exact numbers. Specials (0) require explicit inclusion. Optional future is include, exclude or only; only conflicts with an observed season choice. Optional monitor and search preview separate intentions on the exact scope. The actual capability is unverified. Distinguishes empty and unavailable. Adds, monitors, and downloads nothing.",
          inputSchema: demoSeriesSeasonInput,
          outputSchema: demoSeriesSeasonOutput,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ choice, future, monitor, search, ...selection }) => {
          const result = await readSeriesSeasons(selection);
          if (result === null) return unavailable();
          const response = withDemoSonarrIntent(
            previewDemoSeriesScope(result, { choice, future }),
            { monitor, search },
          );
          return {
            content: [{ type: "text", text: JSON.stringify(response) }],
            structuredContent: response,
          };
        },
      );
    }
    const readSeriesEpisodes = fixtureCapabilities?.readSeriesEpisodes;
    if (readSeriesEpisodes !== undefined) {
      server.registerTool(
        "list_demo_series_episodes",
        {
          description:
            "Read season/episode numbers, configured and effective monitoring, and file presence for an exact authorized Sonarr fixture result. Optional positions previews only exact observed matches (season 0 is specials). Optional monitor and search only preview intentions on these positions, never the whole season. Alternatively, monitoringMode compares additive and exclusive configured flags for observed episodes only, without applying changes. Supply either positions or explicit monitoringSeasons (S00 only if chosen); unobserved seasons fail closed. No partial match, addition, monitoring, search or download.",
          inputSchema: demoSeriesEpisodeInput,
          outputSchema: demoSeriesEpisodeOutput,
          annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({
          positions,
          monitor,
          search,
          monitoringMode,
          monitoringSeasons,
          ...selection
        }) => {
          const result = await readSeriesEpisodes(selection, positions);
          if (result === null) return unavailable();
          const response = withDemoSonarrIntent(
            withDemoEpisodeMonitoring(
              result,
              monitoringMode,
              monitoringSeasons,
            ),
            { monitor, search },
          );
          return {
            content: [{ type: "text", text: JSON.stringify(response) }],
            structuredContent: response,
          };
        },
      );
    }
    if (readMissingEpisodes !== undefined) {
      registerDemoMissingEpisodesTool(server, readMissingEpisodes);
    }
    if (readMissingEpisodes !== undefined) {
      server.registerTool(
        "list_demo_season_completeness",
        {
          description:
            "Read synthetic season counts within the authorized Sonarr scope. Sort by present files divided by known aired episodes, unknown denominators always last. Native series and season filters require a source. No searches or changes.",
          inputSchema: z
            .strictObject({
              source: sourceId.optional(),
              seriesId: z.int().positive().optional(),
              season: z.int().min(1).max(9999).optional(),
              sort: z.enum(demoSeasonSorts).default("observed"),
            })
            .refine(
              ({ source, seriesId, season }) =>
                source !== undefined ||
                (seriesId === undefined && season === undefined),
              { message: "Series and season filters require a source." },
            ),
          outputSchema: missingEpisodesSchema.pick({
            asOf: true,
            sources: true,
            seasons: true,
          }),
          annotations: {
            title: "Sort known demo season completeness",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({ source, seriesId, season, sort }) => {
          const report = await readMissingEpisodes();
          if (report === null) return unavailable();
          const snapshot = {
            asOf: report.asOf,
            sources: report.sources.filter(
              ({ id }) => source === undefined || source === id,
            ),
            seasons: filterDemoSeasons(report.seasons, {
              sort,
              ...(source === undefined ? {} : { source }),
              ...(seriesId === undefined ? {} : { seriesId }),
              ...(season === undefined ? {} : { season }),
            }),
          };
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    if (readMissingFilms !== undefined && readMissingEpisodes !== undefined) {
      server.registerTool(
        "search_demo_missing_media",
        {
          description:
            "Filter missing synthetic films or episodes already visible to the account. No release discovery or real services. Defaults to all states; use eligible for the default Web view. Series ID and season filters are for episodes and require a source. Season zero selects specials. Genre filters match normalized observed catalogue genres only. Reason matches the observed decision cause. minAgeDays bounds known elapsed days, excluding unknown, future and special dates. Date sort uses observed dates, unknown last.",
          inputSchema: z
            .strictObject({
              kind: z.enum(["film", "episode"]),
              source: sourceId.optional(),
              seriesId: z.int().positive().optional(),
              season: z.int().min(0).max(9999).optional(),
              state: z.enum(demoMissingEpisodeStates).optional(),
              monitored: z.boolean().optional(),
              year: z.int().min(1900).max(2200).optional(),
              genre: z.enum(demoGenres).optional(),
              reason: z.enum(demoMissingDecisionReasons).optional(),
              minAgeDays: z.int().min(0).max(maxDemoMissingAgeDays).optional(),
              sort: z.enum(["date-asc", "date-desc"]).optional(),
            })
            .refine(
              ({ kind, source, seriesId, season }) =>
                (seriesId === undefined && season === undefined) ||
                (kind === "episode" && source !== undefined),
              {
                message:
                  "Series and season filters require an episode query with a source.",
              },
            ),
          outputSchema: missingSearchSchema,
          annotations: {
            title: "Filter known demo missing media",
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          },
        },
        async ({
          kind,
          source,
          seriesId,
          season,
          state,
          monitored,
          year,
          genre,
          reason,
          minAgeDays,
          sort,
        }) => {
          const report =
            kind === "film"
              ? await readMissingFilms()
              : await readMissingEpisodes();
          if (report === null) return unavailable();
          const rows =
            "collections" in report
              ? projectDemoMissingFilms(report)
              : projectDemoMissingEpisodes(report);
          const snapshot = {
            asOf: report.asOf,
            sources: report.sources.filter(
              ({ id }) => source === undefined || id === source,
            ),
            rows: filterDemoMissingRows(rows, {
              ...(source === undefined ? {} : { source }),
              ...(seriesId === undefined ? {} : { seriesId }),
              ...(season === undefined ? {} : { season }),
              ...(state === undefined ? {} : { state }),
              ...(monitored === undefined ? {} : { monitored }),
              ...(year === undefined ? {} : { year }),
              ...(genre === undefined ? {} : { genre }),
              ...(reason === undefined ? {} : { reason }),
              ...(minAgeDays === undefined ? {} : { minAgeDays }),
              ...(sort === undefined ? {} : { sort }),
            }),
          };
          return {
            content: [{ type: "text", text: JSON.stringify(snapshot) }],
            structuredContent: snapshot,
          };
        },
      );
    }
    if (readCalendar !== undefined)
      registerDemoCalendar(server, readCalendar, readComparisonHistory);
    return server;
  });
}
