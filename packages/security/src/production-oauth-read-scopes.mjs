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
