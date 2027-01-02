/** Single production vocabulary. Existing library-only grants remain exactly
 * library-only; additional scopes are explicit and confer no write authority. */
export const productionOAuthReadScopes = Object.freeze([
  "library:read",
  "calendar:read",
  "statistics:read",
  "downloads:read",
  "history:read",
  "health:read",
  "diagnostics:read",
  "preferences:read",
  "media:search",
  "supervision:read",
  "quality:read",
  "releases:search",
]);

/** Installation-wide supervision is a separate, deliberately narrow consent.
 * It remains unavailable through the historical read/grant parsers until an
 * explicit administrator-MFA admission path calls this parser. */
export const productionOAuthGlobalSupervisionScopes = Object.freeze([
  "library:read",
  "supervision:read",
  "supervision:global",
]);
export function parseProductionOAuthGlobalSupervisionScopes(value) {
  if (
    typeof value !== "string" ||
    value.length !== productionOAuthGlobalSupervisionScopes.join(" ").length ||
    !/^[a-z:]+(?: [a-z:]+)*$/u.test(value)
  )
    return null;
  const parts = value.split(" ");
  return parts.length === productionOAuthGlobalSupervisionScopes.length &&
    productionOAuthGlobalSupervisionScopes.every((scope) =>
      parts.includes(scope),
    )
    ? productionOAuthGlobalSupervisionScopes
    : null;
}

/** Per-actor/client statistics require a distinct administrator consent;
 * a global health grant never acquires the statistics capability. */
export const productionOAuthMcpStatisticsScopes = Object.freeze([
  "library:read",
  "supervision:read",
  "supervision:statistics",
]);
export function parseProductionOAuthMcpStatisticsScopes(value) {
  if (
    typeof value !== "string" ||
    value.length !== productionOAuthMcpStatisticsScopes.join(" ").length ||
    !/^[a-z:]+(?: [a-z:]+)*$/u.test(value)
  )
    return null;
  const parts = value.split(" ");
  return parts.length === productionOAuthMcpStatisticsScopes.length &&
    productionOAuthMcpStatisticsScopes.every((scope) => parts.includes(scope))
    ? productionOAuthMcpStatisticsScopes
    : null;
}

/** Dedicated owner-local quality goal mutations. This exact scope set is
 * never inferred from ordinary preference writes or other native commands. */
export const productionOAuthGoalWriteScopes = Object.freeze([
  "library:read",
  "preferences:read",
  "quality:read",
  "quality:goals:write",
]);
export function parseProductionOAuthGoalWriteScopes(value) {
  if (
    typeof value !== "string" ||
    value.length !== productionOAuthGoalWriteScopes.join(" ").length ||
    !/^[a-z:]+(?: [a-z:]+)*$/u.test(value)
  )
    return null;
  const parts = value.split(" ");
  return parts.length === productionOAuthGoalWriteScopes.length &&
    productionOAuthGoalWriteScopes.every((s) => parts.includes(s))
    ? productionOAuthGoalWriteScopes
    : null;
}
/** Dedicated local disabled upgrade-rule draft. Not a permission to execute
 * a native command or enable a scheduled search. Never combined with a goal,
 * preference or immediate native publication scope. */
export const productionOAuthUpgradeDraftScopes = Object.freeze([
  "library:read",
  "quality:read",
  "supervision:read",
  "quality:rules:write",
]);
export function parseProductionOAuthUpgradeDraftScopes(value) {
  if (
    typeof value !== "string" ||
    value.length !== productionOAuthUpgradeDraftScopes.join(" ").length ||
    !/^[a-z:]+(?: [a-z:]+)*$/u.test(value)
  )
    return null;
  const parts = value.split(" ");
  return parts.length === productionOAuthUpgradeDraftScopes.length &&
    productionOAuthUpgradeDraftScopes.every((scope) => parts.includes(scope))
    ? productionOAuthUpgradeDraftScopes
    : null;
}
export function parseProductionOAuthReadScopes(value) {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 256 ||
    !/^[a-z:]+(?: [a-z:]+)*$/u.test(value)
  )
    return null;
  const parts = value.split(" ");
  const scopes = new Set(parts);
  if (
    scopes.size !== parts.length ||
    !scopes.has("library:read") ||
    parts.some((scope) => !productionOAuthReadScopes.includes(scope))
  )
    return null;
  return Object.freeze(
    productionOAuthReadScopes.filter((scope) => scopes.has(scope)),
  );
}

