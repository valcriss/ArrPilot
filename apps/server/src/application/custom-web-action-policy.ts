import {
  classifyProductionNativeAddition,
  classifyProductionNativeMonitoring,
  isProductionPolicyMonitoring,
  classifyProductionTargetedSearch,
  classifyProductionReleaseGrab,
  isProductionMetadataReview,
} from "./production-source-action-policy.js";
import type {
  CustomSourceReadAuthorization,
  WebBusinessRoleProof,
} from "@arrpilot/database";
import {
  requiredBusinessPermissions,
  type BusinessPermission,
} from "@arrpilot/security";

// Explicit read and owner-local preference surface. Every unclassified operation, preview,
// native mutation, notification/aggregate or administration stays denied for
// custom roles until its individual permission and source gates are wired.
export function customWebReadPermissions(
  input: unknown,
): readonly BusinessPermission[] | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  switch (row.action) {
    case "list":
      return ["library:read"];
    case "read":
      return ["library:read", "health:read"];
    case "library-statistics":
      return ["library:read", "statistics:read", "health:read"];
    case "library-growth":
      return ["library:read", "statistics:read"];
    case "source-notification-inbox":
      switch (row.category) {
        case "health":
          return ["library:read", "health:read"];
        case "download":
          return ["library:read", "downloads:read", "history:read"];
        case "calendar":
          return ["library:read", "calendar:read"];
        default:
          return null;
      }
    case "journal":
      return ["library:read", "history:read", "supervision:read"];
    case "health-history":
      return ["library:read", "health:read"];
    case "download-observations":
      return ["library:read", "downloads:read", "history:read"];
    case "source-diagnostics":
    case "source-diagnostics-group":
    case "source-incidents":
      return [
        "library:read",
        "diagnostics:read",
        "health:read",
        "downloads:read",
        "history:read",
      ];
    case "diagnostic-report":
      return [
        "library:read",
        "diagnostics:read",
        "health:read",
        "downloads:read",
        "history:read",
        "supervision:read",
      ];
    case "library-overview":
      return ["library:read", "statistics:read"];
    case "library-recently-added":
      return ["library:read", "statistics:read"];
    case "library-search":
    case "library-media-versions":
      return ["library:read", "quality:read"];
    case "quality-goal-list":
    case "quality-goal-read":
    case "quality-goal-schedule":
    case "quality-goal-notices":
    case "quality-goal-notice-preference":
    case "quality-goal-preview-group":
      return ["library:read", "preferences:read", "quality:read"];
    case "quality-goal-create":
    case "quality-goal-refresh":
    case "quality-goal-manage":
      return [
        "library:read",
        "preferences:read",
        "preferences:write",
        "quality:read",
      ];
    case "watch-calendar":
      return ["library:read", "calendar:read", "preferences:read"];
    case "watch-read":
    case "watch-series":
    case "lists-read":
    case "lists-presence":
    case "taste-read":
    case "taste-candidates":
    case "preference-read":
      return ["library:read", "preferences:read"];
    case "watch-save":
    case "lists-save":
    case "taste-save":
    case "preference-save":
      return ["library:read", "preferences:read", "preferences:write"];
    case "season-calendar":
    case "grouped-calendar":
    case "calendar-overview":
    case "calendar-export":
      return ["library:read", "calendar:read"];
    case "review":
      if (isProductionMetadataReview(row.review))
        return ["library:read", "media:search"];
      if (row.review === "releases") return ["library:read", "releases:search"];
      switch (row.review) {
        case "wanted": {
          const q = row.query as Record<string, unknown> | null;
          return q?.targetedSearch ? null : ["library:read", "quality:read"];
        }
        case "quality":
          return ["library:read", "quality:read"];
        case "queue":
          return ["library:read", "downloads:read"];
        case "history":
          return ["library:read", "history:read"];
        case "download-diagnostics":
          return [
            "library:read",
            "diagnostics:read",
            "downloads:read",
            "history:read",
          ];
        case "media-evidence":
          return ["library:read", "quality:read"];
        case "media-diagnostics":
          return ["library:read", "diagnostics:read", "quality:read"];
        case "radarr-collections":
          return ["library:read"];
        case "radarr-page": {
          const q = row.query as Record<string, unknown> | null;
          return q?.includeStatistics
            ? ["library:read", "statistics:read", "health:read"]
            : ["library:read", "health:read"];
        }
        case "monitoring-summary":
          return ["library:read", "quality:read"];
        default:
          return null;
      }
    default:
      return null;
  }
}
/** Wanted/monitoring can still be viewed without permission to see one's
 * local choices; watch status and tastes can be read without local write authority.
 * Include the optional proof only when the live role has it. */
