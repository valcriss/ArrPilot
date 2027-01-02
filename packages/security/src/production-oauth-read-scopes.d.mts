export const productionOAuthReadScopes: readonly [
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
];
export type ProductionOAuthReadScope =
  (typeof productionOAuthReadScopes)[number];
export type ProductionOAuthAdditionalReadScope = Exclude<
  ProductionOAuthReadScope,
  "library:read"
>;
export const productionOAuthGlobalSupervisionScopes: readonly [
  "library:read",
  "supervision:read",
  "supervision:global",
];
export function parseProductionOAuthGlobalSupervisionScopes(
  value: unknown,
): typeof productionOAuthGlobalSupervisionScopes | null;
export const productionOAuthMcpStatisticsScopes: readonly [
  "library:read",
  "supervision:read",
  "supervision:statistics",
];
export function parseProductionOAuthMcpStatisticsScopes(
  value: unknown,
): typeof productionOAuthMcpStatisticsScopes | null;
export const productionOAuthGoalWriteScopes: readonly [
  "library:read",
  "preferences:read",
  "quality:read",
  "quality:goals:write",
];
export function parseProductionOAuthGoalWriteScopes(
  value: unknown,
): typeof productionOAuthGoalWriteScopes | null;
export const productionOAuthUpgradeDraftScopes: readonly [
  "library:read",
  "quality:read",
  "supervision:read",
  "quality:rules:write",
];
export function parseProductionOAuthUpgradeDraftScopes(
  value: unknown,
): typeof productionOAuthUpgradeDraftScopes | null;
export function parseProductionOAuthReadScopes(
  value: unknown,
): readonly ProductionOAuthReadScope[] | null;
export function productionOAuthReadScopeSubset(
  requested: unknown,
  approved: unknown,
): boolean;
export const productionOAuthPreferenceWriteScope: "preferences:write";
export const productionOAuthMonitoringWriteScope: "monitoring:write";
export const productionOAuthMovieAdditionScope: "media:add";
export const productionOAuthSeriesAdditionScope: "series:add";
export const productionOAuthMonitoringBulkScope: "monitoring:bulk";
export const productionOAuthMovieAdditionBulkScope: "media:bulk";
export const productionOAuthSeriesAdditionBulkScope: "series:bulk";
export const productionOAuthSeriesPolicyScope: "series:policy";
export const productionOAuthSeasonPolicyScope: "season:policy";
export const productionOAuthMonitoringModeScope: "monitoring:mode";
export const productionOAuthTargetedSearchBulkScope: "downloads:bulk";
export const productionOAuthReleaseGrabBulkScope: "release:bulk";
export type ProductionOAuthGrantScope =
  | ProductionOAuthReadScope
  | "supervision:global"
  | "supervision:statistics"
  | "quality:goals:write"
  | "quality:rules:write"
  | "preferences:write"
  | "monitoring:write"
  | "media:add"
  | "series:add"
  | "downloads:write"
  | "release:grab"
  | "monitoring:bulk"
  | "media:bulk"
  | "series:bulk"
  | "series:policy"
  | "season:policy"
  | "monitoring:mode"
  | "downloads:bulk"
  | "release:bulk";
export function parseProductionOAuthGrantScopes(
  value: unknown,
  enablePreferenceWrite?: boolean,
  enableMonitoringWrite?: boolean,
  enableAdditionWrite?: boolean,
  enableTargetedSearchWrite?: boolean,
  enableReleaseGrabWrite?: boolean,
  enableMonitoringBulk?: boolean,
  enableAdditionBulk?: boolean,
  enablePolicyWrite?: boolean,
  enableModeWrite?: boolean,
  enableTargetedSearchBulk?: boolean,
  enableReleaseGrabBulk?: boolean,
  enableGlobalSupervision?: boolean,
  enableMcpStatistics?: boolean,
  enableGoalWrite?: boolean,
  enableUpgradeDraft?: boolean,
): readonly ProductionOAuthGrantScope[] | null;
export function productionOAuthGrantScopeSubset(
  requested: unknown,
  approved: unknown,
  enablePreferenceWrite?: boolean,
  enableMonitoringWrite?: boolean,
  enableAdditionWrite?: boolean,
  enableTargetedSearchWrite?: boolean,
  enableReleaseGrabWrite?: boolean,
  enableMonitoringBulk?: boolean,
  enableAdditionBulk?: boolean,
  enablePolicyWrite?: boolean,
  enableModeWrite?: boolean,
  enableTargetedSearchBulk?: boolean,
  enableReleaseGrabBulk?: boolean,
  enableGlobalSupervision?: boolean,
  enableMcpStatistics?: boolean,
  enableGoalWrite?: boolean,
  enableUpgradeDraft?: boolean,
): boolean;
