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

/** Explicit production capability vocabulary. Historical read parser stays
 * read-only; a write grant requires a separately enabled and approved scope. */
export const productionOAuthPreferenceWriteScope = "preferences:write";
export const productionOAuthMonitoringWriteScope = "monitoring:write";
export const productionOAuthMovieAdditionScope = "media:add";
export const productionOAuthSeriesAdditionScope = "series:add";
export function parseProductionOAuthGrantScopes(
  value,
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
) {
  const read = parseProductionOAuthReadScopes(value);
  if (read) return read;
  if (
    typeof value !== "string" ||
    value.length > 256 ||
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
    releaseGrab = set.has("release:grab");
  if (
    set.size !== parts.length ||
    (!preference &&
      !monitoring &&
      !movieAddition &&
      !seriesAddition &&
      !targeted &&
      !releaseGrab) ||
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
    parts.some(
      (p) =>
        p !== productionOAuthPreferenceWriteScope &&
        p !== productionOAuthMonitoringWriteScope &&
        p !== productionOAuthMovieAdditionScope &&
        p !== productionOAuthSeriesAdditionScope &&
        p !== "downloads:write" &&
        p !== "release:grab" &&
        !productionOAuthReadScopes.includes(p),
    )
  )
    return null;
  const base = parseProductionOAuthReadScopes(
    parts
      .filter(
        (p) =>
          p !== productionOAuthPreferenceWriteScope &&
          p !== productionOAuthMonitoringWriteScope &&
          p !== productionOAuthMovieAdditionScope &&
          p !== productionOAuthSeriesAdditionScope &&
          p !== "downloads:write" &&
          p !== "release:grab",
      )
      .join(" "),
  );
  return base
    ? Object.freeze([
        ...base,
        ...(preference ? [productionOAuthPreferenceWriteScope] : []),
        ...(monitoring ? [productionOAuthMonitoringWriteScope] : []),
        ...(movieAddition ? [productionOAuthMovieAdditionScope] : []),
        ...(seriesAddition ? [productionOAuthSeriesAdditionScope] : []),
        ...(targeted ? ["downloads:write"] : []),
        ...(releaseGrab ? ["release:grab"] : []),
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
) {
  const r = parseProductionOAuthGrantScopes(
    requested,
    enablePreferenceWrite,
    enableMonitoringWrite,
    enableAdditionWrite,
    enableTargetedSearchWrite,
    enableReleaseGrabWrite,
  );
  const a = parseProductionOAuthGrantScopes(
    approved,
    enablePreferenceWrite,
    enableMonitoringWrite,
    enableAdditionWrite,
    enableTargetedSearchWrite,
    enableReleaseGrabWrite,
  );
  return !!r && !!a && r.every((scope) => a.includes(scope));
}
