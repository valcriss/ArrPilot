import {
  qualityGoalGroupReference,
  isProductionSonarrSeriesSelection,
  isProductionSonarrAggregateReference,
  isProductionSonarrAggregateSelection,
  isProductionRadarrNamedReference,
  isProductionRadarrNamedSelection,
} from "./private-quality-goal-group.js";
import { episodeMonitoringPrepareQuery } from "./monitoring-prepare-contract.js";
import {
  movieMonitoringBatchInput,
  movieMonitoringBatchConfirmInput,
  movieMonitoringBatchReceiptInput,
} from "./radarr-movie-monitoring-batch-contract.js";
import { exactProductionReleaseGrabTarget } from "./production-release-grab-review-authority.js";
import { privateWantedInput } from "./private-arr-wanted.js";
import {
  privateReleaseSearchInput,
  productionReleaseSearchInput,
} from "./private-arr-release-search.js";
import { releaseGrabConfirmInput } from "./private-release-grab-web-contract.js";
import { releaseGrabAccessInput } from "./active-release-grab-access.js";
import {
  statusSeriesMonitoringPolicyAccessInput,
  prepareSeriesMonitoringPolicyAccessInput,
  confirmSeriesMonitoringPolicyAccessInput,
} from "./active-series-monitoring-policy-access.js";
import {
  inspectSeriesMonitoringPolicyWebInput,
  prepareSeriesMonitoringPolicyWebInput,
  executeSeriesMonitoringPolicyWebInput,
  readSeriesMonitoringPolicyReceiptWebInput,
  reconcileSeriesMonitoringPolicyReceiptWebInput,
  prepareSeriesMonitoringPolicyUndoWebInput,
  executeSeriesMonitoringPolicyUndoWebInput,
  seriesMonitoringPolicyHistoryWebInput,
} from "./series-monitoring-policy-web-contract.js";
import {
  statusSeasonMonitoringPolicyAccessInput,
  prepareSeasonMonitoringPolicyAccessInput,
  confirmSeasonMonitoringPolicyAccessInput,
} from "./active-season-monitoring-policy-access.js";
import {
  inspectSeasonMonitoringPolicyWebInput,
  prepareSeasonMonitoringPolicyWebInput,
  executeSeasonMonitoringPolicyWebInput,
  readSeasonMonitoringPolicyReceiptWebInput,
  reconcileSeasonMonitoringPolicyReceiptWebInput,
  prepareSeasonMonitoringPolicyUndoWebInput,
  executeSeasonMonitoringPolicyUndoWebInput,
  seasonMonitoringPolicyHistoryWebInput,
} from "./season-monitoring-policy-web-contract.js";

/** Explicit production admission for the tested read-only Arr connection
 * lifecycle, catalogue and owner-local declarations/preferences. Unlisted
 * actions (including upstream writes,
 * command reconciliation, notification delivery and grants) remain refused.
 * Activation/disable only change the local connection state and require the
 * existing live session proof inside the database transaction. */
const actions = new Set([
  "list",
  "test",
  "activate",
  "disable",
  "read",
  "library-statistics",
  "library-recently-added",
  "library-search",
  "library-media-versions",
  "library-overview",
  "source-diagnostics",
  "source-diagnostics-group",
  "diagnostic-report",
  "source-incidents",
  "journal",
  "source-notification-inbox",
  "download-observations",
  "library-growth",
  "health-history",
  "calendar-overview",
  "grouped-calendar",
  "calendar-export",
  "season-calendar",
  "system-mcp-statistics",
  "notification-overview",
  // Account-owned preferences, not native media changes.
  "preference-read",
  "preference-save",
  "watch-read",
  "watch-save",
  "taste-read",
  "taste-save",
  "lists-read",
  "quality-goal-list",
  "quality-goal-read",
  "quality-goal-create",
  "quality-goal-refresh",
  "quality-goal-manage",
]);
// Consultative metadata lookup and preparation have separate role and pin
// guards. Release searches and every native mutation remain excluded.
export const isProductionMetadataReview = (review: unknown) =>
  review === "radarr-lookup" ||
  review === "sonarr-lookup" ||
  review === "radarr-prepare-addition" ||
  review === "sonarr-prepare-addition";
