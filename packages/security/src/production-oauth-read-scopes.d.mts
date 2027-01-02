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
export type ProductionOAuthGrantScope =
  ProductionOAuthReadScope | "preferences:write" | "monitoring:write";
export function parseProductionOAuthGrantScopes(
  value: unknown,
  enablePreferenceWrite?: boolean,
  enableMonitoringWrite?: boolean,
): readonly ProductionOAuthGrantScope[] | null;
export function productionOAuthGrantScopeSubset(
  requested: unknown,
  approved: unknown,
  enablePreferenceWrite?: boolean,
  enableMonitoringWrite?: boolean,
): boolean;