/** A token can only carry the same or a narrower explicit consent. */
export function productionOAuthReadScopeSubset(requested, approved) {
  const request = parseProductionOAuthReadScopes(requested);
  const grant = parseProductionOAuthReadScopes(approved);
  return (
    request !== null &&
    grant !== null &&
    request.every((scope) => grant.includes(scope))
  );
}

/** Explicit production capability vocabulary. Historical read parser stays
 * read-only; a write grant requires a separately enabled and approved scope. */
export const productionOAuthPreferenceWriteScope = "preferences:write";
export const productionOAuthMonitoringWriteScope = "monitoring:write";
export const productionOAuthMovieAdditionScope = "media:add";
export const productionOAuthSeriesAdditionScope = "series:add";
export const productionOAuthMonitoringBulkScope = "monitoring:bulk";
export const productionOAuthMovieAdditionBulkScope = "media:bulk";
export const productionOAuthSeriesAdditionBulkScope = "series:bulk";
export const productionOAuthSeriesPolicyScope = "series:policy";
export const productionOAuthSeasonPolicyScope = "season:policy";
export const productionOAuthMonitoringModeScope = "monitoring:mode";
export const productionOAuthTargetedSearchBulkScope = "downloads:bulk";
export const productionOAuthReleaseGrabBulkScope = "release:bulk";

// Canonical order keeps every previously persisted scope set byte-identical.
const productionOAuthWriteScopes = Object.freeze([
  productionOAuthPreferenceWriteScope,
  productionOAuthMonitoringWriteScope,
  productionOAuthMovieAdditionScope,
  productionOAuthSeriesAdditionScope,
  "downloads:write",
  "release:grab",
  productionOAuthMonitoringBulkScope,
  productionOAuthMovieAdditionBulkScope,
  productionOAuthSeriesAdditionBulkScope,
  productionOAuthSeriesPolicyScope,
  productionOAuthSeasonPolicyScope,
  productionOAuthMonitoringModeScope,
  productionOAuthTargetedSearchBulkScope,
  productionOAuthReleaseGrabBulkScope,
]);
// Bound by the closed finite vocabulary (371 characters), not arbitrary
// expansion of input length. Historical read-only parser remains unchanged.
const maxProductionGrantScopeLength = [
  ...productionOAuthReadScopes,
  ...productionOAuthWriteScopes,
].join(" ").length;

