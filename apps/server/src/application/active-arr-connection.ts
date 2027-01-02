import { createProductionReleaseGrabReviewAuthority } from "./production-release-grab-review-authority.js";
import { completeEmptyNativeDuplicateEvidence } from "./private-release-grab-material.js";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  classifyProductionNativeAddition,
  classifyProductionNativeMonitoring,
  admitsConfiguredProductionMonitoring,
  classifyProductionTargetedSearch,
  admitsSingletonProductionTargetedSearch,
  classifyProductionReleaseGrab,
  admitsSingletonProductionReleaseGrab,
  isProductionMetadataReview,
} from "./production-source-action-policy.js";
import {
  productionMetadataRoleAllows,
  productionReleaseRoleAllows,
} from "./custom-web-action-policy.js";
import {
  scopedNotificationCategory,
  scopedNotificationDays,
  scopedNotificationPage,
  scopedNotificationInbox,
} from "./private-notifications.js";
import {
  customCommandWebProof,
  productionReleaseGrabRoleAllows,
  customNativeWebProof,
} from "./custom-web-action-policy.js";
import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import { matchesLookupPage } from "./private-lookup-pagination.js";
import { createActiveWatchCalendar } from "./active-watch-calendar.js";
import { privateWatchCalendarInput } from "./private-watch-calendar.js";
import {
  privateWebSeasonCalendarQuery,
  privateSeasonCalendarOutput,
  projectPrivateSeasonCalendar,
  matchesPrivateSeasonCalendar,
} from "./private-season-calendar.js";
import {
  privateGroupedCalendarInput,
  privateGroupedCalendarOutput,
  matchesPrivateGroupedCalendarOutput,
} from "./private-grouped-calendar.js";
import { createActivePersonalCalendar } from "./active-personal-calendar.js";
import { privatePersonalCalendarInput } from "./private-personal-calendar.js";
import {
  createActiveCalendarSubscriptions,
  activeCalendarSubscriptionSelection,
} from "./active-calendar-subscriptions.js";
import { idPattern } from "./private-agenda-subscription-store.js";
import {
  privateMixedAgendaRequest,
  privateMixedAgendaOutput,
  matchesPrivateMixedAgendaOutput,
} from "./private-mixed-agenda.js";
import {
  createPrivateNotificationOverview,
  notificationOverviewInput,
} from "./private-notification-overview.js";
import { qualityGoalGroupReference } from "./private-quality-goal-group.js";
import {
  createPrivateLibraryQualityGoals,
  qualityGoalHeadersInput,
  qualityGoalCreateInput,
  qualityGoalListInput,
  qualityGoalReadInput,
  qualityGoalRefreshInput,
  qualityGoalManageInput,
  qualityGoalScheduleInput,
  qualityGoalNoticePreferenceInput,
  qualityGoalNoticeListInput,
  qualityGoalNoticeMarkInput,
} from "./private-library-quality-goals.js";
import {
  createPrivateLibrarySearch,
  privateLibrarySearchInput,
  projectLibrarySearchCsv,
} from "./private-library-search.js";
import {
  createPrivateMediaVersions,
  privateMediaVersionsInput,
} from "./private-library-versions.js";
import {
  createPrivateRecentlyAdded,
  privateRecentlyAddedInput,
} from "./private-library-recent.js";
import {
  createPrivateDashboardLayout,
  dashboardLayoutInput,
} from "./private-dashboard-layout.js";
import {
  createPrivateLibraryOverview,
  privateLibraryOverviewInput,
} from "./private-library-overview.js";
import { createPrivateLibraryWatch } from "./private-library-watch.js";
import {
  watchReadInput,
  watchWriteInput,
  watchSeriesInput,
} from "./private-library-watch-projection.js";
import {
  createPrivateLibraryLists,
  libraryListReadInput,
  libraryListPresenceInput,
  libraryListWriteInput,
} from "./private-library-lists.js";
import {
  createPrivateLibraryTaste,
  privateLibraryTasteWriteInput,
  privateLibraryCandidatesInput,
} from "./private-library-taste.js";
import { matchesPrivateCatalogueStatistics } from "./private-library-statistics.js";
import { projectPrivateCataloguePage } from "./local-mcp-private-catalogue-page.js";
import { createPrivateLibraryGrowth } from "./private-library-growth.js";
import {
  createPrivateDiagnosticReport,
  privateDiagnosticReportInput,
} from "./private-diagnostic-report.js";
import {
  privateDownloadDiagnosticsInput,
  privateDownloadDiagnosticsOutput,
  matchesPrivateDownloadDiagnostics,
} from "./private-download-diagnostics.js";
import {
  createPrivateSourceDiagnosticsGroup,
  privateSourceDiagnosticsGroupInput,
} from "./private-source-diagnostics-group.js";
import {
  createPrivateSourceIncidents,
  privateSourceIncidentFilter,
} from "./private-source-incidents.js";
import {
  privateMediaDiagnosticsInput,
  mediaDiagnosticsQuery,
  projectPrivateMediaDiagnostics,
} from "./private-media-diagnostics.js";
import { createPrivateSourceDiagnostics } from "./private-source-diagnostics.js";
import {
  createActiveReleaseGrabAccess,
  releaseGrabAccessInput,
} from "./active-release-grab-access.js";
import {
  createActiveReleaseGrabWorkflow,
  releaseGrabConfirmInput,
  projectReleaseGrabOutput,
} from "./active-release-grab-workflow.js";
import {
  privateMonitoringSummaryInput,
  privateMonitoringSummaryOutput,
  matchesPrivateMonitoringSummary,
} from "./private-monitoring-summary.js";
import { createActiveMonitoringRuleReview } from "./active-monitoring-rule-review.js";
import {
  monitoringRuleWebInput,
  monitoringRuleOutput,
  matchesMonitoringRuleOutput,
} from "./monitoring-rule-web-contract.js";
import {
  createActiveMovieAdditionBatch,
  movieAdditionBatchConfirmInput,
  movieAdditionBatchExecutionOutput,
  movieAdditionBatchReceiptInput,
  movieAdditionBatchReceiptOutput,
  movieAdditionBatchReviewOutput,
  matchesMovieAdditionBatchReview,
  matchesMovieAdditionBatchReceipts,
  type MovieAdditionBatchAccess,
} from "./active-movie-addition-batch.js";
import { movieAdditionBatchInput } from "./radarr-movie-addition-batch-contract.js";
import {
  createActiveSeriesAdditionBatch,
  seriesAdditionBatchConfirmInput,
  seriesAdditionBatchExecutionOutput,
  seriesAdditionBatchReceiptInput,
  seriesAdditionBatchReceiptOutput,
  seriesAdditionBatchReviewOutput,
  matchesSeriesAdditionBatchReview,
  matchesSeriesAdditionBatchReceipts,
  type SeriesAdditionBatchAccess,
} from "./active-series-addition-batch.js";
import { seriesAdditionBatchInput } from "./sonarr-series-addition-batch-contract.js";
import {
  createActiveEpisodeMonitoringBatch,
  episodeMonitoringBatchConfirmInput,
  episodeMonitoringBatchReceiptInput,
  episodeMonitoringBatchReviewOutput,
  episodeMonitoringBatchExecutionOutput,
  episodeMonitoringBatchReceiptOutput,
  matchesEpisodeMonitoringBatchReview,
  matchesEpisodeMonitoringBatchReceipts,
  type EpisodeMonitoringBatchAccess,
} from "./active-episode-monitoring-batch.js";
import { episodeMonitoringBatchInput } from "./sonarr-episode-monitoring-batch-contract.js";
import {
  createActiveMovieMonitoringBatch,
  movieMonitoringBatchConfirmInput,
  movieMonitoringBatchReceiptInput,
  movieMonitoringBatchReviewOutput,
  movieMonitoringBatchExecutionOutput,
  movieMonitoringBatchReceiptOutput,
  matchesMovieMonitoringBatchReview,
  matchesMovieMonitoringBatchReceipts,
  type MovieMonitoringBatchAccess,
} from "./active-movie-monitoring-batch.js";
import { movieMonitoringBatchInput } from "./radarr-movie-monitoring-batch-contract.js";

import {
  matchesPrivateRadarrCollections,
  privateRadarrCollectionsInput,
  privateRadarrCollectionsOutput,
} from "./private-radarr-collections.js";
import { createActiveEpisodeMonitoringExecution } from "./active-episode-monitoring-execution.js";
import {
  createActiveEpisodeMonitoringAccess,
  statusEpisodeMonitoringAccessInput,
  prepareEpisodeMonitoringAccessInput,
  confirmEpisodeMonitoringAccessInput,
} from "./active-episode-monitoring-access.js";
import {
  prepareEpisodeMonitoringUndoWebInput,
  executeEpisodeMonitoringUndoWebInput,
  episodeMonitoringHistoryWebInput,
  inspectEpisodeMonitoringWebInput,
  prepareEpisodeMonitoringWebInput,
  executeEpisodeMonitoringWebInput,
  readEpisodeMonitoringReceiptWebInput,
  reconcileEpisodeMonitoringReceiptWebInput,
  episodeMonitoringInspectionOutput,
  episodeMonitoringReviewOutput,
  episodeMonitoringExecutionOutput,
  episodeMonitoringReceiptOutput,
  episodeMonitoringUndoReviewOutput,
  episodeMonitoringHistoryOutput,
  matchesEpisodeMonitoringReview,
} from "./episode-monitoring-web-contract.js";
import {
  prepareEpisodeModeWebInput,
  executeEpisodeModeWebInput,
  cancelEpisodeModeWebInput,
  episodeModeReviewOutput,
  episodeModeExecutionOutput,
  episodeModeCancelOutput,
  matchesEpisodeModeReview,
  matchesEpisodeModeExecution,
} from "./episode-mode-web-contract.js";

import { createActiveSeriesMonitoringPolicyExecution } from "./active-series-monitoring-policy-execution.js";
import {
  createActiveSeriesMonitoringPolicyAccess,
  statusSeriesMonitoringPolicyAccessInput,
  prepareSeriesMonitoringPolicyAccessInput,
  confirmSeriesMonitoringPolicyAccessInput,
} from "./active-series-monitoring-policy-access.js";
import {
  prepareSeriesMonitoringPolicyUndoWebInput,
  executeSeriesMonitoringPolicyUndoWebInput,
  seriesMonitoringPolicyHistoryWebInput,
  inspectSeriesMonitoringPolicyWebInput,
  prepareSeriesMonitoringPolicyWebInput,
  executeSeriesMonitoringPolicyWebInput,
  readSeriesMonitoringPolicyReceiptWebInput,
  reconcileSeriesMonitoringPolicyReceiptWebInput,
  seriesMonitoringPolicyInspectionOutput,
  seriesMonitoringPolicyReviewOutput,
  seriesMonitoringPolicyExecutionOutput,
  seriesMonitoringPolicyReceiptOutput,
  seriesMonitoringPolicyUndoReviewOutput,
  seriesMonitoringPolicyHistoryOutput,
  matchesSeriesMonitoringPolicyReview,
} from "./series-monitoring-policy-web-contract.js";
import { createActiveSeasonMonitoringPolicyExecution } from "./active-season-monitoring-policy-execution.js";
import {
  createActiveSeasonMonitoringPolicyAccess,
  statusSeasonMonitoringPolicyAccessInput,
  prepareSeasonMonitoringPolicyAccessInput,
  confirmSeasonMonitoringPolicyAccessInput,
} from "./active-season-monitoring-policy-access.js";
import {
  prepareSeasonMonitoringPolicyUndoWebInput,
  executeSeasonMonitoringPolicyUndoWebInput,
  seasonMonitoringPolicyHistoryWebInput,
  inspectSeasonMonitoringPolicyWebInput,
  prepareSeasonMonitoringPolicyWebInput,
  executeSeasonMonitoringPolicyWebInput,
  readSeasonMonitoringPolicyReceiptWebInput,
  reconcileSeasonMonitoringPolicyReceiptWebInput,
  seasonMonitoringPolicyInspectionOutput,
  seasonMonitoringPolicyReviewOutput,
  seasonMonitoringPolicyExecutionOutput,
  seasonMonitoringPolicyReceiptOutput,
  seasonMonitoringPolicyUndoReviewOutput,
  seasonMonitoringPolicyHistoryOutput,
  matchesSeasonMonitoringPolicyReview,
} from "./season-monitoring-policy-web-contract.js";
import { createActiveMovieMonitoringExecution } from "./active-movie-monitoring-execution.js";
import {
  createActiveMovieMonitoringAccess,
  statusMovieMonitoringAccessInput,
  prepareMovieMonitoringAccessInput,
  confirmMovieMonitoringAccessInput,
} from "./active-movie-monitoring-access.js";
import {
  prepareMovieMonitoringUndoWebInput,
  movieMonitoringHistoryWebInput,
  inspectMovieMonitoringWebInput,
  prepareMovieMonitoringWebInput,
  executeMovieMonitoringWebInput,
  readMovieMonitoringReceiptWebInput,
  reconcileMovieMonitoringReceiptWebInput,
  movieMonitoringInspectionOutput,
  movieMonitoringReviewOutput,
  movieMonitoringExecutionOutput,
  movieMonitoringReceiptOutput,
  movieMonitoringUndoReviewOutput,
  movieMonitoringHistoryOutput,
  matchesMovieMonitoringReview,
} from "./movie-monitoring-web-contract.js";
import {
  privateSonarrSeriesPreparationInput,
  privateSonarrSeriesPreparationOutput,
} from "./private-sonarr-series-preparation.js";
import {
  privateSonarrLookupInput,
  privateSonarrLookupOutput,
} from "./private-sonarr-title-lookup.js";
import {
  createActiveSeriesAdditionExecution,
  prepareSeriesAdditionWebInput,
  executeSeriesAdditionWebInput,
  readSeriesAdditionReceiptWebInput,
  reconcileSeriesAdditionReceiptWebInput,
  seriesAdditionReviewOutput,
  seriesAdditionExecutionOutput,
  seriesAdditionReceiptOutput,
} from "./active-series-addition-execution.js";
import {
  createActiveSeriesAdditionAccess,
  statusSeriesAdditionAccessInput,
  prepareSeriesAdditionAccessInput,
  confirmSeriesAdditionAccessInput,
} from "./active-series-addition-access.js";
import {
  createActiveMovieAdditionExecution,
  prepareMovieAdditionWebInput,
  executeMovieAdditionWebInput,
  readMovieAdditionReceiptWebInput,
  reconcileMovieAdditionReceiptWebInput,
  movieAdditionReviewOutput,
  movieAdditionExecutionOutput,
  movieAdditionReceiptOutput,
} from "./active-movie-addition-execution.js";
import {
  createActiveMovieAdditionAccess,
  statusMovieAdditionAccessInput,
  prepareMovieAdditionAccessInput,
  confirmMovieAdditionAccessInput,
} from "./active-movie-addition-access.js";
import {
  privateRadarrMoviePreparationInput,
  privateRadarrMoviePreparationOutput,
} from "./private-radarr-movie-preparation.js";
import {
  privateRadarrLookupInput,
  privateRadarrLookupOutput,
} from "./private-radarr-title-lookup.js";
import { calendarNotificationCodes } from "@arrpilot/database";
import type { PrivateNotificationDelivery } from "../infrastructure/private-notification-delivery-file.js";
import { createPrivateMcpStatistics } from "./private-mcp-statistics.js";
import { createPrivateSystemHealth } from "./private-system-health.js";
import { createPrivateDownloadObservations } from "./private-download-observations.js";
import type { PublicWebhookSummary } from "./arr-webhook-hints.js";
import { createPrivateHealthHistory } from "./private-health-history.js";
import {
  privateWantedInput,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import {
  privateQueueInput,
  privateQueueOutput,
  matchesPrivateQueuePage,
} from "./private-arr-queue.js";
import {
  privateHistoryInput,
  privateHistoryOutput,
  matchesPrivateHistoryPage,
} from "./private-arr-history.js";
import {
  privateMediaEvidenceInput,
  privateMediaEvidenceOutput,
  matchesPrivateMediaEvidence,
} from "./private-arr-media-evidence.js";
import {
  privateReleaseSearchInput,
  productionReleaseSearchInput,
  privateReleasePageOutput,
  matchesPrivateReleasePage,
} from "./private-arr-release-search.js";
import {
  privateWebRadarrPageInput,
  privateSingleCataloguePageOutput,
} from "./local-mcp-private-catalogue-page.js";
import {
  createPrivatePersonalMediaPreference,
  privatePersonalMediaPreferenceWebInput,
} from "./private-personal-media-preference.js";
import {
  createActiveTargetedAccess,
  prepareTargetedAccessInput,
  confirmTargetedAccessInput,
} from "./active-arr-targeted-access.js";
import {
  createTargetedSearchExecution,
  targetedSearchExecuteQuery,
} from "./active-arr-targeted-search-execution.js";
import {
  createTargetedSearchBatchExecution,
  targetedBatchExecuteQuery,
} from "./active-arr-targeted-batch-execution.js";
import {
  createCommandMigrationReview,
  readCommandGateInput,
  prepareCommandGateInput,
  confirmCommandGateInput,
} from "./command-migration-review.js";
import {
  createScheduledSearchDraftReview,
  prepareScheduledDraftInput,
  saveScheduledDraftInput,
  listScheduledDraftInput,
  readScheduledDraftInput,
  cancelScheduledDraftInput,
} from "./scheduled-search-draft-review.js";
import {
  createSchedulerRuleReview,
  prepareSchedulerRuleInput,
  confirmSchedulerRuleInput,
  listSchedulerRuleInput,
  cancelSchedulerRuleInput,
  listSchedulerMaintenanceInput,
  createSchedulerMaintenanceInput,
  cancelSchedulerMaintenanceInput,
} from "./scheduled-search-rule-review.js";
import { createPrivateCommandReconciliation } from "./private-command-reconciliation.js";
import { createPrivateCommandObservation } from "./private-command-observation.js";
import { privateCommandStatusInput } from "./private-command-status.js";
import {
  commandJournalCursor,
  commandJournalOperation,
  commandJournalSummaryDays,
  createPrivateCommandJournal,
} from "./private-command-journal.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase, CommandTarget } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import {
  createPrivateRead,
  createPrivateArrDraftInspection,
} from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedArrFixtureReferences,
} from "./verified-arr-status.js";

