import { customMcpReadFromBoundAuth } from "./custom-mcp-role-proof.js";
import { matchesLookupPage } from "./private-lookup-pagination.js";
import { createActiveWatchCalendar } from "./active-watch-calendar.js";
import { privateWatchCalendarMcpInput } from "./private-watch-calendar.js";
import { privateGroupedCalendarMcpInput } from "./private-grouped-calendar.js";
import { createActivePersonalCalendar } from "./active-personal-calendar.js";
import { privatePersonalCalendarInput } from "./private-personal-calendar.js";
import {
  createPrivateNotificationOverview,
  notificationOverviewInput,
} from "./private-notification-overview.js";
import {
  qualityGoalGroupReference,
  qualityGoalGroupSources,
} from "./private-quality-goal-group.js";
import {
  createPrivateLibraryQualityGoals,
  qualityGoalCreateInput,
  qualityGoalListInput,
  qualityGoalReadInput,
  qualityGoalRefreshInput,
  qualityGoalManageInput,
  qualityGoalScheduleInput,
  qualityGoalNoticePreferenceInput,
  qualityGoalMcpNoticeListInput,
  qualityGoalMcpNoticeMarkInput,
} from "./private-library-quality-goals.js";
import {
  createPrivateLibrarySearch,
  privateLibrarySearchInput,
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
  privateLibraryTasteInput,
  privateLibraryTasteWriteInput,
  privateLibraryCandidatesInput,
} from "./private-library-taste.js";
import {
  createPrivateLibraryGrowth,
  privateLibraryGrowthInput,
} from "./private-library-growth.js";
import {
  privateCatalogueObservationAvailable,
  privateCatalogueObservationEpoch,
  readPrivateCatalogueObservation,
  readPrivateQualityObservation,
  readPrivateCalendarObservation,
} from "./private-catalogue-observation-cache.js";
import { createPrivateReadAdmission } from "./private-read-admission.js";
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
  privateSourceIncidentsInput,
} from "./private-source-incidents.js";
import {
  createPrivateSourceDiagnostics,
  privateSourceDiagnosticsInput,
} from "./private-source-diagnostics.js";
import {
  createActiveReleaseGrabWorkflow,
  releaseGrabConfirmInput,
} from "./active-release-grab-workflow.js";
import {
  privateMonitoringSummaryInput,
  privateMonitoringSummaryOutput,
  matchesPrivateMonitoringSummary,
} from "./private-monitoring-summary.js";
import { createActiveMonitoringRuleReview } from "./active-monitoring-rule-review.js";
import {
  monitoringRuleCommand,
  monitoringRuleOutput,
  matchesMonitoringRuleOutput,
} from "./monitoring-rule-web-contract.js";
import {
  createActiveEpisodeMonitoringBatch,
  episodeMonitoringBatchConfirmInput,
  episodeMonitoringBatchReceiptInput,
  type EpisodeMonitoringBatchAccess,
} from "./active-episode-monitoring-batch.js";
import { episodeMonitoringBatchInput } from "./sonarr-episode-monitoring-batch-contract.js";
import {
  createActiveMovieMonitoringBatch,
  movieMonitoringBatchConfirmInput,
  movieMonitoringBatchReceiptInput,
  type MovieMonitoringBatchAccess,
} from "./active-movie-monitoring-batch.js";
import { movieMonitoringBatchInput } from "./radarr-movie-monitoring-batch-contract.js";
import {
  createActiveMovieAdditionBatch,
  movieAdditionBatchConfirmInput,
  movieAdditionBatchReceiptInput,
  type MovieAdditionBatchAccess,
} from "./active-movie-addition-batch.js";
import { movieAdditionBatchInput } from "./radarr-movie-addition-batch-contract.js";
import {
  createActiveSeriesAdditionBatch,
  seriesAdditionBatchConfirmInput,
  seriesAdditionBatchReceiptInput,
  type SeriesAdditionBatchAccess,
} from "./active-series-addition-batch.js";
import { seriesAdditionBatchInput } from "./sonarr-series-addition-batch-contract.js";
import {
  matchesPrivateRadarrCollections,
  privateRadarrCollectionsInput,
  privateRadarrCollectionsOutput,
} from "./private-radarr-collections.js";
import {
  createActiveEpisodeMonitoringExecution,
  episodeMonitoringInspectQuery,
  episodeMonitoringPrepareQuery,
  episodeMonitoringConfirmQuery,
  episodeMonitoringReceiptQuery,
  episodeMonitoringHistoryQuery,
  episodeMonitoringUndoQuery,
  episodeModeReviewQuery,
  episodeModeConfirmQuery,
} from "./active-episode-monitoring-execution.js";
import { episodeModeCancelQuery } from "./episode-mode-web-contract.js";
import {
  createActiveSeriesMonitoringPolicyExecution,
  seriesMonitoringPolicyInspectQuery,
  seriesMonitoringPolicyPrepareQuery,
  seriesMonitoringPolicyConfirmQuery,
  seriesMonitoringPolicyReceiptQuery,
  seriesMonitoringPolicyHistoryQuery,
  seriesMonitoringPolicyUndoQuery,
} from "./active-series-monitoring-policy-execution.js";
import {
  createActiveSeasonMonitoringPolicyExecution,
  seasonMonitoringPolicyInspectQuery,
  seasonMonitoringPolicyPrepareQuery,
  seasonMonitoringPolicyConfirmQuery,
  seasonMonitoringPolicyReceiptQuery,
  seasonMonitoringPolicyHistoryQuery,
  seasonMonitoringPolicyUndoQuery,
} from "./active-season-monitoring-policy-execution.js";
import {
  createActiveMovieMonitoringExecution,
  movieMonitoringInspectQuery,
  movieMonitoringPrepareQuery,
  movieMonitoringConfirmQuery,
  movieMonitoringReceiptQuery,
  movieMonitoringHistoryQuery,
  movieMonitoringUndoQuery,
} from "./active-movie-monitoring-execution.js";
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
  seriesAdditionPrepareQuery,
  seriesAdditionConfirmQuery,
  seriesAdditionReceiptQuery,
} from "./active-series-addition-execution.js";
import {
  createActiveMovieAdditionExecution,
  movieAdditionPrepareQuery,
  movieAdditionConfirmQuery,
  movieAdditionReceiptQuery,
} from "./active-movie-addition-execution.js";
import {
  privateRadarrMoviePreparationInput,
  privateRadarrMoviePreparationOutput,
} from "./private-radarr-movie-preparation.js";
import {
  privateRadarrLookupInput,
  privateRadarrLookupOutput,
} from "./private-radarr-title-lookup.js";
import {
  createPrivateDownloadObservations,
  privateDownloadObservationsInput,
} from "./private-download-observations.js";
import {
  createPrivateHealthHistory,
  privateHealthHistoryInput,
} from "./private-health-history.js";
import {
  createPrivateSchedulerInventory,
  privateSchedulerInventoryInput,
} from "./private-scheduler-inventory.js";
import {
  privateQualityProfileMcpInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import {
  privateWantedInput,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import {
  createTargetedSearchExecution,
  targetedSearchExecuteQuery,
} from "./active-arr-targeted-search-execution.js";
import { createPrivateCommandObservation } from "./private-command-observation.js";
import {
  createTargetedSearchBatchExecution,
  targetedBatchExecuteQuery,
} from "./active-arr-targeted-batch-execution.js";
import { createPrivateCommandReconciliation } from "./private-command-reconciliation.js";
import { privateCommandStatusInput } from "./private-command-status.js";
import {
  createPrivateCommandJournal,
  privateCommandJournalInput,
} from "./private-command-journal.js";
import {
  privateReleaseSearchInput,
  privateReleasePageOutput,
  matchesPrivateReleasePage,
} from "./private-arr-release-search.js";
import {
  privateMediaEvidenceInput,
  privateMediaEvidenceOutput,
  matchesPrivateMediaEvidence,
} from "./private-arr-media-evidence.js";
import {
  privateHistoryInput,
  privateHistoryOutput,
  matchesPrivateHistoryPage,
} from "./private-arr-history.js";
import {
  privateQueueInput,
  privateQueueOutput,
  privateQueuePairInput,
  projectPrivateQueuePair,
  matchesPrivateQueuePage,
} from "./private-arr-queue.js";
import {
  privateWorkCatalogueRequest,
  projectObservedWorkCatalogue,
} from "./private-work-catalogue.js";
import {
  privateMixedCatalogueRequest,
  projectPrivateMixedCatalogue,
} from "./private-mixed-catalogue.js";
import { privateMixedAgendaRequest } from "./private-mixed-agenda.js";
import {
  privateSonarrCalendarMcpInput,
  projectPrivateSonarrCalendarPage,
} from "./local-mcp-private-sonarr-calendar.js";
import {
  createApprovedPrivateArrDestinationPreview,
  privateArrDestinationInput,
} from "./private-arr-destination-preview.js";
import { createHash, randomBytes } from "node:crypto";
import {
  privateEpisodePageInput,
  projectPrivateEpisodePage,
} from "./local-mcp-private-episode-page.js";
import {
  privateSeasonCalendarQuery,
  projectPrivateSeasonCalendar,
  matchesPrivateSeasonCalendar,
  privateSeasonCalendarOutput,
} from "./private-season-calendar.js";
import {
  privateCataloguePageInput,
  privateSingleCataloguePageInput,
  projectPrivateCataloguePage,
} from "./local-mcp-private-catalogue-page.js";
import { fixtureSeriesRehearsalRead } from "./fixture-series-rehearsal.js";
import type { FixtureRehearsalCatalogue } from "./fixture-rehearsal-catalogue.js";
import { fixtureMovieCollectionInput } from "./fixture-movie-collection.js";
import { fixtureTitleDestinationInput } from "./fixture-title-destination.js";
import { fixtureTitlePresenceInput } from "./fixture-title-presence.js";
import { createFixtureTitleBatchRehearsal } from "./fixture-title-batch-rehearsal.js";
import {
  createFixtureTitleBatchPreview,
  fixtureTitleBatchInput,
} from "./fixture-title-discovery-batch.js";
import {
  fixtureTitlePagedSearchInput,
  fixtureTitlePageInput,
  fixtureTitleSessionDetailInput,
  fixtureTitleSessionPreviewInput,
} from "./fixture-title-search-sessions.js";
import type { DisposableTitleLookup } from "./private-arr-draft-inspection.js";
import {
  privateCatalogueSearchInput,
  privateCatalogueSelectionInput,
} from "./private-arr-catalogue-selection.js";
import { privateAdditionSimulationRequest } from "./private-arr-draft-simulation.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import type { VerifiedArrConnect } from "./verified-arr-status.js";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";
import {
  createPrivateArrDraftAddition,
  privateAdditionReferenceQuery,
} from "./private-arr-draft-addition.js";
import {
  fixtureAdditionCandidates,
  fixtureAdditionChoiceSchema,
} from "./fixture-addition-preview.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { createLocalMcpPrivateConsent } from "./local-mcp-private-consent.js";
import {
  createPrivatePersonalMediaPreference,
  privatePersonalMediaPreferenceInput,
  privatePersonalMediaPreferenceWriteInput,
} from "./private-personal-media-preference.js";

/** Only construct in the active-source runtime, not the disabled draft
 * fixture. The fresh consent is checked both before and after the read. */
export function createLocalMcpPersonalPreferenceReader(
  options: Parameters<typeof createPrivatePersonalMediaPreference>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const authorize = withPrivateConsent(oauth);
  const preference = createPrivatePersonalMediaPreference(options);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const query = privatePersonalMediaPreferenceInput.safeParse(input);
    if (!query.success || !auth.scopes.includes("preferences:read"))
      return Promise.resolve(null);
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        const result = await preference.read(actor, query.data, permission);
        return result.state === "visible"
          ? {
              ...result,
              canEdit:
                result.canEdit && auth.scopes.includes("preferences:write"),
            }
          : null;
      },
    );
  };
}

/** Never call the DB write with an OAuth token pretending to be a Web
 * session. The exact live grant supplies a capability only for this account,
 * source, and activation, rechecked synchronously in the transaction. */
export function createLocalMcpPersonalPreferenceWriter(
  options: Parameters<typeof createPrivatePersonalMediaPreference>[0],
  oauth: FixtureReadOptions["oauth"],
  approvals: ReturnType<typeof createLocalMcpPrivateConsent>,
) {
  const authorize = withPrivateConsent(oauth);
  const preference = createPrivatePersonalMediaPreference(options);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const query = privatePersonalMediaPreferenceWriteInput.safeParse(input);
    if (!query.success || !auth.scopes.includes("preferences:write"))
      return Promise.resolve(null);
    const guard = approvals.writeAuthorization(auth, query.data.source, signal);
    if (!guard) return Promise.resolve(null);
    return authorize(auth, query.data.source, signal, (actor, permission) =>
      preference.writeOAuth(actor, query.data, permission, guard),
    );
  };
}

/** Local-only account taste profile. Read and recommendation require the
 * explicit preferences:read grant; saves also require the synchronous write
 * authorization and explicit confirmation/expected version. */
