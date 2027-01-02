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
): boolean;