type Store = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Options = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
const draftId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const targetedSearchExecuteInput = z
  .strictObject({
    action: z.literal("targeted-search-execute"),
    draftId,
    query: targetedSearchExecuteQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const activeArrInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("targeted-access-status"), draftId }),
  z.strictObject({ action: z.literal("movie-addition-availability"), draftId }),
  z.strictObject({
    action: z.literal("series-addition-availability"),
    draftId,
  }),
  z.strictObject({ action: z.literal("calendar-subscriptions-list") }),
  z.strictObject({
    action: z.literal("calendar-subscription-issue"),
    query: activeCalendarSubscriptionSelection,
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("calendar-subscription-rotate"),
    id: z.string().regex(idPattern),
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("calendar-subscription-revoke"),
    id: z.string().regex(idPattern),
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("calendar-overview"),
    query: privateMixedAgendaRequest,
  }),
  z
    .strictObject({
      action: z.literal("season-calendar"),
      draftId,
      seriesId: z.int().positive().max(2147483647),
      selection: z.string().regex(/^\d{13}[.][a-f0-9]{64}$/u),
      query: privateWebSeasonCalendarQuery,
    })
    .refine((v) => v.draftId === v.query.source),
  z.strictObject({
    action: z.literal("watch-calendar"),
    query: privateWatchCalendarInput,
  }),
  z.strictObject({
    action: z.literal("grouped-calendar"),
    query: privateGroupedCalendarInput,
  }),
  z.strictObject({
    action: z.literal("personal-calendar"),
    query: privatePersonalCalendarInput,
  }),
  z.strictObject({
    action: z.literal("calendar-export"),
    query: privateMixedAgendaRequest,
  }),
  z.strictObject({
    action: z.literal("notification-overview"),
    query: notificationOverviewInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-notices"),
    query: qualityGoalNoticeListInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-mark-notice"),
    query: qualityGoalNoticeMarkInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-notice-preference"),
    query: qualityGoalReadInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-set-notice-preference"),
    query: qualityGoalNoticePreferenceInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-schedule"),
    query: qualityGoalReadInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-configure-schedule"),
    query: qualityGoalScheduleInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-headers"),
    query: qualityGoalHeadersInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-preview-group"),
    query: qualityGoalGroupReference,
  }),
  z.strictObject({
    action: z.literal("quality-goal-create"),
    query: qualityGoalCreateInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-list"),
    query: qualityGoalListInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-read"),
    query: qualityGoalReadInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-refresh"),
    query: qualityGoalRefreshInput,
  }),
  z.strictObject({
    action: z.literal("quality-goal-manage"),
    query: qualityGoalManageInput,
  }),
  ...dashboardLayoutInput.options,
  ...releaseGrabAccessInput.options,
  z
    .strictObject({
      action: z.literal("release-grab-execute"),
      draftId,
      query: releaseGrabConfirmInput,
    })
    .refine((value) => value.draftId === value.query.source),
  z.strictObject({ action: z.literal("test"), draftId }),
  z.strictObject({
    action: z.literal("activate"),
    draftId,
    proof: z.string().regex(/^\d{13}\.[0-9a-f]{64}$/u),
  }),
  z.strictObject({ action: z.literal("read"), draftId }),
  z.strictObject({
    action: z.literal("watch-read"),
    draftId,
    target: watchReadInput.shape.target,
  }),
  z.strictObject({
    action: z.literal("watch-save"),
    draftId,
    target: watchWriteInput.shape.target,
    status: watchWriteInput.shape.status,
    expectedVersion: watchWriteInput.shape.expectedVersion,
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("watch-series"),
    draftId,
    canonicalId: watchSeriesInput.shape.canonicalId,
    includeSpecials: watchSeriesInput.shape.includeSpecials,
    page: watchSeriesInput.shape.page,
    episodeFilter: watchSeriesInput.shape.episodeFilter,
  }),
  z.strictObject({ action: z.literal("taste-read"), draftId }),
  z.strictObject({
    action: z.literal("lists-read"),
    draftId,
    operation: libraryListReadInput.shape.operation,
  }),
  z.strictObject({
    action: z.literal("lists-presence"),
    draftId,
    listId: libraryListPresenceInput.shape.listId,
    page: libraryListPresenceInput.shape.page,
  }),
  z.strictObject({
    action: z.literal("lists-save"),
    draftId,
    operation: libraryListWriteInput.shape.operation,
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("taste-save"),
    draftId,
    expectedVersion: privateLibraryTasteWriteInput.shape.expectedVersion,
    preference: privateLibraryTasteWriteInput.shape.preference,
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("taste-candidates"),
    draftId,
    fileState: privateLibraryCandidatesInput.shape.fileState,
    page: privateLibraryCandidatesInput.shape.page,
  }),

  z.strictObject({ action: z.literal("library-statistics"), draftId }),
  z.strictObject({
    action: z.literal("library-recently-added"),
    source: privateRecentlyAddedInput.shape.source,
    days: privateRecentlyAddedInput.shape.days,
    page: privateRecentlyAddedInput.shape.page,
  }),
  z.strictObject({ action: z.literal("notification-delivery-list") }),
  z.strictObject({
    action: z.literal("notification-delivery-approve"),
    routeId: z.uuidv4(),
    routeDigest: z.string().regex(/^[0-9a-f]{64}$/u),
  }),
  z.strictObject({
    action: z.literal("notification-delivery-test"),
    routeId: z.uuidv4(),
    routeDigest: z.string().regex(/^[0-9a-f]{64}$/u),
  }),
  z.strictObject({
    action: z.literal("notification-delivery-disable"),
    routeId: z.uuidv4(),
  }),

  z.strictObject({
    action: z.literal("notification-mark"),
    draftId,
    eventId: z.uuidv4(),
  }),
  z.strictObject({
    action: z.literal("notification-preference"),
    draftId,
    category: z.enum(["health", "version", "calendar"]),
    mode: z.enum(["individual", "daily", "weekly", "none"]),
  }),

  z
    .strictObject({
      action: z.literal("calendar-notification-preference"),
      draftId,
      code: z.enum(calendarNotificationCodes),
      channel: z.enum(["internal", "smtp", "webhook"]),
      mode: z.enum(["inherit", "individual", "daily", "weekly", "none"]),
    })
    .refine((v) => v.mode !== "inherit" || v.channel === "internal"),

  z.strictObject({
    action: z.literal("download-notification-preference"),
    draftId,
    channel: z.enum(["internal", "smtp", "webhook"]),
    mode: z.enum(["individual", "daily", "weekly", "none"]),
  }),
  z.strictObject({
    action: z.literal("source-notification-inbox"),
    draftId,
    category: scopedNotificationCategory,
    days: scopedNotificationDays,
    page: scopedNotificationPage,
  }),
  z.strictObject({ action: z.literal("source-diagnostics"), draftId }),
  z.strictObject({
    action: z.literal("diagnostic-report"),
    draftId,
    days: privateDiagnosticReportInput.shape.days,
  }),
  z.strictObject({
    action: z.literal("library-search"),
    query: privateLibrarySearchInput,
    exportFormat: z.literal("csv").optional(),
  }),
  z.strictObject({
    action: z.literal("library-media-versions"),
    sources: privateMediaVersionsInput.shape.sources,
    kind: privateMediaVersionsInput.shape.kind,
    canonicalId: privateMediaVersionsInput.shape.canonicalId,
    page: privateMediaVersionsInput.shape.page,
  }),
  z.strictObject({
    action: z.literal("library-overview"),
    sources: privateLibraryOverviewInput.shape.sources,
    page: privateLibraryOverviewInput.shape.page,
    filterKind: privateLibraryOverviewInput.shape.filterKind,
    duplicatesOnly: privateLibraryOverviewInput.shape.duplicatesOnly,
  }),
  z.strictObject({
    action: z.literal("source-diagnostics-group"),
    sources: privateSourceDiagnosticsGroupInput.shape.sources,
  }),
  z.strictObject({
    action: z.literal("source-incidents"),
    draftId,
    filter: privateSourceIncidentFilter.optional(),
    days: z
      .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
      .default(30),
  }),
  z.strictObject({
    action: z.literal("acknowledge-incident"),
    draftId,
    incidentId: z.uuidv4(),
    confirmedByUser: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("download-observations"),
    draftId,
    days: z.union([z.literal(1), z.literal(7)]).default(1),
  }),
  z.strictObject({
    action: z.literal("library-growth"),
    draftId,
    months: z.literal([1, 3, 12, 24]).default(3),
    page: z.int().min(1).max(37).default(1),
  }),
  z.strictObject({
    action: z.literal("health-history"),
    draftId,
    days: z
      .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
      .default(1),
    trendPage: z.int().min(1).max(13).optional(),
  }),
  z.strictObject({
    action: z.literal("command-status"),
    draftId,
    operationId: privateCommandStatusInput.shape.operationId,
  }),
  z.strictObject({
    action: z.literal("command-reconcile"),
    draftId,
    operationId: privateCommandStatusInput.shape.operationId,
  }),
  z.strictObject({
    action: z.literal("journal"),
    draftId,
    after: commandJournalCursor.optional(),
    operation: commandJournalOperation.optional(),
    summaryDays: commandJournalSummaryDays.optional(),
  }),
  readCommandGateInput,
  prepareCommandGateInput,
  confirmCommandGateInput,
  prepareScheduledDraftInput,
  saveScheduledDraftInput,
  listScheduledDraftInput,
  readScheduledDraftInput,
  cancelScheduledDraftInput,
  prepareSchedulerRuleInput,
  confirmSchedulerRuleInput,
  listSchedulerRuleInput,
  cancelSchedulerRuleInput,
  listSchedulerMaintenanceInput,
  createSchedulerMaintenanceInput,
  cancelSchedulerMaintenanceInput,
  prepareTargetedAccessInput,
  confirmTargetedAccessInput,
  statusMovieAdditionAccessInput,
  prepareMovieAdditionAccessInput,
  confirmMovieAdditionAccessInput,
  prepareMovieAdditionWebInput,
  executeMovieAdditionWebInput,
  readMovieAdditionReceiptWebInput,
  reconcileMovieAdditionReceiptWebInput,
  z.strictObject({
    action: z.literal("movie-addition-batch-prepare"),
    query: movieAdditionBatchInput,
  }),
  z.strictObject({
    action: z.literal("movie-addition-batch-confirm"),
    query: movieAdditionBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("movie-addition-batch-cancel"),
    query: movieAdditionBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("movie-addition-batch-receipts"),
    query: movieAdditionBatchReceiptInput,
  }),
  z.strictObject({
    action: z.literal("series-addition-batch-prepare"),
    query: seriesAdditionBatchInput,
  }),
  z.strictObject({
    action: z.literal("series-addition-batch-confirm"),
    query: seriesAdditionBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("series-addition-batch-cancel"),
    query: seriesAdditionBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("series-addition-batch-receipts"),
    query: seriesAdditionBatchReceiptInput,
  }),
  z.strictObject({
    action: z.literal("episode-monitoring-batch-prepare"),
    query: episodeMonitoringBatchInput,
  }),
  z.strictObject({
    action: z.literal("episode-monitoring-batch-confirm"),
    query: episodeMonitoringBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("episode-monitoring-batch-cancel"),
    query: episodeMonitoringBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("episode-monitoring-batch-receipts"),
    query: episodeMonitoringBatchReceiptInput,
  }),
  z.strictObject({
    action: z.literal("movie-monitoring-batch-prepare"),
    draftId: draftId.optional(),
    query: movieMonitoringBatchInput,
  }),
  z.strictObject({
    action: z.literal("movie-monitoring-batch-confirm"),
    draftId: draftId.optional(),
    query: movieMonitoringBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("movie-monitoring-batch-cancel"),
    draftId: draftId.optional(),
    query: movieMonitoringBatchConfirmInput,
  }),
  z.strictObject({
    action: z.literal("movie-monitoring-batch-receipts"),
    draftId: draftId.optional(),
    query: movieMonitoringBatchReceiptInput,
  }),
  statusSeriesAdditionAccessInput,
  prepareSeriesAdditionAccessInput,
  confirmSeriesAdditionAccessInput,
  prepareSeriesAdditionWebInput,
  executeSeriesAdditionWebInput,
  readSeriesAdditionReceiptWebInput,
  reconcileSeriesAdditionReceiptWebInput,
  statusEpisodeMonitoringAccessInput,
  prepareEpisodeMonitoringAccessInput,
  confirmEpisodeMonitoringAccessInput,
  prepareEpisodeMonitoringUndoWebInput,
  executeEpisodeMonitoringUndoWebInput,
  episodeMonitoringHistoryWebInput,
  inspectEpisodeMonitoringWebInput,
  prepareEpisodeMonitoringWebInput,
  executeEpisodeMonitoringWebInput,
  readEpisodeMonitoringReceiptWebInput,
  reconcileEpisodeMonitoringReceiptWebInput,
  prepareEpisodeModeWebInput,
  executeEpisodeModeWebInput,
  cancelEpisodeModeWebInput,
  monitoringRuleWebInput,
  statusSeriesMonitoringPolicyAccessInput,
  prepareSeriesMonitoringPolicyAccessInput,
  confirmSeriesMonitoringPolicyAccessInput,
  prepareSeriesMonitoringPolicyUndoWebInput,
  executeSeriesMonitoringPolicyUndoWebInput,
  seriesMonitoringPolicyHistoryWebInput,
  inspectSeriesMonitoringPolicyWebInput,
  prepareSeriesMonitoringPolicyWebInput,
  executeSeriesMonitoringPolicyWebInput,
  readSeriesMonitoringPolicyReceiptWebInput,
  reconcileSeriesMonitoringPolicyReceiptWebInput,
  statusSeasonMonitoringPolicyAccessInput,
  prepareSeasonMonitoringPolicyAccessInput,
  confirmSeasonMonitoringPolicyAccessInput,
  prepareSeasonMonitoringPolicyUndoWebInput,
  executeSeasonMonitoringPolicyUndoWebInput,
  seasonMonitoringPolicyHistoryWebInput,
  inspectSeasonMonitoringPolicyWebInput,
  prepareSeasonMonitoringPolicyWebInput,
  executeSeasonMonitoringPolicyWebInput,
  readSeasonMonitoringPolicyReceiptWebInput,
  reconcileSeasonMonitoringPolicyReceiptWebInput,
  statusMovieMonitoringAccessInput,
  prepareMovieMonitoringAccessInput,
  confirmMovieMonitoringAccessInput,
  prepareMovieMonitoringUndoWebInput,
  movieMonitoringHistoryWebInput,
  inspectMovieMonitoringWebInput,
  prepareMovieMonitoringWebInput,
  executeMovieMonitoringWebInput,
  readMovieMonitoringReceiptWebInput,
  reconcileMovieMonitoringReceiptWebInput,
  targetedSearchExecuteInput,
  z
    .strictObject({
      action: z.literal("targeted-batch-execute"),
      draftId,
      query: targetedBatchExecuteQuery,
    })
    .refine((v) => v.draftId === v.query.source),
  z.strictObject({ action: z.literal("disable"), draftId }),
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("system-health") }),
  z.strictObject({
    action: z.literal("system-mcp-statistics"),
    days: z
      .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
      .default(7),
  }),
]);
// Dedicated read-only active route. The operation and source are explicit;
// never try draft credentials after a live binding fails.
export const activeArrReviewInput = z
  .discriminatedUnion("review", [
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("wanted"),
      query: privateWantedInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("quality"),
      query: privateQualityProfileInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("queue"),
      query: privateQueueInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("history"),
      query: privateHistoryInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("download-diagnostics"),
      query: privateDownloadDiagnosticsInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("media-evidence"),
      query: privateMediaEvidenceInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("media-diagnostics"),
      query: privateMediaDiagnosticsInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("releases"),
      query: privateReleaseSearchInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("radarr-collections"),
      query: privateRadarrCollectionsInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("radarr-lookup"),
      query: privateRadarrLookupInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("sonarr-lookup"),
      query: privateSonarrLookupInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("radarr-prepare-addition"),
      query: privateRadarrMoviePreparationInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("sonarr-prepare-addition"),
      query: privateSonarrSeriesPreparationInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("monitoring-summary"),
      query: privateMonitoringSummaryInput,
    }),
    z.strictObject({
      action: z.literal("review"),
      draftId,
      review: z.literal("radarr-page"),
      query: privateWebRadarrPageInput,
    }),
  ])
  .refine((value) => value.draftId === value.query.source);