export function createLocalMcpLibraryTaste(
  options: Parameters<typeof createPrivateLibraryTaste>[0],
  oauth: FixtureReadOptions["oauth"],
  approvals?: ReturnType<typeof createLocalMcpPrivateConsent>,
) {
  const authorize = withPrivateConsent(oauth),
    taste = createPrivateLibraryTaste(options);
  return {
    read(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = privateLibraryTasteInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      return authorize(
        auth,
        q.data.source,
        signal,
        async (actor, permission) => {
          const value = await taste.read(actor, q.data, permission);
          return value.state === "visible"
            ? {
                ...value,
                canEdit:
                  value.canEdit && auth.scopes.includes("preferences:write"),
              }
            : null;
        },
      );
    },
    save(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = privateLibraryTasteWriteInput.safeParse(input);
      if (
        !q.success ||
        !auth.scopes.includes("preferences:read") ||
        !auth.scopes.includes("preferences:write")
      )
        return Promise.resolve(null);
      const guard = approvals?.writeAuthorization(auth, q.data.source, signal);
      if (!guard) return Promise.resolve(null);
      return authorize(auth, q.data.source, signal, (actor, permission) =>
        taste.save(actor, q.data, permission, undefined, guard),
      );
    },
    candidates(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = privateLibraryCandidatesInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      return authorize(auth, q.data.source, signal, (actor, permission) =>
        taste.candidates(actor, q.data, permission),
      );
    },
  };
}
export function createLocalMcpWatchCalendar(
  options: Parameters<typeof createActiveWatchCalendar>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const authorize = withPrivateGroupConsent(oauth),
    calendar = createActiveWatchCalendar(options);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privateWatchCalendarMcpInput.safeParse(input);
    if (!q.success || !auth.scopes.includes("preferences:read"))
      return Promise.resolve(null);
    return authorize(
      auth,
      q.data.sources.map((s) => s.source),
      signal,
      (actor, p) => calendar(actor, q.data, p),
    );
  };
}
export function createLocalMcpGroupedCalendar(
  options: Parameters<typeof createPrivateArrDraftInspection>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const authorize = withPrivateGroupConsent(oauth);
  const inspect = createPrivateArrDraftInspection(options, "private-web", {
    streamRadarr: true,
  });
  let busy = 0;
  return async (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privateGroupedCalendarMcpInput.safeParse(input);
    if (!q.success || signal.aborted || busy >= 2) return null;
    busy++;
    try {
      return await authorize(
        auth,
        q.data.sources.map((s) => s.source),
        signal,
        (actor, p) =>
          inspect.inspectGroupedAgenda(
            actor,
            q.data.sources.map((s) => ({
              id: s.source,
              kind: s.kind,
              permission: p,
            })),
            q.data,
          ),
      );
    } finally {
      busy--;
    }
  };
}

export function createLocalMcpPersonalCalendar(
  options: Parameters<typeof createActivePersonalCalendar>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const bind = createLocalMcpOAuthReadBinding(oauth);
  const calendar = createActivePersonalCalendar(options);
  return async (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privatePersonalCalendarInput.safeParse(input);
    if (
      !q.success ||
      !auth.scopes.includes("preferences:read") ||
      signal.aborted
    )
      return null;
    const binding = bind(auth);
    if (!binding) return null;
    const allowed = async () => {
      const current = await binding.readRestriction();
      return (
        !signal.aborted &&
        current?.has(q.data.sonarrSource) === true &&
        current.has(q.data.radarrSource)
      );
    };
    if (!(await allowed())) return null;
    const result = await calendar(binding.accountId, q.data, {
      signal,
      ...(customMcpReadFromBoundAuth(auth)
        ? { customRead: customMcpReadFromBoundAuth(auth) }
        : {}),
      stillSignedIn: allowed,
    });
    return (await allowed()) ? result : null;
  };
}