const reviews = new Set([
  "wanted",
  "quality",
  "queue",
  "history",
  "download-diagnostics",
  "media-evidence",
  "media-diagnostics",
  "radarr-collections",
  "monitoring-summary",
  "radarr-page",
  "radarr-lookup",
  "sonarr-lookup",
  "radarr-prepare-addition",
  "sonarr-prepare-addition",
]);
/** Narrow opt-in for the already isolated-qualified singleton additions.
 * A request can neither select a different kind nor inherit batch, release,
 * monitoring or MCP write powers. Source approval and live write proof are
 * independently verified inside the real execution ledger. */
const nativeAdditionActions = new Map([
  ["movie-addition-availability", { kind: "movie", administration: false }],
  ["movie-addition-access-status", { kind: "movie", administration: true }],
  ["movie-addition-access-prepare", { kind: "movie", administration: true }],
  ["movie-addition-access-confirm", { kind: "movie", administration: true }],
  ["movie-addition-prepare", { kind: "movie", administration: false }],
  ["movie-addition-confirm", { kind: "movie", administration: false }],
  ["movie-addition-receipt", { kind: "movie", administration: false }],
  ["movie-addition-reconcile", { kind: "movie", administration: false }],
  ["series-addition-availability", { kind: "series", administration: false }],
  ["series-addition-access-status", { kind: "series", administration: true }],
  ["series-addition-access-prepare", { kind: "series", administration: true }],
  ["series-addition-access-confirm", { kind: "series", administration: true }],
  ["series-addition-prepare", { kind: "series", administration: false }],
  ["series-addition-confirm", { kind: "series", administration: false }],
  ["series-addition-receipt", { kind: "series", administration: false }],
  ["series-addition-reconcile", { kind: "series", administration: false }],
] as const);
export function classifyProductionNativeAddition(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const action = (input as Record<string, unknown>).action;
  return typeof action === "string"
    ? (nativeAdditionActions.get(
        action as Parameters<typeof nativeAdditionActions.get>[0],
      ) ?? null)
    : null;
}
// Only exact single-target monitoring, never modes, group edits, undo, rules or search.
const nativeMonitoringActions = new Map([
  ["movie-monitoring-access-status", { kind: "movie", administration: true }],
  ["movie-monitoring-access-prepare", { kind: "movie", administration: true }],
  ["movie-monitoring-access-confirm", { kind: "movie", administration: true }],
  ["movie-monitoring-inspect", { kind: "movie", administration: false }],
  ["movie-monitoring-prepare", { kind: "movie", administration: false }],
  ["movie-monitoring-confirm", { kind: "movie", administration: false }],
  ["movie-monitoring-receipt", { kind: "movie", administration: false }],
  ["movie-monitoring-reconcile", { kind: "movie", administration: false }],
  ["movie-monitoring-batch-prepare", { kind: "movie", administration: false }],
  ["movie-monitoring-batch-confirm", { kind: "movie", administration: false }],
  ["movie-monitoring-batch-cancel", { kind: "movie", administration: false }],
  ["movie-monitoring-batch-receipts", { kind: "movie", administration: false }],
  [
    "episode-monitoring-access-status",
    { kind: "episode", administration: true },
  ],
  [
    "episode-monitoring-access-prepare",
    { kind: "episode", administration: true },
  ],
  [
    "episode-monitoring-access-confirm",
    { kind: "episode", administration: true },
  ],
  ["episode-monitoring-inspect", { kind: "episode", administration: false }],
  ["episode-monitoring-prepare", { kind: "episode", administration: false }],
  ["episode-monitoring-confirm", { kind: "episode", administration: false }],
  ["episode-monitoring-receipt", { kind: "episode", administration: false }],
  ["episode-monitoring-reconcile", { kind: "episode", administration: false }],
  [
    "series-policy-access-status",
    { kind: "series-policy", administration: true },
  ],
  [
    "series-policy-access-prepare",
    { kind: "series-policy", administration: true },
  ],
  [
    "series-policy-access-confirm",
    { kind: "series-policy", administration: true },
  ],
  ["series-policy-inspect", { kind: "series-policy", administration: false }],
  ["series-policy-prepare", { kind: "series-policy", administration: false }],
  ["series-policy-confirm", { kind: "series-policy", administration: false }],
  ["series-policy-receipt", { kind: "series-policy", administration: false }],
  ["series-policy-reconcile", { kind: "series-policy", administration: false }],
  [
    "series-policy-undo-prepare",
    { kind: "series-policy", administration: false },
  ],
  [
    "series-policy-undo-confirm",
    { kind: "series-policy", administration: false },
  ],
  ["series-policy-history", { kind: "series-policy", administration: false }],
  [
    "season-policy-access-status",
    { kind: "season-policy", administration: true },
  ],
  [
    "season-policy-access-prepare",
    { kind: "season-policy", administration: true },
  ],
  [
    "season-policy-access-confirm",
    { kind: "season-policy", administration: true },
  ],
  ["season-policy-inspect", { kind: "season-policy", administration: false }],
  ["season-policy-prepare", { kind: "season-policy", administration: false }],
  ["season-policy-confirm", { kind: "season-policy", administration: false }],
  ["season-policy-receipt", { kind: "season-policy", administration: false }],
  ["season-policy-reconcile", { kind: "season-policy", administration: false }],
  [
    "season-policy-undo-prepare",
    { kind: "season-policy", administration: false },
  ],
  [
    "season-policy-undo-confirm",
    { kind: "season-policy", administration: false },
  ],
  ["season-policy-history", { kind: "season-policy", administration: false }],
] as const);
const nativePolicySchemas = {
  "series-policy-access-status": statusSeriesMonitoringPolicyAccessInput,
  "series-policy-access-prepare": prepareSeriesMonitoringPolicyAccessInput,
  "series-policy-access-confirm": confirmSeriesMonitoringPolicyAccessInput,
  "series-policy-inspect": inspectSeriesMonitoringPolicyWebInput,
  "series-policy-prepare": prepareSeriesMonitoringPolicyWebInput,
  "series-policy-confirm": executeSeriesMonitoringPolicyWebInput,
  "series-policy-receipt": readSeriesMonitoringPolicyReceiptWebInput,
  "series-policy-reconcile": reconcileSeriesMonitoringPolicyReceiptWebInput,
  "series-policy-undo-prepare": prepareSeriesMonitoringPolicyUndoWebInput,
  "series-policy-undo-confirm": executeSeriesMonitoringPolicyUndoWebInput,
  "series-policy-history": seriesMonitoringPolicyHistoryWebInput,
  "season-policy-access-status": statusSeasonMonitoringPolicyAccessInput,
  "season-policy-access-prepare": prepareSeasonMonitoringPolicyAccessInput,
  "season-policy-access-confirm": confirmSeasonMonitoringPolicyAccessInput,
  "season-policy-inspect": inspectSeasonMonitoringPolicyWebInput,
  "season-policy-prepare": prepareSeasonMonitoringPolicyWebInput,
  "season-policy-confirm": executeSeasonMonitoringPolicyWebInput,
  "season-policy-receipt": readSeasonMonitoringPolicyReceiptWebInput,
  "season-policy-reconcile": reconcileSeasonMonitoringPolicyReceiptWebInput,
  "season-policy-undo-prepare": prepareSeasonMonitoringPolicyUndoWebInput,
  "season-policy-undo-confirm": executeSeasonMonitoringPolicyUndoWebInput,
  "season-policy-history": seasonMonitoringPolicyHistoryWebInput,
} as const;
export function isProductionPolicyMonitoring(input: unknown) {
  return (
    !!input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    typeof (input as Record<string, unknown>).action === "string" &&
    Object.hasOwn(
      nativePolicySchemas,
      (input as Record<string, unknown>).action as string,
    )
  );
}
export function admitsProductionPolicyMonitoring(input: unknown) {
  if (!isProductionPolicyMonitoring(input)) return false;
  const action = (input as { action: keyof typeof nativePolicySchemas }).action;
  return nativePolicySchemas[action].safeParse(input).success;
}
export function classifyProductionNativeMonitoring(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const action = (input as Record<string, unknown>).action;
  return typeof action === "string"
    ? (nativeMonitoringActions.get(
        action as Parameters<typeof nativeMonitoringActions.get>[0],
      ) ?? null)
    : null;
}
export function isSingletonProductionMonitoring(input: unknown) {
  if (
    !classifyProductionNativeMonitoring(input) ||
    isProductionPolicyMonitoring(input)
  )
    return false;
  const row = input as Record<string, unknown>;
  if (isProductionMovieMonitoringBatch(input)) return false;
  if (row.action !== "episode-monitoring-prepare") return true;
  const q = row.query;
  return (
    !!q &&
    typeof q === "object" &&
    Array.isArray((q as Record<string, unknown>).positions) &&
    ((q as Record<string, unknown>).positions as unknown[]).length === 1
  );
}
export function isProductionMovieMonitoringBatch(input: unknown) {
  return (
    !!input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    [
      "movie-monitoring-batch-prepare",
      "movie-monitoring-batch-confirm",
      "movie-monitoring-batch-cancel",
      "movie-monitoring-batch-receipts",
    ].includes(String((input as Record<string, unknown>).action))
  );
}
/** Initial grouped native qualification: one pinned source, exact selected
 * 2–10 films or positions of one series; never accepts a source-free proof. */