export function parseProductionOAuthGrantScopes(
  value,
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
  enableMonitoringBulk = false,
  enableAdditionBulk = false,
  enablePolicyWrite = false,
  enableModeWrite = false,
  enableTargetedSearchBulk = false,
  enableReleaseGrabBulk = false,
  enableGlobalSupervision = false,
  enableMcpStatistics = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
) {
  if (enableGlobalSupervision === true) {
    const global = parseProductionOAuthGlobalSupervisionScopes(value);
    if (global) return global;
  }
  if (enableMcpStatistics === true) {
    const stats = parseProductionOAuthMcpStatisticsScopes(value);
    if (stats) return stats;
  }
  if (enableGoalWrite === true) {
    const goal = parseProductionOAuthGoalWriteScopes(value);
    if (goal) return goal;
  }
  if (enableUpgradeDraft === true) {
    const rule = parseProductionOAuthUpgradeDraftScopes(value);
    if (rule) return rule;
  }
  const read = parseProductionOAuthReadScopes(value);
  if (read) return read;
  if (
    typeof value !== "string" ||
    value.length > maxProductionGrantScopeLength ||
    !/^[a-z:]+(?: [a-z:]+)*$/u.test(value)
  )
    return null;
  const parts = value.split(" "),
    set = new Set(parts);
  const preference = set.has(productionOAuthPreferenceWriteScope),
    monitoring = set.has(productionOAuthMonitoringWriteScope),
    movieAddition = set.has(productionOAuthMovieAdditionScope),
    seriesAddition = set.has(productionOAuthSeriesAdditionScope),
    targeted = set.has("downloads:write"),
    releaseGrab = set.has("release:grab"),
    monitoringBulk = set.has(productionOAuthMonitoringBulkScope),
    movieBulk = set.has(productionOAuthMovieAdditionBulkScope),
    seriesBulk = set.has(productionOAuthSeriesAdditionBulkScope),
    seriesPolicy = set.has(productionOAuthSeriesPolicyScope),
    seasonPolicy = set.has(productionOAuthSeasonPolicyScope),
    monitoringMode = set.has(productionOAuthMonitoringModeScope),
    targetedBulk = set.has(productionOAuthTargetedSearchBulkScope),
    releaseBulk = set.has(productionOAuthReleaseGrabBulkScope);
  if (
    set.size !== parts.length ||
    (!preference &&
      !monitoring &&
      !movieAddition &&
      !seriesAddition &&
      !targeted &&
      !releaseGrab &&
      !monitoringBulk &&
      !movieBulk &&
      !seriesBulk &&
      !seriesPolicy &&
      !seasonPolicy &&
      !monitoringMode &&
      !targetedBulk &&
      !releaseBulk) ||
    !set.has("library:read") ||
    (preference && (!enablePreferenceWrite || !set.has("preferences:read"))) ||
    (monitoring && !enableMonitoringWrite) ||
    ((movieAddition || seriesAddition) &&
      (!enableAdditionWrite || !set.has("media:search"))) ||
    (targeted &&
      (!enableTargetedSearchWrite ||
        ![
          "quality:read",
          "downloads:read",
          "releases:search",
          "preferences:read",
        ].every((scope) => set.has(scope)))) ||
    (releaseGrab && (!enableReleaseGrabWrite || !set.has("releases:search"))) ||
    (monitoringBulk && (!enableMonitoringBulk || !monitoring)) ||
    (movieBulk && (!enableAdditionBulk || !movieAddition)) ||
    (seriesBulk && (!enableAdditionBulk || !seriesAddition)) ||
    ((seriesPolicy || seasonPolicy) && !enablePolicyWrite) ||
    (monitoringMode &&
      (!enableModeWrite || !enableMonitoringWrite || !monitoring)) ||
    (targetedBulk &&
      (!enableTargetedSearchBulk || !enableTargetedSearchWrite || !targeted)) ||
    (releaseBulk &&
      (!enableReleaseGrabBulk || !enableReleaseGrabWrite || !releaseGrab)) ||
    parts.some(
      (scope) =>
        !productionOAuthReadScopes.includes(scope) &&
        !productionOAuthWriteScopes.includes(scope),
    )
  )
    return null;
  const base = parseProductionOAuthReadScopes(
    parts
      .filter((scope) => !productionOAuthWriteScopes.includes(scope))
      .join(" "),
  );
  return base
    ? Object.freeze([
        ...base,
        ...productionOAuthWriteScopes.filter((scope) => set.has(scope)),
      ])
    : null;
}

export function productionOAuthGrantScopeSubset(
  requested,
  approved,
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
  enableMonitoringBulk = false,
  enableAdditionBulk = false,
  enablePolicyWrite = false,
  enableModeWrite = false,
  enableTargetedSearchBulk = false,
  enableReleaseGrabBulk = false,
  enableGlobalSupervision = false,
  enableMcpStatistics = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
) {
  const r = parseProductionOAuthGrantScopes(
    requested,
    enablePreferenceWrite,
    enableMonitoringWrite,
    enableAdditionWrite,
    enableTargetedSearchWrite,
    enableReleaseGrabWrite,
    enableMonitoringBulk,
    enableAdditionBulk,
    enablePolicyWrite,
    enableModeWrite,
    enableTargetedSearchBulk,
    enableReleaseGrabBulk,
    enableGlobalSupervision,
    enableMcpStatistics,
    enableGoalWrite,
    enableUpgradeDraft,
  );
  const a = parseProductionOAuthGrantScopes(
    approved,
    enablePreferenceWrite,
    enableMonitoringWrite,
    enableAdditionWrite,
    enableTargetedSearchWrite,
    enableReleaseGrabWrite,
    enableMonitoringBulk,
    enableAdditionBulk,
    enablePolicyWrite,
    enableModeWrite,
    enableTargetedSearchBulk,
    enableReleaseGrabBulk,
    enableGlobalSupervision,
    enableMcpStatistics,
    enableGoalWrite,
    enableUpgradeDraft,
  );
  return !!r && !!a && r.every((scope) => a.includes(scope));
}
