import {
  parseProductionOAuthGlobalSupervisionScopes,
  parseProductionOAuthMcpStatisticsScopes,
} from "@arrpilot/security";
import {
  registerProductionReleaseGroupTools,
  type ProductionReleaseGroup,
} from "./production-release-group-tools.js";
import {
  registerProductionTargetedBatchTools,
  type ProductionTargetedBatch,
} from "./production-targeted-batch-tools.js";
import {
  registerProductionNativeGroupTools,
  type ProductionNativeGroup,
} from "./production-native-group-tools.js";
import {
  registerProductionNativeCommandTools,
  type ProductionNativeCommands,
} from "./production-native-command-tools.js";
import {
  registerProductionNativeAdditionTools,
  type ProductionNativeAddition,
} from "./production-native-addition-tools.js";
import {
  registerProductionEpisodeModeTools,
  type ProductionEpisodeMode,
} from "./production-episode-mode-tools.js";
import {
  registerProductionNativePolicyTools,
  type ProductionNativePolicy,
} from "./production-native-policy-tools.js";
import {
  registerProductionNativeMonitoringTools,
  type ProductionNativeMonitoring,
} from "./production-native-monitoring-tools.js";
import { matchesLookupPage } from "../application/private-lookup-pagination.js";
import { productVersion } from "@arrpilot/core";
import {
  loadLibraryOverviewApp,
  loadGroupedCalendarApp,
  loadSourceDiagnosticsApp,
  loadDownloadQueueApp,
  loadInstanceHealthApp,
  loadWantedApp,
  loadListsApp,
  loadMovieLookupApp,
  loadReleaseApp,
  loadMoviePreparationApp,
  loadSeriesPreparationApp,
  registerMoviePreparationApp,
  registerSeriesPreparationApp,
  registerReleaseApp,
  loadSeriesLookupApp,
  registerMovieLookupApp,
  registerSeriesLookupApp,
  registerListsApp,
  loadQualityApp,
  registerQualityApp,
  registerWantedApp,
  registerInstanceHealthApp,
  registerDownloadQueueApp,
  registerSourceDiagnosticsApp,
  registerGroupedCalendarApp,
  registerLibraryOverviewApp,
} from "./local-mcp-library-app.js";
import {
  productionMcpInstanceListOutput,
  type createProductionMcpInstanceList,
} from "../application/production-mcp-instance-list.js";
import { registerPrivateMcpDataResources } from "./local-mcp-data-resources.js";
import {
  privateMcpInstructions,
  registerPrivateMcpGuidance,
} from "./local-mcp-guidance.js";
import {
  privateWatchCalendarMcpInput,
  privateWatchCalendarOutput,
  matchesPrivateWatchCalendarOutput,
} from "../application/private-watch-calendar.js";
import type { createLocalMcpWatchCalendar } from "../application/local-mcp-private-arr.js";
import {
  privateGroupedCalendarMcpInput,
  privateGroupedCalendarOutput,
  matchesPrivateGroupedCalendarOutput,
} from "../application/private-grouped-calendar.js";
import type { createLocalMcpGroupedCalendar } from "../application/local-mcp-private-arr.js";
import {
  privatePersonalCalendarInput,
  privatePersonalCalendarOutput,
  matchesPrivatePersonalCalendar,
} from "../application/private-personal-calendar.js";
import type { createLocalMcpPersonalCalendar } from "../application/local-mcp-private-arr.js";
import {
  privateSeasonCalendarQuery,
  privateSeasonScheduleInput,
  privateUpcomingSeasonsInput,
  privateSeasonFinalesInput,
  privateCompletedSeasonsInput,
  privateSeasonCalendarOutput,
  matchesPrivateSeasonCalendar,
} from "../application/private-season-calendar.js";
import {
  calendarSubscriptionListOutput,
  calendarSubscriptionCreateInput,
  calendarSubscriptionCreateOutput,
  calendarSubscriptionRevokeInput,
  calendarSubscriptionRevokeOutput,
  type createLocalMcpCalendarSubscriptions,
} from "../application/local-mcp-calendar-subscriptions.js";
import {
  privateUpcomingMoviesInput,
  privateMovieDatesInput,
  upcomingMoviesQuery,
  movieDatesQuery,
  matchesUpcomingMovies,
  matchesMovieDates,
  matchesUpcomingEpisodes,
} from "../application/private-calendar-tools.js";
import {
  notificationOverviewInput,
  notificationOverviewOutput,
  matchesNotificationOverview,
} from "../application/private-notification-overview.js";
import {
  qualityGoalGroupReference,
  qualityGoalGroupPreviewOutput,
  matchesQualityGoalGroupReference,
} from "../application/private-quality-goal-group.js";
import {
  productionUpgradeDraftPrepareInput,
  productionUpgradeDraftSaveInput,
  productionUpgradeDraftListInput,
  productionUpgradeDraftReadInput,
  productionUpgradeDraftPreviewOutput,
  productionUpgradeDraftSavedOutput,
  productionUpgradeDraftListedOutput,
  productionUpgradeDraftReadOutput,
} from "../application/production-quality-upgrade-draft.js";
import {
  qualityGoalCreateInput,
  productionQualityGoalCreateInput,
  productionQualityGoalRefreshInput,
  productionQualityGoalManageInput,
  qualityGoalListInput,
  qualityGoalReadInput,
  qualityGoalRefreshInput,
  qualityGoalManageInput,
  qualityGoalScheduleInput,
  qualityGoalScheduleOutput,
  qualityGoalNoticePreferenceInput,
  qualityGoalNoticePreferenceOutput,
  qualityGoalMcpNoticeListInput,
  qualityGoalNoticeListOutput,
  qualityGoalMcpNoticeMarkInput,
  qualityGoalNoticeMarkOutput,
  qualityGoalCreatedOutput,
  qualityGoalListedOutput,
  qualityGoalVisibleOutput,
  qualityGoalManagedOutput,
  matchesQualityGoalSources,
} from "../application/private-library-quality-goals.js";
import type { createLocalMcpLibraryQualityGoals } from "../application/local-mcp-private-arr.js";
import { classifyPrivateEpisodeFile } from "../application/private-sonarr-episode-file-filter.js";
import {
  privateLibrarySearchInput,
  privateLibrarySearchExportInput,
  privateLibrarySearchCsvOutput,
  projectLibrarySearchCsv,
  privateLibrarySearchOutput,
  matchesLibrarySearch,
} from "../application/private-library-search.js";
import type { createLocalMcpLibrarySearch } from "../application/local-mcp-private-arr.js";
import {
  privateLibraryMetricsInput,
  privateLibraryMetricsOutput,
  projectLibraryMetrics,
} from "../application/private-library-metrics.js";
import {
  privateMediaVersionsInput,
  privateMediaVersionsOutput,
  matchesMediaVersions,
} from "../application/private-library-versions.js";
import type { createLocalMcpMediaVersions } from "../application/local-mcp-private-arr.js";
import {
  privateRecentlyAddedInput,
  privateRecentlyAddedOutput,
  matchesRecentlyAdded,
} from "../application/private-library-recent.js";
import type { createLocalMcpRecentlyAdded } from "../application/local-mcp-private-arr.js";
import {
  privateLibraryOverviewInput,
  privateLibraryOverviewOutput,
  matchesLibraryOverview,
} from "../application/private-library-overview.js";
import type { createLocalMcpLibraryOverview } from "../application/local-mcp-private-arr.js";
import {
  watchReadInput,
  watchWriteInput,
  watchReadOutput,
  watchSeriesInput,
  watchSeriesOutput,
} from "../application/private-library-watch-projection.js";
import { matchesWatchEntry } from "../application/private-library-watch.js";
import type { createLocalMcpLibraryWatch } from "../application/local-mcp-private-arr.js";
import {
  libraryListReadInput,
  libraryListPresenceInput,
  libraryListPresenceOutput,
  matchesListPresence,
  libraryListWriteInput,
  libraryListOutput,
  matchesLibraryList,
} from "../application/private-library-lists.js";
import type { createLocalMcpLibraryLists } from "../application/local-mcp-private-arr.js";
import {
  privateLibraryTasteInput,
  privateLibraryTasteWriteInput,
  privateLibraryTasteOutput,
  matchesLibraryTaste,
  privateLibraryCandidatesInput,
  privateLibraryCandidatesOutput,
  matchesLibraryCandidates,
} from "../application/private-library-taste.js";
import type { createLocalMcpLibraryTaste } from "../application/local-mcp-private-arr.js";
import {
  privateLibraryGrowthInput,
  privateLibraryGrowthOutput,
  matchesLibraryGrowth,
} from "../application/private-library-growth.js";
import { matchesPrivateCatalogueStatistics } from "../application/private-library-statistics.js";
import {
  privateDiagnosticReportInput,
  privateDiagnosticReportOutput,
} from "../application/private-diagnostic-report.js";
import {
  privateDownloadDiagnosticsInput,
  privateDownloadDiagnosticsOutput,
  matchesPrivateDownloadDiagnostics,
} from "../application/private-download-diagnostics.js";
import {
  privateSourceDiagnosticsGroupInput,
  privateSourceDiagnosticsGroupOutput,
  matchesSourceDiagnosticsGroup,
} from "../application/private-source-diagnostics-group.js";
import {
  privateQualityDiagnosticsInput,
  privateQualityDiagnosticsOutput,
  projectPrivateQualityDiagnostics,
} from "../application/private-quality-diagnostics.js";
import {
  privateSourceIncidentsInput,
  matchesIncidentFilter,
  privateSourceIncidentsOutput,
} from "../application/private-source-incidents.js";
import {
  privateReleaseRejectionsInput,
  privateReleaseRejectionsOutput,
  releaseRejectionsQuery,
  projectReleaseRejections,
} from "../application/private-arr-release-search.js";
import {
  privateMediaDiagnosticsInput,
  privateMediaDiagnosticsOutput,
  mediaDiagnosticsQuery,
  projectPrivateMediaDiagnostics,
} from "../application/private-media-diagnostics.js";
import {
  privateSourceDiagnosticsInput,
  privateSourceDiagnosticsOutput,
} from "../application/private-source-diagnostics.js";
import {
  releaseGrabConfirmInput,
  releaseGrabOutput,
  projectReleaseGrabOutput,
} from "../application/active-release-grab-workflow.js";
import {
  privateMonitoringSummaryInput,
  privateMonitoringSummaryOutput,
  matchesPrivateMonitoringSummary,
} from "../application/private-monitoring-summary.js";
import {
  monitoringRuleCommand,
  monitoringRuleOutput,
  matchesMonitoringRuleOutput,
} from "../application/monitoring-rule-web-contract.js";
import {
  episodeMonitoringBatchConfirmInput,
  episodeMonitoringBatchReceiptInput,
  episodeMonitoringBatchReviewOutput,
  episodeMonitoringBatchExecutionOutput,
  episodeMonitoringBatchReceiptOutput,
  matchesEpisodeMonitoringBatchReview,
  matchesEpisodeMonitoringBatchReceipts,
} from "../application/active-episode-monitoring-batch.js";
import { episodeMonitoringBatchInput } from "../application/sonarr-episode-monitoring-batch-contract.js";
import {
  movieMonitoringBatchConfirmInput,
  movieMonitoringBatchReceiptInput,
  movieMonitoringBatchReviewOutput,
  movieMonitoringBatchExecutionOutput,
  movieMonitoringBatchReceiptOutput,
  matchesMovieMonitoringBatchReview,
  matchesMovieMonitoringBatchReceipts,
} from "../application/active-movie-monitoring-batch.js";
import { movieMonitoringBatchInput } from "../application/radarr-movie-monitoring-batch-contract.js";
import {
  movieAdditionBatchConfirmInput,
  movieAdditionBatchReceiptInput,
  movieAdditionBatchExecutionOutput,
  movieAdditionBatchReceiptOutput,
  movieAdditionBatchReviewOutput,
  matchesMovieAdditionBatchReview,
  matchesMovieAdditionBatchReceipts,
} from "../application/active-movie-addition-batch.js";
import { movieAdditionBatchInput } from "../application/radarr-movie-addition-batch-contract.js";
import {
  seriesAdditionBatchConfirmInput,
  seriesAdditionBatchReceiptInput,
  seriesAdditionBatchExecutionOutput,
  seriesAdditionBatchReceiptOutput,
  seriesAdditionBatchReviewOutput,
  matchesSeriesAdditionBatchReview,
  matchesSeriesAdditionBatchReceipts,
} from "../application/active-series-addition-batch.js";
import { seriesAdditionBatchInput } from "../application/sonarr-series-addition-batch-contract.js";
import {
  matchesPrivateRadarrCollections,
  privateRadarrCollectionsInput,
  privateRadarrCollectionsOutput,
} from "../application/private-radarr-collections.js";
import {
  episodeMonitoringInspectQuery,
  episodeMonitoringPrepareQuery,
  episodeMonitoringConfirmQuery,
  episodeMonitoringReceiptQuery,
  episodeMonitoringHistoryQuery,
  episodeMonitoringUndoQuery,
} from "../application/active-episode-monitoring-execution.js";
import {
  episodeModeReviewQuery,
  episodeModeConfirmQuery,
} from "../application/active-episode-monitoring-execution.js";
import {
  episodeModeReviewOutput,
  episodeModeExecutionOutput,
  episodeModeCancelQuery,
  episodeModeCancelOutput,
  matchesEpisodeModeReview,
  matchesEpisodeModeExecution,
} from "../application/episode-mode-web-contract.js";
import {
  seriesMonitoringPolicyInspectQuery,
  seriesMonitoringPolicyPrepareQuery,
  seriesMonitoringPolicyConfirmQuery,
  seriesMonitoringPolicyReceiptQuery,
  seriesMonitoringPolicyHistoryQuery,
  seriesMonitoringPolicyUndoQuery,
} from "../application/active-series-monitoring-policy-execution.js";
import {
  seasonMonitoringPolicyInspectQuery,
  seasonMonitoringPolicyPrepareQuery,
  seasonMonitoringPolicyConfirmQuery,
  seasonMonitoringPolicyReceiptQuery,
  seasonMonitoringPolicyHistoryQuery,
  seasonMonitoringPolicyUndoQuery,
} from "../application/active-season-monitoring-policy-execution.js";
import {
  episodeMonitoringInspectionOutput,
  episodeMonitoringReviewOutput,
  episodeMonitoringExecutionOutput,
  episodeMonitoringReceiptOutput,
  episodeMonitoringHistoryOutput,
  episodeMonitoringUndoReviewOutput,
  matchesEpisodeMonitoringReview,
} from "../application/episode-monitoring-web-contract.js";
import {
  seriesMonitoringPolicyInspectionOutput,
  seriesMonitoringPolicyReviewOutput,
  seriesMonitoringPolicyExecutionOutput,
  seriesMonitoringPolicyReceiptOutput,
  seriesMonitoringPolicyHistoryOutput,
  seriesMonitoringPolicyUndoReviewOutput,
  matchesSeriesMonitoringPolicyReview,
} from "../application/series-monitoring-policy-web-contract.js";
import {
  seasonMonitoringPolicyInspectionOutput,
  seasonMonitoringPolicyReviewOutput,
  seasonMonitoringPolicyExecutionOutput,
  seasonMonitoringPolicyReceiptOutput,
  seasonMonitoringPolicyHistoryOutput,
  seasonMonitoringPolicyUndoReviewOutput,
  matchesSeasonMonitoringPolicyReview,
} from "../application/season-monitoring-policy-web-contract.js";
import {
  movieMonitoringInspectQuery,
  movieMonitoringPrepareQuery,
  movieMonitoringConfirmQuery,
  movieMonitoringReceiptQuery,
  movieMonitoringHistoryQuery,
  movieMonitoringUndoQuery,
} from "../application/active-movie-monitoring-execution.js";
import {
  movieMonitoringInspectionOutput,
  movieMonitoringReviewOutput,
  movieMonitoringExecutionOutput,
  movieMonitoringReceiptOutput,
  movieMonitoringHistoryOutput,
  movieMonitoringUndoReviewOutput,
  matchesMovieMonitoringReview,
} from "../application/movie-monitoring-web-contract.js";
import {
  privateSonarrSeriesPreparationInput,
  privateSonarrSeriesPreparationOutput,
} from "../application/private-sonarr-series-preparation.js";
import {
  privateSonarrLookupInput,
  privateSonarrLookupOutput,
} from "../application/private-sonarr-title-lookup.js";
import {
  movieAdditionPrepareQuery,
  movieAdditionConfirmQuery,
  movieAdditionReceiptQuery,
  movieAdditionReviewOutput,
  movieAdditionExecutionOutput,
  movieAdditionReceiptOutput,
} from "../application/active-movie-addition-execution.js";
import {
  seriesAdditionPrepareQuery,
  seriesAdditionConfirmQuery,
  seriesAdditionReceiptQuery,
  seriesAdditionReviewOutput,
  seriesAdditionExecutionOutput,
  seriesAdditionReceiptOutput,
} from "../application/active-series-addition-execution.js";
import {
  privateRadarrMoviePreparationInput,
  privateRadarrMoviePreparationOutput,
} from "../application/private-radarr-movie-preparation.js";
import {
  privateRadarrLookupInput,
  privateRadarrLookupOutput,
} from "../application/private-radarr-title-lookup.js";
import {
  notificationQuery,
  notificationSource,
  notificationInbox,
  notificationDigest,
  notificationPreferences,
  globalNotificationSummary,
} from "../application/private-notifications.js";
import {
  privateMcpStatisticsInput,
  privateMcpStatisticsOutput,
  matchesMcpStatistics,
} from "../application/private-mcp-statistics.js";
import {
  instrumentMcpToolCallbacks,
  type McpToolRecorder,
} from "../application/local-mcp-telemetry.js";
import {
  privateBackupStatusOutput,
  privateSystemHealthOutput,
} from "../application/private-system-health.js";
import type { createLocalMcpSupervisionReader } from "../application/local-mcp-supervision.js";
import {
  privateDownloadObservationsInput,
  privateDownloadObservationsOutput,
  matchesDownloadObservations,
} from "../application/private-download-observations.js";
import {
  privateHealthHistoryInput,
  privateHealthHistoryOutput,
  privateVersionInput,
  privateVersionToolOutput,
  matchesHealthHistory,
} from "../application/private-health-history.js";
import {
  privateSchedulerInventoryInput,
  privateSchedulerStatusOutput,
  privateMaintenanceWindowsOutput,
  matchesSchedulerStatus,
  matchesMaintenanceWindows,
} from "../application/private-scheduler-inventory.js";
import { z } from "zod";
import {
  targetedBatchChildId,
  targetedBatchExecuteQuery,
  targetedBatchOutput,
} from "../application/active-arr-targeted-batch-execution.js";
import { targetedSearchExecuteQuery } from "../application/active-arr-targeted-search-execution.js";
import { privateCommandReconciliationOutput } from "../application/private-command-reconciliation.js";
import { privateCommandReceipt } from "../application/private-command-journal.js";
import { wantedTargetKey } from "../application/private-targeted-search-plan.js";
import {
  privateQualityProfileMcpInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "../application/private-arr-quality-profile.js";
import {
  privateWantedInput,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "../application/private-arr-wanted.js";
import {
  privateCommandStatusInput,
  privateCommandStatusOutput,
} from "../application/private-command-status.js";
import {
  privateCommandJournalInput,
  privateCommandJournalOutput,
  matchesCommandJournal,
} from "../application/private-command-journal.js";
import {
  privateReleaseSearchInput,
  productionReleaseSearchInput,
  privateReleasePageOutput,
  matchesPrivateReleasePage,
  privateReleaseSearchTimeoutMs,
} from "../application/private-arr-release-search.js";
import {
  privateMediaEvidenceInput,
  privateMediaEvidenceOutput,
  matchesPrivateMediaEvidence,
} from "../application/private-arr-media-evidence.js";
import {
  privateHistoryInput,
  privateHistoryOutput,
  matchesPrivateHistoryPage,
} from "../application/private-arr-history.js";
import {
  privateQueueInput,
  privateQueueOutput,
  matchesPrivateQueuePage,
  privateQueuePairInput,
  privateQueuePairOutput,
} from "../application/private-arr-queue.js";
import {
  privateWorkCatalogueOutput,
  privateWorkCatalogueRequest,
} from "../application/private-work-catalogue.js";
import {
  privateMixedCatalogueOutput,
  privateMixedCatalogueRequest,
} from "../application/private-mixed-catalogue.js";
import {
  privateMixedAgendaOutput,
  privateMixedAgendaRequest,
  matchesPrivateMixedAgendaOutput,
} from "../application/private-mixed-agenda.js";
import {
  privateSonarrCalendarInput,
  privateSonarrCalendarMcpInput,
  privateSonarrCalendarOutput,
} from "../application/local-mcp-private-sonarr-calendar.js";
import {
  privateArrDestinationInput,
  privateArrDestinationOutput,
} from "../application/private-arr-destination-preview.js";
import {
  createMcpHandler,
  McpServer,
  type AuthInfo,
  type OAuthTokenVerifier,
  type ServerContext,
} from "@modelcontextprotocol/server";
import {
  privateSingleCataloguePageInput,
  privateCataloguePageOutput,
  privateSingleCataloguePageOutput,
} from "../application/local-mcp-private-catalogue-page.js";
import {
  privateEpisodePageInput,
  privateEpisodePageOutput,
  matchesEpisodePageDiagnostics,
} from "../application/local-mcp-private-episode-page.js";
import type { createLocalMcpPrivateCataloguePage } from "../application/local-mcp-private-arr.js";
import {
  privatePersonalMediaPreferenceInput,
  privatePersonalMediaPreferenceWriteInput,
  productionPersonalMediaPreferenceWriteInput,
  privatePersonalMediaPreferenceOutput,
  matchesPrivatePersonalMediaPreference,
} from "../application/private-personal-media-preference.js";
import type {
  createLocalMcpPersonalPreferenceReader,
  createLocalMcpPersonalPreferenceWriter,
} from "../application/local-mcp-private-arr.js";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

type PrivateCatalogue = ReturnType<typeof createLocalMcpPrivateCataloguePage>;
export type ReadPage = (
  ...args: Parameters<PrivateCatalogue>
) => ReturnType<PrivateCatalogue>;
type ReadEpisodes = PrivateCatalogue["readEpisodes"];
type ReadSeasonCalendar = PrivateCatalogue["readSeasonCalendar"];
type ReadMonitoringSummary = PrivateCatalogue["readMonitoringSummary"];
type ReadSonarrCalendar = PrivateCatalogue["readSonarrCalendar"];
type ReadMixedAgenda = PrivateCatalogue["readMixedAgenda"];
type ReadMixedCatalogue = PrivateCatalogue["readMixedCatalogue"];
type ReadWorkCatalogue = PrivateCatalogue["readWorkCatalogue"];
type ReadQueuePair = PrivateCatalogue["readQueuePair"];
type ReadHistory = PrivateCatalogue["readHistory"];
type ReadWanted = PrivateCatalogue["readWanted"];
type ExecuteTargetedSearch = PrivateCatalogue["executeTargetedSearch"];
type ReadQualityProfiles = PrivateCatalogue["readQualityProfiles"];
type ReadCommandJournal = PrivateCatalogue["readCommandJournal"];
type ReadCommandStatus = PrivateCatalogue["readCommandStatus"];
type ReconcileCommandReceipt = PrivateCatalogue["reconcileCommandReceipt"];
type ReadMediaEvidence = PrivateCatalogue["readMediaEvidence"];
type ReadReleases = PrivateCatalogue["readReleases"];
type ReadQueue = PrivateCatalogue["readQueue"];
type ReadDestination = PrivateCatalogue["readDestination"];

export function registerLocalPrivateCataloguePageTool(
  server: McpServer,
  auth: AuthInfo | undefined,
  readPage: ReadPage,
) {
  server.registerTool(
    "read_local_arr_catalogue_page",
    {
      description:
        "Read a fresh page of up to 20 titles from one explicitly approved source. Filter title by text or exact tvdb:123 (Sonarr) or tmdb:123 (Radarr) identity. Optional year, monitoring (monitored/unmonitored), and fileState (reported/none/unknown) narrow the same approved source before paging. Pages do not pin a snapshot by default. Only with extendedRadarr=true, set reuseObservation=true to allow a prior exact authorized page for up to 60 seconds; the observation timestamp, reuse mode and not-current-state-proof warning are returned. This never substitutes for a fresh read before an action. A mutation invalidates this local process cache; observation reuse can be refused during a mutation or a revoked/changed grant. Omit reuseObservation for a fresh read. Fresh catalogue reads share two active private-read permits, one per actor; at most eight distinct actors may wait within the original request deadline. A refused or expired request returns no partial page. Set extendedRadarr=true only for an approved Radarr source in the local administrator trial to page a bounded library of up to 10,000 films; it does not increase the 20-title response size. With extendedRadarr, filter resolution by 480, 576, 720, 1080, 2160 or unknown, only on source-reported files. A resolution filter returns the matching declared resolution when known; otherwise use includeResolution=true to request the reported resolution on all rows. Missing resolution remains unknown, and a title without a reported file cannot match a resolution filter. No disk inspection. Set includeNativeIds=true for source-local media IDs usable by the media download evidence tool, never cross-source IDs. Set includeFileCounts for counts across all matching rows from that single approved read, not just the requested page. Set includeStatistics=true for fresh filtered-source copy aggregates: monitoring, files, bounded years and closed-vocabulary multiple-genre memberships (empty/unknown separate), declared title runtime distributions, Radarr resolution/declared byte and exact embedded file codec/HDR/language memberships or Sonarr declared episode-file, series-byte, season and episode subtotals and count comparison. Decimal totals are exact strings; unknown data remains unknown; not physical, deduplicated storage, completeness, or history. Cannot combine statistics with reuseObservation. File states come from the source, not a disk check. Set includeReleaseDates to return known Radarr cinema, digital and physical calendar days separately, not proof of file or availability. Set releaseWindow (inclusive ISO from/to, optional kind) to list Radarr titles by earliest matching date and return only matching dates. With a Radarr releaseWindow, set includeReleaseCoverage to count films with no applicable date separately from those outside the period. No activation or writes.",
      inputSchema: privateSingleCataloguePageInput,
      outputSchema: privateSingleCataloguePageOutput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async (input, ctx) => {
      const signal = AbortSignal.any([
        AbortSignal.timeout(6000),
        ctx.mcpReq.signal,
      ]);
      let result: Awaited<ReturnType<ReadPage>> = null;
      try {
        if (auth && !signal.aborted)
          result = await readPage(auth, input, signal);
      } catch {
        // Never send upstream errors, credential values or internal context.
      }
      const output = (
        input.extendedRadarr
          ? privateSingleCataloguePageOutput
          : privateCataloguePageOutput
      ).safeParse(result);
      if (
        !output.success ||
        signal.aborted ||
        !matchesPrivateCatalogueStatistics(output.data, input) ||
        (output.data.state === "observed" &&
          (input.reuseObservation === true
            ? output.data.kind !== "radarr" ||
              output.data.observation === undefined
            : output.data.observation !== undefined))
      )
        return {
          isError: true,
          content: [{ type: "text", text: "Source not visible." }],
        };
      return {
        content: [{ type: "text", text: JSON.stringify(output.data) }],
        structuredContent: output.data,
      };
    },
  );
}

function registerLocalPrivateEpisodePageTool(
  server: McpServer,
  auth: AuthInfo | undefined,
  readEpisodes: ReadEpisodes,
) {
  server.registerTool(
    "list_local_sonarr_episodes",
    {
      description:
        "Read up to 20 episodes of one Sonarr series. Request includeEpisodeRefs in read_local_arr_catalogue_page, then use an episodeRef from that approved source with the same OAuth token. Optionally select season 0 for specials. Opt into includeFileDetails for exact embedded declared file size/dimensions, technical codec/HDR/audio/subtitles and source-local quality/format IDs/signed score when present; no paths, no unique file counts or disk check. With includeFileDetails true, use fileFilter for exact selected-series video codec, HDR, subtitle language, same-track audio codec/language/channels, source-local quality/format IDs and signed score bounds. Sonarr native flat reportedAudioCodec, reportedAudioChannels and reportedAudioLanguage filters match independent file declarations, never a single track; exact track filters remain separate. With includeFileStatistics true (requires includeFileDetails), return filtered per-episode membership distributions for codec/HDR/dimensions, structured or flat audio, subtitle language, quality/formats/score signs with unknown coverage. These are not unique files or physical-storage counts. With includeDiagnostics true, return three exact-episode findings for the file declaration, episode monitoring flag and announced UTC date, with observation time, certainty, severity, recommendations and limits. Also return diagnosticSeasonSummary for all observed positions by season before filtering or pagination: monitored/unmonitored/unknown counts, unknown file/time and past announced time without a reported file split by the declared monitoring flag. Neither completeness nor effective monitoring is inferred. A past announced date is not proof of actual airing or a root cause. Only proven matches are returned; fileFilterSummary distinguishes excluded and unknown candidates after season and availability filters. Filter availability before pagination: reported, noFileAired, noFileFuture, noFileDateUnknown or unknown. With seasonChoice, preview all observed seasons, the latest observed regular seasons, or exact observed season numbers. Specials require an explicit choice. Season preview is independent of page, season and availability filters, and is not evidence that a season is complete. No disk check or writes; pages do not pin a snapshot.",
      inputSchema: privateEpisodePageInput,
      outputSchema: privateEpisodePageOutput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async (input, ctx) => {
      const signal = AbortSignal.any([
        AbortSignal.timeout(6000),
        ctx.mcpReq.signal,
      ]);
      let result: Awaited<ReturnType<ReadEpisodes>> = null;
      try {
        if (auth && !signal.aborted)
          result = await readEpisodes(auth, input, signal);
      } catch {
        // Keep authorization failures and internal details off the wire.
      }
      const output = privateEpisodePageOutput.safeParse(result);
      if (
        !output.success ||
        signal.aborted ||
        (input.includeFileDetails !== true &&
          output.data.state === "observed" &&
          output.data.rows.some((row) => row.declaredFile !== undefined)) ||
        !matchesEpisodePageDiagnostics(output.data, input.includeDiagnostics) ||
        (output.data.state === "observed" &&
          (input.includeFileStatistics === true
            ? output.data.fileStatistics?.episodes !== output.data.totalMatches
            : output.data.fileStatistics !== undefined)) ||
        (output.data.state === "observed" &&
          (input.fileFilter === undefined
            ? output.data.fileFilterSummary !== undefined
            : output.data.fileFilterSummary?.matched !==
                output.data.totalMatches ||
              output.data.rows.some(
                (row) =>
                  classifyPrivateEpisodeFile(row, input.fileFilter!) !== true,
              )))
      )
        return {
          isError: true,
          content: [
            { type: "text", text: "Series not visible or reference expired." },
          ],
        };
      return {
        content: [{ type: "text", text: JSON.stringify(output.data) }],
        structuredContent: output.data,
      };
    },
  );
}

/** No listener and no fixture registrations. The caller must supply a live
 * verifier, a reader that revalidates source consent, and local admission. */
export function createLocalMcpPrivateCatalogueEndpoint(options: {
  resourceOrigin: string;
  issuer: string;
  originMode?: "loopback-fixture" | "trusted-https-edge";
  verifier: OAuthTokenVerifier;
  readPage: ReadPage;
  productionScopeGating?: true;
  productionPreferenceWrite?: true;
  productionNativeMonitoring?: ProductionNativeMonitoring;
  productionNativePolicy?: ProductionNativePolicy;
  productionEpisodeMode?: ProductionEpisodeMode;
  productionTargetedBatch?: ProductionTargetedBatch;
  productionReleaseGroup?: ProductionReleaseGroup;
  productionNativeAddition?: ProductionNativeAddition;
  productionNativeCommands?: ProductionNativeCommands;
  productionNativeGroup?: ProductionNativeGroup;
  readCalendarPage?: ReadPage;
  listInstances?: ReturnType<typeof createProductionMcpInstanceList>;
  readEpisodes?: ReadEpisodes;
  readSeasonCalendar?: ReadSeasonCalendar;
  readMonitoringSummary?: ReadMonitoringSummary;
  readSonarrCalendar?: ReadSonarrCalendar;
  readMixedAgenda?: ReadMixedAgenda;
  readPersonalCalendar?: ReturnType<typeof createLocalMcpPersonalCalendar>;
  readGroupedCalendar?: ReturnType<typeof createLocalMcpGroupedCalendar>;
  readWatchCalendar?: ReturnType<typeof createLocalMcpWatchCalendar>;
  calendarSubscriptions?: ReturnType<
    typeof createLocalMcpCalendarSubscriptions
  >;
  readMixedCatalogue?: ReadMixedCatalogue;
  readWorkCatalogue?: ReadWorkCatalogue;
  readDestination?: ReadDestination;
  readQueue?: ReadQueue;
  readHistory?: ReadHistory;
  readDownloadDiagnostics?: PrivateCatalogue["readDownloadDiagnostics"];
  readWanted?: ReadWanted;
  executeTargetedSearch?: ExecuteTargetedSearch;
  executeTargetedBatch?: PrivateCatalogue["executeTargetedBatch"];
  readQualityProfiles?: ReadQualityProfiles;
  readCommandJournal?: ReadCommandJournal;
  readSchedulerInventory?: PrivateCatalogue["readSchedulerInventory"];
  readHealthHistory?: PrivateCatalogue["readHealthHistory"];
  readSystemHealth?: ReturnType<typeof createLocalMcpSupervisionReader>;
  readMcpStatistics?: (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => Promise<z.infer<typeof privateMcpStatisticsOutput> | null>;
  recordToolObservation?: McpToolRecorder;
  productionStatisticsRecording?: {
    record: McpToolRecorder;
    projectIdentity: (auth: AuthInfo) => { actor: string; client: string };
  };
  readDownloadObservations?: PrivateCatalogue["readDownloadObservations"];
  readLibraryGrowth?: PrivateCatalogue["readLibraryGrowth"];
  readSourceDiagnostics?: PrivateCatalogue["readSourceDiagnostics"];
  readSourceDiagnosticsGroup?: PrivateCatalogue["readSourceDiagnosticsGroup"];
  readDiagnosticReport?: PrivateCatalogue["readDiagnosticReport"];
  readSourceIncidents?: PrivateCatalogue["readSourceIncidents"];
  readCommandStatus?: ReadCommandStatus;
  reconcileCommandReceipt?: ReconcileCommandReceipt;
  readMediaEvidence?: ReadMediaEvidence;
  readReleases?: ReadReleases;
  executeReleaseGrab?: PrivateCatalogue["executeReleaseGrab"];
  readRadarrLookup?: PrivateCatalogue["readRadarrLookup"];
  readRadarrCollections?: PrivateCatalogue["readRadarrCollections"];
  readSonarrLookup?: PrivateCatalogue["readSonarrLookup"];
  readRadarrMoviePreparation?: PrivateCatalogue["readRadarrMoviePreparation"];
  readSonarrSeriesPreparation?: PrivateCatalogue["readSonarrSeriesPreparation"];
  prepareMovieAddition?: PrivateCatalogue["prepareMovieAddition"];
  executeMovieAddition?: PrivateCatalogue["executeMovieAddition"];
  prepareMovieAdditionBatch?: PrivateCatalogue["prepareMovieAdditionBatch"];
  executeMovieAdditionBatch?: PrivateCatalogue["executeMovieAdditionBatch"];
  readMovieAdditionBatchReceipts?: PrivateCatalogue["readMovieAdditionBatchReceipts"];
  prepareSeriesAdditionBatch?: PrivateCatalogue["prepareSeriesAdditionBatch"];
  executeSeriesAdditionBatch?: PrivateCatalogue["executeSeriesAdditionBatch"];
  readSeriesAdditionBatchReceipts?: PrivateCatalogue["readSeriesAdditionBatchReceipts"];

  readMovieAdditionReceipt?: PrivateCatalogue["readMovieAdditionReceipt"];
  reconcileMovieAdditionReceipt?: PrivateCatalogue["reconcileMovieAdditionReceipt"];
  prepareSeriesAddition?: PrivateCatalogue["prepareSeriesAddition"];
  executeSeriesAddition?: PrivateCatalogue["executeSeriesAddition"];
  readSeriesAdditionReceipt?: PrivateCatalogue["readSeriesAdditionReceipt"];
  reconcileSeriesAdditionReceipt?: PrivateCatalogue["reconcileSeriesAdditionReceipt"];
  inspectEpisodeMonitoring?: PrivateCatalogue["inspectEpisodeMonitoring"];
  monitoringRule?: PrivateCatalogue["monitoringRule"];
  prepareEpisodeMode?: PrivateCatalogue["prepareEpisodeMode"];
  executeEpisodeMode?: PrivateCatalogue["executeEpisodeMode"];
  cancelEpisodeMode?: PrivateCatalogue["cancelEpisodeMode"];
  readEpisodeMonitoringHistory?: PrivateCatalogue["readEpisodeMonitoringHistory"];
  prepareEpisodeMonitoringUndo?: PrivateCatalogue["prepareEpisodeMonitoringUndo"];
  executeEpisodeMonitoringUndo?: PrivateCatalogue["executeEpisodeMonitoringUndo"];
  prepareEpisodeMonitoring?: PrivateCatalogue["prepareEpisodeMonitoring"];
  executeEpisodeMonitoring?: PrivateCatalogue["executeEpisodeMonitoring"];
  readEpisodeMonitoringReceipt?: PrivateCatalogue["readEpisodeMonitoringReceipt"];
  reconcileEpisodeMonitoringReceipt?: PrivateCatalogue["reconcileEpisodeMonitoringReceipt"];
  inspectSeriesMonitoringPolicy?: PrivateCatalogue["inspectSeriesMonitoringPolicy"];
  readSeriesMonitoringPolicyHistory?: PrivateCatalogue["readSeriesMonitoringPolicyHistory"];
  prepareSeriesMonitoringPolicyUndo?: PrivateCatalogue["prepareSeriesMonitoringPolicyUndo"];
  executeSeriesMonitoringPolicyUndo?: PrivateCatalogue["executeSeriesMonitoringPolicyUndo"];
  prepareSeriesMonitoringPolicy?: PrivateCatalogue["prepareSeriesMonitoringPolicy"];
  executeSeriesMonitoringPolicy?: PrivateCatalogue["executeSeriesMonitoringPolicy"];
  readSeriesMonitoringPolicyReceipt?: PrivateCatalogue["readSeriesMonitoringPolicyReceipt"];
  reconcileSeriesMonitoringPolicyReceipt?: PrivateCatalogue["reconcileSeriesMonitoringPolicyReceipt"];
  inspectSeasonMonitoringPolicy?: PrivateCatalogue["inspectSeasonMonitoringPolicy"];
  readSeasonMonitoringPolicyHistory?: PrivateCatalogue["readSeasonMonitoringPolicyHistory"];
  prepareSeasonMonitoringPolicyUndo?: PrivateCatalogue["prepareSeasonMonitoringPolicyUndo"];
  executeSeasonMonitoringPolicyUndo?: PrivateCatalogue["executeSeasonMonitoringPolicyUndo"];
  prepareSeasonMonitoringPolicy?: PrivateCatalogue["prepareSeasonMonitoringPolicy"];
  executeSeasonMonitoringPolicy?: PrivateCatalogue["executeSeasonMonitoringPolicy"];
  readSeasonMonitoringPolicyReceipt?: PrivateCatalogue["readSeasonMonitoringPolicyReceipt"];
  reconcileSeasonMonitoringPolicyReceipt?: PrivateCatalogue["reconcileSeasonMonitoringPolicyReceipt"];
  inspectMovieMonitoring?: PrivateCatalogue["inspectMovieMonitoring"];
  prepareEpisodeMonitoringBatch?: PrivateCatalogue["prepareEpisodeMonitoringBatch"];
  executeEpisodeMonitoringBatch?: PrivateCatalogue["executeEpisodeMonitoringBatch"];
  readEpisodeMonitoringBatchReceipts?: PrivateCatalogue["readEpisodeMonitoringBatchReceipts"];
  cancelEpisodeMonitoringBatch?: PrivateCatalogue["cancelEpisodeMonitoringBatch"];

  prepareMovieMonitoringBatch?: PrivateCatalogue["prepareMovieMonitoringBatch"];
  executeMovieMonitoringBatch?: PrivateCatalogue["executeMovieMonitoringBatch"];
  readMovieMonitoringBatchReceipts?: PrivateCatalogue["readMovieMonitoringBatchReceipts"];
  cancelMovieMonitoringBatch?: PrivateCatalogue["cancelMovieMonitoringBatch"];

  readMovieMonitoringHistory?: PrivateCatalogue["readMovieMonitoringHistory"];
  prepareMovieMonitoringUndo?: PrivateCatalogue["prepareMovieMonitoringUndo"];
  prepareMovieMonitoring?: PrivateCatalogue["prepareMovieMonitoring"];
  executeMovieMonitoring?: PrivateCatalogue["executeMovieMonitoring"];
  readMovieMonitoringReceipt?: PrivateCatalogue["readMovieMonitoringReceipt"];
  reconcileMovieMonitoringReceipt?: PrivateCatalogue["reconcileMovieMonitoringReceipt"];

  readQueuePair?: ReadQueuePair;
  libraryTaste?: Pick<
    ReturnType<typeof createLocalMcpLibraryTaste>,
    "read" | "candidates"
  > &
    Partial<Pick<ReturnType<typeof createLocalMcpLibraryTaste>, "save">>;
  libraryLists?: Pick<
    ReturnType<typeof createLocalMcpLibraryLists>,
    "read" | "presence"
  > &
    Partial<Pick<ReturnType<typeof createLocalMcpLibraryLists>, "save">>;
  libraryWatch?: Pick<
    ReturnType<typeof createLocalMcpLibraryWatch>,
    "read" | "series"
  > &
    Partial<Pick<ReturnType<typeof createLocalMcpLibraryWatch>, "save">>;
  libraryQualityGoals?: ReturnType<typeof createLocalMcpLibraryQualityGoals>;
  productionUpgradeDrafts?: Record<
    "prepare" | "save" | "list" | "read",
    (auth: AuthInfo, input: unknown, signal: AbortSignal) => Promise<unknown>
  >;
  productionGoalWrites?: Pick<
    ReturnType<typeof createLocalMcpLibraryQualityGoals>,
    "create" | "refresh" | "manage"
  >;
  libraryQualityGoalReads?: Pick<
    ReturnType<typeof createLocalMcpLibraryQualityGoals>,
    | "previewGroup"
    | "list"
    | "read"
    | "schedule"
    | "noticePreference"
    | "notices"
    | "notificationOverview"
  >;
  libraryOverview?: ReturnType<typeof createLocalMcpLibraryOverview>;
  mediaVersions?: ReturnType<typeof createLocalMcpMediaVersions>;
  librarySearch?: ReturnType<typeof createLocalMcpLibrarySearch>;
  recentlyAdded?: ReturnType<typeof createLocalMcpRecentlyAdded>;
  readPersonalPreference?: ReturnType<
    typeof createLocalMcpPersonalPreferenceReader
  >;
  writePersonalPreference?: ReturnType<
    typeof createLocalMcpPersonalPreferenceWriter
  >;
}) {
  if (
    options.productionPreferenceWrite &&
    (!options.productionScopeGating ||
      options.originMode !== "trusted-https-edge" ||
      !options.writePersonalPreference ||
      !options.readPersonalPreference)
  )
    throw new Error("Production preference-write endpoint unavailable");
  if (
    (options.productionNativeMonitoring ||
      options.productionNativePolicy ||
      options.productionEpisodeMode ||
      options.productionTargetedBatch ||
      options.productionReleaseGroup ||
      options.productionNativeAddition ||
      options.productionNativeCommands ||
      options.productionNativeGroup) &&
    (!options.productionScopeGating ||
      options.originMode !== "trusted-https-edge")
  )
    throw new Error("Production native monitoring endpoint unavailable");
  if (
    (options.productionEpisodeMode && !options.productionNativeMonitoring) ||
    (options.productionTargetedBatch &&
      !options.productionNativeCommands?.targeted) ||
    (options.productionReleaseGroup &&
      !options.productionNativeCommands?.releaseGrab) ||
    (options.productionNativeGroup?.monitoring &&
      !options.productionNativeMonitoring) ||
    (options.productionNativeGroup?.addition &&
      !options.productionNativeAddition)
  )
    throw new Error("Production native group prerequisites unavailable");
  const libraryAppHtml = options.libraryOverview
    ? loadLibraryOverviewApp()
    : null;
  const calendarAppHtml = options.readGroupedCalendar
    ? loadGroupedCalendarApp()
    : null;
  const diagnosticsAppHtml = options.readSourceDiagnosticsGroup
    ? loadSourceDiagnosticsApp()
    : null;
  const queueAppHtml = options.readQueue ? loadDownloadQueueApp() : null;
  const wantedAppHtml = options.readWanted ? loadWantedApp() : null;
  const moviePreparationAppHtml = options.readRadarrMoviePreparation
    ? loadMoviePreparationApp()
    : null;
  const seriesPreparationAppHtml = options.readSonarrSeriesPreparation
    ? loadSeriesPreparationApp()
    : null;
  const releaseAppHtml = options.readReleases ? loadReleaseApp() : null;
  const movieLookupAppHtml = options.readRadarrLookup
    ? loadMovieLookupApp()
    : null;
  const seriesLookupAppHtml = options.readSonarrLookup
    ? loadSeriesLookupApp()
    : null;
  const listsAppHtml = options.libraryLists ? loadListsApp() : null;
  const qualityAppHtml = options.readQualityProfiles ? loadQualityApp() : null;
  const healthAppHtml = options.readHealthHistory
    ? loadInstanceHealthApp()
    : null;
  const transport = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer(
        { name: "arrpilot-private-catalogue", version: productVersion },
        { instructions: privateMcpInstructions },
      );
      if (
        options.productionScopeGating &&
        authInfo &&
        options.productionStatisticsRecording
      )
        instrumentMcpToolCallbacks(
          server,
          authInfo,
          options.productionStatisticsRecording.record,
          options.productionStatisticsRecording.projectIdentity,
        );
      const globalSupervisionAuthorized =
        authInfo &&
        (options.productionScopeGating
          ? parseProductionOAuthGlobalSupervisionScopes(
              authInfo.scopes.join(" "),
            ) !== null
          : authInfo.scopes.length === 2 &&
            authInfo.scopes.includes("supervision:read") &&
            authInfo.scopes.includes("library:read"));
      const mayScope = (scope: string) =>
        !options.productionScopeGating ||
        authInfo?.scopes.includes(scope) === true;
      const legacyPreferenceWrite = () =>
        !options.productionScopeGating &&
        authInfo?.scopes.includes("preferences:write") === true;
      const personalPreferenceWrite = () =>
        authInfo?.scopes.includes("preferences:write") === true &&
        (!options.productionScopeGating ||
          options.productionPreferenceWrite === true);
      if (authInfo?.scopes.includes("library:read")) {
        registerPrivateMcpGuidance(server);
        const readers = options.productionScopeGating
          ? {
              ...(mayScope("statistics:read") && options.libraryOverview
                ? { libraryOverview: options.libraryOverview }
                : {}),
              ...(mayScope("downloads:read") && options.readQueue
                ? { readQueue: options.readQueue }
                : {}),
              ...(mayScope("calendar:read") && options.readMixedAgenda
                ? { readMixedAgenda: options.readMixedAgenda }
                : {}),
              ...(globalSupervisionAuthorized && options.readSystemHealth
                ? {
                    readSystemHealth: options.readSystemHealth,
                    productionGlobalSupervision: true,
                  }
                : {}),
            }
          : options;
        registerPrivateMcpDataResources(server, authInfo, readers);
        const listInstances = options.listInstances;
        if (listInstances)
          server.registerTool(
            "list_instances",
            {
              description:
                "List only currently approved sources visible to this read-only OAuth grant. Returns local source ID, name, kind and last tested version; no URL, credentials or other account information.",
              inputSchema: z.strictObject({}),
              outputSchema: productionMcpInstanceListOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (_input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(6000),
              ]);
              const result = productionMcpInstanceListOutput.safeParse(
                await listInstances(authInfo, signal).catch(() => null),
              );
              if (!result.success || signal.aborted)
                return {
                  isError: true,
                  content: [
                    { type: "text" as const, text: "Source list unavailable." },
                  ],
                };
              return {
                content: [
                  { type: "text" as const, text: JSON.stringify(result.data) },
                ],
                structuredContent: result.data,
              };
            },
          );
      }
      if (
        !options.productionScopeGating &&
        options.recordToolObservation &&
        authInfo
      )
        instrumentMcpToolCallbacks(
          server,
          authInfo,
          options.recordToolObservation,
        );
      registerLocalPrivateCataloguePageTool(server, authInfo, options.readPage);
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionNativeMonitoring
      )
        registerProductionNativeMonitoringTools(
          server,
          authInfo,
          options.productionNativeMonitoring,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionTargetedBatch
      )
        registerProductionTargetedBatchTools(
          server,
          authInfo,
          options.productionTargetedBatch,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionReleaseGroup
      )
        registerProductionReleaseGroupTools(
          server,
          authInfo,
          options.productionReleaseGroup,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionEpisodeMode
      )
        registerProductionEpisodeModeTools(
          server,
          authInfo,
          options.productionEpisodeMode,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionNativePolicy
      )
        registerProductionNativePolicyTools(
          server,
          authInfo,
          options.productionNativePolicy,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionNativeAddition
      )
        registerProductionNativeAdditionTools(
          server,
          authInfo,
          options.productionNativeAddition,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionNativeCommands
      )
        registerProductionNativeCommandTools(
          server,
          authInfo,
          options.productionNativeCommands,
        );
      if (
        authInfo &&
        options.productionScopeGating &&
        options.productionNativeGroup
      )
        registerProductionNativeGroupTools(
          server,
          authInfo,
          options.productionNativeGroup,
        );
      const calendarReadError = () => ({
        isError: true as const,
        content: [
          {
            type: "text" as const,
            text: "Calendar source not visible or query invalid.",
          },
        ],
      });
      const readMovieCalendar = async (
        query:
          | ReturnType<typeof upcomingMoviesQuery>
          | ReturnType<typeof movieDatesQuery>,
        signal: AbortSignal,
      ) => {
        try {
          return privateCataloguePageOutput.safeParse(
            authInfo && !signal.aborted
              ? await (options.productionScopeGating
                  ? options.readCalendarPage?.(authInfo, query, signal)
                  : options.readPage(authInfo, query, signal))
              : null,
          );
        } catch {
          return privateCataloguePageOutput.safeParse(null);
        }
      };
      if (mayScope("calendar:read"))
        server.registerTool(
          "get_upcoming_movies",
          {
            description:
              "Read a fresh page of declared cinema/digital/physical release days for one approved Radarr source over an upcoming inclusive UTC date window (up to 366 days). Default monitored; missing applicable dates are counted separately from outside-window films. No commercial availability or file proof.",
            inputSchema: privateUpcomingMoviesInput,
            outputSchema: privateCataloguePageOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            if (input.window.from < new Date().toISOString().slice(0, 10))
              return calendarReadError();
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const output = await readMovieCalendar(
              upcomingMoviesQuery(input),
              signal,
            );
            if (
              !output.success ||
              signal.aborted ||
              !matchesUpcomingMovies(output.data, input)
            )
              return calendarReadError();
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      if (mayScope("calendar:read"))
        server.registerTool(
          "get_movie_release_dates",
          {
            description:
              "Read declared cinema/digital/physical dates of one exact TMDB identity already registered on an approved Radarr source. Zero matches means not observed in that local catalogue, missing fields mean unknown; no external lookup, no physical evidence.",
            inputSchema: privateMovieDatesInput,
            outputSchema: privateCataloguePageOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const output = await readMovieCalendar(
              movieDatesQuery(input),
              signal,
            );
            if (
              !output.success ||
              signal.aborted ||
              !matchesMovieDates(output.data)
            )
              return calendarReadError();
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      if (
        options.monitoringRule &&
        authInfo?.scopes.length === 2 &&
        authInfo.scopes.includes("library:read") &&
        (authInfo.scopes.includes("movie:monitor") ||
          authInfo.scopes.includes("series:policy"))
      ) {
        server.registerTool(
          "manage_persistent_monitoring_rule",
          {
            description:
              "Review, explicitly confirm, list, inspect, revise, pause or cancel your own persistent monitoring rule for one already registered exact movie or series. UTC integer milliseconds; start only, restore at explicit time, duration after observed start, or explicit file presence or configured native quality cutoff (only when the rule-list response advertises qualityCutoffAvailable; native order and allowed groups, not effective floor, custom-format score or physical files). Review is read-only and expires; show any qualityTarget profile and cutoff ID, basis and condition state as well; show the exact target, previous/desired flag and restoration policy and obtain explicit user's confirmation before confirm. To revise an untouched future rule or operator-paused rule with no worker attempts, use prepare with replacesRuleId; show its returned previous schedule and new proposal, explicitly confirm the new ruleId and unchanged replacesRuleId. This atomically cancels the previous rule and creates a linked new rule; the old receipt remains. A previously started or attempted rule cannot be revised. Pause/cancel require explicit user confirmation, stop future execution without restoring any flag. No automatic replay, search or download cancellation. Read list or receipts after an uncertain confirmation; never retry.",
            inputSchema: z.strictObject({ command: monitoringRuleCommand }),
            outputSchema: monitoringRuleOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: true,
              idempotentHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(65000),
            ]);
            const result = monitoringRuleOutput.safeParse(
              await options.monitoringRule!(
                authInfo,
                input.command,
                signal,
              ).catch(() => null),
            );
            if (
              !result.success ||
              signal.aborted ||
              !matchesMonitoringRuleOutput(result.data, input.command)
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Rule outcome unavailable. Read the rule list; do not retry an uncertain confirmation.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(result.data) }],
              structuredContent: result.data,
            };
          },
        );
      }
      const recentlyAdded = options.recentlyAdded;
      if (recentlyAdded && authInfo?.scopes.includes("library:read"))
        server.registerTool(
          "get_recently_added",
          {
            description:
              "Read a fresh selected source catalogue, ordered by explicit native registration date. Unknown, future and older dates remain separate. Counts observed copies for the single source, not unique works, releases or imports; 20 entries per page, 1–90 days.",
            inputSchema: privateRecentlyAddedInput,
            outputSchema: privateRecentlyAddedOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(6000),
            ]);
            const raw = await recentlyAdded(authInfo, input, signal).catch(
              () => null,
            );
            const out = privateRecentlyAddedOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              !matchesRecentlyAdded(out.data, input)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Source not visible or unavailable." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const librarySearch = options.librarySearch;
      if (librarySearch && authInfo?.scopes.includes("library:read")) {
        for (const name of [
          "search_library",
          "list_library_movies",
          "list_library_series",
          "export_library",
        ] as const) {
          server.registerTool(
            name,
            {
              description:
                "Read one fresh bounded local-library copy page from one or two currently approved sources. Combinable title/year/genre/rating/runtime/director/cast, monitoring/file state/resolution, explicit file codecs/HDR/audio/subtitles, native added day/declared bytes, source-local tag/profile/cutoff, exact embedded Radarr file quality/custom-format IDs and signed score bounds (single source only; no comparison across profiles), series-status/declared season and file-to-total-count coverage filters. Series coverage is declared count comparison, not physical availability; exact episodes use the series detail. Unknown metadata cannot satisfy a known filter; a known mismatch excludes even if another field is unknown. Deterministic sorting and opaque short-lived cursor bound to actor and query, each page is a new observation, not a pinned snapshot. 20 default, up to 100. Export of exactly the authorized page: export_library defaults to JSON, optionally format=csv with a summary record and formula-safe cells. No paths, writes, external search or physical file check.",
              inputSchema:
                name === "list_library_movies" || name === "list_library_series"
                  ? privateLibrarySearchInput.omit({ kind: true })
                  : name === "export_library"
                    ? privateLibrarySearchExportInput
                    : privateLibrarySearchInput,
              outputSchema:
                name === "export_library"
                  ? z.union([
                      privateLibrarySearchOutput,
                      privateLibrarySearchCsvOutput,
                    ])
                  : privateLibrarySearchOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(14000),
              ]);
              const { format, ...searchInput } = input as z.infer<
                typeof privateLibrarySearchExportInput
              >;
              const q = privateLibrarySearchInput.safeParse({
                ...searchInput,
                ...(name === "list_library_movies"
                  ? { kind: "film" }
                  : name === "list_library_series"
                    ? { kind: "series" }
                    : {}),
              });
              if (!q.success)
                return {
                  isError: true,
                  content: [{ type: "text", text: "Invalid search." }],
                };
              const raw = await librarySearch(authInfo, q.data, signal).catch(
                () => null,
              );
              const out = privateLibrarySearchOutput.safeParse(raw);
              if (
                !out.success ||
                signal.aborted ||
                !matchesLibrarySearch(out.data, q.data)
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Library search unavailable or cursor expired.",
                    },
                  ],
                };
              if (name === "export_library" && format === "csv") {
                const exported = projectLibrarySearchCsv(out.data);
                if (!exported || signal.aborted)
                  return {
                    isError: true,
                    content: [
                      { type: "text", text: "CSV export unavailable." },
                    ],
                  };
                return {
                  content: [{ type: "text", text: exported.csv }],
                  structuredContent: exported,
                };
              }
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
        }
      }
      const versions = options.mediaVersions;
      if (versions && authInfo?.scopes.includes("library:read"))
        server.registerTool(
          "get_media_versions",
          {
            description:
              "Compare declared copies of one exact TMDB film or TVDB series across one or two currently approved sources. Source-local IDs, registration date, actual declared file state, resolution and size where available; series declared file counts and storage are aggregate only. Same external work is not proof of equal physical files, file availability, missing files, versions within a single file or deletion advice; unknown identity and unavailable sources remain distinct. No paths or native writes.",
            inputSchema: privateMediaVersionsInput,
            outputSchema: privateMediaVersionsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(14000),
            ]);
            const raw = await versions(authInfo, input, signal).catch(
              () => null,
            );
            const out = privateMediaVersionsOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              !matchesMediaVersions(out.data, input)
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Media versions not visible or unavailable.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const overview = options.libraryOverview;
      if (
        overview &&
        authInfo?.scopes.includes("library:read") &&
        mayScope("statistics:read")
      ) {
        const appMeta = libraryAppHtml
          ? registerLibraryOverviewApp(server, libraryAppHtml)
          : null;
        for (const name of [
          "get_library_summary",
          "get_library_duplicates",
        ] as const) {
          server.registerTool(
            name,
            {
              description:
                "Read one or two explicitly selected currently approved active Arr sources, aggregate known TMDB movie and TVDB series identities separately. Counts only observed source copies, unknown identities distinct; duplicate groups mean same external work across two sources, never physical duplication, deletion suggestion or total storage. Reports partial source unavailability, per-source declared file/monitoring/storage evidence and bounded page. No native writes or catalogue replication.",
              inputSchema: privateLibraryOverviewInput.omit({
                duplicatesOnly: true,
              }),
              outputSchema: privateLibraryOverviewOutput,
              ...(name === "get_library_summary" && appMeta
                ? { _meta: appMeta }
                : {}),
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(14000),
                ctx.mcpReq.signal,
              ]);
              let raw: unknown = null;
              const q = {
                ...input,
                duplicatesOnly: name === "get_library_duplicates",
              };
              try {
                if (!signal.aborted) raw = await overview(authInfo, q, signal);
              } catch {
                /* redact */
              }
              const out = privateLibraryOverviewOutput.safeParse(raw);
              if (
                !out.success ||
                signal.aborted ||
                !matchesLibraryOverview(out.data, q)
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Library overview not visible or unavailable.",
                    },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
        }
      }
      if (
        overview &&
        authInfo?.scopes.includes("library:read") &&
        mayScope("statistics:read")
      ) {
        for (const view of ["statistics", "storage"] as const) {
          server.registerTool(
            view === "statistics"
              ? "get_library_statistics"
              : "get_library_storage",
            {
              description:
                view === "statistics"
                  ? "Read declared catalogue counts and distributions for one or two currently approved sources: title runtime, Radarr reported file codec/HDR/language and source-local quality/format memberships and score signs, Sonarr declared season/episode subtotals and comparison of declared counts. Unknown file and metadata values are not manufactured. Source aggregates only; no physical total or proof of completeness, no media title rows."
                  : "Read source-declared byte counts and known/unknown coverage for one or two approved sources. Shared volumes and hard links are not established; no physical or cross-source total, no file paths.",
              inputSchema: privateLibraryMetricsInput,
              outputSchema: privateLibraryMetricsOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(14000),
              ]);
              const q = {
                sources: input.sources,
                page: 1,
                filterKind: "all" as const,
                duplicatesOnly: false,
              };
              const raw = await overview(authInfo, q, signal).catch(() => null);
              const out = privateLibraryOverviewOutput.safeParse(raw);
              const result =
                out.success &&
                !signal.aborted &&
                matchesLibraryOverview(out.data, q)
                  ? projectLibraryMetrics(out.data, view)
                  : null;
              if (!result || signal.aborted)
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Library metrics not visible or unavailable.",
                    },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(result) }],
                structuredContent: result,
              };
            },
          );
        }
      }
      const qualityGoalWriter = options.libraryQualityGoals;
      const dedicatedGoalWriter =
        options.productionScopeGating &&
        authInfo?.scopes.length === 4 &&
        [
          "library:read",
          "preferences:read",
          "quality:read",
          "quality:goals:write",
        ].every((s) => authInfo.scopes.includes(s))
          ? options.productionGoalWrites
          : undefined;
      const goalMutationWriter =
        dedicatedGoalWriter ??
        (legacyPreferenceWrite() ? qualityGoalWriter : undefined);
      const qualityGoals = qualityGoalWriter ?? options.libraryQualityGoalReads;
      if (qualityGoals && authInfo?.scopes.includes("preferences:read")) {
        const denied = () => ({
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Quality goal not visible or unavailable. Read the goal state before repeating an unconfirmed change.",
            },
          ],
        });
        const answer = (value: object) => ({
          content: [{ type: "text" as const, text: JSON.stringify(value) }],
          structuredContent: value as Record<string, unknown>,
        });
        const readHints = {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        };
        const writeHints = {
          readOnlyHint: false,
          destructiveHint: false,
          openWorldHint: false,
          idempotentHint: false,
        };
        server.registerTool(
          "preview_quality_goal_group",
          {
            description:
              "Read an exact bounded group of up to 25 known native identities from an approved Sonarr series, small Sonarr or Radarr instance, locally known Radarr collection, or owned personal list. A mixed-personal-list requires explicit filmSource (Radarr) and seriesSource (Sonarr), both currently approved, and at least one known target on each; never drops a list member. For Sonarr aggregates and mixed lists confirm the returned series manifest, including series with no known episodes. Unregistered, unidentified, oversized or inaccessible groups are not valid targets. No Arr write or search. Requires preferences:read.",
            inputSchema: qualityGoalGroupReference,
            outputSchema: qualityGoalGroupPreviewOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(30000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = qualityGoalGroupPreviewOutput.safeParse(
                await qualityGoals.previewGroup(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                (out.data.state === "observed"
                  ? !matchesQualityGoalGroupReference(input, out.data.reference)
                  : JSON.stringify(out.data.reference) !==
                    JSON.stringify(input))
              )
                return denied();
              return answer(out.data);
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_goals",
          {
            description:
              "List your own quality goals in the explicitly selected currently approved sources. No profile definition is changed; unknown and changed-profile observations remain distinct. Requires preferences:read.",
            inputSchema: qualityGoalListInput,
            outputSchema: qualityGoalListedOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = qualityGoalListedOutput.safeParse(
                await qualityGoals.list(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                out.data.page !== input.page ||
                out.data.goals.some((g) =>
                  g.targets.some((t) => !input.sources.includes(t.source)),
                )
              )
                return denied();
              return answer({
                ...out.data,
                canEdit:
                  out.data.canEdit &&
                  (legacyPreferenceWrite() || !!dedicatedGoalWriter),
                goals: out.data.goals.map((g) => ({
                  ...g,
                  canEdit:
                    g.canEdit &&
                    (legacyPreferenceWrite() || !!dedicatedGoalWriter),
                })),
              });
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_goal",
          {
            description:
              "Read your exact personal goal and last declared progress. Include every selected approved source. No native request, no filesystem proof. Requires preferences:read.",
            inputSchema: qualityGoalReadInput,
            outputSchema: qualityGoalVisibleOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = qualityGoalVisibleOutput.safeParse(
                await qualityGoals.read(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                out.data.goal.id !== input.goalId ||
                !matchesQualityGoalSources(out.data.goal, input.sources)
              )
                return denied();
              return answer({
                ...out.data,
                goal: {
                  ...out.data.goal,
                  canEdit:
                    out.data.goal.canEdit &&
                    (legacyPreferenceWrite() || !!dedicatedGoalWriter),
                },
              });
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_goal_schedule",
          {
            description:
              "Read your exact goal's automatic evaluation opt-in and next due date. No native request. Include every selected approved source. Requires preferences:read.",
            inputSchema: qualityGoalReadInput,
            outputSchema: qualityGoalScheduleOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = qualityGoalScheduleOutput.safeParse(
                await qualityGoals.schedule(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                out.data.state !== "schedule" ||
                out.data.goalId !== input.goalId
              )
                return denied();
              return answer(out.data);
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_goal_notification_preference",
          {
            description:
              "Read the private internal milestone notification preference for your exact goal and approved sources. Requires preferences:read.",
            inputSchema: qualityGoalReadInput,
            outputSchema: qualityGoalNoticePreferenceOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = qualityGoalNoticePreferenceOutput.safeParse(
                await qualityGoals.noticePreference(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                out.data.goalId !== input.goalId
              )
                return denied();
              return answer(out.data);
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_notification_overview",
          {
            description:
              "Read a bounded private overview of recent notifications for the exact selected active sources and your own eligible quality goals. Source lookback and goal retention are separate; no system/security alerts or external delivery. Requires preferences:read.",
            inputSchema: notificationOverviewInput,
            outputSchema: notificationOverviewOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = notificationOverviewOutput.safeParse(
                await qualityGoals.notificationOverview(
                  authInfo,
                  input,
                  signal,
                ),
              );
              return out.success &&
                !signal.aborted &&
                matchesNotificationOverview(out.data, input)
                ? answer(out.data)
                : denied();
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_goal_notifications",
          {
            description:
              "Read your private goal milestone notifications for exact approved sources only. All source grants must remain current. No external delivery. Requires preferences:read.",
            inputSchema: qualityGoalMcpNoticeListInput,
            outputSchema: qualityGoalNoticeListOutput,
            annotations: readHints,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = qualityGoalNoticeListOutput.safeParse(
                await qualityGoals.notices(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                out.data.page !== input.page ||
                (input.unreadOnly
                  ? out.data.unread !== out.data.total ||
                    out.data.notices.some((n) => n.readAtMs !== null)
                  : out.data.unread > out.data.total)
              )
                return denied();
              return answer(out.data);
            } catch {
              return denied();
            }
          },
        );
        if (qualityGoalWriter && legacyPreferenceWrite()) {
          server.registerTool(
            "set_quality_goal_notification_preference",
            {
              description:
                "With explicit confirmation, enable internal-only milestone notifications or turn them off for your exact goal. No external delivery, retrospective notices or native Arr change. Read current preference version first. Requires preferences:write.",
              inputSchema: qualityGoalNoticePreferenceInput,
              outputSchema: qualityGoalNoticePreferenceOutput,
              annotations: writeHints,
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = qualityGoalNoticePreferenceOutput.safeParse(
                  await qualityGoalWriter.setNoticePreference(
                    authInfo,
                    input,
                    signal,
                  ),
                );
                if (
                  !out.success ||
                  signal.aborted ||
                  out.data.goalId !== input.goalId ||
                  out.data.preference.mode !== input.mode ||
                  out.data.preference.version !== input.expectedVersion + 1
                )
                  return denied();
                return answer(out.data);
              } catch {
                return denied();
              }
            },
          );
          server.registerTool(
            "mark_quality_goal_notification_read",
            {
              description:
                "Mark your one internal goal milestone notification as read, with all current approved source grants. Requires preferences:write. No external side effects.",
              inputSchema: qualityGoalMcpNoticeMarkInput,
              outputSchema: qualityGoalNoticeMarkOutput,
              annotations: { ...writeHints, idempotentHint: true },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = qualityGoalNoticeMarkOutput.safeParse(
                  await qualityGoalWriter.markNotice(authInfo, input, signal),
                );
                if (!out.success || signal.aborted || out.data.id !== input.id)
                  return denied();
                return answer(out.data);
              } catch {
                return denied();
              }
            },
          );
          server.registerTool(
            "configure_quality_goal_schedule",
            {
              description:
                "After explicit informed confirmation, enable read-only daily or weekly evaluation of this exact personal goal, or turn it off. This is a persistent opt-in, not reuse of your OAuth session. No Arr write, search or download. Read the goal and schedule first for both expected versions. Requires preferences:write and the optional server scheduler for enabling.",
              inputSchema: qualityGoalScheduleInput,
              outputSchema: qualityGoalScheduleOutput,
              annotations: writeHints,
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = qualityGoalScheduleOutput.safeParse(
                  await qualityGoalWriter.configureSchedule(
                    authInfo,
                    input,
                    signal,
                  ),
                );
                const v = out.success ? out.data.schedule : null;
                if (
                  !out.success ||
                  signal.aborted ||
                  out.data.state !== "configured" ||
                  out.data.goalId !== input.goalId ||
                  !v ||
                  v.definitionVersion !== input.expectedDefinitionVersion ||
                  v.version !== input.expectedScheduleVersion + 1 ||
                  v.status !==
                    (input.mode === "off" ? "disabled" : "enabled") ||
                  (input.mode !== "off" &&
                    (!out.data.runnerAvailable ||
                      v.intervalDays !== (input.mode === "daily" ? 1 : 7)))
                )
                  return denied();
                return answer(out.data);
              } catch {
                return denied();
              }
            },
          );
        }
        if (goalMutationWriter) {
          server.registerTool(
            "create_quality_goal",
            {
              description: dedicatedGoalWriter
                ? "With explicit confirmation, create one private unscheduled Radarr film goal at the approved HTTPS source. No native Arr change, search, download, schedule or notices. Requires quality:goals:write. Do not retry an uncertain create without listing goals."
                : "After explicit confirmation, create a private consultative goal for exact selected film/episode identities or a complete reviewed native group, declared file or configured quality/format cutoff. For a mixed list, include the exact preview reference and all targets across both explicitly approved sources, including the series manifest. Reads native declarations to pin the current profile, but never changes Arr or triggers searches or downloads. Requires preferences:write. Do not retry an uncertain create without listing existing goals.",
              inputSchema: dedicatedGoalWriter
                ? productionQualityGoalCreateInput
                : qualityGoalCreateInput,
              outputSchema: qualityGoalCreatedOutput,
              annotations: writeHints,
            },
            async (
              input: z.infer<typeof qualityGoalCreateInput>,
              ctx: ServerContext,
            ) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(30000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = qualityGoalCreatedOutput.safeParse(
                  await goalMutationWriter.create(authInfo, input, signal),
                );
                if (!out.success || signal.aborted) return denied();
                return answer(out.data);
              } catch {
                return denied();
              }
            },
          );
          server.registerTool(
            "evaluate_quality_goal",
            {
              description: dedicatedGoalWriter
                ? "With explicit confirmation, evaluate and record fresh declared progress for your exact unscheduled film goal version. No Arr mutation. Requires quality:goals:write."
                : "Explicitly evaluate and record fresh declared progress for your exact goal version. No Arr write, search, download or physical evidence. If a profile or group membership changed, review is required. Requires preferences:write.",
              inputSchema: dedicatedGoalWriter
                ? productionQualityGoalRefreshInput
                : qualityGoalRefreshInput,
              outputSchema: qualityGoalVisibleOutput,
              annotations: writeHints,
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(30000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = qualityGoalVisibleOutput.safeParse(
                  await goalMutationWriter.refresh(authInfo, input, signal),
                );
                if (
                  !out.success ||
                  signal.aborted ||
                  out.data.goal.id !== input.goalId ||
                  out.data.goal.version !== input.expectedVersion ||
                  !matchesQualityGoalSources(out.data.goal, input.sources)
                )
                  return denied();
                return answer(out.data);
              } catch {
                return denied();
              }
            },
          );
          server.registerTool(
            "manage_quality_goal",
            {
              description: dedicatedGoalWriter
                ? "With explicit confirmation, pause, resume or delete your unscheduled singleton film goal at its exact version. No Arr media or files are changed. Requires quality:goals:write."
                : "With explicit confirmation, pause, resume or delete only your local quality goal at the exact version. Deleting a goal never deletes Arr media or files. Resume requires unchanged current source grants. Requires preferences:write.",
              inputSchema: dedicatedGoalWriter
                ? productionQualityGoalManageInput
                : qualityGoalManageInput,
              outputSchema: qualityGoalManagedOutput,
              annotations: { ...writeHints, destructiveHint: true },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = qualityGoalManagedOutput.safeParse(
                  await goalMutationWriter.manage(authInfo, input, signal),
                );
                if (
                  !out.success ||
                  signal.aborted ||
                  out.data.id !== input.goalId ||
                  out.data.state !==
                    (input.action === "delete" ? "deleted" : "updated") ||
                  out.data.version !==
                    input.expectedVersion + (input.action === "delete" ? 0 : 1)
                )
                  return denied();
                return answer(out.data);
              } catch {
                return denied();
              }
            },
          );
        }
      }
      const upgradeDraftWriter =
        options.productionScopeGating &&
        authInfo?.scopes.length === 4 &&
        [
          "library:read",
          "quality:read",
          "supervision:read",
          "quality:rules:write",
        ].every((s) => authInfo.scopes.includes(s))
          ? options.productionUpgradeDrafts
          : undefined;
      if (upgradeDraftWriter && authInfo) {
        const denied = () => ({
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Quality upgrade draft not visible or unavailable. Read the draft list before repeating an uncertain save.",
            },
          ],
        });
        const answer = (value: object) => ({
          content: [{ type: "text" as const, text: JSON.stringify(value) }],
          structuredContent: value as Record<string, unknown>,
        });
        server.registerTool(
          "prepare_quality_upgrade_rule",
          {
            description:
              "Read exact current Radarr film/profile evidence and preview an inactive quality upgrade draft only. No native command, schedule or activation. Present the exact preview to the user before saving.",
            inputSchema: productionUpgradeDraftPrepareInput,
            outputSchema: productionUpgradeDraftPreviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(25000),
            ]);
            try {
              const r = productionUpgradeDraftPreviewOutput.safeParse(
                await upgradeDraftWriter.prepare(authInfo, input, signal),
              );
              if (
                !r.success ||
                signal.aborted ||
                r.data.source !== input.source ||
                JSON.stringify(r.data.target) !==
                  JSON.stringify(input.target) ||
                r.data.intervalDays !== input.intervalDays ||
                r.data.cooldownDays !== input.cooldownDays ||
                r.data.priority !== input.priority
              )
                return denied();
              return answer(r.data);
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "create_quality_upgrade_rule",
          {
            description:
              "After explicit informed confirmation of the exact 2-minute preview, save a disabled local single-film upgrade-rule draft. This NEVER activates a scheduled rule, performs a search or writes Arr. Activation requires a separate authorized Web decision; read drafts before retrying an uncertain save.",
            inputSchema: productionUpgradeDraftSaveInput,
            outputSchema: productionUpgradeDraftSavedOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              openWorldHint: false,
              idempotentHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(25000),
            ]);
            try {
              const r = productionUpgradeDraftSavedOutput.safeParse(
                await upgradeDraftWriter.save(authInfo, input, signal),
              );
              return r.success && !signal.aborted ? answer(r.data) : denied();
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_upgrade_rule_drafts",
          {
            description:
              "List your current inactive single-film upgrade drafts at the exact approved source. No native read or execution.",
            inputSchema: productionUpgradeDraftListInput,
            outputSchema: productionUpgradeDraftListedOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(6000),
            ]);
            try {
              const r = productionUpgradeDraftListedOutput.safeParse(
                await upgradeDraftWriter.list(authInfo, input, signal),
              );
              return r.success &&
                !signal.aborted &&
                r.data.source === input.source
                ? answer(r.data)
                : denied();
            } catch {
              return denied();
            }
          },
        );
        server.registerTool(
          "get_quality_upgrade_rule_draft",
          {
            description:
              "Read one of your current inactive single-film upgrade drafts. It has not been activated and no native execution is implied.",
            inputSchema: productionUpgradeDraftReadInput,
            outputSchema: productionUpgradeDraftReadOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(6000),
            ]);
            try {
              const r = productionUpgradeDraftReadOutput.safeParse(
                await upgradeDraftWriter.read(authInfo, input, signal),
              );
              return r.success &&
                !signal.aborted &&
                r.data.source === input.source &&
                r.data.ruleId === input.ruleId
                ? answer(r.data)
                : denied();
            } catch {
              return denied();
            }
          },
        );
      }
      const watch = options.libraryWatch;
      if (watch && authInfo?.scopes.includes("preferences:read")) {
        server.registerTool(
          "get_watch_status",
          {
            description:
              "Read your own independently declared status of a specific external TMDB movie or TVDB series/season/episode. Requires preferences:read and one currently approved source as an authorization anchor. Unknown is not proof of unwatched; file presence does not indicate viewing. No native request.",
            inputSchema: watchReadInput,
            outputSchema: watchReadOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let raw: unknown = null;
            try {
              if (!signal.aborted)
                raw = await watch.read(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = watchReadOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              out.data.state !== "visible" ||
              !matchesWatchEntry(out.data, input) ||
              (out.data.canEdit && !legacyPreferenceWrite())
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Watch status not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
        for (const name of [
          "get_watch_progress",
          "get_next_unwatched_episode",
        ] as const) {
          server.registerTool(
            name,
            {
              description:
                "Read fresh exact TVDB series episode catalogue in one approved Sonarr source and combine with your explicit per-episode statuses. Returns coverage and a candidate first episode not declared watched/abandoned/rewatch (unknown is not proof of unwatched), bounded page and independent declared file states. Optional episodeFilter selects season, exact episode or file state; coverage and candidate are within that selected set, not whole-series completion. Series/season status does not cascade. No native write or playback access. Requires preferences:read.",
              inputSchema: watchSeriesInput,
              outputSchema: watchSeriesOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let raw: unknown = null;
              try {
                if (!signal.aborted)
                  raw = await watch.series(authInfo, input, signal);
              } catch {
                /* redact */
              }
              const out = watchSeriesOutput.safeParse(raw);
              if (
                !out.success ||
                signal.aborted ||
                out.data.source !== input.source ||
                out.data.canonicalId !== input.canonicalId ||
                out.data.includeSpecials !== input.includeSpecials ||
                JSON.stringify(out.data.episodeFilter) !==
                  JSON.stringify(input.episodeFilter) ||
                out.data.page !== input.page
              )
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Watch progress not visible." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
        }
        const save = watch.save;
        if (save && legacyPreferenceWrite())
          server.registerTool(
            "set_watch_status",
            {
              description:
                "Only after the user explicitly confirms this exact target and status, save their own declarative local watch state. Requires preferences:read/write, confirmedByUser=true and expectedVersion from a fresh read (conflicts require rereading). Does not infer viewing from files, cascade to children or change any Arr data.",
              inputSchema: watchWriteInput,
              outputSchema: watchReadOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let raw: unknown = null;
              try {
                if (!signal.aborted) raw = await save(authInfo, input, signal);
              } catch {
                /* redact */
              }
              const out = watchReadOutput.safeParse(raw);
              if (
                !out.success ||
                signal.aborted ||
                !matchesWatchEntry(out.data, input) ||
                !(
                  out.data.state === "saved" ||
                  out.data.state === "conflict" ||
                  out.data.state === "invalid"
                )
              )
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Watch status not visible." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
      }
      const lists = options.libraryLists;
      if (lists && authInfo?.scopes.includes("preferences:read")) {
        const listsMeta =
          listsAppHtml && authInfo.scopes.includes("library:read")
            ? registerListsApp(server, listsAppHtml)
            : null;
        server.registerTool(
          "read_personal_lists",
          {
            description:
              "Read own or explicitly shared local personal lists or a page of their external film TMDB/series TVDB references. List sharing never grants access to an Arr source. Requires preferences:read and one currently approved source as an authorization anchor. No native request or proof of media presence. Export structured page content only.",
            inputSchema: libraryListReadInput,
            outputSchema: libraryListOutput,
            ...(listsMeta ? { _meta: listsMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let raw: unknown = null;
            try {
              if (!signal.aborted)
                raw = await lists.read(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = libraryListOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              !matchesLibraryList(out.data, input) ||
              (out.data.state !== "visible" && out.data.state !== "listed") ||
              (!legacyPreferenceWrite() &&
                (out.data.state === "visible"
                  ? out.data.list.canEdit
                  : out.data.canCreate ||
                    out.data.lists.some((l) => l.canEdit)))
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Personal list not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
              ...(listsMeta
                ? { _meta: { "arrpilot/listsSelection": input } }
                : {}),
            };
          },
        );
        server.registerTool(
          "check_personal_list_presence",
          {
            description:
              "Observe registrations of a visible personal list page in exactly one freshly verified permitted Arr source. External canonical references match only source-local catalogue IDs; missing identity evidence yields unknown, incompatible kinds are other-kind, absence is never global and no physical file or viewing proof. Requires preferences:read. No native writes.",
            inputSchema: libraryListPresenceInput,
            outputSchema: libraryListPresenceOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let raw: unknown = null;
            try {
              if (!signal.aborted)
                raw = await lists.presence(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = libraryListPresenceOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              !matchesListPresence(out.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "List presence not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
        const save = lists.save;
        if (save && legacyPreferenceWrite())
          server.registerTool(
            "update_personal_list",
            {
              description:
                "Only after the user explicitly confirms this exact local list operation. Create favorites, watch-later or custom lists; rename/delete, add/remove/reorder external references, grant/revoke read-only access for one active recipient account explicitly identified by the user. Requires preferences:read/write and confirmedByUser=true. For existing lists use expectedVersion from a fresh read. Resolve conflicts by rereading. Does not grant Arr source access or change media, downloads or native settings.",
              inputSchema: libraryListWriteInput,
              outputSchema: libraryListOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let raw: unknown = null;
              try {
                if (!signal.aborted) raw = await save(authInfo, input, signal);
              } catch {
                /* redact */
              }
              const out = libraryListOutput.safeParse(raw);
              if (
                !out.success ||
                signal.aborted ||
                !matchesLibraryList(out.data, input) ||
                !(
                  out.data.state === "saved" ||
                  out.data.state === "deleted" ||
                  out.data.state === "conflict" ||
                  out.data.state === "invalid"
                )
              )
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Personal list not visible." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
      }
      const taste = options.libraryTaste;
      if (taste && authInfo?.scopes.includes("preferences:read")) {
        server.registerTool(
          "get_media_preferences",
          {
            description:
              "Read your account-wide explicit liked/excluded genres, minimum native rating and ended-only series choice through one approved active source. Requires preferences:read. No Arr call or write.",
            inputSchema: privateLibraryTasteInput,
            outputSchema: privateLibraryTasteOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let raw: unknown = null;
            try {
              if (!signal.aborted)
                raw = await taste.read(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateLibraryTasteOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              out.data.state !== "visible" ||
              !matchesLibraryTaste(out.data, input) ||
              (out.data.canEdit && !legacyPreferenceWrite())
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Personal preference not visible." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
        server.registerTool(
          "get_recommendation_candidates",
          {
            description:
              "Rank source-local title copies using your explicit library tastes: exclusion, minimum declared rating, ended-series choice and matched liked genres. Missing evidence cannot satisfy an exclusion/minimum/ended filter. Default fileState=reported, optional all or none. Fresh single-source observation; no external recommendation or actual file proof, no LLM, add/download/search or write. Requires preferences:read.",
            inputSchema: privateLibraryCandidatesInput,
            outputSchema: privateLibraryCandidatesOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let raw: unknown = null;
            try {
              if (!signal.aborted)
                raw = await taste.candidates(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateLibraryCandidatesOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              !matchesLibraryCandidates(out.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
        const save = taste.save;
        if (save && legacyPreferenceWrite())
          server.registerTool(
            "update_media_preferences",
            {
              description:
                "Only after the user explicitly confirms the exact account-wide preference values, save their own taste profile through an approved active source. Requires preferences:write, confirmedByUser=true and expectedVersion from a fresh read. Conflicts require a new read and choice. No native Arr change.",
              inputSchema: privateLibraryTasteWriteInput,
              outputSchema: privateLibraryTasteOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let raw: unknown = null;
              try {
                if (!signal.aborted) raw = await save(authInfo, input, signal);
              } catch {
                /* redact */
              }
              const out = privateLibraryTasteOutput.safeParse(raw);
              if (
                !out.success ||
                signal.aborted ||
                out.data.state === "visible" ||
                out.data.state === "unavailable" ||
                !matchesLibraryTaste(out.data, input)
              )
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Personal preference not visible." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
      }
      const readPersonalPreference = options.readPersonalPreference;
      if (
        readPersonalPreference &&
        authInfo?.scopes.includes("preferences:read")
      )
        server.registerTool(
          "read_local_arr_personal_preference",
          {
            description:
              "Read only your own personal priority, exclusions, deferred date and reason for a verified native item in an approved active source. Requires explicit preferences:read consent. No change or native action.",
            inputSchema: privatePersonalMediaPreferenceInput,
            outputSchema: privatePersonalMediaPreferenceOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<typeof readPersonalPreference>> =
              null;
            try {
              if (!signal.aborted)
                result = await readPersonalPreference(authInfo, input, signal);
            } catch {
              /* no upstream details */
            }
            const output =
              privatePersonalMediaPreferenceOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              output.data.state !== "visible" ||
              (output.data.canEdit && !personalPreferenceWrite()) ||
              !matchesPrivatePersonalMediaPreference(output.data, input)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Personal preference not visible." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const writePersonalPreference =
        options.productionScopeGating && !options.productionPreferenceWrite
          ? undefined
          : options.writePersonalPreference;
      if (
        writePersonalPreference &&
        authInfo?.scopes.includes("preferences:read") &&
        personalPreferenceWrite()
      ) {
        const config = {
          description:
            "Only after the user explicitly selects the exact personal preference change, save their own local priority, exclusion, deferred date and reason for a verified native item. Requires separately consented preferences:write. First read the item and submit its expectedVersion. For production submit the complete native target and confirmedByUser=true. A conflict requires a new read and choice; never retry a stale write. No change in Arr, no search/download.",
          outputSchema: privatePersonalMediaPreferenceOutput,
          annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: false,
          },
        };
        const handle = async (
          input: z.infer<typeof privatePersonalMediaPreferenceWriteInput>,
          ctx: ServerContext,
        ) => {
          const signal = AbortSignal.any([
            AbortSignal.timeout(6000),
            ctx.mcpReq.signal,
          ]);
          let result: Awaited<ReturnType<typeof writePersonalPreference>> =
            null;
          try {
            if (!signal.aborted)
              result = await writePersonalPreference(authInfo, input, signal);
          } catch {
            /* do not expose credentials or vendor details */
          }
          const output = privatePersonalMediaPreferenceOutput.safeParse(result);
          if (
            !output.success ||
            signal.aborted ||
            output.data.state === "visible" ||
            output.data.state === "unavailable" ||
            !matchesPrivatePersonalMediaPreference(output.data, input) ||
            (output.data.state === "saved" &&
              (!output.data.canEdit ||
                output.data.preference.version !== input.expectedVersion + 1 ||
                output.data.preference.priority !== input.preference.priority ||
                output.data.preference.exclusion !==
                  input.preference.exclusion ||
                output.data.preference.untilMs !== input.preference.untilMs ||
                output.data.preference.reason !== input.preference.reason))
          )
            return {
              isError: true,
              content: [
                {
                  type: "text" as const,
                  text: "Personal preference write not confirmed. Read current preference before retrying.",
                },
              ],
            };
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(output.data) },
            ],
            structuredContent: output.data,
          };
        };
        if (options.productionPreferenceWrite)
          server.registerTool(
            "write_local_arr_personal_preference",
            {
              ...config,
              inputSchema: productionPersonalMediaPreferenceWriteInput,
            },
            handle,
          );
        else
          server.registerTool(
            "write_local_arr_personal_preference",
            {
              ...config,
              inputSchema: privatePersonalMediaPreferenceWriteInput,
            },
            handle,
          );
      }
      if (options.readEpisodes)
        registerLocalPrivateEpisodePageTool(
          server,
          authInfo,
          options.readEpisodes,
        );
      const readMonitoringSummary = options.readMonitoringSummary;
      if (readMonitoringSummary && mayScope("supervision:read"))
        server.registerTool(
          "get_monitoring_summary",
          {
            description:
              "Read one approved Sonarr or Radarr source: complete bounded catalogue-copy counts, optional exact sample of up to five Sonarr series with native and TVDB IDs, configured/effective episode flags, and observed future monitoring policy. Counts of sampled episodes are not a library total. Optional advisory-only bounded candidates require current preferences:read consent; ignored or deferred items are excluded. No search, writes or disk checks.",
            inputSchema: privateMonitoringSummaryInput,
            outputSchema: privateMonitoringSummaryOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(30000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadMonitoringSummary>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readMonitoringSummary(authInfo, input, signal);
            } catch {
              /* Do not expose upstream or authorization errors. */
            }
            const out = privateMonitoringSummaryOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              !matchesPrivateMonitoringSummary(out.data, input)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Monitoring summary unavailable." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const readSeasonCalendar = options.readSeasonCalendar;
      if (readSeasonCalendar && mayScope("calendar:read")) {
        const configurations = [
          {
            name: "get_season_schedule",
            mode: "schedule",
            schema: privateSeasonScheduleInput,
            description:
              "Read a fresh page of one exact selected Sonarr series season using an unexpired episodeRef from the same source and token. Dates may be exact UTC, source date-only or unknown. Episode monitoring is not effective parent monitoring.",
          },
          {
            name: "get_upcoming_seasons",
            mode: "upcoming",
            schema: privateUpcomingSeasonsInput,
            description:
              "Read source-declared episode-one premieres for regular seasons of one exact selected Sonarr series within 1–31 upcoming UTC days. Include unmonitored episodes explicitly with window.includeUnmonitored. Unknown dates are counted separately; no claim of actual broadcasting.",
          },
          {
            name: "get_season_finales",
            mode: "finales",
            schema: privateSeasonFinalesInput,
            description:
              "Read source-declared season, series and midseason finale metadata of one exact selected Sonarr series. Optional season and date window; missing declarations are counted as unknown. Do not infer a finale from the last known row.",
          },
          {
            name: "get_completed_seasons",
            mode: "completed",
            schema: privateCompletedSeasonsInput,
            description:
              "List regular seasons of one exact selected Sonarr series whose contiguous declared episodes 1..n all report files and whose final episode explicitly declares season or series finale, with no contradictory earlier finale. Source report only, not disk or actual broadcast proof. Missing or inconsistent evidence remains unknown.",
          },
        ] as const;
        for (const config of configurations) {
          server.registerTool(
            config.name,
            {
              description: config.description,
              inputSchema: config.schema,
              outputSchema: privateSeasonCalendarOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (
              input: z.infer<(typeof configurations)[number]["schema"]>,
              ctx: ServerContext,
            ) => {
              const query = privateSeasonCalendarQuery.safeParse({
                ...input,
                mode: config.mode,
              });
              if (
                !query.success ||
                (query.data.mode === "upcoming" &&
                  query.data.window.from <
                    new Date().toISOString().slice(0, 10))
              )
                return calendarReadError();
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              try {
                const output = privateSeasonCalendarOutput.safeParse(
                  authInfo && !signal.aborted
                    ? await readSeasonCalendar(authInfo, query.data, signal)
                    : null,
                );
                if (
                  !output.success ||
                  signal.aborted ||
                  !matchesPrivateSeasonCalendar(output.data, query.data)
                )
                  return calendarReadError();
                return {
                  content: [
                    {
                      type: "text" as const,
                      text: JSON.stringify(output.data),
                    },
                  ],
                  structuredContent: output.data,
                };
              } catch {
                return calendarReadError();
              }
            },
          );
        }
      }
      const readSonarrCalendar = options.readSonarrCalendar;
      if (readSonarrCalendar && mayScope("calendar:read"))
        server.registerTool(
          "read_local_sonarr_calendar",
          {
            description:
              "Read a fresh page of up to 20 scheduled episodes from one approved Sonarr source. Supply an inclusive UTC date window of at most 31 days. By default only monitored episodes of monitored series are included. Dates and file states are reported by the source, not a confirmed broadcast or disk check. No activation or writes. Pages do not pin a snapshot by default. Explicit reuseObservation=true permits a previous exact authorized UTC-window page for up to five minutes, with observation time and not-current-state-proof warning. Omit for a fresh read; never treat a cached date or file state as current proof.",
            inputSchema: privateSonarrCalendarMcpInput,
            outputSchema: privateSonarrCalendarOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadSonarrCalendar>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readSonarrCalendar(authInfo, input, signal);
            } catch {
              // No upstream data or errors are relayed through failures.
            }
            const output = privateSonarrCalendarOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              (output.data.state === "observed" &&
                (output.data.page !== input.page ||
                  (input.reuseObservation === true) !==
                    (output.data.observation !== undefined)))
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Sonarr source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      if (readSonarrCalendar && mayScope("calendar:read"))
        server.registerTool(
          "get_upcoming_episodes",
          {
            description:
              "Read a fresh page of declared upcoming episodes for one approved Sonarr source over 1–31 UTC days. Default monitored, optional unmonitored and unknown; dates do not prove broadcast, files or availability.",
            inputSchema: privateSonarrCalendarInput,
            outputSchema: privateSonarrCalendarOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            if (input.window.from < new Date().toISOString().slice(0, 10))
              return calendarReadError();
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            try {
              const output = privateSonarrCalendarOutput.safeParse(
                authInfo && !signal.aborted
                  ? await readSonarrCalendar(authInfo, input, signal)
                  : null,
              );
              if (
                !output.success ||
                signal.aborted ||
                !matchesUpcomingEpisodes(output.data, input)
              )
                return calendarReadError();
              return {
                content: [{ type: "text", text: JSON.stringify(output.data) }],
                structuredContent: output.data,
              };
            } catch {
              return calendarReadError();
            }
          },
        );
      const watchCalendar = options.readWatchCalendar;
      if (
        watchCalendar &&
        authInfo?.scopes.includes("preferences:read") &&
        mayScope("calendar:read")
      ) {
        server.registerTool(
          "get_watch_calendar",
          {
            description:
              "Read a grouped calendar for one or two currently authorized active sources, filtered by an explicit account watch declaration. exact-item matches each episode or film; series-or-film matches the series or film declaration, never infers episode state. Missing canonical identity is excluded and counted separately; unknown watch includes absent declarations. No changes or native writes. Requires preferences:read and library:read.",
            inputSchema: privateWatchCalendarMcpInput,
            outputSchema: privateWatchCalendarOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(28000),
              ctx.mcpReq.signal,
            ]);
            try {
              const value = privateWatchCalendarOutput.safeParse(
                await watchCalendar(authInfo, input, signal),
              );
              if (
                !value.success ||
                signal.aborted ||
                !matchesPrivateWatchCalendarOutput(value.data, input)
              )
                return calendarReadError();
              return {
                content: [{ type: "text", text: JSON.stringify(value.data) }],
                structuredContent: value.data,
              };
            } catch {
              return calendarReadError();
            }
          },
        );
      }
      const groupedCalendar = options.readGroupedCalendar;
      if (
        groupedCalendar &&
        authInfo?.scopes.includes("library:read") &&
        mayScope("calendar:read")
      ) {
        const calendarMeta = calendarAppHtml
          ? registerGroupedCalendarApp(server, calendarAppHtml)
          : null;
        server.registerTool(
          "get_grouped_calendar",
          {
            description:
              "Read one or two sources explicitly authorized by the current local OAuth enrollment for a bounded UTC period; the Web agenda supports up to four. Group exact TVDB series+season+episode or TMDB film+release kind; unknown or ambiguous identities remain source-only, and conflicting declared dates retain all source copies. Filters before grouping and paging, source counts distinguish incomplete coverage. No native writes, file or broadcast claims.",
            inputSchema: privateGroupedCalendarMcpInput,
            outputSchema: privateGroupedCalendarOutput,
            ...(calendarMeta ? { _meta: calendarMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(26000),
              ctx.mcpReq.signal,
            ]);
            try {
              const value = privateGroupedCalendarOutput.safeParse(
                await groupedCalendar(authInfo, input, signal),
              );
              if (
                !value.success ||
                signal.aborted ||
                !matchesPrivateGroupedCalendarOutput(value.data, input)
              )
                return calendarReadError();
              return {
                content: [{ type: "text", text: JSON.stringify(value.data) }],
                structuredContent: value.data,
              };
            } catch {
              return calendarReadError();
            }
          },
        );
      }
      const personalCalendar = options.readPersonalCalendar;
      if (
        personalCalendar &&
        authInfo?.scopes.includes("preferences:read") &&
        mayScope("calendar:read")
      ) {
        server.registerTool(
          "get_personal_calendar",
          {
            description:
              "Read the calendar for one explicitly selected visible favorites, watch-later or custom personal list of at most 100 canonical items, and one approved Sonarr/Radarr pair with preferences:read. Filters exact source-declared TMDB/TVDB identities before paging, not title guesses. Unidentified rows are counted separately from the received Sonarr window and bounded Radarr catalogue before final agenda filters. No claim of actual broadcast, files or availability and no writes.",
            inputSchema: privatePersonalCalendarInput,
            outputSchema: privatePersonalCalendarOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(22000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = privatePersonalCalendarOutput.safeParse(
                await personalCalendar(authInfo, input, signal),
              );
              if (
                !out.success ||
                signal.aborted ||
                !matchesPrivatePersonalCalendar(out.data, input)
              )
                return calendarReadError();
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            } catch {
              return calendarReadError();
            }
          },
        );
      }
      const subscriptions = options.calendarSubscriptions;
      if (subscriptions && authInfo?.scopes.includes("preferences:read")) {
        server.registerTool(
          "list_calendar_subscriptions",
          {
            description:
              "List your private calendar subscription metadata for only the two currently authorized sources. Never returns an URL, token or digest.",
            inputSchema: z.strictObject({}),
            outputSchema: calendarSubscriptionListOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (_input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(15000),
              ctx.mcpReq.signal,
            ]);
            try {
              const out = calendarSubscriptionListOutput.safeParse(
                await subscriptions.list(authInfo, signal),
              );
              return out.success && !signal.aborted
                ? {
                    content: [{ type: "text", text: JSON.stringify(out.data) }],
                    structuredContent: out.data,
                  }
                : calendarReadError();
            } catch {
              return calendarReadError();
            }
          },
        );
        if (legacyPreferenceWrite()) {
          server.registerTool(
            "create_calendar_subscription",
            {
              description:
                "Create a private read-only calendar subscription for an explicitly selected pair (30/90/180/365 days) after explicit user confirmation. No Arr writes. No secret or URL is returned via MCP; rotate in the authenticated Web calendar panel to obtain it.",
              inputSchema: calendarSubscriptionCreateInput,
              outputSchema: calendarSubscriptionCreateOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(15000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = calendarSubscriptionCreateOutput.safeParse(
                  await subscriptions.create(authInfo, input, signal),
                );
                return out.success && !signal.aborted
                  ? {
                      content: [
                        { type: "text", text: JSON.stringify(out.data) },
                      ],
                      structuredContent: out.data,
                    }
                  : calendarReadError();
              } catch {
                return calendarReadError();
              }
            },
          );
          server.registerTool(
            "revoke_calendar_subscription",
            {
              description:
                "Revoke one owned private subscription after explicit user confirmation. Its previous URL becomes invalid. No Arr writes or calendar client deletion.",
              inputSchema: calendarSubscriptionRevokeInput,
              outputSchema: calendarSubscriptionRevokeOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(10000),
                ctx.mcpReq.signal,
              ]);
              try {
                const out = calendarSubscriptionRevokeOutput.safeParse(
                  await subscriptions.revoke(authInfo, input, signal),
                );
                return out.success && !signal.aborted
                  ? {
                      content: [
                        { type: "text", text: JSON.stringify(out.data) },
                      ],
                      structuredContent: out.data,
                    }
                  : calendarReadError();
              } catch {
                return calendarReadError();
              }
            },
          );
        }
      }
      const readMixedAgenda = options.readMixedAgenda;
      if (readMixedAgenda && mayScope("calendar:read")) {
        const configs = [
          [
            "read_local_arr_agenda",
            "Read a fresh bounded agenda for one explicitly approved Sonarr and one explicitly approved Radarr source over at most 31 UTC days. Date-only releases remain days; partial coverage is not an empty agenda. Filters apply before paging. Optional statistics cover the filtered declared events, not unique works or physical files.",
          ],
          [
            "get_calendar",
            "Read the same bounded calendar for an explicit Sonarr/Radarr pair with UTC window, file-state, monitoring and event filters; partial results keep unavailable sources separate. No write or physical proof.",
          ],
          [
            "get_calendar_statistics",
            "Read counts across the full filtered calendar window for an explicit Sonarr/Radarr pair before pagination, with source coverage, event kinds, monitoring and file declarations, and days with reported events. Null source count means unavailable, not zero.",
          ],
          [
            "get_recent_releases",
            "Read historical declared episode and movie release events within the past 31 UTC days (today may be included), for an explicit approved source pair. This reports source dates, not proof of actual releases, broadcasts, import or commercial availability.",
          ],
          [
            "get_unmonitored_upcoming_media",
            "Read explicitly unmonitored reported episode and movie release events in an ordered upcoming UTC day window (today may be included), for an explicit approved source pair. Unknown monitoring stays separate; no claim of actual broadcast or commercial availability.",
          ],
        ] as const;
        for (const [name, description] of configs) {
          server.registerTool(
            name,
            {
              description,
              inputSchema: privateMixedAgendaRequest,
              outputSchema: privateMixedAgendaOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(12000),
                ctx.mcpReq.signal,
              ]);
              const today = new Date().toISOString().slice(0, 10);
              if (
                name === "get_recent_releases" &&
                (input.window.to > today ||
                  Date.parse(input.window.from) <
                    Date.parse(today) - 30 * 86400000)
              )
                return calendarReadError();
              if (
                name === "get_unmonitored_upcoming_media" &&
                input.window.from < today
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Choose an upcoming UTC day window.",
                    },
                  ],
                };
              if (
                name === "get_unmonitored_upcoming_media" &&
                input.monitoring !== undefined &&
                input.monitoring !== "unmonitored"
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "The monitoring filter must be unmonitored.",
                    },
                  ],
                };
              const query =
                name === "get_calendar_statistics"
                  ? { ...input, includeStatistics: true as const }
                  : name === "get_unmonitored_upcoming_media"
                    ? {
                        ...input,
                        window: { ...input.window, includeUnmonitored: true },
                        monitoring: "unmonitored" as const,
                      }
                    : input;
              try {
                const output = privateMixedAgendaOutput.safeParse(
                  authInfo && !signal.aborted
                    ? await readMixedAgenda(authInfo, query, signal)
                    : null,
                );
                if (
                  !output.success ||
                  signal.aborted ||
                  !matchesPrivateMixedAgendaOutput(output.data, query)
                )
                  return {
                    isError: true,
                    content: [
                      { type: "text", text: "Agenda sources not visible." },
                    ],
                  };
                return {
                  content: [
                    { type: "text", text: JSON.stringify(output.data) },
                  ],
                  structuredContent: output.data,
                };
              } catch {
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Agenda sources not visible." },
                  ],
                };
              }
            },
          );
        }
      }
      const readMixedCatalogue = options.readMixedCatalogue;
      if (readMixedCatalogue)
        server.registerTool(
          "read_local_arr_mixed_catalogue",
          {
            description:
              "Search one explicitly selected Sonarr and one explicitly selected Radarr catalogue with shared filters and independent seriesPage and filmsPage. Only independently approved sources are queried. File counts cover matching rows before paging per source; they are neither deduplicated across sources nor verified on disk. A partial response is not an empty catalogue. Read-only; no snapshot is retained.",
            inputSchema: privateMixedCatalogueRequest,
            outputSchema: privateMixedCatalogueOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadMixedCatalogue>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readMixedCatalogue(authInfo, input, signal);
            } catch {
              // No upstream data or errors are relayed through failures.
            }
            const output = privateMixedCatalogueOutput.safeParse(result);
            if (!output.success || signal.aborted)
              return {
                isError: true,
                content: [
                  { type: "text", text: "Catalogue sources not visible." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const readWorkCatalogue = options.readWorkCatalogue;
      if (readWorkCatalogue)
        server.registerTool(
          "read_local_arr_work_catalogue",
          {
            description:
              "Group matching copies by verified catalogue identity across two separately approved sources. Slots 1 and 2 follow firstSource and secondSource. Two sources of the same kind are allowed. A partial response covers only observed catalogues. Use copies=multiple for at least two matching copies or copies=multiple-sources for matching copies in both slots. Filters precede counts and paging. Counts reflect catalogue entries, not distinct files on disk. Set includeWorkCounts to count filtered groups before paging: file reported on at least one matching copy; all matching copies report no file; or insufficient evidence. Unresolved catalogue entries remain separate groups. A partial response counts only observed entries; no source observed means no work counts. Filter resolution by 480, 576, 720, 1080, 2160 or unknown, only on declared Radarr files. Optional includeResolution and includeFileSize return declared Radarr file facts or null when not reported. includeObservedAt returns the time of each retained observation, in source order. Set includeSourceLimits to report catalogue-too-large by slot for sources still individually authorized. Other unavailable sources have no reason in this view. File evidence is not verified on disk. Read-only; no snapshot is retained.",
            inputSchema: privateWorkCatalogueRequest,
            outputSchema: privateWorkCatalogueOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadWorkCatalogue>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readWorkCatalogue(authInfo, input, signal);
            } catch {
              // No upstream data or errors are relayed through failures.
            }
            const output = privateWorkCatalogueOutput.safeParse(result);
            if (!output.success || signal.aborted)
              return {
                isError: true,
                content: [
                  { type: "text", text: "Catalogue sources not visible." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const readDestination = options.readDestination;
      if (readDestination)
        server.registerTool(
          "preview_local_arr_destination",
          {
            description:
              "Preview a profile and root folder for an explicitly supplied TVDB series ID or TMDB film ID on one approved source. First omit choice to check for existing copies and see the available references. Then use the returned proof with explicit choices, using the same session and candidate. Does not verify the ID at an external provider, add the title, or download anything.",
            inputSchema: privateArrDestinationInput,
            outputSchema: privateArrDestinationOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadDestination>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readDestination(authInfo, input, signal);
            } catch {
              // No upstream data or errors are relayed through failures.
            }
            const output = privateArrDestinationOutput.safeParse(result);
            if (!output.success || signal.aborted)
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const readQueue = options.readQueue;
      if (readQueue && mayScope("downloads:read")) {
        const queueMeta =
          queueAppHtml && authInfo?.scopes.includes("library:read")
            ? registerDownloadQueueApp(server, queueAppHtml)
            : null;
        server.registerTool(
          "read_local_arr_download_queue",
          {
            description:
              "Read a fresh native queue page from one explicitly approved Sonarr or Radarr source. Rows are native reports, not a confirmed transfer or file. Telemetry uses allowlisted native states, attention, protocol, quality, addition time and a future native completion estimate only for coherent active downloads; other estimates are unknown. Optional filters.nativeStatus and filters.protocol are applied by the native source before pagination, not by normalized state. Page summaries count only returned entries, not unique transfers or whole-queue totals, and volumes cover known values only. At most 25 entries per page and 100 pages. No direct download-client access, commands, deletion, or writes. A missing queue entry is not evidence of success or failure. Opt in with comparison:{} to capture an encrypted observation reference; later provide comparison:{baseline:reference} on the same approved source, page, filters and active grant. A comparison reports net progress, average rate/estimated remaining time or possible stagnation after two hours without observed net change, not continuous monitoring, and never authorizes an action. Invalid or unavailable baselines do not prevent a fresh read. The local trial grant lasts five minutes, so the two-hour risk cannot be established within that grant; do not extend or bypass consent.",
            inputSchema: privateQueueInput,
            outputSchema: privateQueueOutput,
            ...(queueMeta ? { _meta: queueMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadQueue>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readQueue(authInfo, input, signal);
            } catch {
              /* No upstream error details. */
            }
            const output = privateQueueOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateQueuePage(
                output.data,
                input.page,
                input.filters,
                input.comparison,
              )
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
              ...(queueMeta && input.comparison === undefined
                ? {
                    _meta: {
                      "arrpilot/queueSelection": {
                        source: input.source,
                        page: input.page,
                        ...(input.filters ? { filters: input.filters } : {}),
                      },
                    },
                  }
                : {}),
            };
          },
        );
      }
      const readQueuePair = options.readQueuePair;
      if (readQueuePair)
        server.registerTool(
          "read_local_arr_download_queues",
          {
            description:
              "Consult two exact selected Sonarr or Radarr source queues with independent consent and independent page numbers. Keep the two source observations separate. A partial response counts only observed entries; the reported count is not unique transfers. Optional filters.nativeStatus and filters.protocol narrow both selected native sources before pagination. Each side has its own telemetry and page-only summary. No download-client access, commands or writes.",
            inputSchema: privateQueuePairInput,
            outputSchema: privateQueuePairOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadQueuePair>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readQueuePair(authInfo, input, signal);
            } catch {
              /* Do not relay upstream errors. */
            }
            const output = privateQueuePairOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateQueuePage(
                output.data.first,
                input.firstPage,
                input.filters,
              ) ||
              !matchesPrivateQueuePage(
                output.data.second,
                input.secondPage,
                input.filters,
              )
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const commandStatus = options.readCommandStatus;
      if (
        commandStatus &&
        mayScope("supervision:read") &&
        mayScope("downloads:read") &&
        mayScope("history:read")
      )
        server.registerTool(
          "read_local_arr_command_status",
          {
            description:
              "Observe native state of your own accepted targeted-search receipt, or exact target history context for an admitted release-grab receipt (accepted or outcome unknown), on the current activation. Release history context may include a uniquely reverified reported transfer, queue, bounded history, and native target file record. None establishes receipt causality, disk availability, a completed request, write, retry, or caller-supplied native ID. Unknown or changed source identity refuses observation.",
            inputSchema: privateCommandStatusInput,
            outputSchema: privateCommandStatusOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadCommandStatus>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await commandStatus(authInfo, input, signal);
            } catch {
              /* no details */
            }
            const output = privateCommandStatusOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              output.data.source !== input.source ||
              output.data.operationId !== input.operationId
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const sourceIncidents = options.readSourceIncidents;
      if (sourceIncidents && mayScope("diagnostics:read"))
        server.registerTool(
          "list_source_incidents",
          {
            description:
              "Read retained health alerts and source-level download condition episodes for one currently authorized Arr instance. Open, acknowledged, observed health recovery, severity change, condition not observed and interrupted states are distinct. A download condition ending never proves transfer success or import. Source-level last observed count is an aggregate of queue rows, not transfers; scope transfer is one masked exact identity condition, never a native ID or completed transfer. Repeated episodes group by code without carrying acknowledgment into recurrence. Current activation only; optional exact code, status, severity and scope filters apply before the 100-episode limit and grouping. Period 1/7/30/365 days. No native request, acknowledgment, search, download or write.",
            inputSchema: privateSourceIncidentsInput,
            outputSchema: privateSourceIncidentsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (authInfo && !signal.aborted)
                result = await sourceIncidents(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateSourceIncidentsOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              out.data.source !== input.source ||
              out.data.days !== input.days ||
              !matchesIncidentFilter(out.data.filter, input.filter)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const report = options.readDiagnosticReport;
      if (report && mayScope("diagnostics:read"))
        server.registerTool(
          "get_diagnostic_report",
          {
            description:
              "Read a 24-hour or 7-day diagnostic report for one explicitly approved source: current findings, observed health coverage, sampled queue/history page coverage and retained incident episode groups, from one stored snapshot/current activation. This does not imply complete history, continuous uptime or unique transfer totals. Includes recent captured hourly and daily summaries when present; no backfill. No native refresh, search or write.",
            inputSchema: privateDiagnosticReportInput,
            outputSchema: privateDiagnosticReportOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result = null;
            try {
              if (authInfo && !signal.aborted)
                result = await report(authInfo, input, signal);
            } catch {
              /* no upstream error details */
            }
            const out = privateDiagnosticReportOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              out.data.source !== input.source ||
              out.data.days !== input.days
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const sourceDiagnosticsGroup = options.readSourceDiagnosticsGroup;
      if (sourceDiagnosticsGroup && mayScope("diagnostics:read")) {
        const diagnosticsMeta =
          diagnosticsAppHtml && authInfo?.scopes.includes("library:read")
            ? registerSourceDiagnosticsApp(server, diagnosticsAppHtml)
            : null;
        server.registerTool(
          "diagnose_instances",
          {
            description:
              "Read quick diagnostic findings for two to eight distinct selected Arr sources from the same stored SQLite snapshot under independent current source grants. An inaccessible or revoked source is unavailable, not healthy. Per-source evidence and severity only, no global status, unique transfer count, native query, search, download or write.",
            inputSchema: privateSourceDiagnosticsGroupInput,
            outputSchema: privateSourceDiagnosticsGroupOutput,
            ...(diagnosticsMeta ? { _meta: diagnosticsMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result = null;
            try {
              if (authInfo && !signal.aborted)
                result = await sourceDiagnosticsGroup(authInfo, input, signal);
            } catch {
              /* no upstream error details */
            }
            const out = privateSourceDiagnosticsGroupOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              !matchesSourceDiagnosticsGroup(out.data, input)
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Selected source diagnostics not visible.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      }
      const sourceDiagnostics = options.readSourceDiagnostics;
      if (sourceDiagnostics && mayScope("diagnostics:read"))
        server.registerTool(
          "diagnose_instance",
          {
            description:
              "Read-only quick diagnosis from stored health and download observations for one currently authorized Arr instance. Distinguishes reported facts, derived results, possible issues and missing or stale evidence. No live query, causal proof, search, download or write.",
            inputSchema: privateSourceDiagnosticsInput,
            outputSchema: privateSourceDiagnosticsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (authInfo && !signal.aborted)
                result = await sourceDiagnostics(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateSourceDiagnosticsOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              out.data.source !== input.source
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const downloadObservations = options.readDownloadObservations;
      if (downloadObservations && mayScope("downloads:read"))
        server.registerTool(
          "get_download_observations",
          {
            description:
              "Read persisted aggregate samples of a currently authorized Arr instance (1 or 7 days). Includes first-page completeness, missing/maintenance observation slots, latest and up to 20 recent samples. Counts are snapshots, not unique transfers or import success totals. Optional stagnation counts are possible risk among eligible, unambiguous active rows with unchanged remaining bytes across closely spaced observations; missing coverage, pauses and restart reset evidence. No causal receipt, disk proof, live native request or write.",
            inputSchema: privateDownloadObservationsInput,
            outputSchema: privateDownloadObservationsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (authInfo && !signal.aborted)
                result = await downloadObservations(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateDownloadObservationsOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              !matchesDownloadObservations(out.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const libraryGrowth = options.readLibraryGrowth;
      if (libraryGrowth && mayScope("statistics:read"))
        server.registerTool(
          "get_library_growth",
          {
            description:
              "Read observed daily library aggregates for one currently authorized Arr source and activation, 1/3/12/24 calendar months, 20 observed days per page. Missing days (including before installation) are unobserved, never zero or backfilled. Counts are native-declared title/file states; decimal metric is known declared Radarr bytes or Sonarr episode files. No physical/deduplicated storage, no native call or write.",
            inputSchema: privateLibraryGrowthInput,
            outputSchema: privateLibraryGrowthOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (authInfo && !signal.aborted)
                result = await libraryGrowth(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateLibraryGrowthOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              !matchesLibraryGrowth(out.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const mcpStats = options.readMcpStatistics;
      if (
        mcpStats &&
        authInfo &&
        (options.productionScopeGating
          ? parseProductionOAuthMcpStatisticsScopes(
              authInfo.scopes.join(" "),
            ) !== null
          : authInfo.scopes.length === 2 &&
            authInfo.scopes.includes("supervision:read") &&
            authInfo.scopes.includes("library:read"))
      )
        server.registerTool(
          "get_mcp_statistics",
          {
            description: options.productionScopeGating
              ? "Read best-effort recorded executed production MCP tool callbacks by tool and installation-local pseudonymous actor/client (otherwise unknown) over 1/7/30/365 UTC calendar days. Exact recorded latency min/max/mean and callback errors; transport denials before callbacks and dropped observations are excluded. Explicit separate administrator supervision:statistics consent required. No conversation or inputs/outputs."
              : "Read aggregate executed MCP tool callbacks by registered tool, verified actor and verified OAuth client (otherwise unknown) over 1/7/30/365 UTC calendar days. Includes calls, callback errors and exact recorded latency min/max/mean; transport denials before a callback are not observed. No conversational content or inputs/outputs are retained. Requires explicit global supervision:read consent.",
            inputSchema: privateMcpStatisticsInput,
            outputSchema: privateMcpStatisticsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (!signal.aborted)
                result = await mcpStats(authInfo, input, signal);
            } catch {
              /* redact */
            }
            const out = privateMcpStatisticsOutput.safeParse(result);
            if (
              !out.success ||
              signal.aborted ||
              !matchesMcpStatistics(out.data, input.days)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Supervision not authorized." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const systemHealth = options.readSystemHealth;
      if (systemHealth && authInfo && globalSupervisionAuthorized) {
        for (const [name, description] of [
          [
            "get_system_health",
            "Read the global ArrPilot administrative runtime and SQLite aggregate, with exact separately consented administrator supervision.",
          ],
          [
            "get_arrpilot_health",
            "Read ArrPilot process uptime/memory, database allocation and loop status; backup status is explicit and remains unknown without proof.",
          ],
          [
            "get_supervision_report",
            "Read the current global system and source status counts, scheduler state and open alert count (no new native request).",
          ],
        ] as const)
          server.registerTool(
            name,
            {
              description:
                description +
                " No secret, account, source identity, path, status change, or native action.",
              inputSchema: z.strictObject({}),
              outputSchema: privateSystemHealthOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (_input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await systemHealth(authInfo, signal);
              } catch {
                /* redact */
              }
              const out = privateSystemHealthOutput.safeParse(result);
              if (!out.success || signal.aborted)
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Supervision not authorized." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
      }
      if (systemHealth && authInfo && globalSupervisionAuthorized) {
        const outputSchema = privateBackupStatusOutput
          .extend({ enabled: z.boolean() })
          .partial({
            archiveEvidence: true,
            lastSuccessAtMs: true,
            lastAttemptAtMs: true,
            attemptsToday: true,
            overdue: true,
          });
        server.registerTool(
          "get_backup_status",
          {
            description:
              "Read the proof-based last local sealed backup status, time and archive evidence. Explicit administrator supervision consent required. No archive path, key, content, restore or backup action.",
            inputSchema: z.strictObject({}),
            outputSchema,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (_input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (!signal.aborted)
                result = await systemHealth(authInfo, signal);
            } catch {
              /* redact */
            }
            const out = privateSystemHealthOutput.safeParse(result);
            if (!out.success || signal.aborted)
              return {
                isError: true,
                content: [
                  { type: "text", text: "Supervision not authorized." },
                ],
              };
            const backup = outputSchema.parse(
              out.data.runtime.backup ?? { enabled: false, state: "unknown" },
            );
            return {
              content: [{ type: "text", text: JSON.stringify(backup) }],
              structuredContent: backup,
            };
          },
        );
      }
      const health = options.readHealthHistory;
      if (health && mayScope("health:read")) {
        const healthMeta =
          healthAppHtml && authInfo?.scopes.includes("library:read")
            ? registerInstanceHealthApp(server, healthAppHtml)
            : null;
        const healthTools = [
          [
            "get_instance_health",
            "Consult the latest status, observed availability, latency, coverage and incident summary.",
          ],
          [
            "get_instance_uptime",
            "Consult observed uptime, downtime and maintenance, not reconstructed host uptime.",
          ],
          [
            "get_instance_performance",
            "Consult status-check latency and error ratio, never reconstructed from percentiles.",
          ],
          [
            "get_active_health_alerts",
            "Consult deduplicated active source alerts with severity, first/last observation and explicit stale status. Maintenance and missing evidence never manufacture recovery.",
          ],
          [
            "get_supervision_history",
            "Read the health summary and paginated UTC hourly/daily trend; defaults to trendPage=1, use nextPage for more.",
          ],
        ] as const;
        for (const [name, description] of healthTools)
          server.registerTool(
            name,
            {
              description:
                description +
                " One currently authorized active instance; last 1 or 7 rolling days or 30 or 365 UTC calendar days including today. Unknown periods are not counted as available. Long periods combine retained daily counts and a detailed tail; median/p95 are explicitly approximate to 100 ms using a histogram. Incident elapsed durations include unobserved gaps and are distinct from measured unavailable time. No live native request or configuration change.",
              inputSchema: privateHealthHistoryInput,
              outputSchema: privateHealthHistoryOutput,
              ...(name === "get_instance_health" && healthMeta
                ? { _meta: healthMeta }
                : {}),
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const query =
                name === "get_supervision_history"
                  ? { ...input, trendPage: input.trendPage ?? 1 }
                  : input;
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let result: unknown = null;
              try {
                if (authInfo && !signal.aborted)
                  result = await health(authInfo, query, signal);
              } catch {
                /* redact */
              }
              const out = privateHealthHistoryOutput.safeParse(result);
              if (
                !out.success ||
                signal.aborted ||
                !matchesHealthHistory(out.data, query)
              )
                return {
                  isError: true,
                  content: [{ type: "text", text: "Source not visible." }],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            },
          );
        for (const [name, description] of [
          [
            "get_service_versions",
            "Read the actually observed installed Arr version, configured branch and bounded observed version history.",
          ],
          [
            "get_available_updates",
            "Read the last native same-branch update evidence; disabled, failed, absent or stale evidence is unknown. A candidate is never a recommendation to install.",
          ],
          [
            "get_version_compatibility",
            "Compare the observed version with the last activation test and exact pinned read-only reference, without claiming compatibility for untested versions or capabilities.",
          ],
        ] as const)
          server.registerTool(
            name,
            {
              description:
                description +
                " One currently authorized active source. No live request, URL, release note, update, restart or configuration change.",
              inputSchema: privateVersionInput,
              outputSchema: privateVersionToolOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const query = { source: input.source, days: 1 as const };
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              let result: unknown = null;
              try {
                if (authInfo && !signal.aborted)
                  result = await health(authInfo, query, signal);
              } catch {
                /* redact */
              }
              const out = privateHealthHistoryOutput.safeParse(result);
              if (
                !out.success ||
                !out.data.versions ||
                signal.aborted ||
                !matchesHealthHistory(out.data, query)
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Source not visible or version evidence unavailable.",
                    },
                  ],
                };
              const summary = privateVersionToolOutput.parse({
                ...out.data.versions,
                source: out.data.source,
                observedAtMs: out.data.observedAtMs,
              });
              return {
                content: [{ type: "text", text: JSON.stringify(summary) }],
                structuredContent: summary,
              };
            },
          );
      }
      if (health && mayScope("health:read")) {
        const consult = async (
          auth: AuthInfo | undefined,
          source: string,
          days: 1 | 7 | 30 | 365,
          signal: AbortSignal,
        ) => {
          try {
            if (!auth || signal.aborted) return null;
            const query = { source, days };
            const out = privateHealthHistoryOutput.safeParse(
              await health(auth, query, signal),
            );
            return out.success &&
              !signal.aborted &&
              matchesHealthHistory(out.data, query)
              ? out.data
              : null;
          } catch {
            return null;
          }
        };
        const annotations = {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        };
        server.registerTool(
          "get_notifications",
          {
            description:
              "Read the current authorized source's normalized internal notifications and unread count over the selected period, first 30 entries. No external send, no state change.",
            inputSchema: notificationQuery,
            outputSchema: notificationInbox,
            annotations,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const data = (
              await consult(authInfo, input.source, input.days, signal)
            )?.notifications;
            if (!data)
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              structuredContent: data,
            };
          },
        );
        server.registerTool(
          "get_calendar_changes",
          {
            description:
              "Read explicit native calendar date changes observed for this authorized source, subject to personal notification preferences. Unknown/missing dates are not interpreted as changes. First 30 entries; no state change.",
            inputSchema: notificationQuery,
            outputSchema: notificationInbox,
            annotations,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const data = (
              await consult(authInfo, input.source, input.days, signal)
            )?.calendarChanges;
            if (!data)
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Source not visible or calendar evidence unavailable.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              structuredContent: data,
            };
          },
        );
        for (const [name, period] of [
          ["get_daily_digest", "daily"],
          ["get_weekly_digest", "weekly"],
        ] as const) {
          server.registerTool(
            name,
            {
              description:
                "Read an on-demand internal notification digest in the installation local calendar. Does not send or schedule a message.",
              inputSchema: notificationSource,
              outputSchema: notificationDigest,
              annotations,
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                AbortSignal.timeout(6000),
                ctx.mcpReq.signal,
              ]);
              const h = await consult(authInfo, input.source, 1, signal),
                data = period === "daily" ? h?.dailyDigest : h?.weeklyDigest;
              if (!data)
                return {
                  isError: true,
                  content: [{ type: "text", text: "Source not visible." }],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(data) }],
                structuredContent: data,
              };
            },
          );
        }
        server.registerTool(
          "get_notification_preferences",
          {
            description:
              "Read current actor's notification modes for one authorized source; no change.",
            inputSchema: notificationSource,
            outputSchema: notificationPreferences,
            annotations,
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const data = (await consult(authInfo, input.source, 1, signal))
              ?.notifications?.preferences;
            if (!data)
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(data) }],
              structuredContent: data,
            };
          },
        );
      }
      if (systemHealth && authInfo && globalSupervisionAuthorized) {
        server.registerTool(
          "get_supervision_notifications",
          {
            description:
              "Read global administrative internal notifications, including verified backup failures. Explicit administrator supervision consent required.",
            inputSchema: z.strictObject({}),
            outputSchema: globalNotificationSummary,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (_input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (!signal.aborted)
                result = await systemHealth(authInfo, signal);
            } catch {
              /* redact */
            }
            const out = privateSystemHealthOutput.safeParse(result);
            if (!out.success || !out.data.notifications || signal.aborted)
              return {
                isError: true,
                content: [
                  { type: "text", text: "Supervision not authorized." },
                ],
              };
            return {
              content: [
                { type: "text", text: JSON.stringify(out.data.notifications) },
              ],
              structuredContent: out.data.notifications,
            };
          },
        );
      }
      const inventory = options.readSchedulerInventory;
      if (
        inventory &&
        (!options.productionScopeGating ||
          authInfo?.scopes.includes("supervision:read"))
      ) {
        async function readInventory(
          input: z.infer<typeof privateSchedulerInventoryInput>,
          signal: AbortSignal,
        ) {
          try {
            return authInfo && !signal.aborted
              ? await inventory!(authInfo, input, signal)
              : null;
          } catch {
            return null;
          }
        }
        server.registerTool(
          "get_scheduler_status",
          {
            description:
              "Read your own persisted scheduled search rules and latest recorded run for one currently authorized active source. Next run is the recorded due time, not a guarantee of execution. A changed binding is not current consent. No native request, dispatch, retry, or mutation.",
            inputSchema: privateSchedulerInventoryInput,
            outputSchema: privateSchedulerStatusOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const result = await readInventory(input, signal);
            const output = privateSchedulerStatusOutput.safeParse(
              result && {
                source: result.source,
                observedAtMs: result.observedAtMs,
                rules: result.rules,
                rulesTruncated: result.rulesTruncated,
              },
            );
            if (
              !output.success ||
              signal.aborted ||
              !matchesSchedulerStatus(output.data, input.source)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
        server.registerTool(
          "get_maintenance_windows",
          {
            description:
              "Consult up to 100 recorded maintenance windows for one currently authorized active source, including active/cancelled state and fixed UTC repeat interval. No native request or maintenance mutation.",
            inputSchema: privateSchedulerInventoryInput,
            outputSchema: privateMaintenanceWindowsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            const result = await readInventory(input, signal);
            const output = privateMaintenanceWindowsOutput.safeParse(
              result && {
                source: result.source,
                observedAtMs: result.observedAtMs,
                windows: result.windows,
                windowsTruncated: result.windowsTruncated,
              },
            );
            if (
              !output.success ||
              signal.aborted ||
              !matchesMaintenanceWindows(output.data, input.source)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      }
      const journal = options.readCommandJournal;
      if (
        journal &&
        (!options.productionScopeGating ||
          authInfo?.scopes.includes("supervision:read"))
      )
        server.registerTool(
          "read_local_arr_command_journal",
          {
            description:
              "Read one page of your own recorded ArrPilot command receipts for an explicitly authorized active source. Only journal states; accepted does not prove a download or a file. No Arr contact, dispatch, retry or other mutation. Use the returned next cursor with the same operation and batchRef filters for the following page. Optionally batchRef restricts to your recorded attempts for an exact batch reference; do not combine it with summaryDays. Optional operation filters the journal before pagination; summaryDays (7,30,90,365,730) gives counts of your persisted intents created in the rolling UTC window, their current journal states, dispatch admission (not proof of transport), activation binding and daily/monthly buckets independent of pagination. No transfer or file success metric.",
            inputSchema: privateCommandJournalInput,
            outputSchema: privateCommandJournalOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadCommandJournal>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await journal(authInfo, input, signal);
            } catch {
              /* no details */
            }
            const output = privateCommandJournalOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesCommandJournal(output.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const readQualityProfiles = options.readQualityProfiles;
      if (
        readQualityProfiles &&
        (!options.productionScopeGating ||
          authInfo?.scopes.includes("quality:read"))
      ) {
        const qualityMeta =
          qualityAppHtml && authInfo?.scopes.includes("library:read")
            ? registerQualityApp(server, qualityAppHtml)
            : null;
        server.registerTool(
          "read_local_arr_quality_profiles",
          {
            description:
              "Read native Sonarr/Radarr quality profile descriptions for one approved source. Without profileId lists bounded profile summaries; with an exact ID includes native quality/group order, allowed flags, cutoff identity and custom-format score targets where validated. With target instead of profileId, read the exact native assigned profile, monitoring and declared file, report separate quality and score axes including configured/effective cutoffs. No physical file check, search, download eligibility or profile modification. Explicit reuseObservation=true is available only for profile list/detail (never target assessment): prior exact authorized metadata for up to five minutes with timestamp and not-current-state-proof warning. Omit for a fresh read. Target always reads fresh.",
            inputSchema: privateQualityProfileMcpInput,
            outputSchema: privateQualityProfileOutput,
            ...(qualityMeta ? { _meta: qualityMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadQualityProfiles>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readQualityProfiles(authInfo, input, signal);
            } catch {
              /* no upstream error details */
            }
            const output = privateQualityProfileOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateQualityProfile(output.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
              ...(qualityMeta && !input.target && !input.reuseObservation
                ? {
                    _meta: {
                      "arrpilot/qualitySelection": {
                        source: input.source,
                        ...(input.profileId !== undefined
                          ? { profileId: input.profileId }
                          : {}),
                      },
                    },
                  }
                : {}),
            };
          },
        );
      }
      if (
        readQualityProfiles &&
        options.readSourceDiagnostics &&
        (!options.productionScopeGating ||
          authInfo?.scopes.includes("quality:read"))
      )
        server.registerTool(
          "diagnose_quality",
          {
            description:
              "Explain one exact native film or episode's effective monitoring, declared dates, file state, assigned native quality profile and configured/effective quality and format score axes. Uses the existing twice-checked target/profile/file reader. No release search, command, upload, download, profile change, physical file or causal proof. Target may be film {movieId, tmdbId?} or episode {seriesId, seasonNumber, episodeNumber, episodeId?}; never uses an assumed title.",
            inputSchema: privateQualityDiagnosticsInput,
            outputSchema: privateQualityDiagnosticsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result = null;
            try {
              if (authInfo && !signal.aborted)
                result = projectPrivateQualityDiagnostics(
                  input,
                  await readQualityProfiles(authInfo, input, signal),
                );
            } catch {
              /* no upstream error details */
            }
            if (!result || signal.aborted)
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Exact media quality diagnosis not visible.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      const executeTargetedSearch = options.executeTargetedSearch;
      if (
        executeTargetedSearch &&
        authInfo?.scopes.includes("releases:search") &&
        authInfo.scopes.includes("downloads:write") &&
        authInfo.scopes.includes("preferences:read")
      ) {
        const executionOutput = z.discriminatedUnion("state", [
          z.strictObject({
            state: z.enum(["not-submitted", "needs-reconciliation"]),
          }),
          z.strictObject({
            state: z.literal("journal-result"),
            result: z.discriminatedUnion("state", [
              z.strictObject({
                state: z.enum(["recorded", "replayed", "visible"]),
                receipt: privateCommandReceipt,
              }),
              z.strictObject({
                state: z.literal("held"),
                reason: z.enum(["migration-review", "restored"]),
              }),
              z.strictObject({
                state: z.enum([
                  "invalid",
                  "unavailable",
                  "not-visible",
                  "conflict",
                  "target-unresolved",
                  "invalid-target",
                  "not-claimable",
                  "invalid-result",
                  "admitted",
                ]),
              }),
            ]),
          }),
        ]);
        server.registerTool(
          "execute_local_arr_targeted_search",
          {
            description:
              "Launch ONE explicitly selected native missing film or episode automatic search. Arr may download based on its profiles. Requires separate releases:search + downloads:write + preferences:read consent, current source write approval, and a previously confirmed targetedSearch review on this exact token and activation. ONLY call after the user separately confirms actual launch for the exact target and source, not merely the preparation. Reuses the exact confirmed query and one-use reference. Re-check native evidence, personal exclusions and durable global conflicts; never changes monitoring, retries unknown outcomes, or claims files/downloads. Inspect command journal if uncertain.",
            inputSchema: z.strictObject({
              query: targetedSearchExecuteQuery,
              confirmedByUser: z.literal(true),
            }),
            outputSchema: executionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: true,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(24000),
              ctx.mcpReq.signal,
            ]);
            try {
              const r = await executeTargetedSearch(
                authInfo,
                input.query,
                signal,
              );
              const out = executionOutput.safeParse(r);
              if (!out.success || signal.aborted)
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Execution outcome not verified; consult the local command journal. Do not retry.",
                    },
                  ],
                };
              if (
                out.data.state === "journal-result" &&
                "receipt" in out.data.result
              ) {
                const receipt = out.data.result.receipt;
                if (
                  receipt.sourceId !== input.query.source ||
                  receipt.channel !== "mcp" ||
                  receipt.operation !== "targeted-search" ||
                  input.query.targetedSearch?.stage !== "confirm" ||
                  receipt.operationId !==
                    input.query.targetedSearch.preparationRef ||
                  !input.query.selection?.[0] ||
                  wantedTargetKey(receipt.target) !==
                    wantedTargetKey(input.query.selection[0])
                )
                  return {
                    isError: true,
                    content: [
                      {
                        type: "text",
                        text: "Execution evidence not verified; consult the journal. Do not retry.",
                      },
                    ],
                  };
              }
              return {
                content: [{ type: "text", text: JSON.stringify(out.data) }],
                structuredContent: out.data,
              };
            } catch {
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Execution outcome unavailable; consult the journal. Do not retry.",
                  },
                ],
              };
            }
          },
        );
      }
      const executeBatch = options.executeTargetedBatch;
      if (
        executeBatch &&
        authInfo?.scopes.includes("releases:search") &&
        authInfo.scopes.includes("downloads:write") &&
        authInfo.scopes.includes("preferences:read")
      ) {
        server.registerTool(
          "execute_local_arr_targeted_search_batch",
          {
            description:
              "Launch explicitly selected 2–25 monitored missing items after a fresh confirmed group plan and distinct user authorization. Sequential singleton native searches only; Arr may download under its profiles. Each item is rechecked, bounded by the request budget, duplicate-safe, and linked to the group reference in the journal. Stops on uncertain outcome or revoked authorization. Unattempted items are never automatically resumed. No transfer or file claim.",
            inputSchema: z.strictObject({
              query: targetedBatchExecuteQuery,
              confirmedByUser: z.literal(true),
            }),
            outputSchema: targetedBatchOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: true,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(24000),
              ctx.mcpReq.signal,
            ]);
            try {
              const r = targetedBatchOutput.safeParse(
                await executeBatch(authInfo, input.query, signal),
              );
              if (
                r.success &&
                !signal.aborted &&
                (r.data.state === "not-submitted" ||
                  (r.data.source === input.query.source &&
                    input.query.targetedSearch?.stage === "confirm" &&
                    r.data.batchRef ===
                      input.query.targetedSearch.preparationRef &&
                    r.data.entries.length === input.query.selection?.length &&
                    r.data.entries.every(
                      (e, i) =>
                        wantedTargetKey(e.target) ===
                          wantedTargetKey(input.query.selection![i]!) &&
                        e.operationId ===
                          targetedBatchChildId(
                            r.data.state === "batch-result"
                              ? r.data.batchRef
                              : "",
                            input.query.source,
                            i,
                            e.target,
                          ) &&
                        (e.outcome === "accepted") ===
                          (e.nativeCommandId !== undefined),
                    )))
              )
                return {
                  content: [{ type: "text", text: JSON.stringify(r.data) }],
                  structuredContent: r.data,
                };
            } catch {
              /* never expose upstream data */
            }
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: "Batch outcome not verified; consult the local command journal by the preparation reference. Do not retry blindly.",
                },
              ],
            };
          },
        );
      }
      const reconcileCommand = options.reconcileCommandReceipt;
      if (
        reconcileCommand &&
        authInfo?.scopes.includes("releases:search") &&
        authInfo.scopes.includes("downloads:write") &&
        authInfo.scopes.includes("preferences:read")
      ) {
        server.registerTool(
          "reconcile_local_arr_targeted_search",
          {
            description:
              "Record independent terminal native evidence for ONE of your own accepted targeted-search receipts, on the exact current activation and current targeted-search authorization. Only call after the user explicitly confirms this local reconciliation. Native completion is not a download or a file. No native writes, no retry of uncertain commands; a 24-hour local cooldown and fresh search plan still apply. Unknown, orphaned, pending or changed identities remain blocked.",
            inputSchema: z.strictObject({
              query: privateCommandStatusInput,
              confirmedByUser: z.literal(true),
            }),
            outputSchema: privateCommandReconciliationOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            try {
              const output = privateCommandReconciliationOutput.safeParse(
                await reconcileCommand(authInfo, input.query, signal),
              );
              if (
                output.success &&
                !signal.aborted &&
                (output.data.state === "not-reconciled" ||
                  (output.data.receipt.operationId ===
                    input.query.operationId &&
                    output.data.receipt.sourceId === input.query.source &&
                    output.data.receipt.sourceBinding ===
                      "current-activation" &&
                    output.data.receipt.state === "accepted" &&
                    output.data.receipt.operation === "targeted-search" &&
                    output.data.receipt.reconciliation !== undefined))
              )
                return {
                  content: [
                    { type: "text", text: JSON.stringify(output.data) },
                  ],
                  structuredContent: output.data,
                };
            } catch {
              /* never expose upstream response */
            }
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: "Reconciliation not verified; consult the local command journal. No search was requested.",
                },
              ],
            };
          },
        );
      }
      const readWanted = options.readWanted;
      if (
        readWanted &&
        (!options.productionScopeGating ||
          authInfo?.scopes.includes("quality:read"))
      ) {
        const wantedMeta =
          wantedAppHtml && authInfo?.scopes.includes("library:read")
            ? registerWantedApp(server, wantedAppHtml)
            : null;
        server.registerTool(
          "read_local_arr_wanted_page",
          {
            description: options.productionScopeGating
              ? "Read native missing declared files or cutoff unmet on one approved source. Requires quality:read. Triage and selection additionally require downloads:read to read the native queue; absence on its first page is not proof of no transfer. SourceTotals are separately observed counts. No targeted-search preparation, confirmation, dispatch, retry, physical file proof or mutation in production."
              : "Read native Sonarr/Radarr wanted lists: missing declared files or native cutoff unmet, not the same thing. Select source, mode, monitored (effective series and episode for Sonarr), page. Native filter before pagination. Dates, availability and quality profile IDs are reported only when known. Optionally set triage:true to read the first unfiltered native queue page and classify wanted page metadata and positive exact (or ambiguous series-only) queue evidence. An absent match on that page does not prove no transfer; age is days since known episode air date, not missing duration. Optionally set sourceTotals:true for four separately observed native counts (missing/cutoff, monitored/unmonitored) on this same source; unavailable counts remain unknown, no cross-source or work-level deduplication. Supply triage:true and selection: [exact film {kind:film,movieId,tmdbId} or episode {kind:episode,seriesId,episodeId,seasonNumber,episodeNumber}] (1–25 distinct) only after the user explicitly selects the items on this current wanted page. The preview freshly checks exact identity and queue evidence, never substitutes moved rows, and authorizes no execution. Optionally request targetedSearch:{stage:prepare} with that explicit selection and no sourceTotals to review the proposed native MoviesSearch/EpisodeSearch effect and blockers: exact current missing/monitored/eligible identity, known profile, bounded complete queue identity observation, recent native searches, and unresolved own local command records. A prepared reference lasts at most five minutes and is bound to the exact account, source activation, page, order and token. ONLY after explicit conversational confirmation reuse the same selection and targetedSearch:{stage:confirm,preparationRef}. Fresh observations are compared; changed, expired or blocked plans are not silently replaced. confirmed-preview is only an ephemeral review receipt, never execution consent; global command conflicts and write scope still require checking before any future dispatch. The effective personal exclusion is checked only for visible identities if the separate preferences:read scope is present; otherwise it is explicitly not checked and must be checked before dispatch. No private reason is returned. No final actionability or physical file proof. No searches, commands or writes.",
            inputSchema: options.productionScopeGating
              ? privateWantedInput.refine((q) => q.targetedSearch === undefined)
              : privateWantedInput,
            outputSchema: privateWantedOutput,
            ...(wantedMeta ? { _meta: wantedMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(input.sourceTotals ? 12000 : 6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadWanted>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readWanted(authInfo, input, signal);
            } catch {
              /* no upstream error details */
            }
            const output = privateWantedOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateWantedPage(output.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
              ...(wantedMeta && !input.selection && !input.targetedSearch
                ? {
                    _meta: {
                      "arrpilot/wantedSelection": {
                        source: input.source,
                        mode: input.mode,
                        monitored: input.monitored,
                        page: input.page,
                        ...(input.triage ? { triage: true } : {}),
                        ...(input.sourceTotals ? { sourceTotals: true } : {}),
                      },
                    },
                  }
                : {}),
            };
          },
        );
      }
      const readHistory = options.readHistory;
      if (readHistory && mayScope("history:read"))
        server.registerTool(
          "read_local_arr_download_history",
          {
            description:
              "Read one fresh page of native Sonarr or Radarr history for one explicitly approved source. Events record what Arr reported, not current file availability or correlation with an ArrPilot command. Up to 25 entries per page and 100 pages. Optional filters.event narrows the native source by event type before pagination. To drill into an exact transfer, supply relatedTo: { page, eventId, filters? } from history, or { page, queueId, filters? } from the queue, using the original page and its native filters, without top-level filters. The selected entry is freshly re-read and its exact native transfer ID and film/episode scope filter the requested history page. If the entry moved or identity is unknown, the result is unavailable; no raw transfer ID is returned. Page event counts and observed date range cover only the current page, not a success rate. Exact reported native transfer identities group related events on the same page and film or episode even if the transfer is absent from the queue. Multiple reported outcomes remain distinct; eventSpanSeconds is only the interval between dated events, not transfer duration. Media names only if nested native metadata matches the event media IDs; paths, download IDs and raw messages are omitted. No client access or writes.",
            inputSchema: privateHistoryInput,
            outputSchema: privateHistoryOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadHistory>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readHistory(authInfo, input, signal);
            } catch {
              /* no upstream error details */
            }
            const output = privateHistoryOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateHistoryPage(
                output.data,
                input.page,
                input.filters,
                input.relatedTo,
              )
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Source not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      // This alias is only part of the opted-in active-source activity surface.
      // Do not change the legacy fixture-only catalogue tool list.
      if (
        recentlyAdded &&
        readHistory &&
        mayScope("history:read") &&
        authInfo?.scopes.includes("library:read")
      )
        server.registerTool(
          "get_recently_imported",
          {
            description:
              "Read one newest-first native history page filtered before pagination by one explicit import event type. Import and directory-import events are distinct and never prove current file availability, transfer success or physical storage. Counts and date range cover only the current page; totalRecords is native event count for this filter, not unique imports.",
            inputSchema: z.strictObject({
              source: privateRecentlyAddedInput.shape.source,
              page: z.int().min(1).max(100).default(1),
              event: z
                .literal(["import-recorded", "folder-import-recorded"])
                .default("import-recorded"),
            }),
            outputSchema: privateHistoryOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(6000),
            ]);
            const filters = { event: input.event };
            const raw = await readHistory(
              authInfo,
              { source: input.source, page: input.page, filters },
              signal,
            ).catch(() => null);
            const out = privateHistoryOutput.safeParse(raw);
            if (
              !out.success ||
              signal.aborted ||
              !matchesPrivateHistoryPage(out.data, input.page, filters)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Source not visible or unavailable." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(out.data) }],
              structuredContent: out.data,
            };
          },
        );
      const diagnoseDownload = options.readDownloadDiagnostics;
      if (
        diagnoseDownload &&
        mayScope("downloads:read") &&
        mayScope("history:read")
      )
        server.registerTool(
          "diagnose_download",
          {
            description:
              "Read-only diagnosis of one exact queue entry on an approved active source. Supply its original page, queue ID and optional native filters. Re-reads the queue anchor and first native history page linked by exact same source transfer and film/episode identity, if established. Native states and events are reports, not a final outcome, causal proof, file check or duration. No raw transfer ID, client request, release search or write.",
            inputSchema: privateDownloadDiagnosticsInput,
            outputSchema: privateDownloadDiagnosticsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result = null;
            try {
              if (authInfo && !signal.aborted) {
                const parsed = privateDownloadDiagnosticsOutput.safeParse(
                  await diagnoseDownload(authInfo, input, signal),
                );
                if (
                  parsed.success &&
                  matchesPrivateDownloadDiagnostics(parsed.data, input)
                )
                  result = parsed.data;
              }
            } catch {
              /* do not expose upstream errors */
            }
            if (!result || signal.aborted)
              return {
                isError: true,
                content: [{ type: "text", text: "Transfer not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      const readMediaEvidence = options.readMediaEvidence;
      if (
        readMediaEvidence &&
        mayScope("downloads:read") &&
        mayScope("history:read")
      )
        server.registerTool(
          "read_local_arr_media_download_evidence",
          {
            description:
              "Read a current declared film or series file state and independent, native filtered queue and history pages for one exact local media ID on one explicitly approved source. Use source-native IDs, not TMDB/TVDB. Partial results distinguish unavailable pages from empty pages; Optional queueFilters.nativeStatus/queueFilters.protocol and historyFilters.event are native pre-pagination filters; queue telemetry and history statistics cover only the respective native pages. Exact native identity can group history page events independently of queue availability, or link queue rows and history events on the two current pages of the same source and media; absent links do not establish absence, unique transfer counts, ArrPilot commands or file presence. No raw download IDs, disk check, client access or writes.",
            inputSchema: privateMediaEvidenceInput,
            outputSchema: privateMediaEvidenceOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadMediaEvidence>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readMediaEvidence(authInfo, input, signal);
            } catch {
              /* no upstream errors */
            }
            const output = privateMediaEvidenceOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateMediaEvidence(output.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Media not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      if (
        readMediaEvidence &&
        options.readSourceDiagnostics &&
        mayScope("downloads:read") &&
        mayScope("history:read")
      )
        server.registerTool(
          "diagnose_media",
          {
            description:
              "Quick read-only diagnosis of one exact local film or series on an approved active source. Reads the current file declaration, global monitoring and profile ID when reported, and first unfiltered native queue/history pages. No episode completeness, profile compatibility, causation, disk check, release search, download or write. Uses local native ID, not TMDB/TVDB.",
            inputSchema: privateMediaDiagnosticsInput,
            outputSchema: privateMediaDiagnosticsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result = null;
            try {
              if (authInfo && !signal.aborted)
                result = projectPrivateMediaDiagnostics(
                  input,
                  await readMediaEvidence(
                    authInfo,
                    mediaDiagnosticsQuery(input),
                    signal,
                  ),
                );
            } catch {
              /* no upstream errors */
            }
            if (!result || signal.aborted)
              return {
                isError: true,
                content: [{ type: "text", text: "Media not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      const readCollections = options.readRadarrCollections;
      if (
        readCollections &&
        authInfo &&
        authInfo.scopes.includes("library:read")
      )
        server.registerTool(
          "read_local_radarr_collections",
          {
            description:
              "Read only collections already known to one explicitly approved active Radarr source. Use selection.mode=known to list bounded summaries, or selection.mode=tmdb with the exact collection TMDB ID to read its known members. Registration is Radarr's report, not file evidence; future, excluded and not registered are distinct. Missing metadata is not global absence or completeness. Never look up or refresh an external catalogue, change monitoring, add films or launch a search.",
            inputSchema: privateRadarrCollectionsInput,
            outputSchema: privateRadarrCollectionsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (!signal.aborted)
                result = await readCollections(authInfo, input, signal);
            } catch {
              /* Redact upstream details. */
            }
            const output = privateRadarrCollectionsOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateRadarrCollections(output.data, input)
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Collection not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
            };
          },
        );
      const lookup = options.readRadarrLookup;
      const mediaAdd =
        !!authInfo &&
        authInfo.scopes.length === 3 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("media:search") &&
        authInfo.scopes.includes("media:add");
      const seriesAdd =
        !!authInfo &&
        authInfo.scopes.length === 3 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("media:search") &&
        authInfo.scopes.includes("series:add");

      if (
        lookup &&
        authInfo &&
        (options.productionScopeGating ||
          authInfo.scopes.length === 2 ||
          mediaAdd) &&
        authInfo.scopes.includes("media:search") &&
        authInfo.scopes.includes("library:read")
      ) {
        const lookupMeta = movieLookupAppHtml
          ? registerMovieLookupApp(server, movieLookupAppHtml)
          : null;
        server.registerTool(
          "search_local_radarr_titles",
          {
            description:
              "Explicit on-demand metadata lookup for new movie titles through one approved active Radarr source. Radarr may contact its metadata provider; use only for a user-requested lookup. Title with optional year or exact TMDB/IMDb identity. Default page 10 (max 30); use exact query, sessionId and page for cached navigation (30 min, no new provider call). No release search, addition, monitoring change or download. Results are reported provider metadata; local registration is not checked unless verifyPresenceId selects one candidate on the exact cached page. A fresh exact local registration GET may report profile and Radarr file quality, never disk or download evidence. An empty result does not prove global absence. Requires separate media:search consent.",
            inputSchema: privateRadarrLookupInput,
            outputSchema: privateRadarrLookupOutput,
            ...(lookupMeta ? { _meta: lookupMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (!signal.aborted)
                result = await lookup(authInfo, input, signal);
            } catch {
              /* redacted */
            }
            const checked = privateRadarrLookupOutput.safeParse(result);
            if (
              !checked.success ||
              !matchesLookupPage(checked.data, input) ||
              signal.aborted
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Metadata lookup not authorized or unavailable.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(checked.data) }],
              structuredContent: checked.data,
              ...(lookupMeta
                ? {
                    _meta: {
                      "arrpilot/lookupSelection": { kind: "radarr", input },
                    },
                  }
                : {}),
            };
          },
        );
      }
      const sonarrLookup = options.readSonarrLookup;
      if (
        sonarrLookup &&
        authInfo &&
        (options.productionScopeGating ||
          authInfo.scopes.length === 2 ||
          seriesAdd) &&
        authInfo.scopes.includes("media:search") &&
        authInfo.scopes.includes("library:read")
      ) {
        const lookupMeta = seriesLookupAppHtml
          ? registerSeriesLookupApp(server, seriesLookupAppHtml)
          : null;
        server.registerTool(
          "search_local_sonarr_titles",
          {
            description:
              "Explicit on-demand metadata lookup for new series titles through one approved active Sonarr source. Sonarr may contact its metadata provider; use only for a user-requested lookup. Title with optional year or exact TVDB/IMDb identity. Default page 10 (max 30); use exact query, sessionId and page for cached navigation (30 min, no new provider call). No release search, addition, monitoring change or download. Results are reported provider metadata, known seasons and reported series type/status; local registration is not checked unless verifyPresenceId selects one candidate on the exact cached page. A fresh exact local registration GET may report profile, never disk or download evidence. An empty result does not prove global absence. Requires separate media:search consent.",
            inputSchema: privateSonarrLookupInput,
            outputSchema: privateSonarrLookupOutput,
            ...(lookupMeta ? { _meta: lookupMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(12000),
              ctx.mcpReq.signal,
            ]);
            let result: unknown = null;
            try {
              if (!signal.aborted)
                result = await sonarrLookup(authInfo, input, signal);
            } catch {
              /* redacted */
            }
            const checked = privateSonarrLookupOutput.safeParse(result);
            if (
              !checked.success ||
              !matchesLookupPage(checked.data, input) ||
              signal.aborted
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Metadata lookup not authorized or unavailable.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(checked.data) }],
              structuredContent: checked.data,
              ...(lookupMeta
                ? {
                    _meta: {
                      "arrpilot/lookupSelection": { kind: "sonarr", input },
                    },
                  }
                : {}),
            };
          },
        );
      }
      const preparation = options.readRadarrMoviePreparation;
      if (
        preparation &&
        lookup &&
        authInfo &&
        (options.productionScopeGating ||
          authInfo.scopes.length === 2 ||
          mediaAdd) &&
        authInfo.scopes.includes("media:search") &&
        authInfo.scopes.includes("library:read")
      ) {
        const prepMeta = moviePreparationAppHtml
          ? registerMoviePreparationApp(server, moviePreparationAppHtml)
          : null;
        server.registerTool(
          "prepare_movie_addition",
          {
            description:
              "Consultative Radarr addition preview for one selected exact TMDB identity. No approval or write. First reads exact native registration and returns an existing film unchanged. If not observed it queries metadata via Radarr and reads current profile, folder and tag IDs. Radarr may contact its metadata provider; use on explicit user request. Omit selection to see available references; supply all settings explicitly (profileId, folderId, tagIds, minimumAvailability, mode) to preview. Monitored modes may result in future automatic searches; unmonitored avoids them. No download, no mutation, no persistent action receipt. Preparation is not authorization to add. Requires explicit media:search consent.",
            inputSchema: privateRadarrMoviePreparationInput,
            outputSchema: privateRadarrMoviePreparationOutput,
            ...(prepMeta ? { _meta: prepMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(25000),
              ctx.mcpReq.signal,
            ]);
            let output: unknown = null;
            try {
              if (!signal.aborted)
                output = await preparation(authInfo, input, signal);
            } catch {
              /* redacted */
            }
            const checked =
              privateRadarrMoviePreparationOutput.safeParse(output);
            if (
              !checked.success ||
              checked.data.source !== input.source ||
              checked.data.tmdbId !== input.tmdbId ||
              signal.aborted
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Movie preparation not authorized or unavailable.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(checked.data) }],
              structuredContent: checked.data,
              ...(prepMeta
                ? {
                    _meta: {
                      "arrpilot/preparationSelection": { kind: "movie", input },
                    },
                  }
                : {}),
            };
          },
        );
      }
      const seriesPreparation = options.readSonarrSeriesPreparation;
      if (
        seriesPreparation &&
        sonarrLookup &&
        authInfo &&
        (options.productionScopeGating ||
          authInfo.scopes.length === 2 ||
          seriesAdd) &&
        authInfo.scopes.includes("media:search") &&
        authInfo.scopes.includes("library:read")
      ) {
        const prepMeta = seriesPreparationAppHtml
          ? registerSeriesPreparationApp(server, seriesPreparationAppHtml)
          : null;
        server.registerTool(
          "prepare_series_addition",
          {
            description:
              "Consultative preparation for one exact TVDB series on an approved active Sonarr source. Read registration first, then metadata and live quality profile/root/tag references only if absent. Choose concrete season numbers, specials and independent future-season policy, series type, season folder and search mode. Individual episode plans and unsafe/unknown metadata are blocked; no addition, monitoring change, approval or search is issued.",
            inputSchema: privateSonarrSeriesPreparationInput,
            outputSchema: privateSonarrSeriesPreparationOutput,
            ...(prepMeta ? { _meta: prepMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(25000),
              ctx.mcpReq.signal,
            ]);
            let output: unknown = null;
            try {
              if (!signal.aborted)
                output = await seriesPreparation(authInfo, input, signal);
            } catch {
              /* redacted */
            }
            const checked =
              privateSonarrSeriesPreparationOutput.safeParse(output);
            if (
              !checked.success ||
              checked.data.source !== input.source ||
              checked.data.tvdbId !== input.tvdbId ||
              signal.aborted
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Series preparation not authorized or unavailable.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(checked.data) }],
              structuredContent: checked.data,
              ...(prepMeta
                ? {
                    _meta: {
                      "arrpilot/preparationSelection": {
                        kind: "series",
                        input,
                      },
                    },
                  }
                : {}),
            };
          },
        );
      }
      if (
        !options.productionScopeGating &&
        mediaAdd &&
        authInfo &&
        options.prepareMovieAddition &&
        options.executeMovieAddition &&
        options.readMovieAdditionReceipt &&
        options.reconcileMovieAdditionReceipt
      ) {
        const auth = authInfo;
        if (
          options.prepareMovieAdditionBatch &&
          options.executeMovieAdditionBatch &&
          options.readMovieAdditionBatchReceipts
        ) {
          server.registerTool(
            "review_movie_addition_batch",
            {
              description:
                "Review 2–50 exact films with explicit source and settings for every film. No implicit alternative or write. Present all ready, already-registered and refused entries with their settings, then obtain explicit consent for the exact ready subset before add_movies. Retain the original ordered plan and batchRef for receipt recovery.",
              inputSchema: movieAdditionBatchInput,
              outputSchema: movieAdditionBatchReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(70000),
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await options.prepareMovieAdditionBatch!(
                    auth,
                    input,
                    signal,
                  );
              } catch {
                /* redacted */
              }
              const r = movieAdditionBatchReviewOutput.safeParse(result);
              if (
                !r.success ||
                signal.aborted ||
                !matchesMovieAdditionBatchReview(r.data, input) ||
                r.data.state === "not-submitted"
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Movie batch review unavailable or not authorized.",
                    },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(r.data) }],
                structuredContent: r.data,
              };
            },
          );
          server.registerTool(
            "add_movies",
            {
              description:
                "ONLY after the user explicitly confirms the exact ready subset of review_movie_addition_batch. Submit its unchanged batchRef and planDigest once; confirmedByUser must be true. Each ready film has its own durable journal, and a response with uncertain outcome stops the remaining entries. Never retry a group automatically. Monitoring/search may lead to downloads; no deletion, no profile substitution, no claim of transfer. If the reply is lost, use get_movie_addition_batch_receipts with the original plan and batchRef.",
              inputSchema: movieAdditionBatchConfirmInput.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: movieAdditionBatchExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(70000),
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await options.executeMovieAdditionBatch!(
                    auth,
                    { batchRef: input.batchRef, planDigest: input.planDigest },
                    signal,
                  );
              } catch {
                /* redacted */
              }
              const r = movieAdditionBatchExecutionOutput.safeParse(result);
              if (
                !r.success ||
                signal.aborted ||
                (r.data.state !== "not-submitted" &&
                  (r.data.batchRef !== input.batchRef ||
                    r.data.planDigest !== input.planDigest))
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Batch outcome unconfirmed. Read receipts; never retry the batch.",
                    },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(r.data) }],
                structuredContent: r.data,
              };
            },
          );
          server.registerTool(
            "get_movie_addition_batch_receipts",
            {
              description:
                "Read the durable independent child receipts of a previously reviewed movie batch using its original ordered plan and batchRef. An invisible receipt proves neither absence nor that a film was not submitted. No repeat, no new registration, no native write. For an unknown visible child use reconcile_movie_addition_receipt on its exact source and operation ID.",
              inputSchema: movieAdditionBatchReceiptInput,
              outputSchema: movieAdditionBatchReceiptOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(70000),
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await options.readMovieAdditionBatchReceipts!(
                    auth,
                    input,
                    signal,
                  );
              } catch {
                /* redacted */
              }
              const r = movieAdditionBatchReceiptOutput.safeParse(result);
              if (
                !r.success ||
                signal.aborted ||
                r.data.state === "not-submitted" ||
                !matchesMovieAdditionBatchReceipts(r.data, input)
              )
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Batch receipts not visible." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(r.data) }],
                structuredContent: r.data,
              };
            },
          );
        }
        server.registerTool(
          "review_movie_addition",
          {
            description:
              "Request a short-lived review for one exact selected TMDB film and explicit profileId, folderId, tagIds, minimumAvailability and mode. Requires separate media:add consent and active source grant. Radarr may consult external metadata. Shows exact settings and opaque proof. It makes no persistent command or native write. Present the complete result and obtain the user's explicit confirmation before calling add_movie with the proof. A prior consultative prepare_movie_addition response does not approve an addition.",
            inputSchema: movieAdditionPrepareQuery,
            outputSchema: movieAdditionReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = movieAdditionReviewOutput.safeParse(
              await options.prepareMovieAddition!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              r.data.state !== "movie-addition-review" ||
              r.data.source !== input.source ||
              r.data.tmdbId !== input.tmdbId
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Addition review unavailable or not authorized.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
        server.registerTool(
          "add_movie",
          {
            description:
              "ONLY after the user explicitly confirms this exact review, submit the unchanged source and one-use proof returned by review_movie_addition. Adds the film to the selected Radarr source; monitored/search modes may lead to downloads. Fresh binding, exact TMDB duplicate and current settings are checked again. A previously confirmed or ambiguous outcome is not automatically retried. A registered film or search requested is not proof of download or import. No implicit profile changes, deletion or alternative source.",
            inputSchema: movieAdditionConfirmQuery,
            outputSchema: movieAdditionExecutionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(70000),
            ]);
            const r = movieAdditionExecutionOutput.safeParse(
              await options.executeMovieAddition!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              (r.data.state === "journal-result" &&
                "receipt" in r.data.result &&
                (r.data.result.receipt.source !== input.source ||
                  r.data.result.receipt.operationId !== input.proof))
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Addition outcome unconfirmed. Read receipt; never retry automatically.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
        server.registerTool(
          "get_movie_addition_receipt",
          {
            description:
              "Read the owner-only recorded receipt for the exact source and operation ID (the review proof). Does not contact Radarr or resend a command. An unavailable receipt does not prove absence; unknown may require reconciliation. Download is not verified.",
            inputSchema: movieAdditionReceiptQuery,
            outputSchema: movieAdditionReceiptOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(10000),
            ]);
            const r = movieAdditionReceiptOutput.safeParse(
              await options.readMovieAdditionReceipt!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              r.data.state !== "movie-addition-receipt" ||
              r.data.receipt.operationId !== input.operationId ||
              r.data.receipt.source !== input.source
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Receipt not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
        server.registerTool(
          "reconcile_movie_addition_receipt",
          {
            description:
              "Explicitly observe one prior owner receipt with unknown outcome under its original active source. Reads exactly the current Radarr registration, never resends an addition or contacts a metadata provider. A unique positive registration updates only the local receipt; it does not establish causality, search, download or import. Absence, conflict or unavailable data leave the unknown receipt unchanged. Requires live media:add consent; after revocation use the Web receipt lookup.",
            inputSchema: movieAdditionReceiptQuery,
            outputSchema: movieAdditionReceiptOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(15000),
            ]);
            const r = movieAdditionReceiptOutput.safeParse(
              await options.reconcileMovieAdditionReceipt!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              r.data.state !== "movie-addition-receipt" ||
              r.data.receipt.operationId !== input.operationId ||
              r.data.receipt.source !== input.source ||
              r.data.receipt.state !== "registration-observed"
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Registration not verified; receipt unchanged or unavailable. Never retry the addition.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
      }
      const seriesMonitor =
        !!authInfo &&
        authInfo.scopes.length === 2 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("series:monitor");
      if (
        seriesMonitor &&
        authInfo &&
        options.inspectEpisodeMonitoring &&
        options.prepareEpisodeMonitoring &&
        options.executeEpisodeMonitoring &&
        options.readEpisodeMonitoringReceipt &&
        options.reconcileEpisodeMonitoringReceipt
      ) {
        const auth = authInfo;
        const unavailable = (message: string) => ({
          isError: true,
          content: [{ type: "text" as const, text: message }],
        });
        const available = (data: Record<string, unknown>) => ({
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          structuredContent: data,
        });
        if (
          options.readEpisodeMonitoringHistory &&
          options.prepareEpisodeMonitoringUndo &&
          options.executeEpisodeMonitoringUndo
        ) {
          server.registerTool(
            "get_episode_monitoring_history",
            {
              description:
                "Read owner-only, source-specific recorded episode monitoring history with exact positions, actually changed IDs, actor, channel, dates, outcome and events, bounded page. No native read or write.",
              inputSchema: episodeMonitoringHistoryQuery,
              outputSchema: episodeMonitoringHistoryOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = episodeMonitoringHistoryOutput.safeParse(
                await options.readEpisodeMonitoringHistory!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "episode-monitoring-history" &&
                r.data.source === input.source &&
                r.data.entries.length <= input.limit &&
                r.data.entries.every(
                  (e) => e.actor === auth.extra?.["accountId"],
                )
                ? available(r.data)
                : unavailable("History not visible.");
            },
          );
          server.registerTool(
            "prepare_episode_monitoring_undo",
            {
              description:
                "Review inverse monitoring ONLY of the original actually changed episode positions, within 30 days and exact unchanged context. No series/season/future flag change, search or download cancellation. Obtain explicit confirmation before undo_episode_monitoring with the unchanged new proof.",
              inputSchema: episodeMonitoringUndoQuery,
              outputSchema: episodeMonitoringUndoReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(30000),
              ]);
              const r = episodeMonitoringUndoReviewOutput.safeParse(
                await options.prepareEpisodeMonitoringUndo!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "episode-monitoring-undo-review" &&
                r.data.source === input.source &&
                r.data.undoOf === input.operationId
                ? available(r.data)
                : unavailable("Undo review unavailable or conflicting.");
            },
          );
          server.registerTool(
            "undo_episode_monitoring",
            {
              description:
                "Only after user explicitly confirmed the inverse review, submit the unchanged source and new proof with confirmedByUser true. Only original changed positions; one new durable inverse; never retry an uncertain outcome. Does not cancel downloads.",
              inputSchema: episodeMonitoringConfirmQuery.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: episodeMonitoringExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(90000),
              ]);
              const r = episodeMonitoringExecutionOutput.safeParse(
                await options.executeEpisodeMonitoringUndo!(
                  auth,
                  { source: input.source, proof: input.proof },
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                (r.data.state !== "journal-result" ||
                  !("receipt" in r.data.result) ||
                  (r.data.result.receipt.source === input.source &&
                    r.data.result.receipt.operationId === input.proof))
                ? available(r.data)
                : unavailable(
                    "Outcome unconfirmed. Read receipt; never retry.",
                  );
            },
          );
        }
        if (
          options.prepareEpisodeMode &&
          options.executeEpisodeMode &&
          options.cancelEpisodeMode
        ) {
          server.registerTool(
            "review_episode_monitoring_mode",
            {
              description:
                "Review existing Sonarr episodes selected by all, missing-file, existing-file, future (explicit undated choice), pilot, current-season (highest regular season with a known aired episode at the review time), latest-season (highest known season), recent-seasons, custom or none. Choose additive or replacement explicitly, includeSpecials explicitly. At most 100 changed episodes. Show exact before/after changes and child receipt IDs. Replacement is not atomic; removes then adds, stops on uncertainty. Does not change global, season or future policy or trigger search. No write before explicit user confirmation.",
              inputSchema: episodeModeReviewQuery,
              outputSchema: episodeModeReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = episodeModeReviewOutput.safeParse(
                await options.prepareEpisodeMode!(auth, input, signal).catch(
                  () => null,
                ),
              );
              return r.success &&
                !signal.aborted &&
                matchesEpisodeModeReview(r.data, input)
                ? available(r.data)
                : unavailable("Mode review unavailable.");
            },
          );
          server.registerTool(
            "set_episode_monitoring_mode",
            {
              description:
                "ONLY after explicit user confirms the complete reviewed differences, send unchanged source, reviewId and planDigest with confirmedByUser true. The two commands are non-atomic. If uncertain, read each child receipt with get_episode_monitoring_receipt and reconcile if needed. Never retry a group or assume absence of receipt proves failure. Does not search or alter global/season/future flags.",
              inputSchema: episodeModeConfirmQuery,
              outputSchema: episodeModeExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: true,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(120000),
              ]);
              const r = episodeModeExecutionOutput.safeParse(
                await options.executeEpisodeMode!(auth, input, signal).catch(
                  () => null,
                ),
              );
              return r.success &&
                !signal.aborted &&
                matchesEpisodeModeExecution(r.data, input)
                ? available(r.data)
                : unavailable(
                    "Outcome unconfirmed. Read the prior review's child receipts; never retry the group.",
                  );
            },
          );
          server.registerTool(
            "cancel_episode_monitoring_mode_review",
            {
              description:
                "Discard an unconfirmed ephemeral mode review. No undo or download cancellation.",
              inputSchema: episodeModeCancelQuery,
              outputSchema: episodeModeCancelOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = episodeModeCancelOutput.safeParse(
                await options.cancelEpisodeMode!(auth, input, signal).catch(
                  () => null,
                ),
              );
              return r.success &&
                !signal.aborted &&
                (r.data.state === "not-submitted" ||
                  (r.data.source === input.source &&
                    r.data.reviewId === input.reviewId))
                ? available(r.data)
                : unavailable("Review no longer available.");
            },
          );
        }
        if (
          options.prepareEpisodeMonitoringBatch &&
          options.executeEpisodeMonitoringBatch &&
          options.readEpisodeMonitoringBatchReceipts &&
          options.cancelEpisodeMonitoringBatch
        ) {
          server.registerTool(
            "review_episode_monitoring_batch",
            {
              description:
                "Review up to 100 exact episode positions grouped by distinct existing Sonarr series across authorized sources, native series and TVDB IDs and add-only/remove-only intent, before/after, exclusions and independent outcomes. No write or search. Show complete review and obtain explicit confirmation before set_episode_monitoring_batch. Keep the exact plan and batchRef for receipt recovery.",
              inputSchema: episodeMonitoringBatchInput,
              outputSchema: episodeMonitoringBatchReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = episodeMonitoringBatchReviewOutput.safeParse(
                await options.prepareEpisodeMonitoringBatch!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "batch-review" &&
                matchesEpisodeMonitoringBatchReview(r.data, input)
                ? available(r.data)
                : unavailable("Batch review unavailable.");
            },
          );
          server.registerTool(
            "set_episode_monitoring_batch",
            {
              description:
                "ONLY after explicit user confirmation submit the unchanged batchRef and planDigest plus confirmedByUser true. Each ready series uses its own durable exact monitoring operation; already configured is rechecked, refused entries independent, reported or unknown outcome stops the tail. Never retry ambiguous outcomes. No series activation, season or future flag changes, search, deletion, or download guarantee.",
              inputSchema: episodeMonitoringBatchConfirmInput.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: episodeMonitoringBatchExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = episodeMonitoringBatchExecutionOutput.safeParse(
                await options.executeEpisodeMonitoringBatch!(
                  auth,
                  { batchRef: input.batchRef, planDigest: input.planDigest },
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                (r.data.state === "not-submitted" ||
                  (r.data.batchRef === input.batchRef &&
                    r.data.planDigest === input.planDigest))
                ? available(r.data)
                : unavailable(
                    "Batch outcome unconfirmed. Read receipts; never retry the group.",
                  );
            },
          );
          server.registerTool(
            "get_episode_monitoring_batch_receipts",
            {
              description:
                "Read durable owner-only child receipts by the prior exact batchRef and unchanged original plan. No write or new native request. Not visible establishes neither absence nor failure; reconcile individual receipts if needed.",
              inputSchema: episodeMonitoringBatchReceiptInput,
              outputSchema: episodeMonitoringBatchReceiptOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = episodeMonitoringBatchReceiptOutput.safeParse(
                await options.readEpisodeMonitoringBatchReceipts!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "batch-receipts" &&
                matchesEpisodeMonitoringBatchReceipts(r.data, input)
                ? available(r.data)
                : unavailable("Batch receipts unavailable.");
            },
          );
          server.registerTool(
            "cancel_episode_monitoring_batch_review",
            {
              description:
                "Discard an unconfirmed ephemeral group review. Does not undo any confirmed operation or cancel a download.",
              inputSchema: episodeMonitoringBatchConfirmInput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = await options.cancelEpisodeMonitoringBatch!(
                auth,
                input,
                signal,
              ).catch(() => null);
              return r?.state === "batch-cancelled" &&
                r.batchRef === input.batchRef &&
                !signal.aborted
                ? available(r)
                : unavailable("Review no longer available.");
            },
          );
        }
        server.registerTool(
          "inspect_series_episode_monitoring",
          {
            description:
              "Read exact current episodes and monitoring/file flags of one already registered Sonarr series. Use native seriesId and TVDB identity in the same source. No changes or search; requires the separate series:monitor grant.",
            inputSchema: episodeMonitoringInspectQuery,
            outputSchema: episodeMonitoringInspectionOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = episodeMonitoringInspectionOutput.safeParse(
              await options.inspectEpisodeMonitoring!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "episode-monitoring-inspection" &&
              r.data.source === input.source &&
              r.data.seriesId === input.seriesId &&
              r.data.tvdbId === input.tvdbId
              ? available(r.data)
              : unavailable("Series not verified or not authorized.");
          },
        );
        server.registerTool(
          "review_episode_monitoring",
          {
            description:
              "Prepare an exact additive or removal change on a registered Sonarr series for explicitly selected season/episode positions (up to 100). S00 requires explicit includeSpecials. A globally disabled series cannot be activated. No season/future changes or explicit search. Show every before/after result and obtain explicit user confirmation before calling set_episode_monitoring with the unmodified proof. An already-configured result needs no write.",
            inputSchema: episodeMonitoringPrepareQuery,
            outputSchema: episodeMonitoringReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = episodeMonitoringReviewOutput.safeParse(
              await options.prepareEpisodeMonitoring!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state !== "not-submitted" &&
              matchesEpisodeMonitoringReview(r.data, input)
              ? available(r.data)
              : unavailable("Monitoring review unavailable or not authorized.");
          },
        );
        server.registerTool(
          "set_episode_monitoring",
          {
            description:
              "ONLY after the user explicitly confirms this exact review, submit the unchanged source and one-use proof returned by review_episode_monitoring. Performs at most one exact episode monitoring PUT, no series/season/future changes or explicit search. Monitoring may lead to future acquisition by Sonarr. A native response alone is not proof; a matching independent observation verifies the change. Never retry an ambiguous outcome; read the receipt.",
            inputSchema: episodeMonitoringConfirmQuery,
            outputSchema: episodeMonitoringExecutionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(90000),
            ]);
            const r = episodeMonitoringExecutionOutput.safeParse(
              await options.executeEpisodeMonitoring!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              (r.data.state !== "journal-result" ||
                !("receipt" in r.data.result) ||
                (r.data.result.receipt.source === input.source &&
                  r.data.result.receipt.operationId === input.proof))
              ? available(r.data)
              : unavailable(
                  "Operation outcome unconfirmed. Read receipt; never retry automatically.",
                );
          },
        );
        server.registerTool(
          "get_episode_monitoring_receipt",
          {
            description:
              "Read the owner-only recorded episode monitoring receipt by source and exact operation ID (review proof). No native requests or retries. Reported does not mean independently observed.",
            inputSchema: episodeMonitoringReceiptQuery,
            outputSchema: episodeMonitoringReceiptOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(10000),
            ]);
            const r = episodeMonitoringReceiptOutput.safeParse(
              await options.readEpisodeMonitoringReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "episode-monitoring-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId
              ? available(r.data)
              : unavailable("Receipt not visible.");
          },
        );
        server.registerTool(
          "reconcile_episode_monitoring_receipt",
          {
            description:
              "Explicitly observe the exact complete snapshot of one reported or uncertain operation under its original readable active source. Only a matching observation changes the local receipt; no native write, search, or retry. A live series:monitor consent is required; after revocation use the Web receipt lookup.",
            inputSchema: episodeMonitoringReceiptQuery,
            outputSchema: episodeMonitoringReceiptOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = episodeMonitoringReceiptOutput.safeParse(
              await options.reconcileEpisodeMonitoringReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "episode-monitoring-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId &&
              r.data.receipt.state === "change-observed"
              ? available(r.data)
              : unavailable(
                  "Observation unavailable or inconsistent; never retry.",
                );
          },
        );
      }
      const seriesPolicy =
        !!authInfo &&
        authInfo.scopes.length === 2 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("series:policy");
      if (
        seriesPolicy &&
        authInfo &&
        options.inspectSeriesMonitoringPolicy &&
        options.prepareSeriesMonitoringPolicy &&
        options.executeSeriesMonitoringPolicy &&
        options.readSeriesMonitoringPolicyReceipt &&
        options.reconcileSeriesMonitoringPolicyReceipt
      ) {
        const auth = authInfo;
        const unavailable = (message: string) => ({
          isError: true,
          content: [{ type: "text" as const, text: message }],
        });
        const available = (data: Record<string, unknown>) => ({
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          structuredContent: data,
        });
        if (
          options.readSeriesMonitoringPolicyHistory &&
          options.prepareSeriesMonitoringPolicyUndo &&
          options.executeSeriesMonitoringPolicyUndo
        ) {
          server.registerTool(
            "get_series_monitoring_policy_history",
            {
              description:
                "Read owner-only recorded history of exact series global or future-season policy changes, actor, channel, dates and outcome. No native read or write.",
              inputSchema: seriesMonitoringPolicyHistoryQuery,
              outputSchema: seriesMonitoringPolicyHistoryOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = seriesMonitoringPolicyHistoryOutput.safeParse(
                await options.readSeriesMonitoringPolicyHistory!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "series-policy-history" &&
                r.data.source === input.source &&
                r.data.entries.length <= input.limit &&
                r.data.entries.every(
                  (e) => e.actor === auth.extra?.["accountId"],
                )
                ? available(r.data)
                : unavailable("History not visible.");
            },
          );
          server.registerTool(
            "prepare_series_monitoring_policy_undo",
            {
              description:
                "Review the inverse of the exact original global flag or future-season policy, within 30 days and unchanged complete context. No episode/season flag change, search or file move. Obtain explicit confirmation before undo_series_monitoring_policy.",
              inputSchema: seriesMonitoringPolicyUndoQuery,
              outputSchema: seriesMonitoringPolicyUndoReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(30000),
              ]);
              const r = seriesMonitoringPolicyUndoReviewOutput.safeParse(
                await options.prepareSeriesMonitoringPolicyUndo!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "series-policy-undo-review" &&
                r.data.source === input.source &&
                r.data.undoOf === input.operationId
                ? available(r.data)
                : unavailable("Undo review unavailable or conflicting.");
            },
          );
          server.registerTool(
            "undo_series_monitoring_policy",
            {
              description:
                "Only after explicit user confirmation of the inverse review, submit unchanged source and new proof with confirmedByUser true. One new durable inverse; never retry an uncertain outcome. No search or file move.",
              inputSchema: seriesMonitoringPolicyConfirmQuery.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: seriesMonitoringPolicyExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(90000),
              ]);
              const r = seriesMonitoringPolicyExecutionOutput.safeParse(
                await options.executeSeriesMonitoringPolicyUndo!(
                  auth,
                  { source: input.source, proof: input.proof },
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                (r.data.state !== "journal-result" ||
                  !("receipt" in r.data.result) ||
                  (r.data.result.receipt.source === input.source &&
                    r.data.result.receipt.operationId === input.proof))
                ? available(r.data)
                : unavailable(
                    "Outcome unconfirmed. Read receipt; never retry.",
                  );
            },
          );
        }
        server.registerTool(
          "inspect_series_monitoring_policy",
          {
            description:
              "Read the configured global flag and future-season policy, configured/effective counts for one registered Sonarr series. Requires native seriesId and TVDB identity in the same source and independent series:policy grant. No write or search.",
            inputSchema: seriesMonitoringPolicyInspectQuery,
            outputSchema: seriesMonitoringPolicyInspectionOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seriesMonitoringPolicyInspectionOutput.safeParse(
              await options.inspectSeriesMonitoringPolicy!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "series-policy-inspection" &&
              r.data.source === input.source &&
              r.data.seriesId === input.seriesId &&
              r.data.tvdbId === input.tvdbId
              ? available(r.data)
              : unavailable("Series not verified or not authorized.");
          },
        );
        server.registerTool(
          "review_series_monitoring_policy",
          {
            description:
              "Review exactly one global monitored flag OR future-season monitorNewItems all/none policy for a registered Sonarr series. No implicit activation when changing future policy, no episode or season flag changes or explicit search. Show before/after and obtain explicit confirmation; use unchanged proof with confirmedByUser true. An already-configured result needs no write.",
            inputSchema: seriesMonitoringPolicyPrepareQuery,
            outputSchema: seriesMonitoringPolicyReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seriesMonitoringPolicyReviewOutput.safeParse(
              await options.prepareSeriesMonitoringPolicy!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state !== "not-submitted" &&
              matchesSeriesMonitoringPolicyReview(r.data, input)
              ? available(r.data)
              : unavailable("Monitoring review unavailable or not authorized.");
          },
        );
        server.registerTool(
          "set_series_monitoring_policy",
          {
            description:
              "ONLY after explicit user confirmation of the exact review, submit unchanged source and one-use proof with confirmedByUser true. At most one exact series editor PUT, no episode/season flag changes, explicit search or file move. Monitoring may affect future acquisition. A matching independent observation verifies change. Never retry an ambiguous outcome; read receipt.",
            inputSchema: seriesMonitoringPolicyConfirmQuery.extend({
              confirmedByUser: z.literal(true),
            }),
            outputSchema: seriesMonitoringPolicyExecutionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(90000),
            ]);
            const r = seriesMonitoringPolicyExecutionOutput.safeParse(
              await options.executeSeriesMonitoringPolicy!(
                auth,
                { source: input.source, proof: input.proof },
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              (r.data.state !== "journal-result" ||
                !("receipt" in r.data.result) ||
                (r.data.result.receipt.source === input.source &&
                  r.data.result.receipt.operationId === input.proof))
              ? available(r.data)
              : unavailable(
                  "Operation outcome unconfirmed. Read receipt; never retry automatically.",
                );
          },
        );
        server.registerTool(
          "get_series_monitoring_policy_receipt",
          {
            description:
              "Read owner-only recorded series policy receipt by source and exact operation ID. No native requests or retries. Reported does not mean independently observed.",
            inputSchema: seriesMonitoringPolicyReceiptQuery,
            outputSchema: seriesMonitoringPolicyReceiptOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(10000),
            ]);
            const r = seriesMonitoringPolicyReceiptOutput.safeParse(
              await options.readSeriesMonitoringPolicyReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "series-policy-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId
              ? available(r.data)
              : unavailable("Receipt not visible.");
          },
        );
        server.registerTool(
          "reconcile_series_monitoring_policy_receipt",
          {
            description:
              "Observe the exact complete snapshot of one reported or uncertain operation under its original readable active source. Only matching observation changes local receipt; no write, search or retry. Live series:policy consent required; after revocation use Web receipt lookup.",
            inputSchema: seriesMonitoringPolicyReceiptQuery,
            outputSchema: seriesMonitoringPolicyReceiptOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seriesMonitoringPolicyReceiptOutput.safeParse(
              await options.reconcileSeriesMonitoringPolicyReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "series-policy-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId &&
              r.data.receipt.state === "change-observed"
              ? available(r.data)
              : unavailable(
                  "Observation unavailable or inconsistent; never retry.",
                );
          },
        );
      }
      const seasonPolicy =
        !!authInfo &&
        authInfo.scopes.length === 2 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("season:policy");
      if (
        seasonPolicy &&
        authInfo &&
        options.inspectSeasonMonitoringPolicy &&
        options.prepareSeasonMonitoringPolicy &&
        options.executeSeasonMonitoringPolicy &&
        options.readSeasonMonitoringPolicyReceipt &&
        options.reconcileSeasonMonitoringPolicyReceipt
      ) {
        const auth = authInfo;
        const unavailable = (message: string) => ({
          isError: true,
          content: [{ type: "text" as const, text: message }],
        });
        const available = (data: Record<string, unknown>) => ({
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          structuredContent: data,
        });
        if (
          options.readSeasonMonitoringPolicyHistory &&
          options.prepareSeasonMonitoringPolicyUndo &&
          options.executeSeasonMonitoringPolicyUndo
        ) {
          server.registerTool(
            "get_season_monitoring_policy_history",
            {
              description:
                "Read owner-only recorded history of exact existing season flag changes, actor, channel, dates and outcome. No native read or write.",
              inputSchema: seasonMonitoringPolicyHistoryQuery,
              outputSchema: seasonMonitoringPolicyHistoryOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = seasonMonitoringPolicyHistoryOutput.safeParse(
                await options.readSeasonMonitoringPolicyHistory!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "season-policy-history" &&
                r.data.source === input.source &&
                r.data.entries.length <= input.limit &&
                r.data.entries.every(
                  (e) => e.actor === auth.extra?.["accountId"],
                )
                ? available(r.data)
                : unavailable("History not visible.");
            },
          );
          server.registerTool(
            "prepare_season_monitoring_policy_undo",
            {
              description:
                "Review exact inverse of original season flag within 30 days and unchanged complete context. No global, existing episode, future-season policy, search or file move. Obtain explicit confirmation before undo_season_monitoring_policy.",
              inputSchema: seasonMonitoringPolicyUndoQuery,
              outputSchema: seasonMonitoringPolicyUndoReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(30000),
              ]);
              const r = seasonMonitoringPolicyUndoReviewOutput.safeParse(
                await options.prepareSeasonMonitoringPolicyUndo!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "season-policy-undo-review" &&
                r.data.source === input.source &&
                r.data.undoOf === input.operationId
                ? available(r.data)
                : unavailable("Undo review unavailable or conflicting.");
            },
          );
          server.registerTool(
            "undo_season_monitoring_policy",
            {
              description:
                "Only after explicit user confirmation of inverse review, submit unchanged source and new proof with confirmedByUser true. One durable inverse; never retry uncertain outcome. No explicit search or file move.",
              inputSchema: seasonMonitoringPolicyConfirmQuery.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: seasonMonitoringPolicyExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(90000),
              ]);
              const r = seasonMonitoringPolicyExecutionOutput.safeParse(
                await options.executeSeasonMonitoringPolicyUndo!(
                  auth,
                  { source: input.source, proof: input.proof },
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                (r.data.state !== "journal-result" ||
                  !("receipt" in r.data.result) ||
                  (r.data.result.receipt.source === input.source &&
                    r.data.result.receipt.operationId === input.proof))
                ? available(r.data)
                : unavailable(
                    "Outcome unconfirmed. Read receipt; never retry.",
                  );
            },
          );
        }
        server.registerTool(
          "inspect_season_monitoring_policy",
          {
            description:
              "Read configured and effective flag of one existing season, global flag and existing episode counts. Requires native seriesId, TVDB, seasonNumber and independent season:policy grant. No write or search.",
            inputSchema: seasonMonitoringPolicyInspectQuery,
            outputSchema: seasonMonitoringPolicyInspectionOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seasonMonitoringPolicyInspectionOutput.safeParse(
              await options.inspectSeasonMonitoringPolicy!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "season-policy-inspection" &&
              r.data.source === input.source &&
              r.data.seriesId === input.seriesId &&
              r.data.tvdbId === input.tvdbId &&
              r.data.seasonNumber === input.seasonNumber
              ? available(r.data)
              : unavailable("Series not verified or not authorized.");
          },
        );
        server.registerTool(
          "review_season_monitoring_policy",
          {
            description:
              "Review exactly one existing season configured flag (S00 requires includeSpecials true, otherwise false). This affects season policy, not existing episode flags, global flag or future-season policy. Show before/after and obtain explicit confirmation; use unchanged proof and confirmedByUser true. No explicit search or move.",
            inputSchema: seasonMonitoringPolicyPrepareQuery,
            outputSchema: seasonMonitoringPolicyReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seasonMonitoringPolicyReviewOutput.safeParse(
              await options.prepareSeasonMonitoringPolicy!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state !== "not-submitted" &&
              matchesSeasonMonitoringPolicyReview(r.data, input)
              ? available(r.data)
              : unavailable("Monitoring review unavailable or not authorized.");
          },
        );
        server.registerTool(
          "set_season_monitoring_policy",
          {
            description:
              "ONLY after explicit user confirmation of exact review, submit unchanged source and one-use proof with confirmedByUser true. At most one exact seasonpass POST. No existing episode, global/future-season flag change, explicit search or file move. Matching independent observation verifies the change. Never retry ambiguous outcome.",
            inputSchema: seasonMonitoringPolicyConfirmQuery.extend({
              confirmedByUser: z.literal(true),
            }),
            outputSchema: seasonMonitoringPolicyExecutionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(90000),
            ]);
            const r = seasonMonitoringPolicyExecutionOutput.safeParse(
              await options.executeSeasonMonitoringPolicy!(
                auth,
                { source: input.source, proof: input.proof },
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              (r.data.state !== "journal-result" ||
                !("receipt" in r.data.result) ||
                (r.data.result.receipt.source === input.source &&
                  r.data.result.receipt.operationId === input.proof))
              ? available(r.data)
              : unavailable(
                  "Operation outcome unconfirmed. Read receipt; never retry automatically.",
                );
          },
        );
        server.registerTool(
          "get_season_monitoring_policy_receipt",
          {
            description:
              "Read owner-only recorded season policy receipt by exact source and operation ID. No native request or retry.",
            inputSchema: seasonMonitoringPolicyReceiptQuery,
            outputSchema: seasonMonitoringPolicyReceiptOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(10000),
            ]);
            const r = seasonMonitoringPolicyReceiptOutput.safeParse(
              await options.readSeasonMonitoringPolicyReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "season-policy-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId
              ? available(r.data)
              : unavailable("Receipt not visible.");
          },
        );
        server.registerTool(
          "reconcile_season_monitoring_policy_receipt",
          {
            description:
              "Observe exact complete snapshot of one reported or uncertain operation under original readable active source. Only matching observation updates receipt; no native write, search or retry. Live season:policy consent required; after revocation use Web receipt lookup.",
            inputSchema: seasonMonitoringPolicyReceiptQuery,
            outputSchema: seasonMonitoringPolicyReceiptOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seasonMonitoringPolicyReceiptOutput.safeParse(
              await options.reconcileSeasonMonitoringPolicyReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "season-policy-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId &&
              r.data.receipt.state === "change-observed"
              ? available(r.data)
              : unavailable(
                  "Observation unavailable or inconsistent; never retry.",
                );
          },
        );
      }
      const movieMonitor =
        !!authInfo &&
        authInfo.scopes.length === 2 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("movie:monitor");
      if (
        movieMonitor &&
        authInfo &&
        options.inspectMovieMonitoring &&
        options.prepareMovieMonitoring &&
        options.executeMovieMonitoring &&
        options.readMovieMonitoringReceipt &&
        options.reconcileMovieMonitoringReceipt
      ) {
        const auth = authInfo;
        const unavailable = (message: string) => ({
          isError: true,
          content: [{ type: "text" as const, text: message }],
        });
        const available = (data: Record<string, unknown>) => ({
          content: [{ type: "text" as const, text: JSON.stringify(data) }],
          structuredContent: data,
        });
        if (
          options.readMovieMonitoringHistory &&
          options.prepareMovieMonitoringUndo
        ) {
          server.registerTool(
            "get_movie_monitoring_history",
            {
              description:
                "Read the current authorized Radarr source's owner-only monitoring intent history, before/after, channel, actor, exact IDs, outcome, and chronological audit events. Bounded keyset page; before null for the first page. No native request or write. Reversal linkage does not prove a download was cancelled.",
              inputSchema: movieMonitoringHistoryQuery,
              outputSchema: movieMonitoringHistoryOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = movieMonitoringHistoryOutput.safeParse(
                await options.readMovieMonitoringHistory!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "movie-monitoring-history" &&
                r.data.source === input.source &&
                r.data.entries.length <= input.limit &&
                r.data.entries.every(
                  (e) => e.actor === auth.extra?.["accountId"],
                )
                ? available(r.data)
                : unavailable("History not visible.");
            },
          );
          server.registerTool(
            "prepare_movie_monitoring_undo",
            {
              description:
                "Preview a new explicit inverse monitoring action for an original observed receipt, only within 30 days and if the source, epoch, exact current snapshot and all later local decisions permit it. No write, no download cancellation. Show the complete inverse before/after review and obtain explicit confirmation; use the new proof with set_movie_monitoring and confirmedByUser true. Do not retry unknown outcomes.",
              inputSchema: movieMonitoringUndoQuery,
              outputSchema: movieMonitoringUndoReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(30000),
              ]);
              const r = movieMonitoringUndoReviewOutput.safeParse(
                await options.prepareMovieMonitoringUndo!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "movie-monitoring-undo-review" &&
                r.data.source === input.source &&
                r.data.undoOf === input.operationId
                ? available(r.data)
                : unavailable("Undo review unavailable or conflicting.");
            },
          );
        }
        if (
          options.prepareMovieMonitoringBatch &&
          options.executeMovieMonitoringBatch &&
          options.readMovieMonitoringBatchReceipts &&
          options.cancelMovieMonitoringBatch
        ) {
          server.registerTool(
            "review_movie_monitoring_batch",
            {
              description:
                "Review up to 100 explicitly named existing Radarr films across authorized sources, every native and TMDB ID and desired monitoring flag, before/after, exclusions and independent outcomes. No write or search. Show complete review and obtain explicit confirmation before set_movie_monitoring_batch. Keep the exact plan and batchRef for receipt recovery.",
              inputSchema: movieMonitoringBatchInput,
              outputSchema: movieMonitoringBatchReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = movieMonitoringBatchReviewOutput.safeParse(
                await options.prepareMovieMonitoringBatch!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "batch-review" &&
                matchesMovieMonitoringBatchReview(r.data, input)
                ? available(r.data)
                : unavailable("Batch review unavailable.");
            },
          );
          server.registerTool(
            "set_movie_monitoring_batch",
            {
              description:
                "ONLY after explicit user confirmation submit the unchanged batchRef and planDigest plus confirmedByUser true. Each ready film uses its own durable exact monitoring operation; already configured is rechecked, refused entries independent, reported or unknown outcome stops the tail. Never retry ambiguous outcomes. No search, file move, deletion, or download guarantee.",
              inputSchema: movieMonitoringBatchConfirmInput.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: movieMonitoringBatchExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = movieMonitoringBatchExecutionOutput.safeParse(
                await options.executeMovieMonitoringBatch!(
                  auth,
                  { batchRef: input.batchRef, planDigest: input.planDigest },
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                (r.data.state === "not-submitted" ||
                  (r.data.batchRef === input.batchRef &&
                    r.data.planDigest === input.planDigest))
                ? available(r.data)
                : unavailable(
                    "Batch outcome unconfirmed. Read receipts; never retry the group.",
                  );
            },
          );
          server.registerTool(
            "get_movie_monitoring_batch_receipts",
            {
              description:
                "Read durable owner-only child receipts by the prior exact batchRef and unchanged original plan. No write or new native request. Not visible establishes neither absence nor failure; reconcile individual receipts if needed.",
              inputSchema: movieMonitoringBatchReceiptInput,
              outputSchema: movieMonitoringBatchReceiptOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(65000),
              ]);
              const r = movieMonitoringBatchReceiptOutput.safeParse(
                await options.readMovieMonitoringBatchReceipts!(
                  auth,
                  input,
                  signal,
                ).catch(() => null),
              );
              return r.success &&
                !signal.aborted &&
                r.data.state === "batch-receipts" &&
                matchesMovieMonitoringBatchReceipts(r.data, input)
                ? available(r.data)
                : unavailable("Batch receipts unavailable.");
            },
          );
          server.registerTool(
            "cancel_movie_monitoring_batch_review",
            {
              description:
                "Discard an unconfirmed ephemeral group review. Does not undo any confirmed operation or cancel a download.",
              inputSchema: movieMonitoringBatchConfirmInput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(10000),
              ]);
              const r = await options.cancelMovieMonitoringBatch!(
                auth,
                input,
                signal,
              ).catch(() => null);
              return r?.state === "batch-cancelled" &&
                r.batchRef === input.batchRef &&
                !signal.aborted
                ? available(r)
                : unavailable("Review no longer available.");
            },
          );
        }
        server.registerTool(
          "inspect_movie_monitoring",
          {
            description:
              "Read exact current monitoring/file flags for one already registered Radarr movie, with native movie ID and TMDB identity in the same source. No change or search; requires separate movie:monitor consent and source grant.",
            inputSchema: movieMonitoringInspectQuery,
            outputSchema: movieMonitoringInspectionOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = movieMonitoringInspectionOutput.safeParse(
              await options.inspectMovieMonitoring!(auth, input, signal).catch(
                () => null,
              ),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "movie-monitoring-inspection" &&
              r.data.source === input.source &&
              r.data.nativeMovieId === input.nativeMovieId &&
              r.data.tmdbId === input.tmdbId
              ? available(r.data)
              : unavailable("Movie not verified or not authorized.");
          },
        );
        server.registerTool(
          "review_movie_monitoring",
          {
            description:
              "Review an exact monitoring change for one already registered Radarr movie, including its current flag, requested flag and native/TMDB identity. No profile, folder, tag, file, collection or explicit search change. Present the complete result and obtain explicit user confirmation before set_movie_monitoring with its unchanged proof. Already configured needs no write.",
            inputSchema: movieMonitoringPrepareQuery,
            outputSchema: movieMonitoringReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = movieMonitoringReviewOutput.safeParse(
              await options.prepareMovieMonitoring!(auth, input, signal).catch(
                () => null,
              ),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state !== "not-submitted" &&
              matchesMovieMonitoringReview(r.data, input)
              ? available(r.data)
              : unavailable("Monitoring review unavailable or not authorized.");
          },
        );
        server.registerTool(
          "set_movie_monitoring",
          {
            description:
              "ONLY after explicit user confirmation submit the unchanged source and one-use proof from review_movie_monitoring, with confirmedByUser true. One movie flag only; no other settings, move, deletion, collection changes or immediate search. Enabling monitoring may lead to later acquisition by Radarr. Native response is not proof of observation; never retry an ambiguous outcome; read the receipt.",
            inputSchema: movieMonitoringConfirmQuery.extend({
              confirmedByUser: z.literal(true),
            }),
            outputSchema: movieMonitoringExecutionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(90000),
            ]);
            const r = movieMonitoringExecutionOutput.safeParse(
              await options.executeMovieMonitoring!(
                auth,
                { source: input.source, proof: input.proof },
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              (r.data.state !== "journal-result" ||
                !("receipt" in r.data.result) ||
                (r.data.result.receipt.source === input.source &&
                  r.data.result.receipt.operationId === input.proof))
              ? available(r.data)
              : unavailable(
                  "Operation outcome unconfirmed. Read receipt; never retry automatically.",
                );
          },
        );
        server.registerTool(
          "get_movie_monitoring_receipt",
          {
            description:
              "Read the owner-only recorded movie monitoring receipt by source and exact operation ID (review proof). No native requests or retries. Reported does not mean independently observed.",
            inputSchema: movieMonitoringReceiptQuery,
            outputSchema: movieMonitoringReceiptOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(10000),
            ]);
            const r = movieMonitoringReceiptOutput.safeParse(
              await options.readMovieMonitoringReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "movie-monitoring-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId
              ? available(r.data)
              : unavailable("Receipt not visible.");
          },
        );
        server.registerTool(
          "reconcile_movie_monitoring_receipt",
          {
            description:
              "Explicitly observe the exact complete snapshot of one reported or uncertain operation under its original readable active source. Only a matching observation changes the local receipt; no native write, search, or retry. A live movie:monitor consent is required; after revocation use the Web receipt lookup.",
            inputSchema: movieMonitoringReceiptQuery,
            outputSchema: movieMonitoringReceiptOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = movieMonitoringReceiptOutput.safeParse(
              await options.reconcileMovieMonitoringReceipt!(
                auth,
                input,
                signal,
              ).catch(() => null),
            );
            return r.success &&
              !signal.aborted &&
              r.data.state === "movie-monitoring-receipt" &&
              r.data.receipt.source === input.source &&
              r.data.receipt.operationId === input.operationId &&
              r.data.receipt.state === "change-observed"
              ? available(r.data)
              : unavailable(
                  "Observation unavailable or inconsistent; never retry.",
                );
          },
        );
      }
      if (
        !options.productionScopeGating &&
        seriesAdd &&
        authInfo &&
        options.prepareSeriesAddition &&
        options.executeSeriesAddition &&
        options.readSeriesAdditionReceipt &&
        options.reconcileSeriesAdditionReceipt
      ) {
        const auth = authInfo;
        if (
          options.prepareSeriesAdditionBatch &&
          options.executeSeriesAdditionBatch &&
          options.readSeriesAdditionBatchReceipts
        ) {
          server.registerTool(
            "review_series_addition_batch",
            {
              description:
                "Review 2–20 exact TVDB series with explicit source and settings for every series. Only explicit unmonitored mode, seasonSelection {kind:none}, includeSpecials false and futureSeasons false. No implicit alternative or write. Present all ready, already-registered and refused entries with their settings, then obtain explicit consent for the exact ready subset before add_multiple_series. Retain the original ordered plan and batchRef for receipt recovery.",
              inputSchema: seriesAdditionBatchInput,
              outputSchema: seriesAdditionBatchReviewOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(70000),
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await options.prepareSeriesAdditionBatch!(
                    auth,
                    input,
                    signal,
                  );
              } catch {
                /* redacted */
              }
              const r = seriesAdditionBatchReviewOutput.safeParse(result);
              if (
                !r.success ||
                signal.aborted ||
                !matchesSeriesAdditionBatchReview(r.data, input) ||
                r.data.state === "not-submitted"
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Series batch review unavailable or not authorized.",
                    },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(r.data) }],
                structuredContent: r.data,
              };
            },
          );
          server.registerTool(
            "add_multiple_series",
            {
              description:
                "ONLY after the user explicitly confirms the exact ready subset of review_series_addition_batch. Submit its unchanged batchRef and planDigest once; confirmedByUser must be true. Each ready series has its own durable journal, and a response with uncertain outcome stops the remaining entries. Never retry a group automatically. Only the independently qualified unmonitored addition mode is allowed; no monitoring, future seasons, search, deletion, profile substitution or claim of transfer. If the reply is lost, use get_series_addition_batch_receipts with the original plan and batchRef.",
              inputSchema: seriesAdditionBatchConfirmInput.extend({
                confirmedByUser: z.literal(true),
              }),
              outputSchema: seriesAdditionBatchExecutionOutput,
              annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                idempotentHint: true,
                openWorldHint: true,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(70000),
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await options.executeSeriesAdditionBatch!(
                    auth,
                    { batchRef: input.batchRef, planDigest: input.planDigest },
                    signal,
                  );
              } catch {
                /* redacted */
              }
              const r = seriesAdditionBatchExecutionOutput.safeParse(result);
              if (
                !r.success ||
                signal.aborted ||
                (r.data.state !== "not-submitted" &&
                  (r.data.batchRef !== input.batchRef ||
                    r.data.planDigest !== input.planDigest))
              )
                return {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Batch outcome unconfirmed. Read receipts; never retry the batch.",
                    },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(r.data) }],
                structuredContent: r.data,
              };
            },
          );
          server.registerTool(
            "get_series_addition_batch_receipts",
            {
              description:
                "Read the durable independent child receipts of a previously reviewed series batch using its original ordered plan and batchRef. An invisible receipt proves neither absence nor that a series was not submitted. No repeat, no new registration, no native write. For an unknown visible child use reconcile_series_addition_receipt on its exact source and operation ID.",
              inputSchema: seriesAdditionBatchReceiptInput,
              outputSchema: seriesAdditionBatchReceiptOutput,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input, ctx) => {
              const signal = AbortSignal.any([
                ctx.mcpReq.signal,
                AbortSignal.timeout(70000),
              ]);
              let result: unknown = null;
              try {
                if (!signal.aborted)
                  result = await options.readSeriesAdditionBatchReceipts!(
                    auth,
                    input,
                    signal,
                  );
              } catch {
                /* redacted */
              }
              const r = seriesAdditionBatchReceiptOutput.safeParse(result);
              if (
                !r.success ||
                signal.aborted ||
                r.data.state === "not-submitted" ||
                !matchesSeriesAdditionBatchReceipts(r.data, input)
              )
                return {
                  isError: true,
                  content: [
                    { type: "text", text: "Batch receipts not visible." },
                  ],
                };
              return {
                content: [{ type: "text", text: JSON.stringify(r.data) }],
                structuredContent: r.data,
              };
            },
          );
        }
        server.registerTool(
          "review_series_addition",
          {
            description:
              "Request a short-lived review for one exact selected TVDB series and explicit profileId, folderId, tagIds, seriesType, seasonFolder, mode unmonitored, seasonSelection {kind:none}, includeSpecials false and futureSeasons false. Requires separate series:add consent and active source grant. Sonarr may consult external metadata. Shows exact settings and opaque proof. It makes no persistent command or native write. Present the complete result and obtain the user's explicit confirmation before calling add_series with the proof. A prior consultative prepare_series_addition response does not approve an addition.",
            inputSchema: seriesAdditionPrepareQuery,
            outputSchema: seriesAdditionReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(30000),
            ]);
            const r = seriesAdditionReviewOutput.safeParse(
              await options.prepareSeriesAddition!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              r.data.state !== "series-addition-review" ||
              r.data.source !== input.source ||
              r.data.tvdbId !== input.tvdbId
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Addition review unavailable or not authorized.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
        server.registerTool(
          "add_series",
          {
            description:
              "ONLY after the user explicitly confirms this exact review, submit the unchanged source and one-use proof returned by review_series_addition. Registers only an explicitly unmonitored series in the selected Sonarr source, without initial search or monitored future seasons. Monitored or partial plans are refused, never downgraded. Fresh binding, exact TVDB duplicate and current settings are checked again. A previously confirmed or ambiguous outcome is not automatically retried. A registered series is not proof of episode state, download or import. No implicit profile changes, deletion or alternative source.",
            inputSchema: seriesAdditionConfirmQuery,
            outputSchema: seriesAdditionExecutionOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(70000),
            ]);
            const r = seriesAdditionExecutionOutput.safeParse(
              await options.executeSeriesAddition!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              (r.data.state === "journal-result" &&
                "receipt" in r.data.result &&
                (r.data.result.receipt.source !== input.source ||
                  r.data.result.receipt.operationId !== input.proof))
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Addition outcome unconfirmed. Read receipt; never retry automatically.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
        server.registerTool(
          "get_series_addition_receipt",
          {
            description:
              "Read the owner-only recorded receipt for the exact source and operation ID (the review proof). Does not contact Sonarr or resend a command. An unavailable receipt does not prove absence; unknown may require reconciliation. Download is not verified.",
            inputSchema: seriesAdditionReceiptQuery,
            outputSchema: seriesAdditionReceiptOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(10000),
            ]);
            const r = seriesAdditionReceiptOutput.safeParse(
              await options.readSeriesAdditionReceipt!(auth, input, signal),
            );
            if (
              !r.success ||
              signal.aborted ||
              r.data.state !== "series-addition-receipt" ||
              r.data.receipt.operationId !== input.operationId ||
              r.data.receipt.source !== input.source
            )
              return {
                isError: true,
                content: [{ type: "text", text: "Receipt not visible." }],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
        server.registerTool(
          "reconcile_series_addition_receipt",
          {
            description:
              "Explicitly observe one prior owner receipt with unknown outcome under its original active source. Reads exactly the current Sonarr registration, never resends an addition or contacts a metadata provider. A unique positive registration updates only the local receipt; it does not establish causality, episode monitoring, search, download or import. Absence, conflict or unavailable data leave the unknown receipt unchanged. Requires live series:add consent; after revocation use the Web receipt lookup.",
            inputSchema: seriesAdditionReceiptQuery,
            outputSchema: seriesAdditionReceiptOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              ctx.mcpReq.signal,
              AbortSignal.timeout(15000),
            ]);
            const r = seriesAdditionReceiptOutput.safeParse(
              await options.reconcileSeriesAdditionReceipt!(
                auth,
                input,
                signal,
              ),
            );
            if (
              !r.success ||
              signal.aborted ||
              r.data.state !== "series-addition-receipt" ||
              r.data.receipt.operationId !== input.operationId ||
              r.data.receipt.source !== input.source ||
              r.data.receipt.state !== "registration-observed"
            )
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Registration not verified; receipt unchanged or unavailable. Never retry the addition.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(r.data) }],
              structuredContent: r.data,
            };
          },
        );
      }
      const readReleases = options.readReleases;
      const admitReleaseSearch =
        readReleases &&
        (!options.productionScopeGating ||
          authInfo?.scopes.includes("releases:search"));
      const readOnlyReleaseMode =
        options.productionScopeGating ||
        (authInfo?.scopes.includes("releases:search") &&
          !authInfo.scopes.includes("downloads:write"));
      if (admitReleaseSearch && readReleases) {
        const releaseMeta =
          releaseAppHtml &&
          readOnlyReleaseMode &&
          authInfo?.scopes.includes("library:read") &&
          authInfo.scopes.includes("releases:search")
            ? registerReleaseApp(server, releaseAppHtml)
            : null;
        server.registerTool(
          "search_local_arr_release_page",
          {
            description: readOnlyReleaseMode
              ? "Explicit user-requested interactive release observation on one authorized source; a new request may cause Arr to query its configured indexers. Separate releases:search consent required. Cached session pagination/filter and compareRanks use observed data; compareFileRank explicitly reads the exact current Arr-declared file only. No preparation, confirmation, grab, write, download or command. No direct indexer access. Redacted native observations only; empty is not proof of global absence."
              : "Explicit interactive release search for one already-visible native film or exact series/season/episode on one approved local Sonarr/Radarr source. With no sessionId this may cause Arr to query its configured indexers. No direct indexer access, command, grab, download or monitoring change. Provide source and target {kind:film,movieId,tmdbId?} or {kind:episode,seriesId,seasonNumber,episodeNumber,episodeId?}. Verified native metadata only, no GUIDs/links/arbitrary raw rejection messages. Only allowlisted exact static native rejection reasons are returned with the count, otherwise not exposed. Languages, group, publication date and quality source if reported by Arr are not verified file metadata. Compatible filter excludes packs; rejected and pack views are explicit. A native empty result is not proof of indexer health. A returned sessionId permits read-only pagination/filtering of that bounded observation, for up to 15 minutes within still-authorized exact binding and grant; no new search for a cached page. With an existing sessionId, optionally provide compareRanks: [firstNativeRank, secondNativeRank] (distinct, 1–120); return both redacted observations and signed second-minus-first deltas for size, native score and resolution, with unknown values null. Comparison does not rerank or change rejection decisions, and reads no new source data. Alternatively with an existing sessionId provide compareFileRank (1–120, mutually exclusive with compareRanks): explicitly read the exact current Arr-declared file and recheck the native media pointer. Return release-minus-file size, native score, quality-resolution and language differences only for an unambiguous single-media file. No disk read; packs/shared/absent/ambiguous/changed files are not treated as equivalent, and no new indexer search is run. Native upgrades may replace existing files; no decision or permission changes. Alternatively prepareRank (1–120, existing sessionId, mutually exclusive with comparisons) explicitly re-searches via Arr and rechecks the exact mapped target and unique native identity. Arr may query configured indexers again; use only after an explicit selection. A revalidated result includes an ephemeral preparationRef (at most five minutes and never beyond the original observation or grant). ONLY after the user explicitly confirms this exact selection, call with the same sessionId and confirmPreparationRef, mutually exclusive with all ranks. This records an ephemeral session selection receipt, NOT a persistent command journal or a command. It reads first native queue/history pages and rechecks the exact target; a matching torrent hash or reported historic reference is blocking evidence, no match is never proof of absence. Repeated confirmation returns the same scoped receipt without new native reads. Earlier candidate compatibility is not refreshed and execution is not authorized. No permission, download or command is issued. A new search requires omitting sessionId and all action ranks/references.",
            inputSchema: readOnlyReleaseMode
              ? productionReleaseSearchInput
              : privateReleaseSearchInput,
            outputSchema: privateReleasePageOutput,
            ...(releaseMeta ? { _meta: releaseMeta } : {}),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: true,
            },
          },
          async (rawInput, ctx) => {
            const checked = privateReleaseSearchInput.safeParse(rawInput);
            if (
              !checked.success ||
              (readOnlyReleaseMode &&
                !productionReleaseSearchInput.safeParse(rawInput).success)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Release observation not visible." },
                ],
              };
            const input = checked.data;
            const signal = AbortSignal.any([
              AbortSignal.timeout(
                input.sessionId === undefined || input.prepareRank !== undefined
                  ? privateReleaseSearchTimeoutMs
                  : 6000,
              ),
              ctx.mcpReq.signal,
            ]);
            let result: Awaited<ReturnType<ReadReleases>> = null;
            try {
              if (authInfo && !signal.aborted)
                result = await readReleases(authInfo, input, signal);
            } catch {
              /* no upstream error details */
            }
            const output = privateReleasePageOutput.safeParse(result);
            if (
              !output.success ||
              signal.aborted ||
              !matchesPrivateReleasePage(output.data, input)
            )
              return {
                isError: true,
                content: [
                  { type: "text", text: "Release observation not visible." },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(output.data) }],
              structuredContent: output.data,
              ...(releaseMeta &&
              input.compareFileRank === undefined &&
              input.prepareRank === undefined &&
              input.confirmPreparationRef === undefined
                ? { _meta: { "arrpilot/releaseSelection": input } }
                : {}),
            };
          },
        );
      }
      if (admitReleaseSearch && readReleases)
        server.registerTool(
          "get_release_rejections",
          {
            description:
              "Explain allowlisted native rejection reasons across a previously observed bounded release search, with affected candidate counts, unknown or hidden reason counts and observation limits. A valid sessionId from an explicit search on this exact source/target is mandatory. Never starts or refreshes a search, contacts indexers, downloads or writes. Counts overlap; absence of compatible candidates is not universal absence or proof of indexer health.",
            inputSchema: privateReleaseRejectionsInput,
            outputSchema: privateReleaseRejectionsOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(6000),
              ctx.mcpReq.signal,
            ]);
            let result = null;
            try {
              if (authInfo && !signal.aborted)
                result = projectReleaseRejections(
                  input,
                  await readReleases(
                    authInfo,
                    releaseRejectionsQuery(input),
                    signal,
                  ),
                );
            } catch {
              /* no upstream errors */
            }
            if (!result || signal.aborted)
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text: "Release observation not visible. A new search requires explicit user choice.",
                  },
                ],
              };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      const executeReleaseGrab = options.executeReleaseGrab;
      if (
        readReleases &&
        executeReleaseGrab &&
        authInfo?.scopes.length === 2 &&
        authInfo.scopes.includes("library:read") &&
        authInfo.scopes.includes("release:grab")
      )
        server.registerTool(
          "grab_local_arr_release",
          {
            description:
              "Explicitly ask Arr to grab ONE previously confirmed exact release. ONLY after a separate explicit user instruction to download this selected release, not after a search or selection confirmation alone. Requires independent release:grab consent, the current exact source grant and the same sessionId and preparationRef from the consultative selection receipt. Re-searches exact native identity, rechecks compatibility, current file and duplicate evidence, records an opaque durable operation before a single submission. No alternate release, rejected candidate, existing file upgrade, arbitrary URL or retry. Acceptance is acknowledgment only, not a transfer or imported file. If already staged or uncertain, inspect the command journal; do not retry.",
            inputSchema: releaseGrabConfirmInput,
            outputSchema: releaseGrabOutput,
            annotations: {
              readOnlyHint: false,
              destructiveHint: true,
              idempotentHint: true,
              openWorldHint: true,
            },
          },
          async (input, ctx) => {
            const signal = AbortSignal.any([
              AbortSignal.timeout(privateReleaseSearchTimeoutMs),
              ctx.mcpReq.signal,
            ]);
            try {
              if (signal.aborted) throw Error("cancelled");
              const result = await executeReleaseGrab(authInfo, input, signal);
              const output = projectReleaseGrabOutput(result, input, "mcp");
              if (output && !signal.aborted)
                return {
                  content: [{ type: "text", text: JSON.stringify(output) }],
                  structuredContent: output,
                };
            } catch {
              /* Do not expose transport or permission failure. */
            }
            return {
              isError: true,
              content: [
                {
                  type: "text",
                  text: "Release grab result not verified; consult the command journal; do not retry.",
                },
              ],
            };
          },
        );
      return server;
    },
    { maxRequestBodySize: 16 * 1024 },
  );
  return {
    fetch: createLocalMcpOAuthResource({
      resourceOrigin: options.resourceOrigin,
      issuer: options.issuer,
      ...(options.originMode === undefined
        ? {}
        : { originMode: options.originMode }),
      verifier: options.verifier,
      resourceName: "ArrPilot private catalogue",
      ...(options.productionScopeGating ? { productionReadScopes: true } : {}),
      enablePreferences: options.readPersonalPreference !== undefined,
      enableReleaseGrab:
        options.executeReleaseGrab !== undefined &&
        options.readReleases !== undefined,
      enableSupervision:
        !options.productionScopeGating &&
        options.readSystemHealth !== undefined,
      enableGlobalSupervision:
        options.productionScopeGating === true &&
        options.readSystemHealth !== undefined,
      enableMcpStatistics:
        options.productionScopeGating === true &&
        options.readMcpStatistics !== undefined,
      enableGoalWrite:
        options.productionScopeGating === true &&
        options.productionGoalWrites !== undefined,
      enableUpgradeDraft:
        options.productionScopeGating === true &&
        options.productionUpgradeDrafts !== undefined,
      enableMediaSearch:
        options.readRadarrLookup !== undefined ||
        options.readSonarrLookup !== undefined,
      enableMediaAdd:
        options.prepareMovieAddition !== undefined &&
        options.executeMovieAddition !== undefined &&
        options.readMovieAdditionReceipt !== undefined &&
        options.reconcileMovieAdditionReceipt !== undefined,
      enablePreferenceWrite:
        (!options.productionScopeGating ||
          options.productionPreferenceWrite === true) &&
        options.writePersonalPreference !== undefined &&
        options.readPersonalPreference !== undefined,
      enableMonitoringWrite: options.productionNativeMonitoring !== undefined,
      enablePolicyWrite: options.productionNativePolicy !== undefined,
      enableModeWrite: options.productionEpisodeMode !== undefined,
      enableTargetedSearchBulk: options.productionTargetedBatch !== undefined,
      enableReleaseGrabBulk: options.productionReleaseGroup !== undefined,
      enableAdditionWrite: options.productionNativeAddition !== undefined,
      enableTargetedSearchWrite:
        options.productionNativeCommands?.targeted === true,
      enableReleaseGrabWrite:
        options.productionNativeCommands?.releaseGrab === true,
      enableMonitoringBulk: options.productionNativeGroup?.monitoring === true,
      enableAdditionBulk: options.productionNativeGroup?.addition === true,
      enableTargetedSearch:
        options.executeTargetedSearch !== undefined &&
        options.readPersonalPreference !== undefined,
      read: (request, authInfo) =>
        request.method === "POST"
          ? transport.fetch(request, { authInfo })
          : Promise.resolve(
              new Response(null, { status: 405, headers: { Allow: "POST" } }),
            ),
    }),
    close: transport.close,
  };
}