export function admitsProductionGroupMonitoring(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const row = input as Record<string, unknown>;
  if (
    typeof row.draftId !== "string" ||
    !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(row.draftId)
  )
    return false;
  if (isProductionMovieMonitoringBatch(input)) {
    if (
      row.action === "movie-monitoring-batch-confirm" ||
      row.action === "movie-monitoring-batch-cancel"
    )
      return movieMonitoringBatchConfirmInput.safeParse(row.query).success;
    const plan =
      row.action === "movie-monitoring-batch-receipts"
        ? movieMonitoringBatchReceiptInput.safeParse(row.query)
        : movieMonitoringBatchInput.safeParse(row.query);
    if (!plan.success) return false;
    const items = "plan" in plan.data ? plan.data.plan.items : plan.data.items;
    return items.length <= 10 && items.every((i) => i.source === row.draftId);
  }
  if (
    row.action !== "episode-monitoring-prepare" ||
    !row.query ||
    typeof row.query !== "object"
  )
    return false;
  const q = episodeMonitoringPrepareQuery.safeParse(row.query);
  return (
    q.success &&
    q.data.source === row.draftId &&
    q.data.positions.length >= 2 &&
    q.data.positions.length <= 10
  );
}
export function admitsConfiguredProductionMonitoring(
  input: unknown,
  grouped: boolean,
  policies = false,
) {
  return (
    isSingletonProductionMonitoring(input) ||
    (grouped && admitsProductionGroupMonitoring(input)) ||
    (policies && admitsProductionPolicyMonitoring(input))
  );
}