type ActiveReview = z.infer<typeof activeArrReviewInput>;

export function activeArrBindingStore({
  store,
  approval,
}: {
  store: Store;
  approval: Options["approval"];
}): Store {
  return {
    ...store,
    readPrivateArrDraftBinding: (actor, id, url, digest, open, customRead) => {
      const pin = typeof id === "string" ? approval.find(id) : null;
      return pin
        ? store.readActiveArrBinding(
            actor,
            id,
            url,
            pin.address,
            digest,
            open,
            ...(customRead ? ([customRead] as const) : []),
          )
        : Promise.resolve(null);
    },
    readApprovedArrDraftKey: (
      actor,
      id,
      url,
      digest,
      open,
      revision,
      customRead,
    ) => {
      const pin = typeof id === "string" ? approval.find(id) : null;
      return pin
        ? store.readActiveArrKey(
            actor,
            id,
            url,
            pin.address,
            digest,
            open,
            revision,
            ...(customRead ? ([customRead] as const) : []),
          )
        : Promise.resolve(null);
    },
  };
}
/** Separate from the disabled-draft kit. Active reads always require current
 * permission and matching mounted approval, with the verified TLS channel. */
export function createActiveArrConnections(
  options: Omit<Options, "store"> & {
    store: Store;
    /** Explicit local qualification opt-in; production callers omit it. */
    releaseGrabQualified?: () => boolean;
    releaseGrabFingerprints?: NonNullable<
      Parameters<typeof createActiveReleaseGrabWorkflow>[0]["fingerprints"]
    >;
    releaseGrabConnect?: NonNullable<
      Parameters<typeof createActiveReleaseGrabWorkflow>[0]["connect"]
    >;
    schedulerAvailable?: () => boolean;
    monitoringAutomationAvailable?: () => boolean;
    qualityGoalSchedulerAvailable?: () => boolean;
    productionSingleFilmGoals?: boolean;
    productionMultiFilmGoals?: boolean;
    productionSeriesAggregateGoalSchedules?: boolean;
    productionSeriesAggregateGoals?: boolean;
    productionSeriesGoals?: boolean;
    productionNamedFilmGoals?: boolean;
    productionNamedGoalSchedules?: boolean;
    productionMultiFilmGoalSchedules?: boolean;
    productionStoredObservationProof?: boolean;
    productionMetadataReviews?: boolean;
    productionReleaseReviews?: boolean;
    productionNativeAdditions?: boolean;
    productionNativeMonitoring?: boolean;
    productionNativeGroupMonitoring?: boolean;
    productionNativePolicyMonitoring?: boolean;
    productionTargetedSearch?: boolean;
    productionNativeReleaseGrab?: boolean;
    monitoringQualityCutoffAvailable?: () => boolean;
    systemHealthRuntime?: Parameters<typeof createPrivateSystemHealth>[1];
    notificationDeliveryConfig?: () => Promise<PrivateNotificationDelivery>;
    readWebhookSummary?: (
      actor: string,
      source: string,
    ) => Promise<
      | ({ state: "waiting" } | ({ state: "observed" } & PublicWebhookSummary))
      | null
    >;
    commandConnect?: NonNullable<
      Parameters<typeof createTargetedSearchExecution>[0]["commandConnect"]
    >;
    movieConnect?: NonNullable<
      Parameters<typeof createActiveMovieAdditionExecution>[0]["movieConnect"]
    >;
    seriesConnect?: NonNullable<
      Parameters<typeof createActiveSeriesAdditionExecution>[0]["seriesConnect"]
    >;
    monitorConnect?: NonNullable<
      Parameters<
        typeof createActiveEpisodeMonitoringExecution
      >[0]["monitorConnect"]
    >;
    seriesPolicyConnect?: NonNullable<
      Parameters<
        typeof createActiveSeriesMonitoringPolicyExecution
      >[0]["monitorConnect"]
    >;
    seasonPolicyConnect?: NonNullable<
      Parameters<
        typeof createActiveSeasonMonitoringPolicyExecution
      >[0]["monitorConnect"]
    >;
    movieMonitorConnect?: NonNullable<
      Parameters<
        typeof createActiveMovieMonitoringExecution
      >[0]["monitorConnect"]
    >;
  },
) {
  const { store, approval } = options;
  const monitoringRules = createActiveMonitoringRuleReview({
    ...options,
    nativeQualified: () => options.monitoringAutomationAvailable?.() === true,
    qualityCutoffQualified: () =>
      options.monitoringQualityCutoffAvailable?.() === true,
  });
  const withDraft = createPrivateRead(options);
  const journal = createPrivateCommandJournal(store);
  const healthHistory = createPrivateHealthHistory(store);
  const mcpStatistics = createPrivateMcpStatistics(store);
  const systemHealth = options.systemHealthRuntime
    ? createPrivateSystemHealth(store, options.systemHealthRuntime)
    : undefined;
  const downloadObservations = createPrivateDownloadObservations(store);
  const libraryGrowth = createPrivateLibraryGrowth(store);
  const sourceDiagnostics = createPrivateSourceDiagnostics(store);
  const diagnosticReport = createPrivateDiagnosticReport(store);
  const sourceDiagnosticsGroup = createPrivateSourceDiagnosticsGroup(store);
  const sourceIncidents = createPrivateSourceIncidents(store);
  const withActiveObservation = createPrivateRead({
    ...options,
    store: activeArrBindingStore(options),
  });
  const readStoredObservation = async <T>(
    actor: string,
    source: string,
    p: Permission,
    observe: () => Promise<T | null>,
  ): Promise<T | null> => {
    if (!options.productionStoredObservationProof) return observe();
    // Capture the active pin, role/assignment and grant revision before and after the
    // stored projection. No native read or credential transmission is performed.
    const result = await withActiveObservation(
      actor,
      source,
      p,
      async (_read, _target, permit) =>
        (await permit.canContinue()) ? observe() : null,
    );
    return result.state === "available" ? result.value : null;
  };
  const targetedAccess = createActiveTargetedAccess(options);
  const movieAdditionAccess = createActiveMovieAdditionAccess(options);
  const movieAddition = createActiveMovieAdditionExecution(options);
  const movieAdditionBatch = createActiveMovieAdditionBatch(movieAddition);
  // Sonarr 4.0.20.3014 exact unmonitored addition qualified by the isolated
  // native compatibility proof. The underlying ledger and live reader enforce
  // that pinned version; no monitored mode inherits this qualification.
  const seriesOptions = { ...options, nativeQualified: () => true };
  const seriesAdditionAccess = createActiveSeriesAdditionAccess(seriesOptions);
  const seriesAddition = createActiveSeriesAdditionExecution(seriesOptions);
  const seriesAdditionBatch = createActiveSeriesAdditionBatch(seriesAddition);
  // Pinned native proof in #667: exact episode flags only, no series activation,
  // season/future changes or search; the separate binding/version guard applies.
  const episodeMonitorAccess =
    createActiveEpisodeMonitoringAccess(seriesOptions);
  const episodeMonitor = createActiveEpisodeMonitoringExecution(seriesOptions);
  // Pinned independent global/future policy proof. This separate grant and
  // transport never inherit episode-monitoring authority.
  const seriesPolicyOptions = {
    store,
    approval,
    openEnvelope: options.openEnvelope,
    ...(options.connect ? { connect: options.connect } : {}),
    ...(options.seriesPolicyConnect
      ? { monitorConnect: options.seriesPolicyConnect }
      : {}),
    nativeQualified: () =>
      options.productionNativeMonitoring === undefined ||
      options.productionNativePolicyMonitoring === true,
  };
  const seriesPolicyMonitorAccess =
    createActiveSeriesMonitoringPolicyAccess(seriesPolicyOptions);
  const seriesPolicyMonitor =
    createActiveSeriesMonitoringPolicyExecution(seriesPolicyOptions);
  // Independent pinned season flag contract; never inherit global/episode authority.
  const seasonPolicyOptions = {
    store,
    approval,
    openEnvelope: options.openEnvelope,
    ...(options.connect ? { connect: options.connect } : {}),
    ...(options.seasonPolicyConnect
      ? { monitorConnect: options.seasonPolicyConnect }
      : {}),
    nativeQualified: () =>
      options.productionNativeMonitoring === undefined ||
      options.productionNativePolicyMonitoring === true,
  };
  const seasonPolicyMonitorAccess =
    createActiveSeasonMonitoringPolicyAccess(seasonPolicyOptions);
  const seasonPolicyMonitor =
    createActiveSeasonMonitoringPolicyExecution(seasonPolicyOptions);
  // The pinned Radarr native proof verifies just the exact movie editor PUT,
  // not collection monitoring, search, or other movie operations.
  const movieMonitorOptions = {
    store,
    approval,
    openEnvelope: options.openEnvelope,
    ...(options.connect ? { connect: options.connect } : {}),
    ...(options.movieMonitorConnect
      ? { monitorConnect: options.movieMonitorConnect }
      : {}),
    nativeQualified: () => true,
  };
  const movieMonitorAccess =
    createActiveMovieMonitoringAccess(movieMonitorOptions);
  const movieMonitor =
    createActiveMovieMonitoringExecution(movieMonitorOptions);
  const episodeMonitoringBatch =
    createActiveEpisodeMonitoringBatch(episodeMonitor);
  const movieMonitoringBatch = createActiveMovieMonitoringBatch(movieMonitor);
  const gateReview = createCommandMigrationReview(store);
  const commandStatus = createPrivateCommandObservation(
    { ...options, store: activeArrBindingStore(options) },
    store,
    options.releaseGrabFingerprints,
  );
  const reconcile = createPrivateCommandReconciliation({
    ...options,
    observe: commandStatus,
  });
  const proofKey = randomBytes(32),
    ttl = 5 * 60_000;
  const proofs = new Map<
    string,
    { actor: string; scope: string; id: string }
  >();
  const clearSourceProofs = (id: string) => {
    movieAddition.clearSource(id);
    movieAdditionBatch.clearSource(id);
    seriesAddition.clearSource(id);
    seriesAdditionBatch.clearSource(id);
    episodeMonitor.clearSource(id);
    seriesPolicyMonitor.clearSource(id);
    seasonPolicyMonitor.clearSource(id);
    movieMonitor.clearSource(id);
    episodeMonitoringBatch.clearSource(id);
    movieMonitoringBatch.clearSource(id);
    for (const [token, value] of proofs)
      if (value.id === id) proofs.delete(token);
  };
  const dashboard = createPrivateDashboardLayout(store);
  const recentlyAdded = createPrivateRecentlyAdded({
    ...options,
    store: activeArrBindingStore(options),
  });
  const librarySearch = createPrivateLibrarySearch({
    ...options,
    store: activeArrBindingStore(options),
  });
  const mediaVersions = createPrivateMediaVersions({
    ...options,
    store: activeArrBindingStore(options),
  });
  const overview = createPrivateLibraryOverview({
    ...options,
    store: activeArrBindingStore(options),
  });
  const notificationOverview = createPrivateNotificationOverview(options.store);
  const qualityGoals = createPrivateLibraryQualityGoals({
    ...options,
    store: activeArrBindingStore(options),
  });
  const watch = createPrivateLibraryWatch({
    ...options,
    store: activeArrBindingStore(options),
  });
  const lists = createPrivateLibraryLists({
    ...options,
    store: activeArrBindingStore(options),
  });
  const taste = createPrivateLibraryTaste({
    ...options,
    store: activeArrBindingStore(options),
  });
  const watchCalendar = createActiveWatchCalendar({
    ...options,
    store: activeArrBindingStore(options),
  });
  const personalCalendar = createActivePersonalCalendar({
    ...options,
    store: activeArrBindingStore(options),
  });
  const preference = createPrivatePersonalMediaPreference({
    ...options,
    store: activeArrBindingStore(options),
  });
  const activeReader = createPrivateArrDraftInspection(
    { ...options, store: activeArrBindingStore(options) },
    "private-web",
    {
      streamRadarr: true,
      releaseGrabStaging: options.releaseGrabQualified !== undefined,
    },
  );
  const calendarSubscriptions = createActiveCalendarSubscriptions(
    store,
    activeReader,
  );
  const productionGrabReviews = createProductionReleaseGrabReviewAuthority();
  async function currentProductionGrabGrant(
    actor: string,
    token: string,
    source: string,
    permission: Permission,
  ) {
    if (
      options.productionNativeReleaseGrab !== true ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return null;
    const digest = readWebSessionDigest(token);
    if (!digest) return null;
    try {
      const custom = customCommandWebProof(
        permission.customRead,
        "web",
        "release-grab",
        digest,
      );
      if (custom === null) return null;
      const access = await store.readReleaseGrabAccess(
        actor,
        source,
        digest,
        ...(custom ? ([custom] as const) : []),
      );
      return access?.enabled &&
        !access.writeHeld &&
        access.writeEpoch &&
        !permission.signal.aborted &&
        (await permission.stillSignedIn())
        ? { epoch: access.writeEpoch, activationId: access.activationId }
        : null;
    } finally {
      digest.fill(0);
    }
  }
  const releaseGrabAccess = options.releaseGrabQualified
    ? createActiveReleaseGrabAccess({
        store,
        approval,
        openEnvelope: options.openEnvelope,
        nativeQualified: options.releaseGrabQualified,
      })
    : undefined;
  const releaseGrabWorkflow = options.releaseGrabQualified
    ? createActiveReleaseGrabWorkflow({
        store,
        inspection: activeReader,
        approval,
        openEnvelope: options.openEnvelope,
        nativeQualified: options.releaseGrabQualified,
        ...(options.releaseGrabFingerprints
          ? { fingerprints: options.releaseGrabFingerprints }
          : {}),
        ...(options.releaseGrabConnect
          ? { connect: options.releaseGrabConnect }
          : {}),
      })
    : undefined;
  const schedulerRules = createSchedulerRuleReview(
    store,
    activeReader.inspectQualityProfiles,
    options.schedulerAvailable ?? (() => false),
  );
  const scheduledDrafts = createScheduledSearchDraftReview(
    store,
    activeReader.inspectQualityProfiles,
    async (actor, id) => {
      const pin = approval.find(id);
      if (!pin) return null;
      const digest = Buffer.from(pin.keySha256, "hex");
      try {
        const binding = await store.readActiveArrBinding(
          actor,
          id,
          pin.baseUrl,
          pin.address,
          digest,
          options.openEnvelope,
        );
        return binding?.revision ?? null;
      } finally {
        digest.fill(0);
      }
    },
  );
  const executeTargeted = createTargetedSearchExecution({
    approval,
    store,
    openEnvelope: options.openEnvelope,
    inspectWanted: activeReader.inspectWanted,
    ...(options.commandConnect
      ? { commandConnect: options.commandConnect }
      : {}),
  });
  const executeBatch = createTargetedSearchBatchExecution({
    approval,
    store,
    openEnvelope: options.openEnvelope,
    inspectWanted: activeReader.inspectWanted,
    ...(options.commandConnect
      ? { commandConnect: options.commandConnect }
      : {}),
  });
  async function reviewActive(
    actor: string,
    scope: string,
    input: ActiveReview,
    permission: Permission,
    bindingRevision: string,
  ) {
    const denied = { state: "denied" } as const;
    if (!activeArrReviewInput.safeParse(input).success) return denied;
    const scoped = {
      ...permission,
      selectionScope: scope,
      ...(!permission.customRead ||
      permission.customRead.permissions.includes("preferences:read")
        ? { planPreferences: true as const }
        : {}),
    };
    // All these readers are constructed with activeArrBindingStore, which
    // verifies the current activation, grant, mounted address and key. Each
    // validates admission again before returning; do not fall back to drafts.
    switch (input.review) {
      case "wanted": {
        const writeAccess =
          input.query.targetedSearch && !permission.customRead
            ? await store.readTargetedSearchAccess(actor, input.draftId)
            : null;
        let customEpoch: string | undefined;
        if (input.query.targetedSearch && permission.customRead) {
          const custom = customCommandWebProof(
              permission.customRead,
              "web",
              "targeted-search",
            ),
            pin = approval.find(input.draftId);
          if (custom && pin) {
            const digest = Buffer.from(pin.keySha256, "hex");
            try {
              customEpoch = (
                await store.readActiveArrWriteBinding(
                  actor,
                  input.draftId,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  options.openEnvelope,
                  custom,
                )
              )?.writeEpoch;
            } finally {
              digest.fill(0);
            }
          }
        }

        // Production must never present a launchable review until the current
        // source-specific native approval is observed. Legacy consultative
        // previews remain available in the isolated flow.
        if (
          options.productionTargetedSearch === true &&
          input.query.targetedSearch &&
          !customEpoch &&
          !(
            writeAccess?.enabled &&
            writeAccess.revision === bindingRevision &&
            writeAccess.writeEpoch
          )
        )
          return denied;

        const out = privateWantedOutput.safeParse(
          await activeReader.inspectWanted(actor, input.query, {
            ...scoped,
            ...(customEpoch
              ? { planWriteEpoch: customEpoch }
              : writeAccess?.enabled &&
                  writeAccess.revision === bindingRevision &&
                  writeAccess.writeEpoch
                ? { planWriteEpoch: writeAccess.writeEpoch }
                : {}),
          }),
        );
        if (!out.success || !matchesPrivateWantedPage(out.data, input.query))
          return denied;
        if (out.data.state !== "observed")
          return { state: "review" as const, result: out.data };
        const targets = out.data.rows.flatMap<CommandTarget>(({ media: m }) =>
          m.kind === "movie"
            ? m.tmdbId === undefined
              ? []
              : [
                  {
                    kind: "film" as const,
                    movieId: m.movieId,
                    tmdbId: m.tmdbId,
                  },
                ]
            : m.episodeNumber === 0
              ? []
              : [
                  {
                    kind: "episode" as const,
                    seriesId: m.seriesId,
                    episodeId: m.episodeId,
                    seasonNumber: m.seasonNumber,
                    episodeNumber: m.episodeNumber,
                  },
                ],
        );
        const local = await store.runPersonalMediaPreference(
          actor,
          "page",
          {
            source: input.draftId,
            revision: bindingRevision,
            targets,
          },
          ...customPreferenceReadArgs(permission.customRead),
        );
        const personalPreferences =
          local.state === "page" &&
          local.entries.length === targets.length &&
          local.entries.every(
            (e, i) => JSON.stringify(e.target) === JSON.stringify(targets[i]),
          )
            ? { state: "observed" as const, entries: local.entries }
            : { state: "unavailable" as const };
        return {
          state: "review" as const,
          result: { ...out.data, personalPreferences },
        };
      }
      case "quality": {
        const out = privateQualityProfileOutput.safeParse(
          await activeReader.inspectQualityProfiles(actor, input.query, scoped),
        );
        return out.success &&
          matchesPrivateQualityProfile(out.data, input.query)
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "queue": {
        const out = privateQueueOutput.safeParse(
          await activeReader.inspectQueue(actor, input.query, scoped),
        );
        return out.success &&
          matchesPrivateQueuePage(
            out.data,
            input.query.page,
            input.query.filters,
            input.query.comparison,
          )
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "history": {
        const out = privateHistoryOutput.safeParse(
          await activeReader.inspectHistory(actor, input.query, scoped),
        );
        return out.success &&
          matchesPrivateHistoryPage(
            out.data,
            input.query.page,
            input.query.filters,
            input.query.relatedTo,
          )
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "download-diagnostics": {
        const out = privateDownloadDiagnosticsOutput.safeParse(
          await activeReader.inspectDownloadDiagnostics(
            actor,
            input.query,
            scoped,
          ),
        );
        return out.success &&
          matchesPrivateDownloadDiagnostics(out.data, input.query) &&
          (await scoped.stillSignedIn()) &&
          !scoped.signal.aborted
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "media-diagnostics": {
        const result = projectPrivateMediaDiagnostics(
          input.query,
          await activeReader.inspectMediaEvidence(
            actor,
            mediaDiagnosticsQuery(input.query),
            scoped,
          ),
        );
        return result &&
          (await scoped.stillSignedIn()) &&
          !scoped.signal.aborted
          ? { state: "review" as const, result }
          : denied;
      }
      case "media-evidence": {
        const out = privateMediaEvidenceOutput.safeParse(
          await activeReader.inspectMediaEvidence(actor, input.query, scoped),
        );
        return out.success && matchesPrivateMediaEvidence(out.data, input.query)
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "releases": {
        const productionGrab =
          options.productionNativeReleaseGrab === true &&
          classifyProductionReleaseGrab(input)?.review === true;
        if (
          options.productionReleaseReviews &&
          !(
            productionGrab
              ? privateReleaseSearchInput
              : productionReleaseSearchInput
          ).safeParse(input.query).success
        )
          return denied;
        const out = privateReleasePageOutput.safeParse(
          await activeReader.inspectReleases(actor, input.query, scoped),
        );
        return out.success &&
          matchesPrivateReleasePage(out.data, input.query) &&
          (!options.productionReleaseReviews ||
            productionGrab ||
            (!(
              "preparation" in out.data && out.data.preparation !== undefined
            ) &&
              !(
                "confirmation" in out.data &&
                out.data.confirmation !== undefined
              )))
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "sonarr-lookup": {
        const out = privateSonarrLookupOutput.safeParse(
          await activeReader.inspectSonarrLookup(actor, input.query, scoped),
        );
        return out.success && matchesLookupPage(out.data, input.query)
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "radarr-collections": {
        const out = privateRadarrCollectionsOutput.safeParse(
          await activeReader.inspectRadarrCollections(
            actor,
            input.query,
            scoped,
          ),
        );
        return out.success &&
          matchesPrivateRadarrCollections(out.data, input.query)
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "radarr-lookup": {
        const out = privateRadarrLookupOutput.safeParse(
          await activeReader.inspectRadarrLookup(actor, input.query, scoped),
        );
        return out.success && matchesLookupPage(out.data, input.query)
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "sonarr-prepare-addition": {
        const out = privateSonarrSeriesPreparationOutput.safeParse(
          await activeReader.inspectSonarrSeriesPreparation(
            actor,
            input.query,
            scoped,
          ),
        );
        return out.success &&
          out.data.source === input.draftId &&
          out.data.tvdbId === input.query.tvdbId
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "radarr-prepare-addition": {
        const out = privateRadarrMoviePreparationOutput.safeParse(
          await activeReader.inspectRadarrMoviePreparation(
            actor,
            input.query,
            scoped,
          ),
        );
        return out.success &&
          out.data.source === input.draftId &&
          out.data.tmdbId === input.query.tmdbId
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "monitoring-summary": {
        const out = privateMonitoringSummaryOutput.safeParse(
          await activeReader.inspectMonitoringSummary(
            actor,
            input.query,
            scoped,
          ),
        );
        return out.success &&
          matchesPrivateMonitoringSummary(out.data, input.query)
          ? { state: "review" as const, result: out.data }
          : denied;
      }
      case "radarr-page": {
        const out = privateSingleCataloguePageOutput.safeParse(
          await activeReader.inspectRadarrPage(actor, input.query, scoped),
        );
        return out.success &&
          (out.data.state === "unavailable" ||
            (out.data.kind === "radarr" &&
              out.data.page === input.query.page &&
              matchesPrivateCatalogueStatistics(out.data, input.query)))
          ? { state: "review" as const, result: out.data }
          : denied;
      }
    }
  }

  const run = async (
    actor: string,
    sessionToken: string,
    scope: string,
    input:
      | z.infer<typeof activeArrInput>
      | ActiveReview
      | z.infer<typeof privatePersonalMediaPreferenceWebInput>,
    permission: Permission,
  ) => {
    if (
      !scope ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return { state: "denied" } as const;
    const grab = classifyProductionReleaseGrab(input);
    if (
      grab &&
      options.productionNativeReleaseGrab !== undefined &&
      (!options.productionNativeReleaseGrab ||
        !admitsSingletonProductionReleaseGrab(input))
    )
      return { state: "denied" } as const;
    const targeted = classifyProductionTargetedSearch(input);
    if (
      targeted &&
      (options.productionTargetedSearch === false ||
        (options.productionTargetedSearch === true &&
          !admitsSingletonProductionTargetedSearch(input)))
    )
      return { state: "denied" } as const;
    if (input.action === "targeted-access-status") {
      const denied = { state: "denied" } as const,
        pin = approval.find(input.draftId);
      if (options.productionTargetedSearch !== true || !pin) return denied;
      const digest = Buffer.from(pin.keySha256, "hex");
      try {
        const access = await store.readTargetedSearchAccess(
          actor,
          input.draftId,
        );
        const binding = await store.readActiveArrBinding(
          actor,
          input.draftId,
          pin.baseUrl,
          pin.address,
          digest,
          options.openEnvelope,
        );
        return access &&
          binding?.id === input.draftId &&
          binding.revision === access.revision &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? {
              state: "targeted-access-status" as const,
              enabled: access.enabled,
            }
          : denied;
      } finally {
        digest.fill(0);
      }
    }
    const nativeAddition = classifyProductionNativeAddition(input);
    if (nativeAddition && options.productionNativeAdditions === false)
      return { state: "denied" } as const;
    if (
      options.productionNativeMonitoring !== undefined &&
      input.action.startsWith("episode-monitoring-batch-")
    )
      return { state: "denied" } as const;
    if (
      classifyProductionNativeMonitoring(input) &&
      (options.productionNativeMonitoring === false ||
        (options.productionNativeMonitoring === true &&
          !admitsConfiguredProductionMonitoring(
            input,
            options.productionNativeGroupMonitoring === true,
            options.productionNativePolicyMonitoring === true,
          )))
    )
      return { state: "denied" } as const;
    if (
      input.action === "movie-addition-availability" ||
      input.action === "series-addition-availability"
    ) {
      const denied = { state: "denied" } as const;
      if (options.productionNativeAdditions !== true) return denied;
      const pin = approval.find(input.draftId),
        digest = readWebSessionDigest(sessionToken);
      if (!pin || !digest) return denied;
      const key = Buffer.from(pin.keySha256, "hex"),
        movie = input.action === "movie-addition-availability";
      try {
        const custom = customNativeWebProof(
          permission.customRead,
          "web",
          digest,
          movie ? "media:add" : "series:add",
        );
        if (custom === null) return denied;
        const status = permission.customRead
          ? null
          : movie
            ? await movieAdditionAccess(
                actor,
                sessionToken,
                scope,
                {
                  action: "movie-addition-access-status",
                  draftId: input.draftId,
                },
                permission,
              )
            : await seriesAdditionAccess(
                actor,
                sessionToken,
                scope,
                {
                  action: "series-addition-access-status",
                  draftId: input.draftId,
                },
                permission,
              );
        const manageable =
          status?.state === "movie-addition-access-status" ||
          status?.state === "series-addition-access-status";
        const binding = movie
          ? await store.readActiveMovieAdditionBinding(
              actor,
              input.draftId,
              pin.baseUrl,
              pin.address,
              key,
              digest,
              options.openEnvelope,
              ...(custom ? ([custom] as const) : []),
            )
          : await store.readActiveSeriesAdditionBinding(
              actor,
              input.draftId,
              pin.baseUrl,
              pin.address,
              key,
              digest,
              options.openEnvelope,
              ...(custom ? ([custom] as const) : []),
            );
        if (permission.signal.aborted || !(await permission.stillSignedIn()))
          return denied;
        return {
          state: "native-addition-availability" as const,
          source: input.draftId,
          kind: movie ? ("movie" as const) : ("series" as const),
          available: !!binding,
          canManage: manageable,
          enabled: manageable ? status.enabled : !!binding,
          writeHeld: manageable ? status.writeHeld : false,
        };
      } finally {
        digest.fill(0);
        key.fill(0);
      }
    }
    if (
      input.action === "release-grab-access-status" ||
      input.action === "release-grab-access-prepare" ||
      input.action === "release-grab-access-confirm"
    ) {
      return releaseGrabAccess
        ? releaseGrabAccess(actor, sessionToken, scope, input, permission)
        : { state: "denied" as const };
    }
    if (input.action === "release-grab-execute") {
      const denied = { state: "not-qualified" } as const;
      if (
        !releaseGrabWorkflow ||
        input.draftId !== input.query.source ||
        !releaseGrabConfirmInput.safeParse(input.query).success
      )
        return denied;
      const target = isolatedReleaseTarget.safeParse(input.query.target);
      const productionAuthority = async () => {
        if (options.productionNativeReleaseGrab !== true) return null;
        const access = await currentProductionGrabGrant(
          actor,
          sessionToken,
          input.draftId,
          permission,
        );
        return target.success && access
          ? {
              actor,
              scope,
              source: input.draftId,
              sessionId: input.query.sessionId,
              target: target.data,
              ...access,
            }
          : null;
      };
      if (options.productionNativeReleaseGrab === true) {
        const authority = await productionAuthority();
        if (
          !authority ||
          !productionGrabReviews.admitsExecution(
            authority,
            input.query.preparationRef,
          )
        )
          return denied;
      }
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return denied;
      try {
        const result = await releaseGrabWorkflow(
          {
            actor,
            scope,
            channel: "web",
            sessionDigest: digest,
            ...(permission.customRead
              ? { customRead: permission.customRead }
              : {}),
            signal: permission.signal,
            stillSignedIn: permission.stillSignedIn,
            stillChannelAuthorized: async (source) => {
              if (
                source !== input.draftId ||
                options.releaseGrabQualified?.() !== true ||
                permission.signal.aborted ||
                !(await permission.stillSignedIn())
              )
                return false;
              if (options.productionNativeReleaseGrab !== true) return true;
              const authority = await productionAuthority();
              return (
                !!authority &&
                productionGrabReviews.admitsExecution(
                  authority,
                  input.query.preparationRef,
                )
              );
            },
          },
          input.query,
        );
        return projectReleaseGrabOutput(result, input.query, "web") ?? denied;
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "notification-delivery-list" ||
      input.action === "notification-delivery-approve" ||
      input.action === "notification-delivery-test" ||
      input.action === "notification-delivery-disable"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" } as const;
      try {
        if (permission.signal.aborted || !(await permission.stillSignedIn()))
          return { state: "denied" } as const;
        if (input.action === "notification-delivery-disable") {
          return (await store.disableNotificationRoute(
            actor,
            digest,
            input.routeId,
          ))
            ? { state: "notification-delivery-disabled" as const }
            : { state: "denied" as const };
        }
        if (!options.notificationDeliveryConfig)
          return { state: "denied" } as const;
        const config = await options.notificationDeliveryConfig();
        if (
          input.action === "notification-delivery-approve" ||
          input.action === "notification-delivery-test"
        ) {
          const r = config.find(input.routeId);
          if (
            !r ||
            r.binding.digest !== input.routeDigest ||
            permission.signal.aborted ||
            !(await permission.stillSignedIn())
          )
            return { state: "denied" } as const;
          if (input.action === "notification-delivery-test") {
            const receipt = await store.requestNotificationRouteTest(
              actor,
              digest,
              r.binding,
            );
            return receipt
              ? { state: "notification-delivery-test-queued" as const, receipt }
              : { state: "denied" as const };
          }
          return (await store.approveNotificationRoute(
            actor,
            digest,
            r.binding,
          ))
            ? { state: "notification-delivery-approved" as const }
            : { state: "denied" as const };
        }
        const reviewed = await store.reviewNotificationRoutes(
          actor,
          digest,
          config.bindings(),
        );
        if (
          !reviewed ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return { state: "denied" } as const;
        return {
          state: "notification-delivery-list" as const,
          routes: reviewed.flatMap((row) => {
            const r = config.find(row.id);
            return r
              ? [
                  {
                    ...row,
                    destination: r.destinationLabel,
                    source: r.binding.source,
                    recipientActor: r.binding.actorId,
                    timeZone: r.binding.timeZone,
                    hour: r.binding.hour,
                  },
                ]
              : [];
          }),
        };
      } catch {
        return { state: "denied" } as const;
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "system-mcp-statistics") {
      const digest = readWebSessionDigest(sessionToken);
      const value = digest
        ? await mcpStatistics(actor, digest, { days: input.days }, permission)
        : null;
      return value
        ? { state: "system-mcp-statistics" as const, result: value }
        : { state: "denied" as const };
    }
    if (input.action === "system-health") {
      const value = await systemHealth?.(actor, sessionToken, permission);
      return value
        ? { state: "system-health" as const, result: value }
        : { state: "denied" as const };
    }
    if (
      input.action === "notification-mark" ||
      input.action === "notification-preference" ||
      input.action === "calendar-notification-preference" ||
      input.action === "download-notification-preference"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" } as const;
      try {
        if (permission.signal.aborted || !(await permission.stillSignedIn()))
          return { state: "denied" } as const;
        const changed =
          input.action === "notification-mark"
            ? await store.markSourceNotification(
                actor,
                input.draftId,
                input.eventId,
                digest,
              )
            : input.action === "calendar-notification-preference"
              ? await store.setCalendarNotificationPreference(
                  actor,
                  input.draftId,
                  input.code,
                  input.channel,
                  input.mode,
                  digest,
                )
              : input.action === "download-notification-preference"
                ? await store.setDownloadNotificationPreference(
                    actor,
                    input.draftId,
                    input.channel,
                    input.mode,
                    digest,
                  )
                : await store.setSourceNotificationPreference(
                    actor,
                    input.draftId,
                    input.category,
                    input.mode,
                    digest,
                  );
        return changed &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? { state: "notification-saved" as const }
          : { state: "denied" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "source-notification-inbox") {
      if (!options.productionStoredObservationProof)
        return { state: "denied" as const };
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" as const };
      try {
        const raw = await readStoredObservation(
          actor,
          input.draftId,
          permission,
          () =>
            store.readScopedSourceNotifications(
              actor,
              input.draftId,
              input.category,
              input.days,
              input.page,
              digest,
              permission.customRead,
            ),
        );
        const result = scopedNotificationInbox.safeParse(raw);
        return result.success &&
          result.data.source === input.draftId &&
          result.data.category === input.category &&
          result.data.days === input.days &&
          result.data.page === input.page &&
          result.data.observedAtMs <= Date.now()
          ? { state: "source-notification-inbox" as const, result: result.data }
          : { state: "denied" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "source-incidents") {
      const result = await readStoredObservation(
        actor,
        input.draftId,
        permission,
        () =>
          sourceIncidents(
            actor,
            {
              source: input.draftId,
              days: input.days,
              ...(input.filter ? { filter: input.filter } : {}),
            },
            permission,
          ),
      );
      return result
        ? { state: "source-incidents" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "acknowledge-incident") {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" as const };
      try {
        if (permission.signal.aborted || !(await permission.stillSignedIn()))
          return { state: "denied" as const };
        const ok = await store.acknowledgeSourceIncident(
          actor,
          input.draftId,
          input.incidentId,
          digest,
        );
        return ok &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? { state: "incident-acknowledged" as const }
          : { state: "denied" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "diagnostic-report") {
      const result = await diagnosticReport(
        actor,
        { source: input.draftId, days: input.days },
        permission,
      );
      return result
        ? { state: "diagnostic-report" as const, result }
        : { state: "denied" as const };
    }
    if (
      input.action === "dashboard-layout-read" ||
      input.action === "dashboard-layout-save" ||
      input.action === "dashboard-layout-reset"
    ) {
      const result = await dashboard(actor, sessionToken, input, permission);
      return result.state === "visible" ||
        result.state === "saved" ||
        result.state === "conflict" ||
        result.state === "invalid"
        ? { state: "dashboard-layout" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "library-recently-added") {
      const result = await recentlyAdded(
        actor,
        { source: input.source, days: input.days, page: input.page },
        permission,
      );
      return result
        ? { state: "library-recently-added" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "library-search") {
      const result = await librarySearch(actor, input.query, permission);
      if (!result) return { state: "denied" as const };
      if (input.exportFormat === "csv") {
        const exported = projectLibrarySearchCsv(result);
        return exported
          ? { state: "library-search" as const, result, exported }
          : { state: "denied" as const };
      }
      return { state: "library-search" as const, result };
    }
    if (input.action === "library-media-versions") {
      const result = await mediaVersions(
        actor,
        {
          sources: input.sources,
          kind: input.kind,
          canonicalId: input.canonicalId,
          page: input.page,
        },
        permission,
      );
      return result
        ? { state: "library-media-versions" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "library-overview") {
      const result = await overview(
        actor,
        {
          sources: input.sources,
          page: input.page,
          filterKind: input.filterKind,
          duplicatesOnly: input.duplicatesOnly,
        },
        permission,
      );
      return result
        ? { state: "library-overview" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "source-diagnostics-group") {
      const result = await sourceDiagnosticsGroup(
        actor,
        { sources: input.sources },
        permission,
      );
      return result
        ? { state: "source-diagnostics-group" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "source-diagnostics") {
      const result = await readStoredObservation(
        actor,
        input.draftId,
        permission,
        () => sourceDiagnostics(actor, { source: input.draftId }, permission),
      );
      return result
        ? { state: "source-diagnostics" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "download-observations") {
      const value = await downloadObservations(
        actor,
        { source: input.draftId, days: input.days },
        permission,
      );
      return value
        ? { state: "download-observations" as const, result: value }
        : { state: "denied" as const };
    }
    if (input.action === "library-growth") {
      const value = await libraryGrowth(
        actor,
        { source: input.draftId, months: input.months, page: input.page },
        permission,
      );
      return value
        ? { state: "library-growth" as const, result: value }
        : { state: "denied" as const };
    }
    if (input.action === "season-calendar") {
      const signal = AbortSignal.any([
        permission.signal,
        AbortSignal.timeout(12000),
      ]);
      const observed = await activeReader.inspectSonarrEpisodes(
        actor,
        input.draftId,
        input.seriesId,
        input.selection,
        { ...permission, signal },
      );
      const result =
        observed.state === "available"
          ? projectPrivateSeasonCalendar(
              observed.episodes,
              input.query,
              observed.observedAt,
            )
          : observed.state === "unavailable"
            ? { state: "unavailable" as const }
            : null;
      const checked = privateSeasonCalendarOutput.safeParse(result);
      return checked.success &&
        !signal.aborted &&
        (await permission.stillSignedIn()) &&
        matchesPrivateSeasonCalendar(checked.data, input.query)
        ? { state: "season-calendar" as const, result: checked.data }
        : { state: "denied" as const };
    }
    if (input.action === "watch-calendar") {
      const result = await watchCalendar(actor, input.query, permission);
      return result
        ? { state: "watch-calendar" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "grouped-calendar") {
      const signal = AbortSignal.any([
        permission.signal,
        AbortSignal.timeout(25000),
      ]);
      const permit = { ...permission, signal };
      const value = privateGroupedCalendarOutput.safeParse(
        await activeReader.inspectGroupedAgenda(
          actor,
          input.query.sources.map((s) => ({
            id: s.source,
            kind: s.kind,
            permission: permit,
          })),
          input.query,
        ),
      );
      return value.success &&
        !signal.aborted &&
        (await permission.stillSignedIn()) &&
        matchesPrivateGroupedCalendarOutput(value.data, input.query)
        ? { state: "grouped-calendar" as const, result: value.data }
        : { state: "denied" as const };
    }
    if (input.action === "personal-calendar") {
      const result = await personalCalendar(actor, input.query, permission);
      return result
        ? { state: "personal-calendar" as const, result }
        : { state: "denied" as const };
    }
    if (
      input.action === "calendar-subscriptions-list" ||
      input.action === "calendar-subscription-issue" ||
      input.action === "calendar-subscription-rotate" ||
      input.action === "calendar-subscription-revoke"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" as const };
      try {
        if (input.action === "calendar-subscriptions-list") {
          const result = await calendarSubscriptions.list(actor, {
            sessionDigest: digest,
          });
          return result && (await permission.stillSignedIn())
            ? { state: "calendar-subscriptions" as const, result }
            : { state: "denied" as const };
        }
        if (input.action === "calendar-subscription-revoke")
          return (await calendarSubscriptions.revoke(actor, input.id, {
            sessionDigest: digest,
          })) && (await permission.stillSignedIn())
            ? { state: "calendar-subscription-revoked" as const }
            : { state: "denied" as const };
        const result =
          input.action === "calendar-subscription-issue"
            ? await calendarSubscriptions.issueWeb(actor, input.query, digest)
            : await calendarSubscriptions.rotateWeb(actor, input.id, digest);
        if (
          !result ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return { state: "denied" as const };
        return {
          state: "calendar-subscription-issued" as const,
          subscription: result.subscription,
          feedPath: "/api/v1/local/calendar-feed/" + result.secret + ".ics",
        };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "calendar-overview" ||
      input.action === "calendar-export"
    ) {
      const { sonarrSource, radarrSource, ...query } = input.query;
      const signal = AbortSignal.any([
        permission.signal,
        AbortSignal.timeout(12000),
      ]);
      const permit = { ...permission, signal };
      const sources = {
        sonarr: { id: sonarrSource, permission: permit },
        radarr: { id: radarrSource, permission: permit },
      };
      if (input.action === "calendar-export") {
        if (query.page !== 1) return { state: "denied" as const };
        const ics = await activeReader.exportMixedAgenda(actor, sources, query);
        return typeof ics === "string" &&
          Buffer.byteLength(ics, "utf8") <= 2 * 1024 * 1024 &&
          !signal.aborted &&
          (await permission.stillSignedIn())
          ? { state: "calendar-export" as const, ics }
          : { state: "denied" as const };
      }
      const result = privateMixedAgendaOutput.safeParse(
        await activeReader.inspectMixedAgenda(actor, sources, query),
      );
      return result.success &&
        matchesPrivateMixedAgendaOutput(result.data, query) &&
        !signal.aborted &&
        (await permission.stillSignedIn())
        ? { state: "calendar-overview" as const, result: result.data }
        : { state: "denied" as const };
    }
    if (input.action === "notification-overview") {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" as const };
      try {
        const result = await notificationOverview(
          actor,
          input.query,
          permission,
          { sessionDigest: digest },
        );
        return result
          ? { state: "notification-overview" as const, result }
          : { state: "denied" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "quality-goal-notices" ||
      input.action === "quality-goal-mark-notice" ||
      input.action === "quality-goal-notice-preference" ||
      input.action === "quality-goal-set-notice-preference" ||
      input.action === "quality-goal-schedule" ||
      input.action === "quality-goal-configure-schedule" ||
      input.action === "quality-goal-headers" ||
      input.action === "quality-goal-preview-group" ||
      input.action === "quality-goal-create" ||
      input.action === "quality-goal-list" ||
      input.action === "quality-goal-read" ||
      input.action === "quality-goal-refresh" ||
      input.action === "quality-goal-manage"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" as const };
      try {
        const authorization = { sessionDigest: digest };
        const custom = permission.customRead;
        const isLocalWrite =
          input.action === "quality-goal-create" ||
          input.action === "quality-goal-refresh" ||
          input.action === "quality-goal-manage";
        if (
          isLocalWrite &&
          custom &&
          ("channel" in custom ||
            !customNativeWebProof(custom, "web", digest, "preferences:write") ||
            !custom.permissions.includes("quality:read"))
        )
          return { state: "denied" as const };
        const mutationAuthorization =
          isLocalWrite && custom && "sessionDigest" in custom
            ? { ...authorization, customRead: custom }
            : authorization;
        const result =
          input.action === "quality-goal-notices"
            ? await qualityGoals.notices(
                actor,
                input.query,
                permission,
                authorization,
              )
            : input.action === "quality-goal-mark-notice"
              ? await qualityGoals.markNotice(
                  actor,
                  input.query,
                  permission,
                  authorization,
                )
              : input.action === "quality-goal-notice-preference"
                ? await qualityGoals.noticePreference(
                    actor,
                    input.query,
                    permission,
                    authorization,
                  )
                : input.action === "quality-goal-set-notice-preference"
                  ? await qualityGoals.setNoticePreference(
                      actor,
                      input.query,
                      permission,
                      authorization,
                    )
                  : input.action === "quality-goal-schedule"
                    ? await qualityGoals.schedule(
                        actor,
                        input.query,
                        permission,
                        authorization,
                      )
                    : input.action === "quality-goal-configure-schedule"
                      ? await qualityGoals.configureSchedule(
                          actor,
                          input.query,
                          permission,
                          authorization,
                        )
                      : input.action === "quality-goal-headers"
                        ? await qualityGoals.headers(
                            actor,
                            input.query,
                            permission,
                            authorization,
                          )
                        : input.action === "quality-goal-preview-group"
                          ? await qualityGoals.previewGroup(
                              actor,
                              input.query,
                              permission,
                            )
                          : input.action === "quality-goal-create"
                            ? await qualityGoals.create(
                                actor,
                                input.query,
                                permission,
                                mutationAuthorization,
                              )
                            : input.action === "quality-goal-list"
                              ? await qualityGoals.list(
                                  actor,
                                  input.query,
                                  permission,
                                  authorization,
                                )
                              : input.action === "quality-goal-read"
                                ? await qualityGoals.read(
                                    actor,
                                    input.query,
                                    permission,
                                    authorization,
                                  )
                                : input.action === "quality-goal-refresh"
                                  ? await qualityGoals.refresh(
                                      actor,
                                      input.query,
                                      permission,
                                      mutationAuthorization,
                                    )
                                  : await qualityGoals.manage(
                                      actor,
                                      input.query,
                                      permission,
                                      mutationAuthorization,
                                    );
        return result.state === "unavailable" || result.state === "not-visible"
          ? { state: "denied" as const }
          : { state: "quality-goal" as const, result };
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "watch-read") {
      const result = await watch.read(
        actor,
        { source: input.draftId, target: input.target },
        permission,
      );
      return result.state === "visible"
        ? { state: "watch-read" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "watch-save") {
      const result = await watch.save(
        actor,
        {
          source: input.draftId,
          target: input.target,
          status: input.status,
          expectedVersion: input.expectedVersion,
          confirmedByUser: input.confirmedByUser,
        },
        permission,
        sessionToken,
      );
      return result.state === "saved" ||
        result.state === "conflict" ||
        result.state === "invalid"
        ? { state: "watch-save" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "watch-series") {
      const result = await watch.series(
        actor,
        {
          source: input.draftId,
          canonicalId: input.canonicalId,
          includeSpecials: input.includeSpecials,
          page: input.page,
          ...(input.episodeFilter === undefined
            ? {}
            : { episodeFilter: input.episodeFilter }),
        },
        permission,
      );
      return result
        ? { state: "watch-series" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "lists-read") {
      const result = await lists.read(
        actor,
        { source: input.draftId, operation: input.operation },
        permission,
      );
      return result.state === "listed" || result.state === "visible"
        ? { state: "lists-read" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "lists-presence") {
      const result = await lists.presence(
        actor,
        { source: input.draftId, listId: input.listId, page: input.page },
        permission,
      );
      return result
        ? { state: "lists-presence" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "lists-save") {
      const result = await lists.save(
        actor,
        {
          source: input.draftId,
          operation: input.operation,
          confirmedByUser: input.confirmedByUser,
        },
        permission,
        sessionToken,
      );
      return result.state === "saved" ||
        result.state === "deleted" ||
        result.state === "conflict" ||
        result.state === "invalid"
        ? { state: "lists-save" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "taste-read") {
      const result = await taste.read(
        actor,
        { source: input.draftId },
        permission,
      );
      return result.state === "visible"
        ? { state: "taste-read" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "taste-save") {
      const result = await taste.save(
        actor,
        {
          source: input.draftId,
          expectedVersion: input.expectedVersion,
          preference: input.preference,
          confirmedByUser: input.confirmedByUser,
        },
        permission,
        sessionToken,
      );
      return result.state === "unavailable"
        ? { state: "denied" as const }
        : { state: "taste-save" as const, result };
    }
    if (input.action === "taste-candidates") {
      const result = await taste.candidates(
        actor,
        { source: input.draftId, fileState: input.fileState, page: input.page },
        permission,
      );
      return result
        ? { state: "taste-candidates" as const, result }
        : { state: "denied" as const };
    }
    if (input.action === "health-history") {
      const value = await healthHistory(
        actor,
        {
          source: input.draftId,
          days: input.days,
          ...(input.trendPage !== undefined
            ? { trendPage: input.trendPage }
            : {}),
        },
        permission,
      );
      return value
        ? { state: "health-history" as const, result: value }
        : { state: "denied" as const };
    }
    if (
      input.action === "preference-read" ||
      input.action === "preference-save"
    )
      return preference.web(actor, input, permission, sessionToken);
    if (
      input.action === "command-gate" ||
      input.action === "command-gate-prepare" ||
      input.action === "command-gate-confirm"
    )
      return gateReview(actor, sessionToken, scope, input, permission);
    if (
      input.action === "scheduled-rule-prepare" ||
      input.action === "scheduled-rule-confirm" ||
      input.action === "scheduled-rule-list" ||
      input.action === "scheduled-rule-cancel" ||
      input.action === "scheduled-maintenance-list" ||
      input.action === "scheduled-maintenance-create" ||
      input.action === "scheduled-maintenance-cancel"
    )
      return schedulerRules(actor, sessionToken, scope, input, permission);
    if (
      input.action === "scheduled-draft-prepare" ||
      input.action === "scheduled-draft-save" ||
      input.action === "scheduled-draft-list" ||
      input.action === "scheduled-draft-read" ||
      input.action === "scheduled-draft-cancel"
    )
      return scheduledDrafts(actor, sessionToken, scope, input, permission);
    if (
      input.action === "targeted-access-prepare" ||
      input.action === "targeted-access-confirm"
    )
      return targetedAccess(actor, sessionToken, scope, input, permission);
    if (
      input.action === "movie-addition-access-status" ||
      input.action === "movie-addition-access-prepare" ||
      input.action === "movie-addition-access-confirm"
    ) {
      const result = await movieAdditionAccess(
        actor,
        sessionToken,
        scope,
        input,
        permission,
      );
      if (result.state === "movie-addition-access-changed") {
        movieAddition.clearSource(input.draftId);
        movieAdditionBatch.clearSource(input.draftId);
      }
      return result;
    }
    if (
      input.action === "movie-addition-batch-prepare" ||
      input.action === "movie-addition-batch-confirm" ||
      input.action === "movie-addition-batch-cancel" ||
      input.action === "movie-addition-batch-receipts"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      const denied = { state: "not-submitted" as const };
      if (!digest) return denied;
      const principal = { actor, scope, channel: "web" as const };
      const access: MovieAdditionBatchAccess = async (_source, work) =>
        permission.signal.aborted || !(await permission.stillSignedIn())
          ? null
          : work({ ...principal, sessionDigest: digest, permission });
      try {
        if (input.action === "movie-addition-batch-prepare") {
          const result = movieAdditionBatchReviewOutput.safeParse(
            await movieAdditionBatch.prepare(principal, input.query, access),
          );
          return result.success &&
            matchesMovieAdditionBatchReview(result.data, input.query)
            ? result.data
            : denied;
        }
        if (input.action === "movie-addition-batch-cancel")
          return movieAdditionBatch.cancel(principal, input.query);
        if (input.action === "movie-addition-batch-confirm") {
          const result = movieAdditionBatchExecutionOutput.safeParse(
            await movieAdditionBatch.execute(principal, input.query, access),
          );
          return result.success &&
            (result.data.state === "not-submitted" ||
              (result.data.batchRef === input.query.batchRef &&
                result.data.planDigest === input.query.planDigest))
            ? result.data
            : { state: "needs-reconciliation" as const, ...input.query };
        }
        const result = movieAdditionBatchReceiptOutput.safeParse(
          await movieAdditionBatch.readReceipts(principal, input.query, access),
        );
        return result.success &&
          matchesMovieAdditionBatchReceipts(result.data, input.query)
          ? result.data
          : denied;
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "series-addition-batch-prepare" ||
      input.action === "series-addition-batch-confirm" ||
      input.action === "series-addition-batch-cancel" ||
      input.action === "series-addition-batch-receipts"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      const denied = { state: "not-submitted" as const };
      if (!digest) return denied;
      const principal = { actor, scope, channel: "web" as const };
      const access: SeriesAdditionBatchAccess = async (_source, work) =>
        permission.signal.aborted || !(await permission.stillSignedIn())
          ? null
          : work({ ...principal, sessionDigest: digest, permission });
      try {
        if (input.action === "series-addition-batch-prepare") {
          const result = seriesAdditionBatchReviewOutput.safeParse(
            await seriesAdditionBatch.prepare(principal, input.query, access),
          );
          return result.success &&
            matchesSeriesAdditionBatchReview(result.data, input.query)
            ? result.data
            : denied;
        }
        if (input.action === "series-addition-batch-cancel")
          return seriesAdditionBatch.cancel(principal, input.query);
        if (input.action === "series-addition-batch-confirm") {
          const result = seriesAdditionBatchExecutionOutput.safeParse(
            await seriesAdditionBatch.execute(principal, input.query, access),
          );
          return result.success &&
            (result.data.state === "not-submitted" ||
              (result.data.batchRef === input.query.batchRef &&
                result.data.planDigest === input.query.planDigest))
            ? result.data
            : { state: "needs-reconciliation" as const, ...input.query };
        }
        const result = seriesAdditionBatchReceiptOutput.safeParse(
          await seriesAdditionBatch.readReceipts(
            principal,
            input.query,
            access,
          ),
        );
        return result.success &&
          matchesSeriesAdditionBatchReceipts(result.data, input.query)
          ? result.data
          : denied;
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "episode-monitoring-batch-prepare" ||
      input.action === "episode-monitoring-batch-confirm" ||
      input.action === "episode-monitoring-batch-cancel" ||
      input.action === "episode-monitoring-batch-receipts"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      const denied = { state: "not-submitted" as const };
      if (!digest) return denied;
      const principal = { actor, scope, channel: "web" as const };
      const access: EpisodeMonitoringBatchAccess = async (_source, work) =>
        permission.signal.aborted || !(await permission.stillSignedIn())
          ? null
          : work({ ...principal, sessionDigest: digest, permission });
      try {
        if (input.action === "episode-monitoring-batch-prepare") {
          const result = episodeMonitoringBatchReviewOutput.safeParse(
            await episodeMonitoringBatch.prepare(
              principal,
              input.query,
              access,
            ),
          );
          return result.success &&
            matchesEpisodeMonitoringBatchReview(result.data, input.query)
            ? result.data
            : denied;
        }
        if (input.action === "episode-monitoring-batch-cancel")
          return episodeMonitoringBatch.cancel(principal, input.query);
        if (input.action === "episode-monitoring-batch-confirm") {
          const result = episodeMonitoringBatchExecutionOutput.safeParse(
            await episodeMonitoringBatch.execute(
              principal,
              input.query,
              access,
            ),
          );
          return result.success &&
            (result.data.state === "not-submitted" ||
              (result.data.batchRef === input.query.batchRef &&
                result.data.planDigest === input.query.planDigest))
            ? result.data
            : { state: "needs-reconciliation" as const, ...input.query };
        }
        const result = episodeMonitoringBatchReceiptOutput.safeParse(
          await episodeMonitoringBatch.readReceipts(
            principal,
            input.query,
            access,
          ),
        );
        return result.success &&
          matchesEpisodeMonitoringBatchReceipts(result.data, input.query)
          ? result.data
          : denied;
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "movie-monitoring-batch-prepare" ||
      input.action === "movie-monitoring-batch-confirm" ||
      input.action === "movie-monitoring-batch-cancel" ||
      input.action === "movie-monitoring-batch-receipts"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      const denied = { state: "not-submitted" as const };
      if (!digest) return denied;
      const production = options.productionNativeMonitoring !== undefined;
      const source = input.draftId;
      if (production && (!options.productionNativeGroupMonitoring || !source)) {
        digest.fill(0);
        return denied;
      }
      const principal = {
        actor,
        scope: production
          ? JSON.stringify([scope, source, "movie-monitoring-group"])
          : scope,
        channel: "web" as const,
      };
      const access: MovieMonitoringBatchAccess = async (itemSource, work) =>
        (production &&
          (itemSource !== source ||
            !approval.find(itemSource) ||
            approval.find(itemSource)?.allowPlainHttp === true ||
            !approval.find(itemSource)?.baseUrl.startsWith("https://"))) ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
          ? null
          : work({ ...principal, sessionDigest: digest, permission });
      try {
        if (input.action === "movie-monitoring-batch-prepare") {
          const result = movieMonitoringBatchReviewOutput.safeParse(
            await movieMonitoringBatch.prepare(principal, input.query, access),
          );
          return result.success &&
            matchesMovieMonitoringBatchReview(result.data, input.query)
            ? result.data
            : denied;
        }
        if (input.action === "movie-monitoring-batch-cancel")
          return movieMonitoringBatch.cancel(principal, input.query);
        if (input.action === "movie-monitoring-batch-confirm") {
          const result = movieMonitoringBatchExecutionOutput.safeParse(
            await movieMonitoringBatch.execute(principal, input.query, access),
          );
          return result.success &&
            (result.data.state === "not-submitted" ||
              (result.data.batchRef === input.query.batchRef &&
                result.data.planDigest === input.query.planDigest))
            ? result.data
            : { state: "needs-reconciliation" as const, ...input.query };
        }
        const result = movieMonitoringBatchReceiptOutput.safeParse(
          await movieMonitoringBatch.readReceipts(
            principal,
            input.query,
            access,
          ),
        );
        return result.success &&
          matchesMovieMonitoringBatchReceipts(result.data, input.query)
          ? result.data
          : denied;
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "movie-addition-prepare" ||
      input.action === "movie-addition-confirm" ||
      input.action === "movie-addition-receipt" ||
      input.action === "movie-addition-reconcile"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "movie-addition-prepare") {
          const result = movieAdditionReviewOutput.safeParse(
            await movieAddition.prepare(cap, input.query),
          );
          return result.success &&
            (result.data.state === "not-submitted" ||
              (result.data.source === input.draftId &&
                result.data.tmdbId === input.query.tmdbId))
            ? result.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "movie-addition-confirm") {
          const result = movieAdditionExecutionOutput.safeParse(
            await movieAddition.execute(cap, input.query),
          );
          return result.success &&
            (result.data.state !== "journal-result" ||
              !("receipt" in result.data.result) ||
              (result.data.result.receipt.source === input.draftId &&
                result.data.result.receipt.operationId === input.query.proof))
            ? result.data
            : { state: "needs-reconciliation" as const };
        }
        const result = movieAdditionReceiptOutput.safeParse(
          input.action === "movie-addition-reconcile"
            ? await movieAddition.reconcileReceipt(cap, input.query)
            : await movieAddition.readReceipt(cap, input.query),
        );
        return result.success &&
          (result.data.state === "not-submitted" ||
            (result.data.receipt.source === input.draftId &&
              result.data.receipt.operationId === input.query.operationId))
          ? result.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "series-addition-access-status" ||
      input.action === "series-addition-access-prepare" ||
      input.action === "series-addition-access-confirm"
    ) {
      const result = await seriesAdditionAccess(
        actor,
        sessionToken,
        scope,
        input,
        permission,
      );
      if (result.state === "series-addition-access-changed") {
        seriesAddition.clearSource(input.draftId);
        seriesAdditionBatch.clearSource(input.draftId);
      }
      return result;
    }
    if (
      input.action === "series-addition-prepare" ||
      input.action === "series-addition-confirm" ||
      input.action === "series-addition-receipt" ||
      input.action === "series-addition-reconcile"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "series-addition-prepare") {
          const result = seriesAdditionReviewOutput.safeParse(
            await seriesAddition.prepare(cap, input.query),
          );
          return result.success &&
            (result.data.state === "not-submitted" ||
              (result.data.source === input.draftId &&
                result.data.tvdbId === input.query.tvdbId))
            ? result.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "series-addition-confirm") {
          const result = seriesAdditionExecutionOutput.safeParse(
            await seriesAddition.execute(cap, input.query),
          );
          return result.success &&
            (result.data.state !== "journal-result" ||
              !("receipt" in result.data.result) ||
              (result.data.result.receipt.source === input.draftId &&
                result.data.result.receipt.operationId === input.query.proof))
            ? result.data
            : { state: "needs-reconciliation" as const };
        }
        const result = seriesAdditionReceiptOutput.safeParse(
          input.action === "series-addition-reconcile"
            ? await seriesAddition.reconcileReceipt(cap, input.query)
            : await seriesAddition.readReceipt(cap, input.query),
        );
        return result.success &&
          (result.data.state === "not-submitted" ||
            (result.data.receipt.source === input.draftId &&
              result.data.receipt.operationId === input.query.operationId))
          ? result.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "episode-monitoring-access-status" ||
      input.action === "episode-monitoring-access-prepare" ||
      input.action === "episode-monitoring-access-confirm"
    ) {
      const result = await episodeMonitorAccess(
        actor,
        sessionToken,
        scope,
        input,
        permission,
      );
      if (result.state === "episode-monitoring-access-changed")
        episodeMonitor.clearSource(input.draftId);
      return result;
    }
    if (input.action === "monitoring-rule") {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" } as const;
      try {
        const command = input.command;
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        const result = monitoringRuleOutput.safeParse(
          await monitoringRules[command.action](cap, command.query),
        );
        return result.success &&
          matchesMonitoringRuleOutput(result.data, command)
          ? result.data
          : ({ state: "not-submitted" } as const);
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "episode-mode-prepare" ||
      input.action === "episode-mode-confirm" ||
      input.action === "episode-mode-cancel"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "episode-mode-prepare") {
          const r = episodeModeReviewOutput.safeParse(
            await episodeMonitor.prepareMode(cap, input.query),
          );
          return r.success && matchesEpisodeModeReview(r.data, input.query)
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "episode-mode-confirm") {
          const r = episodeModeExecutionOutput.safeParse(
            await episodeMonitor.executeMode(cap, input.query),
          );
          return r.success && matchesEpisodeModeExecution(r.data, input.query)
            ? r.data
            : {
                state: "needs-reconciliation" as const,
                source: input.query.source,
                reviewId: input.query.reviewId,
                planDigest: input.query.planDigest,
              };
        }
        const r = episodeModeCancelOutput.safeParse(
          await episodeMonitor.cancelMode(cap, input.query),
        );
        return r.success &&
          (r.data.state === "not-submitted" ||
            (r.data.source === input.draftId &&
              r.data.reviewId === input.query.reviewId))
          ? r.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "episode-monitoring-history" ||
      input.action === "episode-monitoring-undo-prepare" ||
      input.action === "episode-monitoring-undo-confirm" ||
      input.action === "episode-monitoring-inspect" ||
      input.action === "episode-monitoring-prepare" ||
      input.action === "episode-monitoring-confirm" ||
      input.action === "episode-monitoring-receipt" ||
      input.action === "episode-monitoring-reconcile"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "episode-monitoring-history") {
          const r = episodeMonitoringHistoryOutput.safeParse(
            await episodeMonitor.history(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.entries.length <= input.query.limit &&
                r.data.entries.every((e) => e.actor === actor)))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "episode-monitoring-undo-prepare") {
          const r = episodeMonitoringUndoReviewOutput.safeParse(
            await episodeMonitor.prepareUndo(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.undoOf === input.query.operationId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "episode-monitoring-inspect") {
          const r = episodeMonitoringInspectionOutput.safeParse(
            await episodeMonitor.inspect(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.seriesId === input.query.seriesId &&
                r.data.tvdbId === input.query.tvdbId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "episode-monitoring-prepare") {
          const r = episodeMonitoringReviewOutput.safeParse(
            await episodeMonitor.prepare(cap, input.query),
          );
          return r.success &&
            matchesEpisodeMonitoringReview(r.data, input.query)
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (
          input.action === "episode-monitoring-confirm" ||
          input.action === "episode-monitoring-undo-confirm"
        ) {
          const r = episodeMonitoringExecutionOutput.safeParse(
            await (input.action === "episode-monitoring-undo-confirm"
              ? episodeMonitor.executeUndo(cap, input.query)
              : episodeMonitor.execute(cap, input.query)),
          );
          return r.success &&
            (r.data.state !== "journal-result" ||
              !("receipt" in r.data.result) ||
              (r.data.result.receipt.source === input.draftId &&
                r.data.result.receipt.operationId === input.query.proof))
            ? r.data
            : { state: "needs-reconciliation" as const };
        }
        const r = episodeMonitoringReceiptOutput.safeParse(
          input.action === "episode-monitoring-reconcile"
            ? await episodeMonitor.reconcileReceipt(cap, input.query)
            : await episodeMonitor.readReceipt(cap, input.query),
        );
        return r.success &&
          (r.data.state === "not-submitted" ||
            (r.data.receipt.source === input.draftId &&
              r.data.receipt.operationId === input.query.operationId))
          ? r.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "series-policy-access-status" ||
      input.action === "series-policy-access-prepare" ||
      input.action === "series-policy-access-confirm"
    ) {
      const result = await seriesPolicyMonitorAccess(
        actor,
        sessionToken,
        scope,
        input,
        permission,
      );
      if (result.state === "series-policy-access-changed") {
        seriesPolicyMonitor.clearSource(input.draftId);
        monitoringRules.clearSource(input.draftId);
      }
      return result;
    }
    if (
      input.action === "series-policy-history" ||
      input.action === "series-policy-undo-prepare" ||
      input.action === "series-policy-undo-confirm" ||
      input.action === "series-policy-inspect" ||
      input.action === "series-policy-prepare" ||
      input.action === "series-policy-confirm" ||
      input.action === "series-policy-receipt" ||
      input.action === "series-policy-reconcile"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "series-policy-history") {
          const r = seriesMonitoringPolicyHistoryOutput.safeParse(
            await seriesPolicyMonitor.history(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.entries.length <= input.query.limit &&
                r.data.entries.every((e) => e.actor === actor)))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "series-policy-undo-prepare") {
          const r = seriesMonitoringPolicyUndoReviewOutput.safeParse(
            await seriesPolicyMonitor.prepareUndo(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.undoOf === input.query.operationId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "series-policy-inspect") {
          const r = seriesMonitoringPolicyInspectionOutput.safeParse(
            await seriesPolicyMonitor.inspect(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.seriesId === input.query.seriesId &&
                r.data.tvdbId === input.query.tvdbId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "series-policy-prepare") {
          const r = seriesMonitoringPolicyReviewOutput.safeParse(
            await seriesPolicyMonitor.prepare(cap, input.query),
          );
          return r.success &&
            matchesSeriesMonitoringPolicyReview(r.data, input.query)
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (
          input.action === "series-policy-confirm" ||
          input.action === "series-policy-undo-confirm"
        ) {
          const r = seriesMonitoringPolicyExecutionOutput.safeParse(
            await (input.action === "series-policy-undo-confirm"
              ? seriesPolicyMonitor.executeUndo(cap, input.query)
              : seriesPolicyMonitor.execute(cap, input.query)),
          );
          return r.success &&
            (r.data.state !== "journal-result" ||
              !("receipt" in r.data.result) ||
              (r.data.result.receipt.source === input.draftId &&
                r.data.result.receipt.operationId === input.query.proof))
            ? r.data
            : { state: "needs-reconciliation" as const };
        }
        const r = seriesMonitoringPolicyReceiptOutput.safeParse(
          input.action === "series-policy-reconcile"
            ? await seriesPolicyMonitor.reconcileReceipt(cap, input.query)
            : await seriesPolicyMonitor.readReceipt(cap, input.query),
        );
        return r.success &&
          (r.data.state === "not-submitted" ||
            (r.data.receipt.source === input.draftId &&
              r.data.receipt.operationId === input.query.operationId))
          ? r.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "season-policy-access-status" ||
      input.action === "season-policy-access-prepare" ||
      input.action === "season-policy-access-confirm"
    ) {
      const result = await seasonPolicyMonitorAccess(
        actor,
        sessionToken,
        scope,
        input,
        permission,
      );
      if (result.state === "season-policy-access-changed")
        seasonPolicyMonitor.clearSource(input.draftId);
      return result;
    }
    if (
      input.action === "season-policy-history" ||
      input.action === "season-policy-undo-prepare" ||
      input.action === "season-policy-undo-confirm" ||
      input.action === "season-policy-inspect" ||
      input.action === "season-policy-prepare" ||
      input.action === "season-policy-confirm" ||
      input.action === "season-policy-receipt" ||
      input.action === "season-policy-reconcile"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "season-policy-history") {
          const r = seasonMonitoringPolicyHistoryOutput.safeParse(
            await seasonPolicyMonitor.history(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.entries.length <= input.query.limit &&
                r.data.entries.every((e) => e.actor === actor)))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "season-policy-undo-prepare") {
          const r = seasonMonitoringPolicyUndoReviewOutput.safeParse(
            await seasonPolicyMonitor.prepareUndo(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.undoOf === input.query.operationId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "season-policy-inspect") {
          const r = seasonMonitoringPolicyInspectionOutput.safeParse(
            await seasonPolicyMonitor.inspect(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.seriesId === input.query.seriesId &&
                r.data.tvdbId === input.query.tvdbId &&
                r.data.seasonNumber === input.query.seasonNumber))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "season-policy-prepare") {
          const r = seasonMonitoringPolicyReviewOutput.safeParse(
            await seasonPolicyMonitor.prepare(cap, input.query),
          );
          return r.success &&
            matchesSeasonMonitoringPolicyReview(r.data, input.query)
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (
          input.action === "season-policy-confirm" ||
          input.action === "season-policy-undo-confirm"
        ) {
          const r = seasonMonitoringPolicyExecutionOutput.safeParse(
            await (input.action === "season-policy-undo-confirm"
              ? seasonPolicyMonitor.executeUndo(cap, input.query)
              : seasonPolicyMonitor.execute(cap, input.query)),
          );
          return r.success &&
            (r.data.state !== "journal-result" ||
              !("receipt" in r.data.result) ||
              (r.data.result.receipt.source === input.draftId &&
                r.data.result.receipt.operationId === input.query.proof))
            ? r.data
            : { state: "needs-reconciliation" as const };
        }
        const r = seasonMonitoringPolicyReceiptOutput.safeParse(
          input.action === "season-policy-reconcile"
            ? await seasonPolicyMonitor.reconcileReceipt(cap, input.query)
            : await seasonPolicyMonitor.readReceipt(cap, input.query),
        );
        return r.success &&
          (r.data.state === "not-submitted" ||
            (r.data.receipt.source === input.draftId &&
              r.data.receipt.operationId === input.query.operationId))
          ? r.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (
      input.action === "movie-monitoring-access-status" ||
      input.action === "movie-monitoring-access-prepare" ||
      input.action === "movie-monitoring-access-confirm"
    ) {
      const result = await movieMonitorAccess(
        actor,
        sessionToken,
        scope,
        input,
        permission,
      );
      if (result.state === "movie-monitoring-access-changed") {
        {
          movieMonitor.clearSource(input.draftId);
          monitoringRules.clearSource(input.draftId);
        }
        episodeMonitoringBatch.clearSource(input.draftId);
        movieMonitoringBatch.clearSource(input.draftId);
      }
      return result;
    }
    if (
      input.action === "movie-monitoring-undo-prepare" ||
      input.action === "movie-monitoring-history" ||
      input.action === "movie-monitoring-inspect" ||
      input.action === "movie-monitoring-prepare" ||
      input.action === "movie-monitoring-confirm" ||
      input.action === "movie-monitoring-receipt" ||
      input.action === "movie-monitoring-reconcile"
    ) {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "not-submitted" as const };
      try {
        const cap = {
          actor,
          scope,
          channel: "web" as const,
          sessionDigest: digest,
          permission,
        };
        if (input.action === "movie-monitoring-history") {
          const r = movieMonitoringHistoryOutput.safeParse(
            await movieMonitor.history(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.entries.length <= input.query.limit &&
                r.data.entries.every((e) => e.actor === actor)))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "movie-monitoring-undo-prepare") {
          const r = movieMonitoringUndoReviewOutput.safeParse(
            await movieMonitor.prepareUndo(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.undoOf === input.query.operationId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "movie-monitoring-inspect") {
          const r = movieMonitoringInspectionOutput.safeParse(
            await movieMonitor.inspect(cap, input.query),
          );
          return r.success &&
            (r.data.state === "not-submitted" ||
              (r.data.source === input.draftId &&
                r.data.nativeMovieId === input.query.nativeMovieId &&
                r.data.tmdbId === input.query.tmdbId))
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "movie-monitoring-prepare") {
          const r = movieMonitoringReviewOutput.safeParse(
            await movieMonitor.prepare(cap, input.query),
          );
          return r.success && matchesMovieMonitoringReview(r.data, input.query)
            ? r.data
            : { state: "not-submitted" as const };
        }
        if (input.action === "movie-monitoring-confirm") {
          const r = movieMonitoringExecutionOutput.safeParse(
            await movieMonitor.execute(cap, input.query),
          );
          return r.success &&
            (r.data.state !== "journal-result" ||
              !("receipt" in r.data.result) ||
              (r.data.result.receipt.source === input.draftId &&
                r.data.result.receipt.operationId === input.query.proof))
            ? r.data
            : { state: "needs-reconciliation" as const };
        }
        const r = movieMonitoringReceiptOutput.safeParse(
          input.action === "movie-monitoring-reconcile"
            ? await movieMonitor.reconcileReceipt(cap, input.query)
            : await movieMonitor.readReceipt(cap, input.query),
        );
        return r.success &&
          (r.data.state === "not-submitted" ||
            (r.data.receipt.source === input.draftId &&
              r.data.receipt.operationId === input.query.operationId))
          ? r.data
          : { state: "not-submitted" as const };
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "targeted-search-execute")
      return executeTargeted(actor, scope, input.query, "web", permission);
    if (input.action === "targeted-batch-execute")
      return executeBatch(actor, scope, input.query, "web", permission);
    if (input.action === "review") {
      const denied = { state: "denied" } as const;
      if (!activeArrReviewInput.safeParse(input).success) return denied;
      const pin = approval.find(input.draftId);
      if (!pin) return denied;
      const productionRelease =
        options.productionReleaseReviews && input.review === "releases";
      const productionGrab =
        options.productionNativeReleaseGrab === true &&
        input.review === "releases" &&
        classifyProductionReleaseGrab(input)?.review === true;
      if (
        productionRelease &&
        (!(
          productionGrab
            ? privateReleaseSearchInput
            : productionReleaseSearchInput
        ).safeParse(input.query).success ||
          pin.allowPlainHttp === true ||
          !pin.baseUrl.startsWith("https://"))
      )
        return denied;
      const releaseQuery =
        productionGrab && input.review === "releases" ? input.query : null;
      const target = releaseQuery
        ? isolatedReleaseTarget.safeParse(releaseQuery.target)
        : null;
      const access = productionGrab
        ? await currentProductionGrabGrant(
            actor,
            sessionToken,
            input.draftId,
            permission,
          )
        : null;
      const grabAuthority =
        releaseQuery?.sessionId && target?.success && access
          ? {
              actor,
              scope,
              source: input.draftId,
              sessionId: releaseQuery.sessionId,
              target: target.data,
              ...access,
            }
          : null;
      if (
        productionGrab &&
        (!grabAuthority ||
          (releaseQuery?.confirmPreparationRef &&
            !productionGrabReviews.admitsConfirmation(
              grabAuthority,
              releaseQuery.confirmPreparationRef,
            )))
      )
        return denied;
      // AUTH-002: ordinary read grants never admit an observer's interactive search.
      // Legacy local reviews retain their administrator-only admission.
      const guarded: Permission = {
        ...permission,
        stillSignedIn: async () => {
          if (!(await permission.stillSignedIn()) || permission.signal.aborted)
            return false;
          if (
            productionRelease ||
            (options.productionMetadataReviews &&
              isProductionMetadataReview(input.review))
          ) {
            const digest = readWebSessionDigest(sessionToken);
            if (!digest) return false;
            try {
              const role = await store.readWebBusinessRoleProof(actor, digest);
              if (
                !(
                  productionRelease
                    ? productionReleaseRoleAllows
                    : productionMetadataRoleAllows
                )(role, permission.customRead, digest)
              )
                return false;
              if (productionGrab) {
                const current = await currentProductionGrabGrant(
                  actor,
                  sessionToken,
                  input.draftId,
                  permission,
                );
                if (
                  !role ||
                  !productionReleaseGrabRoleAllows(role, input) ||
                  !current ||
                  !grabAuthority ||
                  current.epoch !== grabAuthority.epoch ||
                  current.activationId !== grabAuthority.activationId
                )
                  return false;
              }
              if (
                role?.kind === "builtin" &&
                role.roleKey === "administrator"
              ) {
                const installation =
                  await store.readAdministratorInstallation(actor);
                if (
                  installation.state !== "available" ||
                  installation.report.administrator !== "configured" ||
                  installation.report.secondFactor !== "confirmed"
                )
                  return false;
              }
              return (
                !permission.signal.aborted && (await permission.stillSignedIn())
              );
            } finally {
              digest.fill(0);
            }
          }
          if (
            input.review !== "releases" &&
            input.review !== "radarr-lookup" &&
            input.review !== "sonarr-lookup" &&
            input.review !== "sonarr-prepare-addition" &&
            input.review !== "radarr-prepare-addition"
          )
            return true;
          const role = await store.readAdministratorInstallation(actor);
          return (
            role.state === "available" &&
            role.report.administrator === "configured" &&
            role.report.secondFactor === "confirmed" &&
            !permission.signal.aborted
          );
        },
      };
      if (!(await guarded.stillSignedIn())) return denied;
      const digest = Buffer.from(pin.keySha256, "hex");
      try {
        const binding = () =>
          store.readActiveArrBinding(
            actor,
            input.draftId,
            pin.baseUrl,
            pin.address,
            digest,
            options.openEnvelope,
            ...(guarded.customRead ? ([guarded.customRead] as const) : []),
          );
        const initial = await binding();
        if (
          !initial ||
          permission.signal.aborted ||
          !(await guarded.stillSignedIn())
        )
          return denied;
        const result = await reviewActive(
          actor,
          scope,
          input,
          guarded,
          initial.revision,
        );
        const current = await binding();
        if (
          current?.revision !== initial.revision ||
          permission.signal.aborted ||
          !(await guarded.stillSignedIn())
        )
          return denied;
        if (
          productionGrab &&
          grabAuthority &&
          releaseQuery &&
          result.state === "review"
        ) {
          const page = privateReleasePageOutput.safeParse(result.result);
          if (!page.success) return denied;
          const data = page.data;
          if (data.status !== "unavailable" && data.status !== "busy") {
            const p = data.preparation,
              c = data.confirmation;
            if (
              p?.status === "revalidated" &&
              (!data.rows.some((row) => row.rank === p.rank) ||
                !productionGrabReviews.remember(
                  grabAuthority,
                  p.preparationRef,
                  p.rank,
                  p.expiresAt,
                ))
            )
              return denied;
            if (c) {
              const evidence = c.duplicateEvidence;
              const after =
                evidence.queue.state === "observed" &&
                evidence.history.state === "observed"
                  ? Math.min(
                      Date.parse(evidence.queue.observedAt),
                      Date.parse(evidence.history.observedAt),
                    )
                  : NaN;
              const clear =
                c.status === "selection-recorded" &&
                (grabAuthority.target.kind === "film" ||
                  evidence.historyFilter === "episode") &&
                completeEmptyNativeDuplicateEvidence(
                  evidence,
                  grabAuthority.target,
                  after,
                  Date.parse(c.confirmedAt),
                );
              if (
                !productionGrabReviews.confirm(
                  grabAuthority,
                  c.preparationRef,
                  c.rank,
                  clear,
                )
              )
                return denied;
            }
          }
        }
        return result;
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "list") {
      const items = await store.listActiveArrSources(actor);
      if (!(await permission.stillSignedIn()) || permission.signal.aborted)
        return { state: "denied" } as const;
      if (items === null) return { state: "unavailable" } as const;
      const rows = items.slice(0, 100);
      const visible = options.readWebhookSummary
        ? await Promise.all(
            rows.map(async (item) => {
              const summary = await options.readWebhookSummary!(
                actor,
                item.id,
              ).catch(() => null);
              return summary ? { ...item, webhook: summary } : item;
            }),
          )
        : rows;
      if (!(await permission.stillSignedIn()) || permission.signal.aborted)
        return { state: "denied" } as const;
      const layout =
        typeof store.runDashboardLayout === "function"
          ? await dashboard(
              actor,
              sessionToken,
              { action: "dashboard-layout-read" },
              permission,
            )
          : null;
      if (!(await permission.stillSignedIn()) || permission.signal.aborted)
        return { state: "denied" as const };
      return {
        state: "listed",
        items: visible,
        truncated: items.length > 100,
        ...(layout?.state === "visible"
          ? { dashboardLayout: layout.layout }
          : {}),
      } as const;
    }
    const id = input.draftId;
    if (input.action === "read") return activeReader(actor, id, permission);
    if (input.action === "library-statistics") {
      const result = await activeReader(actor, id, {
        ...permission,
        includeLibraryMetadata: true,
      });
      if (
        result.state !== "available" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return { state: "denied" as const };
      const query = { source: id, page: 1, includeStatistics: true as const };
      const projected = privateSingleCataloguePageOutput.safeParse(
        projectPrivateCataloguePage(result, query),
      );
      return projected.success &&
        projected.data.state === "observed" &&
        matchesPrivateCatalogueStatistics(projected.data, query) &&
        !permission.signal.aborted &&
        (await permission.stillSignedIn())
        ? {
            state: "library-statistics" as const,
            result: projected.data.statistics!,
          }
        : { state: "denied" as const };
    }

    if (input.action === "command-reconcile")
      return reconcile(
        actor,
        { source: id, operationId: input.operationId },
        permission,
      );
    if (input.action === "command-status")
      return (
        (await commandStatus(
          actor,
          { source: id, operationId: input.operationId },
          permission,
        )) ?? { state: "denied" as const }
      );
    if (input.action === "journal") {
      if (options.productionStoredObservationProof) {
        const digest = readWebSessionDigest(sessionToken);
        if (!digest) return { state: "denied" as const };
        try {
          const result = await readStoredObservation(
            actor,
            id,
            permission,
            () =>
              journal(
                actor,
                {
                  source: id,
                  ...(input.after ? { after: input.after } : {}),
                  ...(input.operation ? { operation: input.operation } : {}),
                  ...(input.summaryDays !== undefined
                    ? { summaryDays: input.summaryDays }
                    : {}),
                },
                permission,
                {
                  digest,
                  ...(permission.customRead
                    ? { custom: permission.customRead }
                    : {}),
                },
              ),
          );
          return result
            ? { ...result, state: "journal" as const }
            : { state: "denied" as const };
        } finally {
          digest.fill(0);
        }
      }
      const pin = approval.find(id);
      if (!pin) return { state: "denied" } as const;
      const digest = Buffer.from(pin.keySha256, "hex");
      try {
        const binding = await store.readActiveArrBinding(
          actor,
          id,
          pin.baseUrl,
          pin.address,
          digest,
          options.openEnvelope,
        );
        if (!binding) return { state: "denied" } as const;
        const result = await journal(
          actor,
          {
            source: id,
            ...(input.after ? { after: input.after } : {}),
            ...(input.operation ? { operation: input.operation } : {}),
            ...(input.summaryDays !== undefined
              ? { summaryDays: input.summaryDays }
              : {}),
          },
          permission,
        );
        // Refuse the result if the mounted source binding changed during read.
        const current = await store.readActiveArrBinding(
          actor,
          id,
          pin.baseUrl,
          pin.address,
          digest,
          options.openEnvelope,
        );
        return result &&
          current?.revision === binding.revision &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? { ...result, state: "journal" as const }
          : ({ state: "denied" } as const);
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "disable") {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" } as const;
      try {
        if (!(await store.disableArrConnection(actor, id, digest)))
          return { state: "denied" } as const;
        clearSourceProofs(id);
        return { state: "disabled" } as const;
      } finally {
        digest.fill(0);
      }
    }
    const pin = approval.find(id);
    if (!pin) return { state: "not-approved" } as const;
    const issued =
      input.action === "test" ? Date.now() : Number(input.proof.slice(0, 13));
    const validAge = () => Date.now() >= issued && Date.now() - issued < ttl;
    if (!validAge()) return { state: "stale" } as const;
    if (input.action === "activate") {
      const recorded = proofs.get(input.proof);
      if (
        !recorded ||
        recorded.actor !== actor ||
        recorded.scope !== scope ||
        recorded.id !== id
      )
        return { state: "stale" } as const;
      proofs.delete(input.proof);
    }
    const observed = await withDraft(
      actor,
      id,
      permission,
      async (read, target, permit, revision) => {
        const status = await createVerifiedArrStatus(read)(target, permit);
        if (status.state !== "reachable") return null;
        const refs = await createVerifiedArrFixtureReferences(read)(
          target,
          permit,
        );
        if (
          !refs ||
          refs.profiles.state !== "available" ||
          refs.folders.state !== "available"
        )
          return null;
        return {
          revision,
          version: status.version,
          kind: target.kind,
          profiles: refs.profiles.rows,
          folders: refs.folders.rows,
        };
      },
    );
    if (observed.state !== "available") return observed;
    const { revision, version, kind, profiles, folders } = observed.value;
    const proof = createHmac("sha256", proofKey)
      .update(
        JSON.stringify([
          "activate-read-only-v1",
          actor,
          scope,
          id,
          revision,
          pin.address,
          version,
          profiles,
          folders,
          issued,
        ]),
      )
      .digest("hex");
    if (
      !validAge() ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return { state: "stale" } as const;
    if (input.action === "test") {
      const token = issued + "." + proof;
      for (const [key, value] of proofs)
        if (
          (value.actor === actor && value.scope === scope && value.id === id) ||
          Date.now() - Number(key.slice(0, 13)) >= ttl
        )
          proofs.delete(key);
      if (proofs.size >= 64) {
        const oldest = proofs.keys().next().value;
        if (oldest) proofs.delete(oldest);
      }
      proofs.set(token, { actor, scope, id });
      return {
        state: "tested",
        kind,
        version,
        profiles: profiles.length,
        folders: folders.length,
        proof: token,
      } as const;
    }
    if (
      !timingSafeEqual(Buffer.from(proof), Buffer.from(input.proof.slice(14)))
    )
      return { state: "stale" } as const;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return { state: "denied" } as const;
    try {
      if (
        !(await store.activateArrConnection(
          actor,
          {
            id,
            revision,
            address: pin.address,
            version,
            testedAt: issued,
            ...(options.productionPlainHttpRead === true &&
            pin.allowPlainHttp === true
              ? { productionPlainHttpRead: true as const }
              : {}),
          },
          digest,
        ))
      )
        return { state: "stale" } as const;
      clearSourceProofs(id);
      return { state: "activated", mode: "read-only" } as const;
    } finally {
      digest.fill(0);
    }
  };
  const exposed: typeof run & {
    renderCalendarFeed?: typeof calendarSubscriptions.render;
  } = Object.assign(run, { renderCalendarFeed: calendarSubscriptions.render });
  return exposed;
}