export function customWebOptionalReadPermissions(
  input: unknown,
  available: readonly BusinessPermission[],
): readonly BusinessPermission[] {
  if (
    !available.includes("preferences:read") ||
    !input ||
    typeof input !== "object"
  )
    return [];
  const row = input as Record<string, unknown>;
  if (
    (row.action === "preference-read" ||
      row.action === "watch-read" ||
      row.action === "taste-read" ||
      row.action === "lists-read" ||
      row.action === "quality-goal-list" ||
      row.action === "quality-goal-read") &&
    customWebRoleAllows(available, ["preferences:write"])
  )
    return ["preferences:write"];
  return row.action === "review" &&
    (row.review === "wanted" || row.review === "monitoring-summary")
    ? ["preferences:read"]
    : [];
}
export function customWebRoleAllows(
  available: readonly BusinessPermission[],
  required: readonly BusinessPermission[],
) {
  return required.every(
    (permission) =>
      requiredBusinessPermissions(permission)?.every((item) =>
        available.includes(item),
      ) === true,
  );
}

/** Only trusted, authenticated Web action classification may carry a custom
 * role into a native adapter. Production OAuth remains read-only. Distinguish
 * absent proof (unchanged builtin path) from a refused custom proof. */
export function customNativeWebProof(
  proof: CustomSourceReadAuthorization | undefined,
  channel: "web" | "mcp",
  sessionDigest: Uint8Array,
  permission: BusinessPermission,
) {
  if (proof === undefined) return undefined;
  if (
    channel !== "web" ||
    "channel" in proof ||
    !proof.permissions.includes(permission) ||
    proof.sessionDigest.length !== 32 ||
    sessionDigest.length !== 32 ||
    !proof.sessionDigest.every((v, i) => v === sessionDigest[i])
  )
    return null;
  return Object.freeze({
    channel: "web" as const,
    roleKey: proof.roleKey,
    roleRevision: proof.roleRevision,
    assignmentRevision: proof.assignmentRevision,
  });
}

/** Separate journal/transport context. Not part of a raw candidate payload. */
export function customCommandWebProof(
  proof: CustomSourceReadAuthorization | undefined,
  channel: "web" | "mcp",
  operation: "targeted-search" | "release-grab",
  sessionDigest?: Uint8Array,
) {
  if (proof === undefined) return undefined;
  if ("channel" in proof) return null;
  const verified = customNativeWebProof(
    proof,
    channel,
    sessionDigest ?? proof.sessionDigest,
    operation === "targeted-search" ? "downloads:write" : "release:grab",
  );
  return verified
    ? Object.freeze({
        ...verified,
        operation,
        sessionDigest: proof.sessionDigest,
      })
    : null;
}

type PreferenceWriteGuard = (
  actor: string,
  source: string,
  revision: string,
) => Uint8Array | null;
/** Preserve the legacy argument shape for built-in sessions and append the
 * trusted role proof only for delegated Web/MCP owner-data operations. */