/** Separate native automatic search. A consultative wanted list cannot carry a
 * preparation/confirmation ref unless the operator has opted in exactly. */
export function classifyProductionTargetedSearch(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  if (
    [
      "targeted-access-status",
      "targeted-access-prepare",
      "targeted-access-confirm",
    ].includes(String(row.action))
  )
    return { administration: true, review: false };
  if (row.action === "targeted-search-execute")
    return { administration: false, review: false };
  if (
    row.action === "review" &&
    row.review === "wanted" &&
    row.query &&
    typeof row.query === "object" &&
    Object.hasOwn(row.query, "targetedSearch")
  )
    return { administration: false, review: true };
  return null;
}
export function admitsSingletonProductionTargetedSearch(input: unknown) {
  const operation = classifyProductionTargetedSearch(input);
  if (!operation) return false;
  if (operation.administration) return true;
  const row = input as Record<string, unknown>;
  const parsed = privateWantedInput.safeParse(row.query);
  return (
    parsed.success &&
    parsed.data.mode === "missing" &&
    parsed.data.monitored &&
    parsed.data.triage === true &&
    parsed.data.selection?.length === 1 &&
    parsed.data.sourceTotals === undefined &&
    parsed.data.targetedSearch !== undefined &&
    (operation.review || parsed.data.targetedSearch.stage === "confirm")
  );
}
/** Explicit opt-in for the distinct single-release preparation and command.
 * Ordinary release reads never acquire a grab capability. */
