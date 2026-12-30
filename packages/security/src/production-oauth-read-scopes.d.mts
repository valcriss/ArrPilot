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
