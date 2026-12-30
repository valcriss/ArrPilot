export { productVersion, readProductVersion } from "./product-version.js";
export { type Clock, systemClock } from "./clock.js";
export {
  createAnonymousExecutionContext,
  type AnonymousExecutionContext,
  type ExecutionContext,
  type InteractiveSource,
} from "./execution-context.js";
export {
  demoSeriesPath,
  readDemoSeriesResult,
  type DemoSeries,
  type DemoSeriesResult,
} from "./demo-series.js";
export {
  demoMoviesPath,
  readDemoMoviesResult,
  type DemoMovie,
  type DemoMoviesResult,
} from "./demo-movies.js";
export {
  demoLibraryPath,
  demoSourceIdPattern,
  maxDemoSources,
  readDemoLibraryResult,
  type DemoLibraryResult,
  type DemoSourceResult,
} from "./demo-library.js";
export {
  demoLibrarySearchPath,
  demoLibraryCursorPattern,
  queryDemoLibrary,
  readDemoLibraryPage,
  type DemoLibraryQuery,
  type DemoLibraryPage,
} from "./demo-library-query.js";
export {
  demoLibraryWorksPath,
  readDemoWorksResult,
  indexDemoWorks,
  summarizeDemoWorks,
  type DemoWorksResult,
  readDemoWorkEvidence,
  type DemoWorkCopy,
  type DemoWorkEvidence,
  type DemoWorkGroup,
  type DemoWorkIndex,
} from "./demo-library-identity.js";
export {
  demoHealthPath,
  maxDemoHealthChanges,
  type DemoHealthChange,
  recordDemoHealthChange,
  readDemoHealth,
  selectDemoHealthSource,
  type DemoHealthResult,
} from "./demo-health.js";
export {
  demoQueueObservations,
  type DemoQueueObservation,
} from "./demo-queue-observation.js";
export { demoGenres, isDemoGenre, type DemoGenre } from "./demo-genres.js";
export {
  demoMissingWorkUnresolvedReasons,
  type DemoMissingFilmWork,
} from "./demo-missing-film-works.js";
export {
  demoMissingFilmsPath,
  demoMissingFilmStates,
  demoFilmMinimums,
  demoFilmDateSources,
  demoCollectionMemberStates,
  demoCollectionObservations,
  maxDemoCollectionMembers,
  maxDemoCollectionsPerSource,
  summarizeDemoMissingFilms,
  readDemoMissingFilms,
  type DemoMissingFilms,
  type DemoFilmReleaseEvidence,
  isDay,
} from "./demo-missing-films.js";
export {
  demoEpisodePeerObservations,
  type DemoEpisodeComparison,
} from "./demo-episode-comparisons.js";
export {
  demoMissingEpisodesPath,
  demoMissingEpisodeStates,
  demoSeriesLifecycles,
  demoEpisodeObservations,
  maxDemoEpisodesPerSource,
  summarizeDemoMissingEpisodes,
  readDemoMissingEpisodes,
  type DemoMissingEpisodes,
  type DemoEpisodeFacts,
} from "./demo-missing-episodes.js";
export {
  filterDemoMissingRows,
  demoMissingDateSources,
  demoMissingDecisionReasons,
  maxDemoMissingAgeDays,
  projectDemoMissingFilms,
  projectDemoMissingEpisodes,
  type DemoMissingSearchQuery,
  type DemoMissingSearchRow,
} from "./demo-missing-query.js";
export {
  demoProfileLabel,
  demoNativeQualityStates,
  integer32,
  type DemoNativeQuality,
  type DemoNativeQualityState,
  readDemoNativeFilmProfile,
  type DemoNativeFilmProfile,
} from "./demo-native-film-profile.js";
export {
  maxDemoMatchedRadarrFormats,
  readDemoMatchedRadarrFormats,
  type DemoMatchedRadarrFormat,
} from "./demo-matched-radarr-formats.js";
export {
  demoMediaLabelPattern,
  maxDemoAudioStreams,
  maxDemoSubtitleStreams,
  demoTrackLanguagePattern,
  projectDemoFilmMediaInfo,
  type DemoFilmMediaInfo,
} from "./demo-film-media-info.js";
export {
  demoCandidateId,
  demoCandidateDecisions,
  demoCandidateReasons,
  maxDemoCandidatesPerFilm,
  maxDemoFilmCandidateGroups,
  type DemoFilmCandidates,
} from "./demo-film-candidates.js";
export {
  demoFilmResolutions,
  demoFilmQualityStates,
  type DemoFilmQuality,
} from "./demo-film-quality.js";