export function classifyProductionReleaseGrab(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  if (
    [
      "release-grab-access-status",
      "release-grab-access-prepare",
      "release-grab-access-confirm",
    ].includes(String(row.action))
  )
    return { administration: true, review: false };
  if (row.action === "release-grab-execute")
    return { administration: false, review: false };
  if (
    row.action === "review" &&
    row.review === "releases" &&
    row.query &&
    typeof row.query === "object" &&
    (Object.hasOwn(row.query, "prepareRank") ||
      Object.hasOwn(row.query, "confirmPreparationRef"))
  )
    return { administration: false, review: true };
  return null;
}
export function admitsSingletonProductionReleaseGrab(input: unknown) {
  const operation = classifyProductionReleaseGrab(input);
  if (!operation) return false;
  const row = input as Record<string, unknown>;
  if (operation.administration)
    return releaseGrabAccessInput.safeParse(row).success;
  if (operation.review) {
    const q = privateReleaseSearchInput.safeParse(row.query);
    return (
      q.success &&
      q.data.source === row.draftId &&
      q.data.filter === "compatible" &&
      q.data.sessionId !== undefined &&
      exactProductionReleaseGrabTarget(q.data.target) &&
      (q.data.prepareRank !== undefined ||
        q.data.confirmPreparationRef !== undefined)
    );
  }
  const q = releaseGrabConfirmInput.safeParse(row.query);
  return (
    q.success &&
    q.data.source === row.draftId &&
    exactProductionReleaseGrabTarget(q.data.target)
  );
}
// Production scheduling is an independently enabled, Web-only workflow.
const productionSchedulerActions = new Set([
  "scheduled-draft-prepare",
  "scheduled-draft-save",
  "scheduled-draft-list",
  "scheduled-draft-read",
  "scheduled-draft-cancel",
  "scheduled-rule-prepare",
  "scheduled-rule-confirm",
  "scheduled-rule-list",
  "scheduled-rule-cancel",
  "scheduled-maintenance-list",
  "scheduled-maintenance-create",
  "scheduled-maintenance-cancel",
]);
export function classifyProductionScheduler(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const action = (input as Record<string, unknown>).action;
  return typeof action === "string" && productionSchedulerActions.has(action);
}
const productionGoalScheduleActions = new Set([
  "quality-goal-schedule",
  "quality-goal-configure-schedule",
  "quality-goal-notices",
  "quality-goal-mark-notice",
  "quality-goal-notice-preference",
  "quality-goal-set-notice-preference",
]);
export function classifyProductionGoalSchedule(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const action = (input as Record<string, unknown>).action;
  return (
    typeof action === "string" && productionGoalScheduleActions.has(action)
  );
}
export function admitsProductionSourceAction(
  input: unknown,
  review: boolean,
  nativeAdditionsEnabled = false,
  nativeMonitoringEnabled = false,
  nativeTargetedSearchEnabled = false,
  nativeReleaseGrabEnabled = false,
  nativeGroupMonitoringEnabled = false,
  nativePolicyMonitoringEnabled = false,
  schedulerEnabled = false,
  qualityGoalSchedulerEnabled = false,
  qualityGoalSeriesEnabled = false,
  qualityGoalFilmReferencesEnabled = false,
) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const value = input as Record<string, unknown>;
  if (classifyProductionScheduler(input))
    return !review && schedulerEnabled && nativeTargetedSearchEnabled;
  if (classifyProductionGoalSchedule(input))
    return !review && qualityGoalSchedulerEnabled;
  if (value.action === "quality-goal-preview-group")
    return (
      !review && (qualityGoalSeriesEnabled || qualityGoalFilmReferencesEnabled)
    );
  const grab = classifyProductionReleaseGrab(input);
  if (grab)
    return (
      nativeReleaseGrabEnabled &&
      grab.review === review &&
      admitsSingletonProductionReleaseGrab(input)
    );
  const targeted = classifyProductionTargetedSearch(input);
  if (targeted)
    return (
      nativeTargetedSearchEnabled &&
      targeted.review === review &&
      admitsSingletonProductionTargetedSearch(input)
    );
  if (review && value.action === "review" && value.review === "releases")
    return productionReleaseSearchInput.safeParse(value.query).success;
  if (classifyProductionNativeAddition(input))
    return !review && nativeAdditionsEnabled;
  if (classifyProductionNativeMonitoring(input))
    return (
      !review &&
      nativeMonitoringEnabled &&
      admitsConfiguredProductionMonitoring(
        input,
        nativeGroupMonitoringEnabled,
        nativePolicyMonitoringEnabled,
      )
    );
  if (!review && value.action === "lists-save") {
    const operation = value.operation;
    if (!operation || typeof operation !== "object" || Array.isArray(operation))
      return false;
    const action = (operation as Record<string, unknown>).action;
    return (
      typeof action === "string" &&
      [
        "create",
        "rename",
        "delete",
        "add-item",
        "remove-item",
        "move-item",
      ].includes(action)
    );
  }
  return review
    ? value.action === "review" &&
        typeof value.review === "string" &&
        reviews.has(value.review)
    : typeof value.action === "string" && actions.has(value.action);
}