export function customPreferenceReadArgs(
  proof: CustomSourceReadAuthorization | undefined,
): [
  session?: Uint8Array | undefined,
  guard?: PreferenceWriteGuard | undefined,
  custom?: CustomSourceReadAuthorization | undefined,
] {
  return proof ? [undefined, undefined, proof] : [];
}
export function customPreferenceWriteArgs(
  guard: PreferenceWriteGuard | undefined,
  proof: CustomSourceReadAuthorization | undefined,
): [
  guard?: PreferenceWriteGuard | undefined,
  custom?: CustomSourceReadAuthorization | undefined,
] {
  return proof ? [guard, proof] : guard ? [guard] : [];
}

/** Exact verified Web identity for consultative metadata access. The caller
 * re-reads this proof during each phase and the source binding independently
 * validates its revision and grant. Built-in observers remain read-only
 * catalogue readers, not interactive metadata-search operators. */
export function productionMetadataRoleAllows(
  identity: WebBusinessRoleProof | null,
  proof: CustomSourceReadAuthorization | undefined,
  digest: Uint8Array,
) {
  return productionInteractiveRoleAllows(
    identity,
    proof,
    digest,
    "media:search",
  );
}
export function productionReleaseRoleAllows(
  identity: WebBusinessRoleProof | null,
  proof: CustomSourceReadAuthorization | undefined,
  digest: Uint8Array,
) {
  return productionInteractiveRoleAllows(
    identity,
    proof,
    digest,
    "releases:search",
  );
}
function productionInteractiveRoleAllows(
  identity: WebBusinessRoleProof | null,
  proof: CustomSourceReadAuthorization | undefined,
  digest: Uint8Array,
  permission: "media:search" | "releases:search",
) {
  if (!identity || digest.length !== 32) return false;
  if (identity.kind === "builtin")
    return (
      proof === undefined &&
      (identity.roleKey === "administrator" || identity.roleKey === "user")
    );
  return (
    !!proof &&
    !("channel" in proof) &&
    proof.sessionDigest.length === 32 &&
    proof.sessionDigest.every((value, index) => value === digest[index]) &&
    proof.roleKey === identity.roleKey &&
    proof.roleRevision === identity.roleRevision &&
    proof.assignmentRevision === identity.assignmentRevision &&
    proof.permissions.includes("library:read") &&
    proof.permissions.includes(permission) &&
    customWebRoleAllows(identity.permissions, ["library:read", permission])
  );
}

/** Kept distinct from the read policy: this classification is called only
 * after explicit production opt-in. Built-in observers/users are not silently
 * promoted to the admin-only existing ledger; custom roles require all exact
 * permission dependencies and separate write approval. */
export function productionNativeAdditionPermissions(
  input: unknown,
): readonly BusinessPermission[] | null {
  const operation = classifyProductionNativeAddition(input);
  if (!operation || operation.administration) return null;
  return [
    "library:read",
    "media:search",
    operation.kind === "movie" ? "media:add" : "series:add",
  ];
}
export function productionNativeAdditionRoleAllows(
  identity: WebBusinessRoleProof,
  input: unknown,
) {
  const operation = classifyProductionNativeAddition(input);
  if (!operation) return false;
  if (identity.kind === "builtin") return identity.roleKey === "administrator";
  const required = productionNativeAdditionPermissions(input);
  return !!required && customWebRoleAllows(identity.permissions, required);
}

export function productionNativeMonitoringPermissions(
  input: unknown,
): readonly BusinessPermission[] | null {
  const operation = classifyProductionNativeMonitoring(input);
  return !operation ||
    operation.administration ||
    isProductionPolicyMonitoring(input)
    ? null
    : [
        "library:read",
        operation.kind === "movie" ? "movie:monitor" : "series:monitor",
      ];
}
export function productionNativeMonitoringRoleAllows(
  identity: WebBusinessRoleProof,
  input: unknown,
) {
  if (!classifyProductionNativeMonitoring(input)) return false;
  if (identity.kind === "builtin") return identity.roleKey === "administrator";
  const required = productionNativeMonitoringPermissions(input);
  return !!required && customWebRoleAllows(identity.permissions, required);
}