export {
  demoCandidateObservationStates,
  demoCandidateTtlMs,
  demoCandidateSourceStates,
  demoCandidateTimestampPattern,
} from "./demo-candidate-observation.js";
export {
  demoCandidateFilters,
  defaultDemoCandidateFilter,
  filterDemoFilmCandidates,
  isDemoCandidateFilter,
} from "./demo-candidate-filter.js";
export { readDemoFileSize, demoFileSizeDelta } from "./demo-file-size.js";
export {
  demoEpisodeScopeKinds,
  projectDemoEpisodeCandidateScope,
  type DemoEpisodeCandidateScopes,
  demoEpisodeScopeMatches,
  maxDemoEpisodeScopeGroups,
  maxDemoDeclaredEpisodes,
} from "./demo-episode-candidate-scopes.js";

export {
  demoReleasePagePath,
  demoFilmReleaseReviewPath,
  demoFilmPreparePath,
  demoFilmConfirmPath,
  demoFilmReceiptPath,
  demoFilmFollowupPath,
  demoEpisodeReleasePagePath,
  demoEpisodeReleaseReviewPath,
  demoEpisodeReviewBlockReasons,
  demoEpisodeReleaseSimulationPath,
  demoEpisodeReleaseReceiptPath,
  demoEpisodeReleaseFollowupPath,
  demoEpisodeReleaseBatchPath,
  demoEpisodeBatchPreparePath,
  demoEpisodeBatchConfirmPath,
  demoEpisodeBatchReceiptPath,
  demoEpisodeBatchFollowupPath,
  maxDemoEpisodeReleaseBatch,
  demoEpisodeBatchKey,
  demoEpisodeFollowupMilestones,
  demoReleaseSessionPattern,
} from "./demo-release-page.js";

export {
  demoSeasonSorts,
  filterDemoSeasons,
  type DemoSeasonQuery,
} from "./demo-season-query.js";
export {
  demoCalendarPath,
  demoCalendarKinds,
  demoCalendarSourceStates,
  demoScheduleDateOrigins,
  maxDemoCalendarEvents,
  isDemoCalendarRange,
  projectDemoCalendar,
  annotateDemoCalendarChanges,
  filterDemoCalendar,
  listDemoCalendarSeries,
  readDemoCalendar,
  type DemoCalendar,
  type DemoCalendarKind,
  type DemoCalendarEvent,
} from "./demo-calendar.js";
export {
  demoCalendarPeriods,
  maxDemoCalendarPeriodOffset,
  resolveDemoCalendarPeriod,
  type DemoCalendarPeriod,
} from "./demo-calendar-periods.js";
export {
  demoCalendarTimeZones,
  normalizeDemoBroadcastInstant,
  isDemoBroadcastInstant,
  demoBroadcastFormatter,
  type DemoCalendarTimeZone,
} from "./demo-calendar-time.js";
export { serializeDemoCalendarIcs } from "./demo-calendar-ics.js";

export {
  demoFinaleTypes,
  demoSeasonFileStates,
  demoCalendarMilestones,
  isDemoFinaleType,
  type DemoFinaleType,
  type DemoCalendarMilestone,
} from "./demo-season-milestones.js";

export {
  demoCalendarCoverageStates,
  summarizeDemoCalendar,
  type DemoCalendarStatistics,
} from "./demo-calendar-statistics.js";

export {
  demoInboxKinds,
  demoInboxCoverageStates,
  demoInboxItemKey,
  demoInboxReadPath,
  maxDemoInboxReadBatch,
  projectDemoObservationInbox,
  type DemoInboxFilter,
  type DemoInboxKind,
  type DemoObservationInbox,
} from "./demo-observation-inbox.js";

export {
  defaultDemoDigestExamples,
  maxDemoDigestExamples,
  summarizeDemoObservationDigest,
  type DemoObservationDigest,
} from "./demo-observation-digest.js";
export {
  demoDigestModes,
  demoDigestPreferencePath,
  readDemoDigestPreference,
  type DemoDigestPreference,
} from "./demo-digest-preference.js";
export { projectDemoDigestOccurrence } from "./demo-digest-occurrence.js";

