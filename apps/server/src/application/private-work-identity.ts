type IdentityEvidence = {
  kind: "sonarr" | "radarr";
  canonicalId?: number | null;
  imdbId?: string | null;
};

/** Keep work identity independent of view filters. A hidden copy must not
 * make contradictory evidence look conclusive. This pure function is also
 * embedded in the private Web page, so it must have no module dependencies. */
export function indexPrivateWorkKeys<T extends IdentityEvidence>(
  entries: readonly T[],
) {
  const keys = new Map<T, string>();
  const imdbByWork = new Map<string, string>();
  const worksByImdb = new Map<string, Set<string>>();
  const conflicts = new Set<string>();
  for (const entry of entries) {
    const { canonicalId, imdbId, kind } = entry;
    if (
      typeof canonicalId !== "number" ||
      !Number.isSafeInteger(canonicalId) ||
      canonicalId < 1 ||
      canonicalId > 2147483647
    )
      continue;
    const key = kind + ":" + canonicalId;
    keys.set(entry, key);
    if (typeof imdbId !== "string" || !/^tt[0-9]{7,12}$/.test(imdbId)) continue;
    const previous = imdbByWork.get(key);
    if (previous !== undefined && previous !== imdbId) conflicts.add(key);
    imdbByWork.set(key, imdbId);
    const reference = kind + ":" + imdbId;
    const works = worksByImdb.get(reference) ?? new Set<string>();
    works.add(key);
    worksByImdb.set(reference, works);
  }
  for (const works of worksByImdb.values()) {
    if (works.size > 1) for (const key of works) conflicts.add(key);
  }
  for (const [entry, key] of keys) {
    if (conflicts.has(key)) keys.delete(entry);
  }
  return keys;
}