export function productionReleaseGrabPermissions(
  input: unknown,
): readonly BusinessPermission[] | null {
  const operation = classifyProductionReleaseGrab(input);
  return !operation || operation.administration
    ? null
    : ["library:read", "releases:search", "release:grab"];
}
export function productionReleaseGrabRoleAllows(
  identity: WebBusinessRoleProof,
  input: unknown,
) {
  if (!classifyProductionReleaseGrab(input)) return false;
  if (identity.kind === "builtin") return identity.roleKey === "administrator";
  const required = productionReleaseGrabPermissions(input);
  return !!required && customWebRoleAllows(identity.permissions, required);
}

export function productionTargetedSearchPermissions(
  input: unknown,
): readonly BusinessPermission[] | null {
  const operation = classifyProductionTargetedSearch(input);
  return !operation || operation.administration
    ? null
    : [
        "library:read",
        "quality:read",
        "preferences:read",
        "releases:search",
        "downloads:write",
      ];
}
export function productionTargetedSearchRoleAllows(
  identity: WebBusinessRoleProof,
  input: unknown,
) {
  if (!classifyProductionTargetedSearch(input)) return false;
  if (identity.kind === "builtin") return identity.roleKey === "administrator";
  const required = productionTargetedSearchPermissions(input);
  return !!required && customWebRoleAllows(identity.permissions, required);
}

/** Only business read actions already admitted by the production source
 * policy. These flags are presentation hints; every POST still reauthorizes. */