export {
  demoComparisonHistoryLimit,
  readDemoComparisonHistory,
  type DemoComparison,
} from "./demo-comparison-history.js";

export { previewDemoDestination } from "./demo-destination.js";
export {
  demoDestinationSettingsPath,
  demoDestinationFixtureDefaults,
  previewDemoDestinationSettings,
  readDemoDestinationCatalog,
  type DemoDestinationCatalog,
} from "./demo-destination-settings.js";

export {
  demoMovieMatches,
  demoMovieSearchTitleLimit,
  searchDemoMovies,
  type DemoMovieMatch,
} from "./demo-movie-search.js";
export {
  demoMovieIdPattern,
  demoMovieRegistrationPath,
  readDemoMovieRegistration,
  type DemoMovieRegistration,
} from "./demo-movie-registration.js";
export {
  demoMoviePreparationFields,
  summarizeDemoMoviePreparation,
  type DemoMoviePreparationField,
  type DemoMovieSettingsFacts,
} from "./demo-movie-summary.js";
export {
  demoMovieTagsPath,
  maxDemoMovieTags,
  readDemoMovieTagCatalogue,
  previewDemoMovieTags,
  type DemoMovieTagChoice,
} from "./demo-movie-tags.js";
export {
  demoMovieIntents,
  describeDemoMovieIntent,
  type DemoMovieIntent,
} from "./demo-movie-intent.js";
export {
  demoSeriesSeasonsPath,
  projectDemoSeriesSeasons,
  readDemoSeriesSeasons,
  type DemoSeriesSelection,
  type DemoSeriesSeasons,
  type DemoSeriesSnapshot,
} from "./demo-series-seasons.js";
export {
  demoSeasonScopeStates,
  maxDemoSeasonChoice,
  previewDemoSeasonScope,
  readDemoSeasonScope,
  readExactDemoSeasonNumbers,
  type DemoSeasonChoice,
  type DemoSeasonScope,
} from "./demo-season-scope.js";
export {
  demoSeriesEpisodesPath,
  demoEpisodePreviewStates,
  demoEpisodeMonitoringModes,
  demoEpisodeMonitoringStates,
  demoEpisodeMonitoringEffects,
  withDemoEpisodeMonitoring,
  type DemoEpisodeMonitoringMode,
  type DemoEpisodeMonitoringPreview,
  demoEpisodePositionKey,
  maxDemoEpisodeChoice,
  projectDemoSeriesEpisodes,
  readDemoSeriesEpisodes,
  type DemoEpisodePosition,
  type DemoSeriesEpisodes,
} from "./demo-series-episodes.js";
export {
  demoFutureSeasonPolicies,
  demoFuturePolicyStates,
  previewDemoSeriesScope,
  readDemoSeriesScope,
  type DemoFutureSeasonPolicy,
  type DemoFuturePolicyPreview,
  type DemoSeriesScopeRequest,
} from "./demo-future-season-policy.js";
export { exactDemoSeriesStatus } from "./demo-series-seasons.js";
export {
  demoSeriesSettingsPath,
  demoSeriesTypes,
  demoSeriesSettingStates,
  demoSeriesReviewStates,
  demoSeriesReviewFields,
  type DemoSeriesReviewField,
  previewDemoSeriesSettings,
  readDemoSeriesSettings,
  type DemoSeriesSettingsChoice,
  type DemoSeriesSettingsPreview,
  type DemoSeriesType,
} from "./demo-series-settings.js";
export {
  demoSeriesBatchReviewPath,
  maxDemoSeriesReviewBatch,
  readDemoSeriesBatchReview,
  validDemoSeriesReviewBatch,
  type DemoSeriesBatchItem,
  type DemoSeriesBatchReview,
  type DemoSeriesBatchRow,
} from "./demo-series-batch-review.js";
export {
  demoSonarrMonitorChoices,
  demoSonarrSearchChoices,
  demoSonarrIntentStates,
  previewDemoSonarrIntent,
  withDemoSonarrIntent,
  matchesDemoSonarrIntent,
  type DemoSonarrMonitoring,
  type DemoSonarrSearch,
  type DemoSonarrIntentRequest,
  type DemoSonarrIntentPreview,
} from "./demo-sonarr-intent.js";
export {
  demoMonitoringSummaryPath,
  readDemoMonitoringSummary,
  summarizeDemoMonitoring,
  type DemoMonitoringSummary,
} from "./demo-monitoring-summary.js";
export {
  demoMonitoringEvidencePath,
  demoMonitoringEvidenceStates,
  projectDemoMonitoringEvidence,
  readDemoMonitoringEvidence,
  type DemoMonitoringEvidence,
} from "./demo-monitoring-evidence.js";
export {
  demoSeriesPausePath,
  demoSeriesActivationPath,
  demoSeriesActivationPhases,
  validDemoSeriesActivationChoice,
  projectDemoSeriesActivation,
  readDemoSeriesActivationResult,
  type DemoSeriesActivationChoice,
  type DemoSeriesActivationRequest,
  type DemoSeriesActivationResult,
  demoSeriesPausePhases,
  validDemoSeriesPauseDays,
  validDemoSeriesPauseChoice,
  validDemoPauseEpisodeSelection,
  projectDemoSeriesPause,
  readDemoSeriesPauseResult,
  type DemoSeriesPauseChoice,
  type DemoSeriesPauseRequest,
  type DemoSeriesPauseResult,
} from "./demo-series-monitoring-pause.js";