/** Both root and validated query source selectors remain inside the explicit
 * approval; not merely the single-draft paths. Source-free reads are confined
 * to the actor's existing permissions and filtered list. */
export function productionSourceSelectorsAdmitted(
  input: unknown,
  approved: (id: string) => boolean,
  qualityGoalGroupsEnabled = false,
  qualityGoalSeriesEnabled = false,
  qualityGoalFilmReferencesEnabled = false,
  qualityGoalSeriesAggregatesEnabled = false,
) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const root = input as Record<string, unknown>;
  const allowed = (value: unknown) =>
    typeof value === "string" && approved(value);
  function selectors(value: Record<string, unknown>) {
    return (
      (!Object.hasOwn(value, "draftId") || allowed(value.draftId)) &&
      (!Object.hasOwn(value, "source") || allowed(value.source)) &&
      (!Object.hasOwn(value, "sonarrSource") || allowed(value.sonarrSource)) &&
      (!Object.hasOwn(value, "radarrSource") || allowed(value.radarrSource)) &&
      (!Object.hasOwn(value, "sources") ||
        (Array.isArray(value.sources) &&
          value.sources.length <= 16 &&
          value.sources.every(allowed)))
    );
  }
  if (!selectors(root)) return false;
  if (isProductionMovieMonitoringBatch(input))
    return admitsProductionGroupMonitoring(input);
  if (!Object.hasOwn(root, "query"))
    return (
      root.action !== "grouped-calendar" &&
      !(
        typeof root.action === "string" &&
        root.action.startsWith("quality-goal-")
      )
    );
  if (
    !root.query ||
    typeof root.query !== "object" ||
    Array.isArray(root.query)
  )
    return false;
  const query = root.query as Record<string, unknown>;
  if (root.action === "quality-goal-preview-group") {
    const r = qualityGoalGroupReference.safeParse(query);
    return (
      r.success &&
      (r.data.kind === "sonarr-series"
        ? qualityGoalSeriesEnabled && allowed(r.data.source)
        : isProductionSonarrAggregateReference(r.data)
          ? qualityGoalSeriesEnabled &&
            qualityGoalSeriesAggregatesEnabled &&
            allowed(r.data.source)
          : qualityGoalFilmReferencesEnabled &&
            isProductionRadarrNamedReference(r.data) &&
            allowed(r.data.source))
    );
  }
  if (root.action === "quality-goal-create") {
    if (Object.hasOwn(query, "group")) {
      const r = qualityGoalGroupReference.safeParse(query.group);
      return (
        r.success &&
        selectors(query) &&
        (r.data.kind === "sonarr-series"
          ? qualityGoalSeriesEnabled &&
            allowed(r.data.source) &&
            isProductionSonarrSeriesSelection(query.group, query.targets)
          : isProductionSonarrAggregateReference(r.data)
            ? qualityGoalSeriesEnabled &&
              qualityGoalSeriesAggregatesEnabled &&
              allowed(r.data.source) &&
              isProductionSonarrAggregateSelection(query.group, query.targets)
            : qualityGoalFilmReferencesEnabled &&
              isProductionRadarrNamedReference(r.data) &&
              allowed(r.data.source) &&
              isProductionRadarrNamedSelection(query.group, query.targets))
      );
    }
    if (
      !Array.isArray(query.targets) ||
      query.targets.length < 1 ||
      query.targets.length > (qualityGoalGroupsEnabled ? 10 : 1)
    )
      return false;
    const ids = new Set<number>(),
      canonical = new Set<number>();
    let selectedSource: unknown;
    for (const row of query.targets) {
      if (
        !row ||
        typeof row !== "object" ||
        Array.isArray(row) ||
        Object.keys(row).length !== 2 ||
        !allowed(row.source)
      )
        return false;
      if (selectedSource === undefined) selectedSource = row.source;
      if (row.source !== selectedSource) return false;
      const target = row.target;
      if (
        !target ||
        typeof target !== "object" ||
        Array.isArray(target) ||
        Object.keys(target).length !== 3 ||
        target.kind !== "film" ||
        !Number.isSafeInteger(target.movieId) ||
        target.movieId < 1 ||
        target.movieId > 2147483647 ||
        !Number.isSafeInteger(target.tmdbId) ||
        target.tmdbId < 1 ||
        target.tmdbId > 2147483647 ||
        ids.has(target.movieId) ||
        canonical.has(target.tmdbId)
      )
        return false;
      ids.add(target.movieId);
      canonical.add(target.tmdbId);
    }
    return selectors(query);
  }
  if (
    [
      "quality-goal-list",
      "quality-goal-read",
      "quality-goal-refresh",
      "quality-goal-manage",
    ].includes(String(root.action)) ||
    classifyProductionGoalSchedule(root)
  ) {
    return (
      Array.isArray(query.sources) &&
      query.sources.length === 1 &&
      selectors(query)
    );
  }
  if (root.action === "grouped-calendar") {
    // This one qualified read accepts typed selections, not bare IDs. Do
    // not broaden the legacy generic selector or admit nested unpinned IDs.
    const { sources, ...rest } = query;
    if (!Array.isArray(sources) || sources.length < 1 || sources.length > 4)
      return false;
    const ids = new Set<string>();
    for (const value of sources) {
      if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
      const row = value as Record<string, unknown>;
      if (
        Object.keys(row).length !== 2 ||
        !Object.hasOwn(row, "source") ||
        !Object.hasOwn(row, "kind") ||
        typeof row.source !== "string" ||
        (row.kind !== "radarr" && row.kind !== "sonarr") ||
        !approved(row.source) ||
        ids.has(row.source)
      )
        return false;
      ids.add(row.source);
    }
    return selectors(rest);
  }
  return selectors(query);
}