export function projectProductionBusinessCapabilities(
  identity: import("@arrpilot/database").WebBusinessRoleProof,
  configured: boolean,
  nativeAdditionsEnabled = false,
  nativeMonitoringEnabled = false,
  nativeTargetedSearchEnabled = false,
  nativeReleaseGrabEnabled = false,
  nativeGroupMonitoringEnabled = false,
  nativePolicyMonitoringEnabled = false,
  schedulerEnabled = false,
  qualityGoalSchedulerEnabled = false,
  qualityGoalGroupsEnabled = false,
  qualityGoalGroupSchedulerEnabled = false,
  qualityGoalSeriesEnabled = false,
  qualityGoalFilmReferencesEnabled = false,
  qualityGoalNamedSchedulerEnabled = false,
  qualityGoalSeriesAggregatesEnabled = false,
  qualityGoalSeriesAggregateSchedulerEnabled = false,
) {
  const allows = (action: string, review?: string, category?: string) => {
    if (!configured) return false;
    if (identity.kind === "builtin") return true;
    const required = customWebReadPermissions({
      action,
      ...(review ? { review } : {}),
      ...(category ? { category } : {}),
    });
    return (
      required !== null && customWebRoleAllows(identity.permissions, required)
    );
  };
  return {
    administrator:
      identity.kind === "builtin" && identity.roleKey === "administrator",
    configured,
    sources: allows("list"),
    catalogue: allows("library-search"),
    nativeMovieAddition:
      configured &&
      nativeAdditionsEnabled &&
      productionNativeAdditionRoleAllows(identity, {
        action: "movie-addition-availability",
      }),
    nativeSeriesAddition:
      configured &&
      nativeAdditionsEnabled &&
      productionNativeAdditionRoleAllows(identity, {
        action: "series-addition-availability",
      }),
    nativeMovieMonitoring:
      configured &&
      nativeMonitoringEnabled &&
      allows("library-search") &&
      productionNativeMonitoringRoleAllows(identity, {
        action: "movie-monitoring-inspect",
      }),
    nativeEpisodeMonitoring:
      configured &&
      nativeMonitoringEnabled &&
      allows("library-search") &&
      productionNativeMonitoringRoleAllows(identity, {
        action: "episode-monitoring-inspect",
      }),
    nativeGroupMonitoring:
      configured &&
      nativeMonitoringEnabled &&
      nativeGroupMonitoringEnabled &&
      allows("library-search") &&
      (productionNativeMonitoringRoleAllows(identity, {
        action: "movie-monitoring-inspect",
      }) ||
        productionNativeMonitoringRoleAllows(identity, {
          action: "episode-monitoring-inspect",
        })),
    ...(configured &&
    nativeMonitoringEnabled &&
    nativePolicyMonitoringEnabled &&
    identity.kind === "builtin" &&
    identity.roleKey === "administrator"
      ? { nativePolicyMonitoring: true as const }
      : {}),
    ...(configured &&
    schedulerEnabled &&
    nativeTargetedSearchEnabled &&
    identity.kind === "builtin" &&
    identity.roleKey === "administrator"
      ? { scheduler: true as const }
      : {}),
    wantedReview: allows("review", "wanted"),
    wantedPreferences: allows("review", "wanted") && allows("preference-read"),
    wantedPreferencesWrite:
      allows("review", "wanted") &&
      allows("preference-read") &&
      allows("preference-save") &&
      (identity.kind !== "builtin" || identity.roleKey !== "observer"),
    nativeReleaseGrab:
      configured &&
      nativeReleaseGrabEnabled &&
      allows("library-search") &&
      allows("review", "releases") &&
      productionReleaseGrabRoleAllows(identity, {
        action: "release-grab-execute",
      }),
    nativeTargetedSearch:
      configured &&
      nativeTargetedSearchEnabled &&
      allows("review", "wanted") &&
      productionTargetedSearchRoleAllows(identity, {
        action: "targeted-search-execute",
      }),
    metadataSearch:
      allows("review", "radarr-lookup") &&
      (identity.kind !== "builtin" || identity.roleKey !== "observer"),
    releaseSearch:
      allows("library-search") &&
      allows("review", "releases") &&
      (identity.kind !== "builtin" || identity.roleKey !== "observer"),
    statistics: allows("library-overview"),
    queue: allows("review", "queue"),
    history: allows("review", "history"),
    journal: allows("journal"),
    notificationsHealth: allows(
      "source-notification-inbox",
      undefined,
      "health",
    ),
    notificationsDownload: allows(
      "source-notification-inbox",
      undefined,
      "download",
    ),
    notificationsCalendar: allows(
      "source-notification-inbox",
      undefined,
      "calendar",
    ),

    diagnostics: allows("source-diagnostics"),
    incidents: allows("source-incidents"),
    calendar: allows("grouped-calendar"),
    watch: allows("watch-read"),
    taste: allows("taste-read"),
    lists: allows("lists-read"),
    ...(configured &&
    qualityGoalSchedulerEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalScheduler: true as const }
      : {}),
    ...(configured &&
    qualityGoalGroupsEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalGroups: true as const }
      : {}),
    ...(configured &&
    qualityGoalGroupsEnabled &&
    qualityGoalSchedulerEnabled &&
    qualityGoalGroupSchedulerEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalGroupScheduler: true as const }
      : {}),
    ...(configured &&
    qualityGoalSeriesEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalSeries: true as const }
      : {}),
    ...(configured &&
    qualityGoalFilmReferencesEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalFilmReferences: true as const }
      : {}),
    ...(configured &&
    qualityGoalSeriesEnabled &&
    qualityGoalSeriesAggregatesEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalSeriesAggregates: true as const }
      : {}),
    ...(configured &&
    qualityGoalSeriesAggregateSchedulerEnabled &&
    qualityGoalSeriesAggregatesEnabled &&
    qualityGoalSeriesEnabled &&
    qualityGoalNamedSchedulerEnabled &&
    qualityGoalSchedulerEnabled &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalSeriesAggregateScheduler: true as const }
      : {}),
    ...(configured &&
    qualityGoalNamedSchedulerEnabled &&
    qualityGoalSchedulerEnabled &&
    (qualityGoalSeriesEnabled || qualityGoalFilmReferencesEnabled) &&
    identity.kind === "builtin" &&
    ["administrator", "user"].includes(identity.roleKey)
      ? { qualityGoalNamedScheduler: true as const }
      : {}),
    goals: allows("quality-goal-list"),
    goalsWrite:
      allows("quality-goal-create") &&
      (identity.kind !== "builtin" || identity.roleKey !== "observer"),
  };
}