export {
  demoSeriesMonitoringBatchPath,
  demoMixedMonitoringBatchPath,
  demoMixedMonitoringItemKey,
  validDemoMixedMonitoringBatch,
  projectDemoMixedMonitoringBatch,
  readDemoMixedMonitoringBatch,
  type DemoMixedMonitoringBatchItem,
  type DemoMixedMonitoringBatchRequest,
  demoMonitoringBatchVisibleStates,
  projectDemoSeriesMonitoringBatch,
  readDemoSeriesMonitoringBatch,
  type DemoMonitoringBatchVisibleState,
  type DemoMonitoringBatchRow,
  type DemoSeriesMonitoringBatchItem,
  type DemoSeriesMonitoringBatchRequest,
  type DemoSeriesMonitoringBatchResult,
} from "./demo-series-monitoring-batch.js";

export {
  demoMonitoringHistoryPath,
  demoMonitoringSimulationPath,
  demoMonitoringSimulationUndoPath,
  demoMonitoringSimulationUndoBatchPath,
  maxDemoMonitoringUndoBatch,
  demoMonitoringUndoBatchBlockers,
  type DemoMonitoringUndoBatchRequest,
  type DemoMonitoringUndoBatchRow,
  type DemoMonitoringUndoBatchResult,
  demoMonitoringRuleReviewPath,
  demoMonitoringRuleListPath,
  demoMonitoringUndoPreviewPath,
  demoMonitoringHistoryIdPattern,
  demoMonitoringHistoryActors,
  demoMonitoringHistoryChannels,
  demoMonitoringHistoryKinds,
  maxDemoMonitoringHistory,
  demoMonitoringUndoDays,
  demoMonitoringUndoFailures,
  projectDemoMonitoringHistory,
  projectDemoMonitoringUndo,
  readDemoMonitoringHistory,
  readDemoMonitoringUndo,
  type DemoMonitoringHistoryEvent,
  type DemoMonitoringHistory,
  type DemoMonitoringUndoRequest,
  type DemoMonitoringUndoPreview,
} from "./demo-monitoring-history.js";

export {
  demoInstallationDiagnosticsPath,
  readDemoInstallationDiagnostics,
  type DemoInstallationDiagnostics,
} from "./demo-installation-diagnostics.js";

export {
  demoArrDiagnosticFailureReasons,
  demoArrDiagnosticQueueStates,
  demoArrDiagnosticVersionPattern,
  demoArrSourceDiagnosticsPath,
  readDemoArrDiagnosticReport,
  type DemoArrDiagnosticFailureReason,
  type DemoArrDiagnosticReport,
  type DemoArrDiagnosticSource,
} from "./demo-arr-source-diagnostics.js";

export {
  scheduledSearchLimits,
  validSearchRule,
  previewScheduledSearch,
  type SearchRuleMode,
  type SearchRuleTarget,
  type SearchRule,
  type SearchRuleObservation,
  type SearchRuleReview,
  type SearchRulePreview,
} from "./scheduled-search-preview.js";