export function createLocalMcpLibraryLists(
  options: Parameters<typeof createPrivateLibraryLists>[0],
  oauth: FixtureReadOptions["oauth"],
  approvals?: ReturnType<typeof createLocalMcpPrivateConsent>,
) {
  const authorize = withPrivateConsent(oauth),
    lists = createPrivateLibraryLists(options);
  return {
    read(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = libraryListReadInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      return authorize(
        auth,
        q.data.source,
        signal,
        async (actor, permission) => {
          const value = await lists.read(actor, q.data, permission);
          const editable = auth.scopes.includes("preferences:write");
          if (value.state === "listed")
            return {
              ...value,
              canCreate: value.canCreate && editable,
              lists: value.lists.map((l) => ({
                ...l,
                canEdit: l.canEdit && editable,
              })),
            };
          if (value.state === "visible")
            return {
              ...value,
              list: { ...value.list, canEdit: value.list.canEdit && editable },
            };
          return null;
        },
      );
    },
    presence(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = libraryListPresenceInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      return authorize(auth, q.data.source, signal, (actor, permission) =>
        lists.presence(actor, q.data, permission),
      );
    },
    save(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = libraryListWriteInput.safeParse(input);
      if (
        !q.success ||
        !auth.scopes.includes("preferences:read") ||
        !auth.scopes.includes("preferences:write")
      )
        return Promise.resolve(null);
      const guard = approvals?.writeAuthorization(auth, q.data.source, signal);
      if (!guard) return Promise.resolve(null);
      return authorize(auth, q.data.source, signal, (actor, permission) =>
        lists.save(actor, q.data, permission, undefined, guard),
      );
    },
  };
}
export function createLocalMcpLibraryQualityGoals(
  options: Parameters<typeof createPrivateLibraryQualityGoals>[0],
  oauth: FixtureReadOptions["oauth"],
  approvals: ReturnType<typeof createLocalMcpPrivateConsent>,
) {
  const authorize = withPrivateGroupConsent(oauth),
    goals = createPrivateLibraryQualityGoals(options),
    overview = createPrivateNotificationOverview(options.store);
  function readGuard(auth: AuthInfo, sources: string[], signal: AbortSignal) {
    const guards = new Map(
      sources.map((source) => [
        source,
        approvals.qualityGoalReadAuthorization(auth, source, signal),
      ]),
    );
    return [...guards.values()].every((g) => g !== null)
      ? {
          authorizeRead: (actor: string, source: string, revision: string) =>
            guards.get(source)?.(actor, source, revision) === true,
        }
      : null;
  }
  function writeGuard(auth: AuthInfo, sources: string[], signal: AbortSignal) {
    const guards = new Map(
      sources.map((source) => [
        source,
        approvals.writeAuthorization(auth, source, signal),
      ]),
    );
    return [...guards.values()].every((g) => g !== null)
      ? {
          authorize: (actor: string, source: string, revision: string) =>
            guards.get(source)?.(actor, source, revision) ?? null,
        }
      : null;
  }
  return {
    notificationOverview(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = notificationOverviewInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      const guard = readGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            overview(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    previewGroup(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalGroupReference.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const scope = qualityGoalGroupSources(q.data);
      const guard = readGuard(auth, scope, signal);
      return guard
        ? authorize(auth, scope, signal, (actor, p) =>
            goals.previewGroup(actor, q.data, p, guard.authorizeRead),
          )
        : Promise.resolve(null);
    },
    noticePreference(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalReadInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = readGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.noticePreference(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    setNoticePreference(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalNoticePreferenceInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = writeGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.setNoticePreference(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    notices(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalMcpNoticeListInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = readGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.notices(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    markNotice(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalMcpNoticeMarkInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = writeGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.markNotice(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    schedule(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalReadInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = readGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.schedule(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    configureSchedule(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalScheduleInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = writeGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.configureSchedule(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    create(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalCreateInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const sources = [...new Set(q.data.targets.map((t) => t.source))],
        guard = writeGuard(auth, sources, signal);
      return guard
        ? authorize(auth, sources, signal, (actor, p) =>
            goals.create(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    list(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalListInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = readGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.list(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    read(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalReadInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = readGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.read(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    refresh(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalRefreshInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = writeGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.refresh(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
    manage(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalManageInput.safeParse(input);
      if (!q.success) return Promise.resolve(null);
      const guard = writeGuard(auth, q.data.sources, signal);
      return guard
        ? authorize(auth, q.data.sources, signal, (actor, p) =>
            goals.manage(actor, q.data, p, guard),
          )
        : Promise.resolve(null);
    },
  };
}
export function createLocalMcpLibraryWatch(
  options: Parameters<typeof createPrivateLibraryWatch>[0],
  oauth: FixtureReadOptions["oauth"],
  approvals?: ReturnType<typeof createLocalMcpPrivateConsent>,
) {
  const authorize = withPrivateConsent(oauth),
    watch = createPrivateLibraryWatch(options);
  return {
    read(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = watchReadInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      return authorize(
        auth,
        q.data.source,
        signal,
        async (actor, permission) => {
          const value = await watch.read(actor, q.data, permission);
          return value.state === "visible"
            ? {
                ...value,
                canEdit:
                  value.canEdit && auth.scopes.includes("preferences:write"),
              }
            : null;
        },
      );
    },
    series(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = watchSeriesInput.safeParse(input);
      if (!q.success || !auth.scopes.includes("preferences:read"))
        return Promise.resolve(null);
      return authorize(auth, q.data.source, signal, (actor, permission) =>
        watch.series(actor, q.data, permission),
      );
    },
    save(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = watchWriteInput.safeParse(input);
      if (
        !q.success ||
        !auth.scopes.includes("preferences:read") ||
        !auth.scopes.includes("preferences:write")
      )
        return Promise.resolve(null);
      const guard = approvals?.writeAuthorization(auth, q.data.source, signal);
      if (!guard) return Promise.resolve(null);
      return authorize(auth, q.data.source, signal, (actor, permission) =>
        watch.save(actor, q.data, permission, undefined, guard),
      );
    },
  };
}
export function createLocalMcpRecentlyAdded(
  options: Parameters<typeof createPrivateRecentlyAdded>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const authorize = withPrivateConsent(oauth),
    read = createPrivateRecentlyAdded(options);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privateRecentlyAddedInput.safeParse(input);
    if (!q.success || !auth.scopes.includes("library:read"))
      return Promise.resolve(null);
    return authorize(auth, q.data.source, signal, (actor, permission) =>
      read(actor, q.data, permission),
    );
  };
}
export function createLocalMcpLibrarySearch(
  options: Parameters<typeof createPrivateLibrarySearch>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const read = createPrivateLibrarySearch(options),
    authorize = withPrivateGroupConsent(oauth);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privateLibrarySearchInput.safeParse(input);
    if (!q.success) return Promise.resolve(null);
    return authorize(auth, q.data.sources, signal, (actor, p) =>
      read(actor, q.data, p),
    );
  };
}
export function createLocalMcpMediaVersions(
  options: Parameters<typeof createPrivateMediaVersions>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const authorize = withPrivateGroupConsent(oauth),
    read = createPrivateMediaVersions(options);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privateMediaVersionsInput.safeParse(input);
    if (!q.success) return Promise.resolve(null);
    return authorize(auth, q.data.sources, signal, (actor, p) =>
      read(actor, q.data, p),
    );
  };
}
function withPrivateGroupConsent(oauth: FixtureReadOptions["oauth"]) {
  const bind = createLocalMcpOAuthReadBinding(oauth);
  return async <T>(
    auth: AuthInfo,
    sources: string[],
    signal: AbortSignal,
    read: (
      actor: string,
      p: {
        signal: AbortSignal;
        stillSignedIn: () => Promise<boolean>;
        readRestriction: () => Promise<ReadonlySet<string> | null>;
      },
    ) => Promise<T | null>,
  ) => {
    if (signal.aborted || !auth.scopes.includes("library:read")) return null;
    try {
      const current = bind(auth);
      if (!current) return null;
      const restricted = () => current.readRestriction();
      const fresh = async () =>
        !signal.aborted &&
        sources.every((s) => allowed?.has(s) === true) &&
        !signal.aborted;
      let allowed = await restricted();
      const recheck = async () => {
        allowed = await restricted();
        return fresh();
      };
      if (!(await recheck())) return null;
      const result = await read(current.accountId, {
        signal,
        ...(customMcpReadFromBoundAuth(auth)
          ? { customRead: customMcpReadFromBoundAuth(auth) }
          : {}),
        stillSignedIn: recheck,
        readRestriction: restricted,
      });
      return (await recheck()) ? result : null;
    } catch {
      return null;
    }
  };
}
export function createLocalMcpLibraryOverview(
  options: Parameters<typeof createPrivateLibraryOverview>[0],
  oauth: FixtureReadOptions["oauth"],
) {
  const authorize = withPrivateGroupConsent(oauth),
    read = createPrivateLibraryOverview(options);
  return (auth: AuthInfo, input: unknown, signal: AbortSignal) => {
    const q = privateLibraryOverviewInput.safeParse(input);
    if (!q.success) return Promise.resolve(null);
    return authorize(auth, q.data.sources, signal, (actor, p) =>
      read(actor, q.data, p),
    );
  };
}
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readFixtureGrantedDraftBinding" | "readFixtureGrantedDraftKey"
>;

type FixtureSourceOptions = {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
};

/** Only fixed recipe sources can be offered during Web consent.
 * Lookup checks current rights and approval without contacting Arr. */
export function createLocalMcpPrivateArrFixtureScope(
  { approval, store, openEnvelope }: FixtureSourceOptions,
  draftIds: readonly string[],
) {
  const sources = [...new Set(draftIds)];
  if (sources.length === 0 || sources.length > 16)
    throw new Error("Invalid private Arr recipe sources");
  return async (accountId: string): Promise<ReadonlySet<string>> => {
    const allowed = new Set<string>();
    for (const id of sources) {
      const row = approval.find(id);
      if (row === null) continue;
      const digest = Buffer.from(row.keySha256, "hex");
      try {
        const binding = await store.readFixtureGrantedDraftBinding(
          accountId,
          id,
          row.baseUrl,
          digest,
          openEnvelope,
        );
        if (binding !== null) allowed.add(id);
      } finally {
        digest.fill(0);
      }
    }
    return allowed;
  };
}

type FixtureReadOptions = FixtureSourceOptions & {
  connect?: VerifiedArrConnect;
  oauth: Parameters<typeof createLocalMcpOAuthReadBinding>[0];
};

function fixtureReader({
  approval,
  store,
  openEnvelope,
  connect,
}: FixtureReadOptions) {
  return {
    approval,
    store: {
      readPrivateArrDraftBinding: store.readFixtureGrantedDraftBinding,
      readApprovedArrDraftKey: store.readFixtureGrantedDraftKey,
    },
    openEnvelope,
    ...(connect === undefined ? {} : { connect }),
  };
}

function withPrivateConsent(oauth: FixtureReadOptions["oauth"]) {
  const bind = createLocalMcpOAuthReadBinding(oauth);
  return async <T>(
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
    read: (
      actor: string,
      permission: {
        signal: AbortSignal;
        stillSignedIn: () => Promise<boolean>;
      },
    ) => Promise<T | null>,
  ): Promise<T | null> => {
    try {
      const current = bind(auth);
      const permitted = async () =>
        !signal.aborted &&
        (await current?.readRestriction())?.has(source) === true &&
        !signal.aborted;
      if (current === null || !(await permitted())) return null;
      const result = await read(current.accountId, {
        signal,
        ...(customMcpReadFromBoundAuth(auth)
          ? { customRead: customMcpReadFromBoundAuth(auth) }
          : {}),
        stillSignedIn: permitted,
      });
      return (await permitted()) ? result : null;
    } catch {
      return null;
    }
  };
}

/** Independent fixture-only capability: a Web administrator session cannot
 * substitute for OAuth and an OAuth grant cannot substitute for a source right.
 * No draft activation, inferred rights, or runtime listener is created. */
export function createLocalMcpPrivateArrRead(options: FixtureReadOptions) {
  const authorize = withPrivateConsent(options.oauth);
  const inspect = createPrivateArrDraftInspection(fixtureReader(options));
  return (auth: AuthInfo, source: string, signal: AbortSignal) =>
    authorize(auth, source, signal, async (actor, permission) => {
      const result = await inspect(actor, source, permission);
      // Do not distinguish unknown, non-approved, changed, or hidden drafts.
      return result.state === "available" || result.state === "unavailable"
        ? result
        : null;
    });
}

/** Opt-in local OAuth recipe. Uses the same approved read contract as the private Web page. */
export function createLocalMcpPrivateCataloguePage(
  options: FixtureReadOptions,
) {
  return createLocalMcpApprovedCataloguePage({
    ...fixtureReader(options),
    oauth: options.oauth,
  });
}

/** Only an independently verified grant can request the live Web read contract.
 * The supplied database still checks the current actor, source and key revision. */
type TargetedStore = Parameters<
  typeof createTargetedSearchExecution
>[0]["store"];
type TargetedBundle = {
  store: TargetedStore;
  commandConnect?: NonNullable<
    Parameters<typeof createTargetedSearchExecution>[0]["commandConnect"]
  >;
  readBinding: (
    actor: string,
    source: string,
  ) => Promise<import("@arrpilot/database").ActiveArrWriteBinding | null>;
};
type MovieAdditionStore = Parameters<
  typeof createActiveMovieAdditionExecution
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type MovieAdditionBundle = {
  execution: ReturnType<typeof createActiveMovieAdditionExecution>;
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
const hasMovieAdditionScope = (auth: AuthInfo) =>
  auth.scopes.length === 3 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("media:search") &&
  auth.scopes.includes("media:add");
type SeriesAdditionStore = Parameters<
  typeof createActiveSeriesAdditionExecution
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type SeriesAdditionBundle = {
  execution: ReturnType<typeof createActiveSeriesAdditionExecution>;
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
const hasSeriesAdditionScope = (auth: AuthInfo) =>
  auth.scopes.length === 3 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("media:search") &&
  auth.scopes.includes("series:add");
type EpisodeMonitoringStore = Parameters<
  typeof createActiveEpisodeMonitoringExecution
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type EpisodeMonitoringBundle = {
  execution: ReturnType<typeof createActiveEpisodeMonitoringExecution>;
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
const hasEpisodeMonitoringScope = (auth: AuthInfo) =>
  auth.scopes.length === 2 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("series:monitor");
type SeriesMonitoringPolicyStore = Parameters<
  typeof createActiveSeriesMonitoringPolicyExecution
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type SeriesMonitoringPolicyBundle = {
  execution: ReturnType<typeof createActiveSeriesMonitoringPolicyExecution>;
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
const hasSeriesMonitoringPolicyScope = (auth: AuthInfo) =>
  auth.scopes.length === 2 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("series:policy");
type SeasonMonitoringPolicyStore = Parameters<
  typeof createActiveSeasonMonitoringPolicyExecution
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type SeasonMonitoringPolicyBundle = {
  execution: ReturnType<typeof createActiveSeasonMonitoringPolicyExecution>;
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
const hasSeasonMonitoringPolicyScope = (auth: AuthInfo) =>
  auth.scopes.length === 2 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("season:policy");
type MovieMonitoringStore = Parameters<
  typeof createActiveMovieMonitoringExecution
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type MovieMonitoringBundle = {
  execution: ReturnType<typeof createActiveMovieMonitoringExecution>;
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
const hasMovieMonitoringScope = (auth: AuthInfo) =>
  auth.scopes.length === 2 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("movie:monitor");
type ReleaseGrabStore = Parameters<
  typeof createActiveReleaseGrabWorkflow
>[0]["store"] &
  Pick<
    Extract<
      Awaited<ReturnType<typeof acquireStartupDatabase>>,
      { status: "verified" }
    >,
    "listActiveArrSources"
  >;
type ReleaseGrabOptions = {
  store: ReleaseGrabStore;
  available: () => boolean;
  fingerprints?: NonNullable<
    Parameters<typeof createActiveReleaseGrabWorkflow>[0]["fingerprints"]
  >;
  connect?: NonNullable<
    Parameters<typeof createActiveReleaseGrabWorkflow>[0]["connect"]
  >;
};
const hasReleaseGrabScope = (auth: AuthInfo) =>
  auth.scopes.length === 2 &&
  auth.scopes.includes("library:read") &&
  auth.scopes.includes("release:grab");
type ReleaseGrabBundle = ReleaseGrabOptions & {
  digest: (
    auth: AuthInfo,
    source: string,
    signal: AbortSignal,
  ) => Uint8Array | null;
};
function releaseScopeFor(auth: AuthInfo) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "mcp-private-release-search-v1",
        auth.clientId,
        auth.resource?.href,
        auth.extra?.["accountId"],
        auth.extra?.["consentId"],
      ]),
    )
    .digest("base64url");
}
const hasTargetedScope = (auth: AuthInfo) =>
  auth.scopes.includes("releases:search") &&
  auth.scopes.includes("downloads:write") &&
  auth.scopes.includes("preferences:read");
export function createLocalMcpApprovedCataloguePage(
  options: Parameters<typeof createPrivateArrDraftInspection>[0] & {
    oauth: FixtureReadOptions["oauth"];
    enableEpisodePages?: boolean;
    enableBoundedRadarrCatalogue?: boolean;
    healthHistory?: ReturnType<typeof createPrivateHealthHistory>;
    downloadObservations?: ReturnType<typeof createPrivateDownloadObservations>;
    libraryGrowth?: ReturnType<typeof createPrivateLibraryGrowth>;
    sourceDiagnostics?: ReturnType<typeof createPrivateSourceDiagnostics>;
    diagnosticReport?: ReturnType<typeof createPrivateDiagnosticReport>;
    sourceDiagnosticsGroup?: ReturnType<
      typeof createPrivateSourceDiagnosticsGroup
    >;
    sourceIncidents?: ReturnType<typeof createPrivateSourceIncidents>;
    schedulerInventory?: ReturnType<typeof createPrivateSchedulerInventory>;
    commandJournal?: ReturnType<typeof createPrivateCommandJournal>;
    commandObservation?: ReturnType<typeof createPrivateCommandObservation>;
    targeted?: TargetedBundle;
    mediaSearchAuthorized?: (actor: string) => Promise<boolean>;
    movieAddition?: MovieAdditionBundle;
    seriesAddition?: SeriesAdditionBundle;
    episodeMonitoring?: EpisodeMonitoringBundle;
    seriesMonitoringPolicy?: SeriesMonitoringPolicyBundle;
    seasonMonitoringPolicy?: SeasonMonitoringPolicyBundle;
    movieMonitoring?: MovieMonitoringBundle;
    releaseGrab?: ReleaseGrabBundle;
    monitoringAutomation?: ReturnType<typeof createActiveMonitoringRuleReview>;
  },
) {
  const authorize = withPrivateConsent(options.oauth);
  const inspect = createPrivateArrDraftInspection(options, "private-web", {
    releaseGrabStaging: options.releaseGrab !== undefined,
  });
  const grab = options.releaseGrab
    ? createActiveReleaseGrabWorkflow({
        store: options.releaseGrab.store,
        inspection: inspect,
        approval: options.approval,
        openEnvelope: options.openEnvelope,
        nativeQualified: options.releaseGrab.available,
        ...(options.releaseGrab.fingerprints
          ? { fingerprints: options.releaseGrab.fingerprints }
          : {}),
        ...(options.releaseGrab.connect
          ? { connect: options.releaseGrab.connect }
          : {}),
      })
    : undefined;
  const movieBatch = options.movieAddition
    ? createActiveMovieAdditionBatch(options.movieAddition.execution)
    : undefined;
  const seriesBatch = options.seriesAddition
    ? createActiveSeriesAdditionBatch(options.seriesAddition.execution)
    : undefined;
  const episodeMonitorBatch = options.episodeMonitoring
    ? createActiveEpisodeMonitoringBatch(options.episodeMonitoring.execution)
    : undefined;
  const movieMonitorBatch = options.movieMonitoring
    ? createActiveMovieMonitoringBatch(options.movieMonitoring.execution)
    : undefined;
  const executeTargeted = options.targeted
    ? createTargetedSearchExecution({
        approval: options.approval,
        store: options.targeted.store,
        openEnvelope: options.openEnvelope,
        inspectWanted: inspect.inspectWanted,
        ...(options.targeted.commandConnect
          ? { commandConnect: options.targeted.commandConnect }
          : {}),
      })
    : undefined;
  const executeBatch = options.targeted
    ? createTargetedSearchBatchExecution({
        approval: options.approval,
        store: options.targeted.store,
        openEnvelope: options.openEnvelope,
        inspectWanted: inspect.inspectWanted,
        ...(options.targeted.commandConnect
          ? { commandConnect: options.targeted.commandConnect }
          : {}),
      })
    : undefined;
  const reconcileCommand =
    options.targeted && options.commandObservation
      ? createPrivateCommandReconciliation({
          approval: options.approval,
          store: options.targeted.store,
          openEnvelope: options.openEnvelope,
          observe: options.commandObservation,
        })
      : undefined;
  const inspectPaged = options.enableBoundedRadarrCatalogue
    ? createPrivateArrDraftInspection(options, "private-web", {
        streamRadarr: true,
      })
    : inspect;
  const refs = new Map<
    string,
    {
      scope: string;
      source: string;
      seriesId: number;
      selection: string;
      expiresAt: number;
    }
  >();
  const activeScopes = createPrivateReadAdmission();
  const clock = () => performance.now();
  const observationNamespace = randomBytes(32).toString("base64url");
  function scopeFor(auth: AuthInfo) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          "mcp-episode-page-v1",
          auth.token,
          auth.clientId,
          auth.resource?.href,
          auth.extra?.["accountId"],
          auth.extra?.["consentId"],
        ]),
      )
      .digest("base64url");
  }
  function issue(
    scope: string,
    source: string,
    seriesId: number,
    selection: string,
  ) {
    if (refs.size >= 1024) refs.delete(refs.keys().next().value!);
    const ref = "eps_" + randomBytes(32).toString("base64url");
    refs.set(ref, {
      scope,
      source,
      seriesId,
      selection,
      expiresAt: clock() + 5 * 60_000,
    });
    return ref;
  }
  const readPage = async (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => {
    const query = privateSingleCataloguePageInput.safeParse(input);
    if (
      !query.success ||
      (query.data.extendedRadarr && !options.enableBoundedRadarrCatalogue)
    )
      return null;
    const scope =
      options.enableEpisodePages && query.data.includeEpisodeRefs
        ? scopeFor(auth)
        : undefined;
    const generation = privateCatalogueObservationEpoch();
    const result = await authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        const observe = async () => {
          // A fresh catalogue can materialize up to 10,000 rows. Share the
          // existing per-actor / global private-read admission with episode and
          // diagnostic tools. A bounded FIFO waits only within the original
          // request deadline, and there is no source read before revalidation.
          if (!(await activeScopes.acquire(actor, permission.signal)))
            return null;
          try {
            if (!(await permission.stillSignedIn())) return null;
            const { extendedRadarr } = query.data;
            const read = extendedRadarr ? inspectPaged : inspect;
            const result = await read(
              actor,
              query.data.source,
              {
                ...permission,
                ...(scope ? { selectionScope: scope } : {}),
                ...(query.data.includeStatistics
                  ? { includeLibraryMetadata: true as const }
                  : {}),
              },
              extendedRadarr ? "Radarr" : undefined,
            );
            if (result.state === "available")
              return projectPrivateCataloguePage(
                result,
                {
                  ...query.data,
                  includeReportedResolution: Boolean(
                    extendedRadarr &&
                    (query.data.includeResolution ||
                      query.data.resolution !== undefined),
                  ),
                },
                (id) => {
                  const selection = result.episodeSelections?.[id];
                  return scope && selection
                    ? issue(scope, query.data.source, id, selection)
                    : undefined;
                },
              );
            return result.state === "unavailable"
              ? {
                  state: "unavailable" as const,
                  ...("reason" in result &&
                  result.reason === "catalogue-too-large"
                    ? { reason: result.reason }
                    : {}),
                }
              : null;
          } finally {
            activeScopes.delete(actor);
          }
        };
        if (!query.data.reuseObservation) return observe();
        // No cache population or reuse while native mutation is in progress.
        if (
          !privateCatalogueObservationAvailable() ||
          !(await permission.stillSignedIn())
        )
          return null;
        const cached = await readPrivateCatalogueObservation(
          [
            observationNamespace,
            scopeFor(auth),
            [...auth.scopes].sort(),
            query.data,
          ],
          observe,
        );
        if (!cached || !(await permission.stillSignedIn())) return null;
        if (cached.value?.state !== "observed") return cached.value;
        return {
          ...cached.value,
          observation: {
            observedAt: cached.observedAt,
            reuse: cached.reuse,
            warning: "not-current-state-proof" as const,
          },
        };
      },
    );
    // Authorization is checked again by authorize after the callback. A
    // mutation, expiry or revocation occurring in that interval invalidates
    // even a page already fetched from memory. Default fresh reads unchanged.
    if (
      query.data.reuseObservation &&
      generation !== privateCatalogueObservationEpoch()
    )
      return null;
    return result;
  };
  async function readEpisodes(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    if (!options.enableEpisodePages) return null;
    const query = privateEpisodePageInput.safeParse(input);
    if (!query.success) return null;
    const scope = scopeFor(auth);
    const ref = refs.get(query.data.episodeRef);
    if (
      !ref ||
      ref.scope !== scope ||
      ref.source !== query.data.source ||
      ref.expiresAt <= clock()
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (
          activeScopes.size >= 2 ||
          activeScopes.has(actor) ||
          ref.expiresAt <= clock()
        )
          return null;
        activeScopes.add(actor);
        try {
          const result = await inspect.inspectSonarrEpisodes(
            actor,
            ref.source,
            ref.seriesId,
            ref.selection,
            {
              ...permission,
              selectionScope: scope,
            },
            query.data.includeFileDetails,
          );
          if (ref.expiresAt <= clock()) return null;
          if (result.state === "available")
            return projectPrivateEpisodePage(
              result.episodes,
              query.data,
              result.seasonCoverage,
              result.observedAt,
            );
          return result.state === "unavailable"
            ? { state: "unavailable" as const }
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readSeasonCalendar(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    if (!options.enableEpisodePages) return null;
    const query = privateSeasonCalendarQuery.safeParse(input);
    if (!query.success || signal.aborted) return null;
    const scope = scopeFor(auth);
    const ref = refs.get(query.data.episodeRef);
    if (
      !ref ||
      ref.scope !== scope ||
      ref.source !== query.data.source ||
      ref.expiresAt <= clock()
    )
      return null;
    const result = await authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (
          activeScopes.size >= 2 ||
          activeScopes.has(actor) ||
          ref.expiresAt <= clock()
        )
          return null;
        activeScopes.add(actor);
        try {
          const observed = await inspect.inspectSonarrEpisodes(
            actor,
            ref.source,
            ref.seriesId,
            ref.selection,
            { ...permission, selectionScope: scope },
          );
          if (ref.expiresAt <= clock()) return null;
          if (observed.state === "available")
            return projectPrivateSeasonCalendar(
              observed.episodes,
              query.data,
              observed.observedAt,
            );
          return observed.state === "unavailable"
            ? { state: "unavailable" as const }
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
    const output = privateSeasonCalendarOutput.safeParse(result);
    return output.success &&
      !signal.aborted &&
      ref.expiresAt > clock() &&
      matchesPrivateSeasonCalendar(output.data, query.data)
      ? output.data
      : null;
  }
  async function readMonitoringSummary(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateMonitoringSummaryInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const out = privateMonitoringSummaryOutput.safeParse(
            await inspectPaged.inspectMonitoringSummary(actor, query.data, {
              ...permission,
              ...(auth.scopes.includes("preferences:read")
                ? { planPreferences: true as const }
                : {}),
            }),
          );
          return out.success &&
            matchesPrivateMonitoringSummary(out.data, query.data)
            ? out.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readSonarrCalendar(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateSonarrCalendarMcpInput.safeParse(input);
    if (!query.success) return null;
    const generation = privateCatalogueObservationEpoch();
    const result = await authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        const observe = async () => {
          if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
          activeScopes.add(actor);
          try {
            const result = await inspect.inspectSonarrCalendar(
              actor,
              query.data.source,
              query.data.window,
              permission,
            );
            if (result.state === "available")
              return projectPrivateSonarrCalendarPage(
                result.rows,
                query.data.page,
                result.observedAt,
              );
            return result.state === "unavailable"
              ? { state: "unavailable" as const }
              : null;
          } finally {
            activeScopes.delete(actor);
          }
        };
        if (!query.data.reuseObservation) return observe();
        if (
          !privateCatalogueObservationAvailable() ||
          !(await permission.stillSignedIn())
        )
          return null;
        const cached = await readPrivateCalendarObservation(
          [
            observationNamespace,
            scopeFor(auth),
            [...auth.scopes].sort(),
            query.data,
          ],
          observe,
        );
        if (!cached || !(await permission.stillSignedIn())) return null;
        if (cached.value?.state !== "observed") return cached.value;
        return {
          ...cached.value,
          observation: {
            observedAt: cached.value.observedAt,
            reuse: cached.reuse,
            warning: "not-current-state-proof" as const,
          },
        };
      },
    );
    return query.data.reuseObservation &&
      generation !== privateCatalogueObservationEpoch()
      ? null
      : result;
  }
  const bindAgenda = createLocalMcpOAuthReadBinding(options.oauth);
  async function readMixedAgenda(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateMixedAgendaRequest.safeParse(input);
    if (!query.success || signal.aborted) return null;
    const binding = bindAgenda(auth);
    if (binding === null) return null;
    const {
      sonarrSource,
      radarrSource,
      window,
      page,
      fileState,
      eventKind,
      monitoring,
      includeStatistics,
    } = query.data;
    const allowed = await binding.readRestriction();
    if (
      signal.aborted ||
      !(allowed?.has(sonarrSource) || allowed?.has(radarrSource))
    )
      return null;
    const actor = binding.accountId;
    if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
    const permission = (source: string) => ({
      signal,
      ...(customMcpReadFromBoundAuth(auth)
        ? { customRead: customMcpReadFromBoundAuth(auth) }
        : {}),
      stillSignedIn: async () =>
        !signal.aborted &&
        (await binding.readRestriction())?.has(source) === true &&
        !signal.aborted,
    });
    activeScopes.add(actor);
    try {
      const result = await inspect.inspectMixedAgenda(
        actor,
        {
          sonarr: { id: sonarrSource, permission: permission(sonarrSource) },
          radarr: { id: radarrSource, permission: permission(radarrSource) },
        },
        {
          window,
          page,
          fileState,
          eventKind,
          ...(monitoring ? { monitoring } : {}),
          ...(includeStatistics ? { includeStatistics } : {}),
        },
      );
      return signal.aborted ? null : result;
    } finally {
      activeScopes.delete(actor);
    }
  }
  async function readSelectedCatalogues<T>(
    auth: AuthInfo,
    signal: AbortSignal,
    first: { id: string; kind?: "Sonarr" | "Radarr" },
    second: { id: string; kind?: "Sonarr" | "Radarr" },
    project: (
      left: ReturnType<typeof classifyCatalogue>,
      right: ReturnType<typeof classifyCatalogue>,
    ) => T,
  ) {
    const binding = bindAgenda(auth);
    if (binding === null || signal.aborted) return null;
    const actor = binding.accountId;
    if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
    const permission = (source: string) => ({
      signal,
      ...(customMcpReadFromBoundAuth(auth)
        ? { customRead: customMcpReadFromBoundAuth(auth) }
        : {}),
      stillSignedIn: async () =>
        !signal.aborted &&
        (await binding.readRestriction())?.has(source) === true &&
        !signal.aborted,
    });
    const firstPermission = permission(first.id);
    const secondPermission = permission(second.id);
    activeScopes.add(actor);
    try {
      if (
        !(await firstPermission.stillSignedIn()) &&
        !(await secondPermission.stillSignedIn())
      )
        return null;
      const left = await inspect(actor, first.id, firstPermission, first.kind);
      const leftReadAt = new Date().toISOString();
      const right = await inspect(
        actor,
        second.id,
        secondPermission,
        second.kind,
      );
      const rightReadAt = new Date().toISOString();
      const current = async (
        id: string,
        entry: typeof left,
        permit: typeof firstPermission,
      ) =>
        entry.state === "available" &&
        entry.observation !== undefined &&
        (await inspect.reviewObservations(
          actor,
          [{ draftId: id, observation: entry.observation }],
          permit,
        ));
      const leftCurrent = await current(first.id, left, firstPermission);
      const rightCurrent = await current(second.id, right, secondPermission);
      const restriction = await binding.readRestriction();
      const leftAllowed = restriction?.has(first.id) === true;
      const rightAllowed = restriction?.has(second.id) === true;
      if (signal.aborted || (!leftAllowed && !rightAllowed)) return null;
      return project(
        classifyCatalogue(left, leftAllowed, leftCurrent, leftReadAt),
        classifyCatalogue(right, rightAllowed, rightCurrent, rightReadAt),
      );
    } finally {
      activeScopes.delete(actor);
    }
  }

  function classifyCatalogue(
    entry: Awaited<ReturnType<typeof inspect>>,
    allowed: boolean,
    current: boolean,
    readAt: string,
  ) {
    if (allowed && current && entry.state === "available")
      return { state: "observed" as const, catalogue: entry, readAt };
    return {
      state: "unavailable" as const,
      ...(allowed &&
      entry.state === "unavailable" &&
      "reason" in entry &&
      entry.reason === "catalogue-too-large"
        ? { reason: entry.reason }
        : {}),
    };
  }

  async function readMixedCatalogue(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateMixedCatalogueRequest.safeParse(input);
    if (!query.success || signal.aborted) return null;
    const { sonarrSource, radarrSource, ...selection } = query.data;
    return readSelectedCatalogues(
      auth,
      signal,
      { id: sonarrSource, kind: "Sonarr" },
      { id: radarrSource, kind: "Radarr" },
      (series, films) =>
        projectPrivateMixedCatalogue(
          selection,
          series.state === "observed"
            ? series.catalogue.kind === "sonarr"
              ? { state: "observed", catalogue: series.catalogue }
              : { state: "unavailable" }
            : series,
          films.state === "observed"
            ? films.catalogue.kind === "radarr"
              ? { state: "observed", catalogue: films.catalogue }
              : { state: "unavailable" }
            : films,
        ),
    );
  }

  async function readWorkCatalogue(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateWorkCatalogueRequest.safeParse(input);
    if (!query.success || signal.aborted) return null;
    const { firstSource, secondSource, ...selection } = query.data;
    return readSelectedCatalogues(
      auth,
      signal,
      { id: firstSource },
      { id: secondSource },
      (first, second) => ({
        ...projectObservedWorkCatalogue(
          selection,
          first.state === "observed" ? first.catalogue : null,
          second.state === "observed" ? second.catalogue : null,
        ),
        ...(selection.includeSourceLimits && {
          sourceLimits: [first, second].map((source) =>
            source.state === "unavailable" ? (source.reason ?? null) : null,
          ),
        }),
        ...(selection.includeObservedAt && {
          observedAt: [
            first.state === "observed" ? first.readAt : null,
            second.state === "observed" ? second.readAt : null,
          ],
        }),
      }),
    );
  }
  const previewDestination =
    createApprovedPrivateArrDestinationPreview(options);
  async function readQueuePair(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateQueuePairInput.safeParse(input);
    if (!query.success || signal.aborted) return null;
    const binding = bindAgenda(auth);
    if (binding === null) return null;
    const { firstSource, secondSource } = query.data;
    const allowed = await binding.readRestriction();
    if (
      signal.aborted ||
      !(allowed?.has(firstSource) || allowed?.has(secondSource))
    )
      return null;
    const actor = binding.accountId;
    if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
    activeScopes.add(actor);
    try {
      const permission = (source: string) => ({
        signal,
        ...(customMcpReadFromBoundAuth(auth)
          ? { customRead: customMcpReadFromBoundAuth(auth) }
          : {}),
        stillSignedIn: async () =>
          !signal.aborted &&
          (await binding.readRestriction())?.has(source) === true &&
          !signal.aborted,
      });
      const result = await inspect.inspectQueuePair(
        actor,
        query.data,
        permission,
      );
      const restriction = await binding.readRestriction();
      if (
        !result ||
        signal.aborted ||
        !(restriction?.has(firstSource) || restriction?.has(secondSource))
      )
        return null;
      return projectPrivateQueuePair(
        restriction?.has(firstSource) &&
          matchesPrivateQueuePage(
            result.first,
            query.data.firstPage,
            query.data.filters,
          )
          ? result.first
          : { state: "unavailable" },
        restriction?.has(secondSource) &&
          matchesPrivateQueuePage(
            result.second,
            query.data.secondPage,
            query.data.filters,
          )
          ? result.second
          : { state: "unavailable" },
      );
    } finally {
      activeScopes.delete(actor);
    }
  }

  async function readMediaEvidence(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateMediaEvidenceInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const result = await inspect.inspectMediaEvidence(
            actor,
            query.data,
            permission,
          );
          const output = privateMediaEvidenceOutput.safeParse(result);
          return output.success &&
            matchesPrivateMediaEvidence(output.data, query.data)
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readCommandStatus(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateCommandStatusInput.safeParse(input);
    if (!query.success || !options.commandObservation) return null;
    const observe = options.commandObservation;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await observe(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function reconcileCommandReceipt(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateCommandStatusInput.safeParse(input);
    if (!query.success || !reconcileCommand || !hasTargetedScope(auth))
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await reconcileCommand(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readSourceIncidents(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateSourceIncidentsInput.safeParse(input),
      read = options.sourceIncidents;
    if (!query.success || !read) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await read(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readDiagnosticReport(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateDiagnosticReportInput.safeParse(input),
      read = options.diagnosticReport;
    if (!query.success || !read) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await read(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readSourceDiagnosticsGroup(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const q = privateSourceDiagnosticsGroupInput.safeParse(input),
      read = options.sourceDiagnosticsGroup;
    if (!q.success || !read || signal.aborted) return null;
    const binding = bindAgenda(auth);
    if (!binding) return null;
    const actor = binding.accountId;
    if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
    activeScopes.add(actor);
    try {
      return await read(actor, q.data, {
        signal,
        ...(customMcpReadFromBoundAuth(auth)
          ? { customRead: customMcpReadFromBoundAuth(auth) }
          : {}),
        stillSignedIn: async () =>
          !signal.aborted &&
          (await binding.readRestriction()) !== null &&
          !signal.aborted,
        readRestriction: async () => await binding.readRestriction(),
      });
    } finally {
      activeScopes.delete(actor);
    }
  }
  async function readSourceDiagnostics(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateSourceDiagnosticsInput.safeParse(input),
      read = options.sourceDiagnostics;
    if (!query.success || !read) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await read(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readDownloadObservations(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateDownloadObservationsInput.safeParse(input),
      read = options.downloadObservations;
    if (!query.success || !read) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await read(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readLibraryGrowth(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateLibraryGrowthInput.safeParse(input),
      read = options.libraryGrowth;
    if (!query.success || !read) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await read(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readHealthHistory(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateHealthHistoryInput.safeParse(input),
      history = options.healthHistory;
    if (!query.success || !history) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await history(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readSchedulerInventory(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateSchedulerInventoryInput.safeParse(input);
    const inventory = options.schedulerInventory;
    if (!query.success || !inventory) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await inventory(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readCommandJournal(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateCommandJournalInput.safeParse(input);
    if (!query.success || !options.commandJournal) return null;
    const journal = options.commandJournal;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await journal(actor, query.data, permission);
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readQualityProfiles(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateQualityProfileMcpInput.safeParse(input);
    if (!query.success) return null;
    const { reuseObservation, ...request } = query.data;
    const generation = privateCatalogueObservationEpoch();
    const result = await authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        const observe = async () => {
          if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
          activeScopes.add(actor);
          try {
            const output = privateQualityProfileOutput.safeParse(
              await inspect.inspectQualityProfiles(actor, request, permission),
            );
            return output.success &&
              matchesPrivateQualityProfile(output.data, request)
              ? output.data
              : null;
          } finally {
            activeScopes.delete(actor);
          }
        };
        if (!reuseObservation) return observe();
        if (
          !privateCatalogueObservationAvailable() ||
          !(await permission.stillSignedIn())
        )
          return null;
        const cached = await readPrivateQualityObservation(
          [
            observationNamespace,
            scopeFor(auth),
            [...auth.scopes].sort(),
            request,
          ],
          observe,
        );
        if (!cached || !(await permission.stillSignedIn())) return null;
        if (cached.value?.state !== "observed") return cached.value;
        return {
          ...cached.value,
          observation: {
            observedAt: cached.value.observedAt,
            reuse: cached.reuse,
            warning: "not-current-state-proof" as const,
          },
        };
      },
    );
    return reuseObservation && generation !== privateCatalogueObservationEpoch()
      ? null
      : result;
  }
  async function readWanted(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateWantedInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const write =
            query.data.targetedSearch && hasTargetedScope(auth)
              ? await options.targeted?.readBinding(actor, query.data.source)
              : null;
          const output = privateWantedOutput.safeParse(
            await inspect.inspectWanted(actor, query.data, {
              ...permission,
              ...(query.data.targetedSearch
                ? {
                    selectionScope: scopeFor(auth),
                    ...(write ? { planWriteEpoch: write.writeEpoch } : {}),
                    ...(auth.scopes.includes("preferences:read")
                      ? { planPreferences: true as const }
                      : {}),
                  }
                : {}),
            }),
          );
          return output.success &&
            matchesPrivateWantedPage(output.data, query.data)
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function executeTargetedSearch(
    auth: AuthInfo,
    raw: unknown,
    signal: AbortSignal,
  ) {
    const query = targetedSearchExecuteQuery.safeParse(raw);
    if (!query.success || !executeTargeted || !hasTargetedScope(auth))
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await executeTargeted(
            actor,
            scopeFor(auth),
            query.data,
            "mcp",
            permission,
          );
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function executeTargetedBatch(
    auth: AuthInfo,
    raw: unknown,
    signal: AbortSignal,
  ) {
    const query = targetedBatchExecuteQuery.safeParse(raw);
    if (!query.success || !executeBatch || !hasTargetedScope(auth)) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await executeBatch(
            actor,
            scopeFor(auth),
            query.data,
            "mcp",
            permission,
          );
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readHistory(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateHistoryInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const result = await inspect.inspectHistory(
            actor,
            query.data,
            permission,
          );
          const output = privateHistoryOutput.safeParse(result);
          return output.success &&
            matchesPrivateHistoryPage(
              output.data,
              query.data.page,
              query.data.filters,
              query.data.relatedTo,
            )
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readDownloadDiagnostics(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateDownloadDiagnosticsInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const output = privateDownloadDiagnosticsOutput.safeParse(
            await inspect.inspectDownloadDiagnostics(
              actor,
              query.data,
              permission,
            ),
          );
          return output.success &&
            matchesPrivateDownloadDiagnostics(output.data, query.data)
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readQueue(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateQueueInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const result = await inspect.inspectQueue(
            actor,
            query.data,
            query.data.comparison
              ? {
                  ...permission,
                  selectionScope: createHash("sha256")
                    .update(
                      JSON.stringify([
                        "mcp-queue-comparison-v1",
                        auth.clientId,
                        auth.resource?.href,
                        auth.extra?.["accountId"],
                        auth.extra?.["consentId"],
                      ]),
                    )
                    .digest("base64url"),
                }
              : permission,
          );
          const output = privateQueueOutput.safeParse(result);
          return output.success &&
            matchesPrivateQueuePage(
              output.data,
              query.data.page,
              query.data.filters,
              query.data.comparison,
            )
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readReleases(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateReleaseSearchInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        const scope = releaseScopeFor(auth);
        const result = await inspect.inspectReleases(actor, query.data, {
          ...permission,
          selectionScope: scope,
        });
        const output = privateReleasePageOutput.safeParse(result);
        return output.success &&
          matchesPrivateReleasePage(output.data, query.data)
          ? output.data
          : null;
      },
    );
  }

  /** Opt-in internal handler. Runtime tool registration is a separate step. */
  async function executeReleaseGrab(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.releaseGrab,
      query = releaseGrabConfirmInput.safeParse(input);
    if (
      !bundle ||
      !grab ||
      !query.success ||
      !hasReleaseGrabScope(auth) ||
      signal.aborted ||
      !bundle.available()
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await grab(
            {
              actor,
              scope: releaseScopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              signal,
              stillSignedIn: permission.stillSignedIn,
              stillChannelAuthorized: async (source) =>
                source === query.data.source &&
                hasReleaseGrabScope(auth) &&
                bundle.available() &&
                !signal.aborted &&
                (await permission.stillSignedIn()),
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }

  async function readSonarrLookup(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateSonarrLookupInput.safeParse(input);
    const mediaSearchAuthorized = options.mediaSearchAuthorized;
    if (
      !query.success ||
      !mediaSearchAuthorized ||
      (auth.scopes.length !== 2 && !hasSeriesAdditionScope(auth)) ||
      !auth.scopes.includes("library:read") ||
      !auth.scopes.includes("media:search")
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const stillSignedIn = async () => {
            if (!(await permission.stillSignedIn()) || signal.aborted)
              return false;
            return (await mediaSearchAuthorized(actor)) && !signal.aborted;
          };
          if (!(await stillSignedIn())) return null;
          const result = await inspect.inspectSonarrLookup(actor, query.data, {
            signal,
            stillSignedIn,
            selectionScope: scopeFor(auth),
          });
          if (!(await stillSignedIn())) return null;
          const output = privateSonarrLookupOutput.safeParse(result);
          return output.success && matchesLookupPage(output.data, query.data)
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readRadarrCollections(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateRadarrCollectionsInput.safeParse(input);
    if (!query.success || !auth.scopes.includes("library:read")) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const result = await inspect.inspectRadarrCollections(
            actor,
            query.data,
            {
              ...permission,
              selectionScope: scopeFor(auth),
            },
          );
          const output = privateRadarrCollectionsOutput.safeParse(result);
          return output.success &&
            matchesPrivateRadarrCollections(output.data, query.data)
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readRadarrLookup(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateRadarrLookupInput.safeParse(input);
    const mediaSearchAuthorized = options.mediaSearchAuthorized;
    if (
      !query.success ||
      !mediaSearchAuthorized ||
      (auth.scopes.length !== 2 && !hasMovieAdditionScope(auth)) ||
      !auth.scopes.includes("library:read") ||
      !auth.scopes.includes("media:search")
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const stillSignedIn = async () => {
            if (!(await permission.stillSignedIn()) || signal.aborted)
              return false;
            return (await mediaSearchAuthorized(actor)) && !signal.aborted;
          };
          if (!(await stillSignedIn())) return null;
          const result = await inspect.inspectRadarrLookup(actor, query.data, {
            signal,
            stillSignedIn,
            selectionScope: scopeFor(auth),
          });
          if (!(await stillSignedIn())) return null;
          const output = privateRadarrLookupOutput.safeParse(result);
          return output.success && matchesLookupPage(output.data, query.data)
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readSonarrSeriesPreparation(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateSonarrSeriesPreparationInput.safeParse(input);
    const mediaSearchAuthorized = options.mediaSearchAuthorized;
    if (
      !query.success ||
      !mediaSearchAuthorized ||
      (auth.scopes.length !== 2 && !hasSeriesAdditionScope(auth)) ||
      !auth.scopes.includes("library:read") ||
      !auth.scopes.includes("media:search")
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const stillSignedIn = async () => {
            if (!(await permission.stillSignedIn()) || signal.aborted)
              return false;
            return (await mediaSearchAuthorized(actor)) && !signal.aborted;
          };
          if (!(await stillSignedIn())) return null;
          const result = await inspect.inspectSonarrSeriesPreparation(
            actor,
            query.data,
            {
              signal,
              stillSignedIn,
              selectionScope: scopeFor(auth),
            },
          );
          if (!(await stillSignedIn())) return null;
          const output = privateSonarrSeriesPreparationOutput.safeParse(result);
          return output.success &&
            output.data.source === query.data.source &&
            output.data.tvdbId === query.data.tvdbId
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function readRadarrMoviePreparation(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateRadarrMoviePreparationInput.safeParse(input);
    const mediaSearchAuthorized = options.mediaSearchAuthorized;
    if (
      !query.success ||
      !mediaSearchAuthorized ||
      (auth.scopes.length !== 2 && !hasMovieAdditionScope(auth)) ||
      !auth.scopes.includes("library:read") ||
      !auth.scopes.includes("media:search")
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          const stillSignedIn = async () => {
            if (!(await permission.stillSignedIn()) || signal.aborted)
              return false;
            return (await mediaSearchAuthorized(actor)) && !signal.aborted;
          };
          if (!(await stillSignedIn())) return null;
          const result = await inspect.inspectRadarrMoviePreparation(
            actor,
            query.data,
            {
              signal,
              stillSignedIn,
              selectionScope: scopeFor(auth),
            },
          );
          if (!(await stillSignedIn())) return null;
          const output = privateRadarrMoviePreparationOutput.safeParse(result);
          return output.success &&
            output.data.source === query.data.source &&
            output.data.tmdbId === query.data.tmdbId
            ? output.data
            : null;
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function runMovieAdditionBatch(
    action: "prepare" | "execute" | "readReceipts",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.movieAddition;
    const query = (
      action === "prepare"
        ? movieAdditionBatchInput
        : action === "execute"
          ? movieAdditionBatchConfirmInput
          : movieAdditionBatchReceiptInput
    ).safeParse(input);
    const actor = auth.extra?.["accountId"];
    if (
      !bundle ||
      !movieBatch ||
      !query.success ||
      !hasMovieAdditionScope(auth) ||
      signal.aborted ||
      typeof actor !== "string" ||
      !actor ||
      activeScopes.size >= 2 ||
      activeScopes.has(actor)
    )
      return null;
    activeScopes.add(actor);
    try {
      const principal = {
        actor,
        scope: scopeFor(auth),
        channel: "mcp" as const,
      };
      const access: MovieAdditionBatchAccess = (source, work) =>
        authorize(auth, source, signal, async (currentActor, permission) => {
          if (currentActor !== actor || !(await permission.stillSignedIn()))
            return null;
          const digest = bundle.digest(auth, source, signal);
          if (!digest) return null;
          try {
            return await work({
              ...principal,
              sessionDigest: digest,
              permission,
            });
          } finally {
            digest.fill(0);
          }
        });
      return await movieBatch[action](principal, query.data, access);
    } finally {
      activeScopes.delete(actor);
    }
  }
  const prepareMovieAdditionBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAdditionBatch("prepare", auth, input, signal);
  const executeMovieAdditionBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAdditionBatch("execute", auth, input, signal);
  const readMovieAdditionBatchReceipts = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAdditionBatch("readReceipts", auth, input, signal);
  async function runSeriesAdditionBatch(
    action: "prepare" | "execute" | "readReceipts",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.seriesAddition;
    const query = (
      action === "prepare"
        ? seriesAdditionBatchInput
        : action === "execute"
          ? seriesAdditionBatchConfirmInput
          : seriesAdditionBatchReceiptInput
    ).safeParse(input);
    const actor = auth.extra?.["accountId"];
    if (
      !bundle ||
      !seriesBatch ||
      !query.success ||
      !hasSeriesAdditionScope(auth) ||
      signal.aborted ||
      typeof actor !== "string" ||
      !actor ||
      activeScopes.size >= 2 ||
      activeScopes.has(actor)
    )
      return null;
    activeScopes.add(actor);
    try {
      const principal = {
        actor,
        scope: scopeFor(auth),
        channel: "mcp" as const,
      };
      const access: SeriesAdditionBatchAccess = (source, work) =>
        authorize(auth, source, signal, async (currentActor, permission) => {
          if (currentActor !== actor || !(await permission.stillSignedIn()))
            return null;
          const digest = bundle.digest(auth, source, signal);
          if (!digest) return null;
          try {
            return await work({
              ...principal,
              sessionDigest: digest,
              permission,
            });
          } finally {
            digest.fill(0);
          }
        });
      return await seriesBatch[action](principal, query.data, access);
    } finally {
      activeScopes.delete(actor);
    }
  }
  const prepareSeriesAdditionBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAdditionBatch("prepare", auth, input, signal);
  const executeSeriesAdditionBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAdditionBatch("execute", auth, input, signal);
  const readSeriesAdditionBatchReceipts = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAdditionBatch("readReceipts", auth, input, signal);
  async function runEpisodeMonitoringBatch(
    action: "prepare" | "execute" | "readReceipts" | "cancel",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.episodeMonitoring;
    const query = (
      action === "prepare"
        ? episodeMonitoringBatchInput
        : action === "execute" || action === "cancel"
          ? episodeMonitoringBatchConfirmInput
          : episodeMonitoringBatchReceiptInput
    ).safeParse(input);
    const actor = auth.extra?.["accountId"];
    if (
      !bundle ||
      !episodeMonitorBatch ||
      !query.success ||
      !hasEpisodeMonitoringScope(auth) ||
      signal.aborted ||
      typeof actor !== "string" ||
      !actor ||
      activeScopes.size >= 2 ||
      activeScopes.has(actor)
    )
      return null;
    activeScopes.add(actor);
    try {
      const principal = {
        actor,
        scope: scopeFor(auth),
        channel: "mcp" as const,
      };
      const access: EpisodeMonitoringBatchAccess = (source, work) =>
        authorize(auth, source, signal, async (currentActor, permission) => {
          if (currentActor !== actor || !(await permission.stillSignedIn()))
            return null;
          const digest = bundle.digest(auth, source, signal);
          if (!digest) return null;
          try {
            return await work({
              ...principal,
              sessionDigest: digest,
              permission,
            });
          } finally {
            digest.fill(0);
          }
        });
      if (action === "cancel")
        return episodeMonitorBatch.cancel(principal, query.data);
      return await episodeMonitorBatch[action](principal, query.data, access);
    } finally {
      activeScopes.delete(actor);
    }
  }
  const prepareEpisodeMonitoringBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoringBatch("prepare", auth, input, signal);
  const executeEpisodeMonitoringBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoringBatch("execute", auth, input, signal);
  const readEpisodeMonitoringBatchReceipts = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoringBatch("readReceipts", auth, input, signal);
  const cancelEpisodeMonitoringBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoringBatch("cancel", auth, input, signal);
  async function runMovieMonitoringBatch(
    action: "prepare" | "execute" | "readReceipts" | "cancel",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.movieMonitoring;
    const query = (
      action === "prepare"
        ? movieMonitoringBatchInput
        : action === "execute" || action === "cancel"
          ? movieMonitoringBatchConfirmInput
          : movieMonitoringBatchReceiptInput
    ).safeParse(input);
    const actor = auth.extra?.["accountId"];
    if (
      !bundle ||
      !movieMonitorBatch ||
      !query.success ||
      !hasMovieMonitoringScope(auth) ||
      signal.aborted ||
      typeof actor !== "string" ||
      !actor ||
      activeScopes.size >= 2 ||
      activeScopes.has(actor)
    )
      return null;
    activeScopes.add(actor);
    try {
      const principal = {
        actor,
        scope: scopeFor(auth),
        channel: "mcp" as const,
      };
      const access: MovieMonitoringBatchAccess = (source, work) =>
        authorize(auth, source, signal, async (currentActor, permission) => {
          if (currentActor !== actor || !(await permission.stillSignedIn()))
            return null;
          const digest = bundle.digest(auth, source, signal);
          if (!digest) return null;
          try {
            return await work({
              ...principal,
              sessionDigest: digest,
              permission,
            });
          } finally {
            digest.fill(0);
          }
        });
      if (action === "cancel")
        return movieMonitorBatch.cancel(principal, query.data);
      return await movieMonitorBatch[action](principal, query.data, access);
    } finally {
      activeScopes.delete(actor);
    }
  }
  const prepareMovieMonitoringBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoringBatch("prepare", auth, input, signal);
  const executeMovieMonitoringBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoringBatch("execute", auth, input, signal);
  const readMovieMonitoringBatchReceipts = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoringBatch("readReceipts", auth, input, signal);
  const cancelMovieMonitoringBatch = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoringBatch("cancel", auth, input, signal);
  async function runMovieAddition(
    action: "prepare" | "execute" | "readReceipt" | "reconcileReceipt",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.movieAddition,
      query = (
        action === "prepare"
          ? movieAdditionPrepareQuery
          : action === "execute"
            ? movieAdditionConfirmQuery
            : movieAdditionReceiptQuery
      ).safeParse(input);
    if (
      !bundle ||
      !query.success ||
      !hasMovieAdditionScope(auth) ||
      signal.aborted
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await bundle.execution[action](
            {
              actor,
              scope: scopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              permission,
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  const prepareMovieAddition = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAddition("prepare", auth, input, signal);
  const executeMovieAddition = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAddition("execute", auth, input, signal);
  const readMovieAdditionReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAddition("readReceipt", auth, input, signal);
  const reconcileMovieAdditionReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieAddition("reconcileReceipt", auth, input, signal);
  async function runSeriesAddition(
    action: "prepare" | "execute" | "readReceipt" | "reconcileReceipt",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.seriesAddition,
      query = (
        action === "prepare"
          ? seriesAdditionPrepareQuery
          : action === "execute"
            ? seriesAdditionConfirmQuery
            : seriesAdditionReceiptQuery
      ).safeParse(input);
    if (
      !bundle ||
      !query.success ||
      !hasSeriesAdditionScope(auth) ||
      signal.aborted
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await bundle.execution[action](
            {
              actor,
              scope: scopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              permission,
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  const prepareSeriesAddition = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAddition("prepare", auth, input, signal);
  const executeSeriesAddition = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAddition("execute", auth, input, signal);
  const readSeriesAdditionReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAddition("readReceipt", auth, input, signal);
  const reconcileSeriesAdditionReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesAddition("reconcileReceipt", auth, input, signal);
  async function runEpisodeMonitoring(
    action:
      | "inspect"
      | "prepare"
      | "execute"
      | "readReceipt"
      | "reconcileReceipt"
      | "history"
      | "prepareUndo"
      | "executeUndo"
      | "prepareMode"
      | "executeMode"
      | "cancelMode",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.episodeMonitoring,
      query = (
        action === "prepareMode"
          ? episodeModeReviewQuery
          : action === "executeMode"
            ? episodeModeConfirmQuery
            : action === "cancelMode"
              ? episodeModeCancelQuery
              : action === "history"
                ? episodeMonitoringHistoryQuery
                : action === "prepareUndo"
                  ? episodeMonitoringUndoQuery
                  : action === "inspect"
                    ? episodeMonitoringInspectQuery
                    : action === "prepare"
                      ? episodeMonitoringPrepareQuery
                      : action === "execute" || action === "executeUndo"
                        ? episodeMonitoringConfirmQuery
                        : episodeMonitoringReceiptQuery
      ).safeParse(input);
    if (
      !bundle ||
      !query.success ||
      !hasEpisodeMonitoringScope(auth) ||
      signal.aborted
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await bundle.execution[action](
            {
              actor,
              scope: scopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              permission,
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  const inspectEpisodeMonitoring = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("inspect", auth, input, signal);
  const prepareEpisodeMonitoring = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("prepare", auth, input, signal);
  const executeEpisodeMonitoring = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("execute", auth, input, signal);
  const readEpisodeMonitoringReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("readReceipt", auth, input, signal);
  const reconcileEpisodeMonitoringReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("reconcileReceipt", auth, input, signal);
  const readEpisodeMonitoringHistory = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("history", auth, input, signal);
  const prepareEpisodeMonitoringUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("prepareUndo", auth, input, signal);
  const executeEpisodeMonitoringUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("executeUndo", auth, input, signal);
  const prepareEpisodeMode = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("prepareMode", auth, input, signal);
  const executeEpisodeMode = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("executeMode", auth, input, signal);
  const cancelEpisodeMode = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runEpisodeMonitoring("cancelMode", auth, input, signal);
  async function monitoringRule(
    auth: AuthInfo,
    raw: unknown,
    signal: AbortSignal,
  ) {
    const command = monitoringRuleCommand.safeParse(raw);
    if (!options.monitoringAutomation || !command.success || signal.aborted)
      return null;
    const c = command.data,
      kind = c.action === "prepare" ? c.query.target.kind : c.query.targetKind;
    const bundle =
      kind === "radarr-movie"
        ? options.movieMonitoring
        : options.seriesMonitoringPolicy;
    if (
      !bundle ||
      (kind === "radarr-movie"
        ? !hasMovieMonitoringScope(auth)
        : !hasSeriesMonitoringPolicyScope(auth))
    )
      return null;
    return authorize(
      auth,
      c.query.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, c.query.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          const result = monitoringRuleOutput.safeParse(
            await options.monitoringAutomation![c.action](
              {
                actor,
                scope: scopeFor(auth),
                channel: "mcp",
                sessionDigest: digest,
                permission,
              },
              c.query,
            ),
          );
          return result.success && matchesMonitoringRuleOutput(result.data, c)
            ? result.data
            : null;
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  async function runSeriesMonitoringPolicy(
    action:
      | "inspect"
      | "prepare"
      | "execute"
      | "readReceipt"
      | "reconcileReceipt"
      | "history"
      | "prepareUndo"
      | "executeUndo",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.seriesMonitoringPolicy,
      query = (
        action === "history"
          ? seriesMonitoringPolicyHistoryQuery
          : action === "prepareUndo"
            ? seriesMonitoringPolicyUndoQuery
            : action === "inspect"
              ? seriesMonitoringPolicyInspectQuery
              : action === "prepare"
                ? seriesMonitoringPolicyPrepareQuery
                : action === "execute" || action === "executeUndo"
                  ? seriesMonitoringPolicyConfirmQuery
                  : seriesMonitoringPolicyReceiptQuery
      ).safeParse(input);
    if (
      !bundle ||
      !query.success ||
      !hasSeriesMonitoringPolicyScope(auth) ||
      signal.aborted
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await bundle.execution[action](
            {
              actor,
              scope: scopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              permission,
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  const inspectSeriesMonitoringPolicy = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("inspect", auth, input, signal);
  const prepareSeriesMonitoringPolicy = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("prepare", auth, input, signal);
  const executeSeriesMonitoringPolicy = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("execute", auth, input, signal);
  const readSeriesMonitoringPolicyReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("readReceipt", auth, input, signal);
  const reconcileSeriesMonitoringPolicyReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("reconcileReceipt", auth, input, signal);
  const readSeriesMonitoringPolicyHistory = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("history", auth, input, signal);
  const prepareSeriesMonitoringPolicyUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("prepareUndo", auth, input, signal);
  const executeSeriesMonitoringPolicyUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeriesMonitoringPolicy("executeUndo", auth, input, signal);
  async function runSeasonMonitoringPolicy(
    action:
      | "inspect"
      | "prepare"
      | "execute"
      | "readReceipt"
      | "reconcileReceipt"
      | "history"
      | "prepareUndo"
      | "executeUndo",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.seasonMonitoringPolicy,
      query = (
        action === "history"
          ? seasonMonitoringPolicyHistoryQuery
          : action === "prepareUndo"
            ? seasonMonitoringPolicyUndoQuery
            : action === "inspect"
              ? seasonMonitoringPolicyInspectQuery
              : action === "prepare"
                ? seasonMonitoringPolicyPrepareQuery
                : action === "execute" || action === "executeUndo"
                  ? seasonMonitoringPolicyConfirmQuery
                  : seasonMonitoringPolicyReceiptQuery
      ).safeParse(input);
    if (
      !bundle ||
      !query.success ||
      !hasSeasonMonitoringPolicyScope(auth) ||
      signal.aborted
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await bundle.execution[action](
            {
              actor,
              scope: scopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              permission,
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  const inspectSeasonMonitoringPolicy = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("inspect", auth, input, signal);
  const prepareSeasonMonitoringPolicy = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("prepare", auth, input, signal);
  const executeSeasonMonitoringPolicy = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("execute", auth, input, signal);
  const readSeasonMonitoringPolicyReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("readReceipt", auth, input, signal);
  const reconcileSeasonMonitoringPolicyReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("reconcileReceipt", auth, input, signal);
  const readSeasonMonitoringPolicyHistory = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("history", auth, input, signal);
  const prepareSeasonMonitoringPolicyUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("prepareUndo", auth, input, signal);
  const executeSeasonMonitoringPolicyUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runSeasonMonitoringPolicy("executeUndo", auth, input, signal);
  async function runMovieMonitoring(
    action:
      | "inspect"
      | "prepare"
      | "execute"
      | "readReceipt"
      | "reconcileReceipt"
      | "history"
      | "prepareUndo",
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const bundle = options.movieMonitoring,
      query = (
        action === "history"
          ? movieMonitoringHistoryQuery
          : action === "prepareUndo"
            ? movieMonitoringUndoQuery
            : action === "inspect"
              ? movieMonitoringInspectQuery
              : action === "prepare"
                ? movieMonitoringPrepareQuery
                : action === "execute"
                  ? movieMonitoringConfirmQuery
                  : movieMonitoringReceiptQuery
      ).safeParse(input);
    if (
      !bundle ||
      !query.success ||
      !hasMovieMonitoringScope(auth) ||
      signal.aborted
    )
      return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        let digest: Uint8Array | null = null;
        try {
          digest = bundle.digest(auth, query.data.source, signal);
          if (!digest || !(await permission.stillSignedIn())) return null;
          return await bundle.execution[action](
            {
              actor,
              scope: scopeFor(auth),
              channel: "mcp",
              sessionDigest: digest,
              permission,
            },
            query.data,
          );
        } finally {
          digest?.fill(0);
          activeScopes.delete(actor);
        }
      },
    );
  }
  const inspectMovieMonitoring = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("inspect", auth, input, signal);
  const prepareMovieMonitoring = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("prepare", auth, input, signal);
  const executeMovieMonitoring = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("execute", auth, input, signal);
  const readMovieMonitoringReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("readReceipt", auth, input, signal);
  const reconcileMovieMonitoringReceipt = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("reconcileReceipt", auth, input, signal);
  const readMovieMonitoringHistory = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("history", auth, input, signal);
  const prepareMovieMonitoringUndo = (
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) => runMovieMonitoring("prepareUndo", auth, input, signal);
  async function readDestination(
    auth: AuthInfo,
    input: unknown,
    signal: AbortSignal,
  ) {
    const query = privateArrDestinationInput.safeParse(input);
    if (!query.success) return null;
    return authorize(
      auth,
      query.data.source,
      signal,
      async (actor, permission) => {
        if (activeScopes.size >= 2 || activeScopes.has(actor)) return null;
        activeScopes.add(actor);
        try {
          return await previewDestination(
            actor,
            scopeFor(auth),
            query.data,
            permission,
          );
        } finally {
          activeScopes.delete(actor);
        }
      },
    );
  }
  return Object.assign(readPage, {
    readEpisodes,
    readSeasonCalendar,
    readMonitoringSummary,
    readSonarrCalendar,
    readMixedAgenda,
    readMixedCatalogue,
    readWorkCatalogue,
    readDestination,
    readQueue,
    readHistory,
    readDownloadDiagnostics,
    readWanted,
    executeTargetedSearch,
    executeTargetedBatch,
    readQualityProfiles,
    readCommandJournal,
    readSchedulerInventory,
    readHealthHistory,
    readDownloadObservations,
    readLibraryGrowth,
    readSourceDiagnostics,
    readSourceDiagnosticsGroup,
    readDiagnosticReport,
    readSourceIncidents,
    readCommandStatus,
    reconcileCommandReceipt,
    readMediaEvidence,
    readReleases,
    executeReleaseGrab,
    readRadarrLookup,
    readRadarrCollections,
    readSonarrLookup,
    readRadarrMoviePreparation,
    readSonarrSeriesPreparation,
    prepareMovieAddition,
    executeMovieAddition,
    prepareMovieAdditionBatch,
    executeMovieAdditionBatch,
    readMovieAdditionBatchReceipts,
    prepareSeriesAdditionBatch,
    executeSeriesAdditionBatch,
    readSeriesAdditionBatchReceipts,
    readMovieAdditionReceipt,
    reconcileMovieAdditionReceipt,
    prepareSeriesAddition,
    executeSeriesAddition,
    readSeriesAdditionReceipt,
    reconcileSeriesAdditionReceipt,
    inspectEpisodeMonitoring,
    prepareEpisodeMode,
    executeEpisodeMode,
    cancelEpisodeMode,
    readEpisodeMonitoringHistory,
    prepareEpisodeMonitoringUndo,
    executeEpisodeMonitoringUndo,
    prepareEpisodeMonitoring,
    executeEpisodeMonitoring,
    readEpisodeMonitoringReceipt,
    reconcileEpisodeMonitoringReceipt,
    monitoringRule,
    inspectSeriesMonitoringPolicy,
    readSeriesMonitoringPolicyHistory,
    prepareSeriesMonitoringPolicyUndo,
    executeSeriesMonitoringPolicyUndo,
    prepareSeriesMonitoringPolicy,
    executeSeriesMonitoringPolicy,
    readSeriesMonitoringPolicyReceipt,
    reconcileSeriesMonitoringPolicyReceipt,
    inspectSeasonMonitoringPolicy,
    readSeasonMonitoringPolicyHistory,
    prepareSeasonMonitoringPolicyUndo,
    executeSeasonMonitoringPolicyUndo,
    prepareSeasonMonitoringPolicy,
    executeSeasonMonitoringPolicy,
    readSeasonMonitoringPolicyReceipt,
    reconcileSeasonMonitoringPolicyReceipt,
    inspectMovieMonitoring,
    prepareEpisodeMonitoringBatch,
    executeEpisodeMonitoringBatch,
    readEpisodeMonitoringBatchReceipts,
    cancelEpisodeMonitoringBatch,
    prepareMovieMonitoringBatch,
    executeMovieMonitoringBatch,
    readMovieMonitoringBatchReceipts,
    cancelMovieMonitoringBatch,
    readMovieMonitoringHistory,
    prepareMovieMonitoringUndo,
    prepareMovieMonitoring,
    executeMovieMonitoring,
    readMovieMonitoringReceipt,
    reconcileMovieMonitoringReceipt,
    readQueuePair,
  });
}

/** Local administrator trial. The terminal specifies the candidate sources,
 * and a verified browser interaction may authorize a subset. Nothing here
 * starts a listener or derives permission from the approval file alone. */
export function createLocalMcpAdminConsentCatalogue(
  inspection: Parameters<typeof createPrivateArrDraftInspection>[0],
  draftIds: readonly string[],
  revalidate: FixtureReadOptions["oauth"]["revalidate"],
  enableBoundedRadarrCatalogue = false,
  commandJournal?: ReturnType<typeof createPrivateCommandJournal>,
  commandObservation?: ReturnType<typeof createPrivateCommandObservation>,
  targetedStore?: TargetedStore,
  commandConnect?: TargetedBundle["commandConnect"],
  schedulerInventory?: ReturnType<typeof createPrivateSchedulerInventory>,
  healthHistory?: ReturnType<typeof createPrivateHealthHistory>,
  mediaSearchAuthorized?: (actor: string) => Promise<boolean>,
  movieAdditionStore?: MovieAdditionStore,
  movieConnect?: Parameters<
    typeof createActiveMovieAdditionExecution
  >[0]["movieConnect"],
  seriesAdditionStore?: SeriesAdditionStore,
  seriesConnect?: Parameters<
    typeof createActiveSeriesAdditionExecution
  >[0]["seriesConnect"],
  episodeMonitoringStore?: EpisodeMonitoringStore,
  monitorConnect?: Parameters<
    typeof createActiveEpisodeMonitoringExecution
  >[0]["monitorConnect"],
  movieMonitoringStore?: MovieMonitoringStore,
  movieMonitorConnect?: Parameters<
    typeof createActiveMovieMonitoringExecution
  >[0]["monitorConnect"],
  seriesMonitoringPolicyStore?: SeriesMonitoringPolicyStore,
  policyConnect?: Parameters<
    typeof createActiveSeriesMonitoringPolicyExecution
  >[0]["monitorConnect"],
  seasonMonitoringPolicyStore?: SeasonMonitoringPolicyStore,
  seasonPolicyConnect?: Parameters<
    typeof createActiveSeasonMonitoringPolicyExecution
  >[0]["monitorConnect"],
  monitoringAutomation?: {
    store: Parameters<typeof createActiveMonitoringRuleReview>[0]["store"];
    available: () => boolean;
    qualityCutoffAvailable?: () => boolean;
  },
  releaseGrab?: ReleaseGrabOptions,
  downloadObservations?: ReturnType<typeof createPrivateDownloadObservations>,
  sourceDiagnostics?: ReturnType<typeof createPrivateSourceDiagnostics>,
  sourceIncidents?: ReturnType<typeof createPrivateSourceIncidents>,
  sourceDiagnosticsGroup?: ReturnType<
    typeof createPrivateSourceDiagnosticsGroup
  >,
  diagnosticReport?: ReturnType<typeof createPrivateDiagnosticReport>,
  libraryGrowth?: ReturnType<typeof createPrivateLibraryGrowth>,
) {
  const sources = new Set(draftIds);
  if (
    sources.size !== draftIds.length ||
    sources.size < 1 ||
    sources.size > 2 ||
    [...sources].some(
      (id) =>
        !privateCataloguePageInput.safeParse({ source: id }).success ||
        inspection.approval.find(id) === null,
    )
  )
    throw new Error("Specify exact approved trial sources");
  async function readBinding(accountId: string, source: string) {
    if (!sources.has(source)) return null;
    const allowed = inspection.approval.find(source);
    if (allowed === null) return null;
    const digest = Buffer.from(allowed.keySha256, "hex");
    try {
      return await inspection.store.readPrivateArrDraftBinding(
        accountId,
        source,
        allowed.baseUrl,
        digest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readScope(accountId: string) {
    const allowed = new Set<string>();
    for (const source of sources) {
      if ((await readBinding(accountId, source))?.id === source)
        allowed.add(source);
    }
    return allowed;
  }
  async function readTargetedBinding(actor: string, source: string) {
    if (!targetedStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await targetedStore.readActiveArrWriteBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readMediaSearchScope(actor: string) {
    const allowed = new Set<string>();
    if (!mediaSearchAuthorized || !(await mediaSearchAuthorized(actor)))
      return allowed;
    for (const source of sources) {
      const binding = await readBinding(actor, source);
      if (
        binding?.id === source &&
        (binding.kind === "radarr" || binding.kind === "sonarr")
      )
        allowed.add(source);
    }
    return allowed;
  }
  async function readTargetedScope(actor: string) {
    const allowed = new Set<string>();
    for (const source of sources)
      if ((await readTargetedBinding(actor, source))?.id === source)
        allowed.add(source);
    return allowed;
  }
  async function readMovieAdditionBinding(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ) {
    if (!movieAdditionStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await movieAdditionStore.readActiveMovieAdditionBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        sessionDigest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readMediaAdditionScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !movieAdditionStore ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current = await movieAdditionStore.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.kind === "radarr" &&
        row.movieAdditionEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  async function readSeriesAdditionBinding(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ) {
    if (!seriesAdditionStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await seriesAdditionStore.readActiveSeriesAdditionBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        sessionDigest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readSeriesAdditionScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !seriesAdditionStore ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current = await seriesAdditionStore.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.kind === "sonarr" &&
        row.seriesAdditionEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  async function readEpisodeMonitoringBinding(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ) {
    if (!episodeMonitoringStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await episodeMonitoringStore.readActiveEpisodeMonitoringBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        sessionDigest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readEpisodeMonitoringScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !episodeMonitoringStore ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current = await episodeMonitoringStore.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.kind === "sonarr" &&
        row.episodeMonitoringEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  async function readSeriesMonitoringPolicyBinding(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ) {
    if (!seriesMonitoringPolicyStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await seriesMonitoringPolicyStore.readActiveSeriesMonitoringPolicyBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        sessionDigest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readSeriesMonitoringPolicyScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !seriesMonitoringPolicyStore ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current =
      await seriesMonitoringPolicyStore.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.kind === "sonarr" &&
        row.seriesMonitoringPolicyEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  async function readSeasonMonitoringPolicyBinding(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ) {
    if (!seasonMonitoringPolicyStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await seasonMonitoringPolicyStore.readActiveSeasonMonitoringPolicyBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        sessionDigest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readSeasonMonitoringPolicyScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !seasonMonitoringPolicyStore ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current =
      await seasonMonitoringPolicyStore.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.kind === "sonarr" &&
        row.seasonMonitoringPolicyEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  async function readMovieMonitoringBinding(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ) {
    if (!movieMonitoringStore || !sources.has(source)) return null;
    const pin = inspection.approval.find(source);
    if (!pin) return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      return await movieMonitoringStore.readActiveMovieMonitoringBinding(
        actor,
        source,
        pin.baseUrl,
        pin.address,
        digest,
        sessionDigest,
        inspection.openEnvelope,
      );
    } finally {
      digest.fill(0);
    }
  }
  async function readMovieMonitoringScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !movieMonitoringStore ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current = await movieMonitoringStore.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.kind === "radarr" &&
        row.movieMonitoringEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  async function readReleaseGrabBinding(
    actor: string,
    source: string,
    digest: Uint8Array,
  ) {
    if (
      !releaseGrab?.available() ||
      !sources.has(source) ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return null;
    const binding = await readBinding(actor, source);
    if (!binding) return null;
    const access = await releaseGrab.store.readReleaseGrabAccess(
      actor,
      source,
      digest,
    );
    return access?.enabled &&
      !access.writeHeld &&
      access.id === source &&
      access.revision === binding.revision &&
      access.writeEpoch
      ? {
          id: source,
          revision: access.revision,
          activationId: access.activationId,
          writeEpoch: access.writeEpoch,
        }
      : null;
  }
  async function readReleaseGrabScope(actor: string) {
    const allowed = new Set<string>();
    if (
      !releaseGrab?.available() ||
      !mediaSearchAuthorized ||
      !(await mediaSearchAuthorized(actor))
    )
      return allowed;
    const current = await releaseGrab.store.listActiveArrSources(actor);
    for (const row of current ?? []) {
      if (
        row.releaseGrabEnabled === true &&
        sources.has(row.id) &&
        (await readBinding(actor, row.id))?.id === row.id
      )
        allowed.add(row.id);
    }
    return allowed;
  }
  const consent = createLocalMcpPrivateConsent({
    readBinding,
    ...(movieAdditionStore ? { readMovieAdditionBinding } : {}),
    ...(seriesAdditionStore ? { readSeriesAdditionBinding } : {}),
    ...(episodeMonitoringStore ? { readEpisodeMonitoringBinding } : {}),
    ...(seriesMonitoringPolicyStore
      ? { readSeriesMonitoringPolicyBinding }
      : {}),
    ...(seasonMonitoringPolicyStore
      ? { readSeasonMonitoringPolicyBinding }
      : {}),
    ...(movieMonitoringStore ? { readMovieMonitoringBinding } : {}),
    ...(releaseGrab ? { readReleaseGrabBinding } : {}),
    ...(targetedStore ? { readTargetedBinding } : {}),
  });
  const readPage = createLocalMcpApprovedCataloguePage({
    ...inspection,
    oauth: { readConsent: consent.read, revalidate },
    enableEpisodePages: true,
    enableBoundedRadarrCatalogue,
    ...(monitoringAutomation
      ? {
          monitoringAutomation: createActiveMonitoringRuleReview({
            store: monitoringAutomation.store,
            approval: inspection.approval,
            openEnvelope: inspection.openEnvelope,
            nativeQualified: monitoringAutomation.available,
            qualityCutoffQualified: () =>
              monitoringAutomation.qualityCutoffAvailable?.() === true,
            ...(inspection.connect ? { connect: inspection.connect } : {}),
          }),
        }
      : {}),
    ...(commandJournal ? { commandJournal } : {}),
    ...(schedulerInventory ? { schedulerInventory } : {}),
    ...(healthHistory ? { healthHistory } : {}),
    ...(downloadObservations ? { downloadObservations } : {}),
    ...(libraryGrowth ? { libraryGrowth } : {}),
    ...(sourceDiagnostics ? { sourceDiagnostics } : {}),
    ...(sourceIncidents ? { sourceIncidents } : {}),
    ...(sourceDiagnosticsGroup ? { sourceDiagnosticsGroup } : {}),
    ...(diagnosticReport ? { diagnosticReport } : {}),
    ...(commandObservation ? { commandObservation } : {}),
    ...(mediaSearchAuthorized ? { mediaSearchAuthorized } : {}),
    ...(movieAdditionStore
      ? {
          movieAddition: {
            execution: createActiveMovieAdditionExecution({
              approval: inspection.approval,
              openEnvelope: inspection.openEnvelope,
              store: movieAdditionStore,
              ...(inspection.connect ? { connect: inspection.connect } : {}),
              ...(movieConnect ? { movieConnect } : {}),
            }),
            digest: consent.movieAdditionDigest,
          },
        }
      : {}),
    ...(seriesAdditionStore
      ? {
          seriesAddition: {
            execution: createActiveSeriesAdditionExecution({
              approval: inspection.approval,
              openEnvelope: inspection.openEnvelope,
              store: seriesAdditionStore,
              nativeQualified: () => true,
              ...(inspection.connect ? { connect: inspection.connect } : {}),
              ...(seriesConnect ? { seriesConnect } : {}),
            }),
            digest: consent.seriesAdditionDigest,
          },
        }
      : {}),
    ...(episodeMonitoringStore
      ? {
          episodeMonitoring: {
            execution: createActiveEpisodeMonitoringExecution({
              approval: inspection.approval,
              openEnvelope: inspection.openEnvelope,
              store: episodeMonitoringStore,
              nativeQualified: () => true,
              ...(inspection.connect ? { connect: inspection.connect } : {}),
              ...(monitorConnect ? { monitorConnect } : {}),
            }),
            digest: consent.episodeMonitoringDigest,
          },
        }
      : {}),
    ...(seriesMonitoringPolicyStore
      ? {
          seriesMonitoringPolicy: {
            execution: createActiveSeriesMonitoringPolicyExecution({
              approval: inspection.approval,
              openEnvelope: inspection.openEnvelope,
              store: seriesMonitoringPolicyStore,
              nativeQualified: () => true,
              ...(inspection.connect ? { connect: inspection.connect } : {}),
              ...(policyConnect ? { monitorConnect: policyConnect } : {}),
            }),
            digest: consent.seriesMonitoringPolicyDigest,
          },
        }
      : {}),
    ...(seasonMonitoringPolicyStore
      ? {
          seasonMonitoringPolicy: {
            execution: createActiveSeasonMonitoringPolicyExecution({
              approval: inspection.approval,
              openEnvelope: inspection.openEnvelope,
              store: seasonMonitoringPolicyStore,
              nativeQualified: () => true,
              ...(inspection.connect ? { connect: inspection.connect } : {}),
              ...(seasonPolicyConnect
                ? { monitorConnect: seasonPolicyConnect }
                : {}),
            }),
            digest: consent.seasonMonitoringPolicyDigest,
          },
        }
      : {}),
    ...(movieMonitoringStore
      ? {
          movieMonitoring: {
            execution: createActiveMovieMonitoringExecution({
              approval: inspection.approval,
              openEnvelope: inspection.openEnvelope,
              store: movieMonitoringStore,
              nativeQualified: () => true,
              ...(inspection.connect ? { connect: inspection.connect } : {}),
              ...(movieMonitorConnect
                ? { monitorConnect: movieMonitorConnect }
                : {}),
            }),
            digest: consent.movieMonitoringDigest,
          },
        }
      : {}),
    ...(releaseGrab
      ? { releaseGrab: { ...releaseGrab, digest: consent.releaseGrabDigest } }
      : {}),
    ...(targetedStore
      ? {
          targeted: {
            store: targetedStore,
            readBinding: readTargetedBinding,
            ...(commandConnect ? { commandConnect } : {}),
          },
        }
      : {}),
  });
  return {
    consent,
    readPage,
    readScope,
    readTargetedScope,
    readMediaSearchScope,
    readMediaAdditionScope,
    readSeriesAdditionScope,
    readEpisodeMonitoringScope,
    readSeriesMonitoringPolicyScope,
    readSeasonMonitoringPolicyScope,
    readMovieMonitoringScope,
    readReleaseGrabScope,
  };
}

export function createLocalMcpPrivateArrAddition(
  options: FixtureReadOptions,
  fixtureLookup?: DisposableTitleLookup,
  rehearsal?: FixtureRehearsalCatalogue,
) {
  const authorize = withPrivateConsent(options.oauth);
  const review = createPrivateArrDraftAddition(
    fixtureReader(options),
    fixtureLookup,
    rehearsal,
  );
  const bind = createLocalMcpOAuthReadBinding(options.oauth);
  const titleDiscovery = review.discovery;
  const rehearse = createFixtureTitleBatchRehearsal();
  const searchScope = (auth: AuthInfo, actor: string) =>
    JSON.stringify([actor, auth.clientId, auth.extra?.["consentId"]]);
  async function batch(auth: AuthInfo, input: unknown, signal: AbortSignal) {
    const parsed = fixtureTitleBatchInput.safeParse(input);
    if (!parsed.success || titleDiscovery === undefined) return null;
    try {
      const current = bind(auth);
      if (
        signal.aborted ||
        current === null ||
        (await current.readRestriction()) === null
      )
        return null;
      const batch = createFixtureTitleBatchPreview((choice) =>
        authorize(auth, choice.source, signal, (actor, permission) =>
          titleDiscovery.prepareBatchItem(
            actor,
            choice,
            permission,
            searchScope(auth, actor),
          ),
        ),
      );
      const result = await batch(parsed.data, signal);
      if (result === null || signal.aborted) return null;
      // Revalidate the OAuth binding once more for the whole response.
      const permitted = await current.readRestriction();
      if (permitted === null || signal.aborted) return null;
      return {
        ...result,
        items: result.items.map((row) =>
          row.state === "duplicate" ||
          permitted.has(parsed.data.items[row.ordinal - 1]!.source)
            ? row
            : { ordinal: row.ordinal, state: "not-visible" as const },
        ),
      };
    } catch {
      return null;
    }
  }
  const discovery =
    titleDiscovery === undefined
      ? undefined
      : {
          batch,
          async rehearse(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const current = bind(auth);
            const consent = auth.extra?.["consentId"];
            if (current === null || typeof consent !== "string") return null;
            return rehearse(
              JSON.stringify([current.accountId, auth.clientId, consent]),
              input,
              (choice) => batch(auth, choice, signal),
              signal,
            );
          },
          search(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureTitlePagedSearchInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              (actor, permission) =>
                titleDiscovery.search(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                ),
            );
          },
          page(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureTitlePageInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              (actor, permission) =>
                titleDiscovery.page(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                ),
            );
          },
          destination(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureTitleDestinationInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            const binding = bind(auth);
            if (!binding) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              async (actor, permission) => {
                const canRead = async (target: string) =>
                  (await binding.readRestriction())?.has(target) === true;
                const result = await titleDiscovery.destination(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                  canRead,
                );
                return !signal.aborted && (await canRead(query.data.target))
                  ? result
                  : null;
              },
            );
          },
          seriesRehearsalAvailable: rehearsal?.series !== undefined,
          seriesRehearsal(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureSeriesRehearsalRead.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              (actor, permission) =>
                review.seriesRehearsalRead(actor, query.data, permission),
            );
          },
          movieCollection(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureMovieCollectionInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            const binding = bind(auth);
            if (!binding) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              async (actor, permission) => {
                const canRead = async (target: string) =>
                  (await binding.readRestriction())?.has(target) === true;
                const result = await titleDiscovery.movieCollection(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                  canRead,
                );
                return !signal.aborted && (await canRead(query.data.target))
                  ? result
                  : null;
              },
            );
          },
          presence(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureTitlePresenceInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            const binding = bind(auth);
            if (binding === null) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              async (actor, permission) => {
                const result = await titleDiscovery.presence(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                  async (target) =>
                    (await binding.readRestriction())?.has(target) === true,
                );
                if (result?.state !== "compared") return result;
                const finalScope = await binding.readRestriction();
                if (signal.aborted || finalScope === null) return null;
                return {
                  ...result,
                  items: result.items.filter(({ source }) =>
                    finalScope.has(source),
                  ),
                };
              },
            );
          },
          detail(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureTitleSessionDetailInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              (actor, permission) =>
                titleDiscovery.detail(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                ),
            );
          },
          preview(auth: AuthInfo, input: unknown, signal: AbortSignal) {
            const query = fixtureTitleSessionPreviewInput.safeParse(input);
            if (!query.success) return Promise.resolve(null);
            return authorize(
              auth,
              query.data.source,
              signal,
              (actor, permission) =>
                titleDiscovery.preview(
                  actor,
                  query.data,
                  permission,
                  searchScope(auth, actor),
                ),
            );
          },
        };
  return {
    discovery,
    async options(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const query = privateAdditionReferenceQuery.safeParse(input);
      if (!query.success) return null;
      const { source, kind } = query.data;
      return authorize(auth, source, signal, async (actor, permission) => {
        const references = await review.references(
          actor,
          query.data,
          permission,
        );
        return references === null
          ? null
          : {
              ...references,
              state: "observed" as const,
              candidates: fixtureAdditionCandidates[kind].map((candidate) =>
                "testSeasons" in candidate
                  ? { ...candidate, testSeasons: [...candidate.testSeasons] }
                  : candidate,
              ),
            };
      });
    },
    async catalogueSearch(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const query = privateCatalogueSearchInput.safeParse(input);
      if (!query.success) return null;
      return authorize(auth, query.data.source, signal, (actor, permission) =>
        review.catalogueSearch(actor, query.data, permission),
      );
    },
    async cataloguePreview(
      auth: AuthInfo,
      input: unknown,
      signal: AbortSignal,
    ) {
      const query = privateCatalogueSelectionInput.safeParse(input);
      if (!query.success) return null;
      return authorize(auth, query.data.source, signal, (actor, permission) =>
        review.cataloguePreview(actor, query.data, permission),
      );
    },
    async simulate(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const query = privateAdditionSimulationRequest.safeParse(input);
      if (!query.success) return null;
      const consent = auth.extra?.["consentId"];
      if (typeof consent !== "string") return null;
      return authorize(
        auth,
        query.data.choice.source,
        signal,
        (actor, permission) =>
          review.simulate(
            actor,
            query.data,
            permission,
            JSON.stringify([actor, auth.clientId, consent]),
          ),
      );
    },
    async preview(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const query = fixtureAdditionChoiceSchema.safeParse(input);
      if (!query.success) return null;
      return authorize(auth, query.data.source, signal, (actor, permission) =>
        review.addition(actor, query.data, permission),
      );
    },
  };
}
