import {
  maxDemoCollectionMembers,
  maxDemoCollectionsPerSource,
  type DemoWorkCopy,
} from "@arrpilot/core";

export type DemoRadarrCollection = {
  id: string;
  title: string;
  members: { title: string; movieId: number | null }[];
};

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isTitle(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 160 &&
    value.trim().length > 0 &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}

/** Radarr reports known members, not evidence that a file is absent. Match only
 * a unique movie with the same TMDB identifier in the same source snapshot. */
export function projectDemoRadarrCollections(
  source: string,
  copies: readonly DemoWorkCopy[],
  value: unknown,
): DemoRadarrCollection[] | null {
  if (!Array.isArray(value) || value.length > maxDemoCollectionsPerSource)
    return null;

  const nativeByTmdb = new Map<number, number | null>();
  for (const { source: owner, kind, canonicalId, media } of copies) {
    if (owner !== source || kind !== "radarr" || canonicalId === undefined)
      continue;
    nativeByTmdb.set(
      canonicalId,
      nativeByTmdb.has(canonicalId) ? null : media.id,
    );
  }

  const result: DemoRadarrCollection[] = [];
  const collections = new Set<number>();
  for (const row of value as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !("id" in row && "title" in row && "movies" in row) ||
      !isId(row.id) ||
      collections.has(row.id) ||
      !isTitle(row.title) ||
      !Array.isArray(row.movies) ||
      row.movies.length > maxDemoCollectionMembers
    )
      return null;
    collections.add(row.id);
    // Collections with no reported members contribute no member evidence.
    if (row.movies.length === 0) continue;

    const members: DemoRadarrCollection["members"] = [];
    const identifiers = new Set<number>();
    const unresolvedTitles = new Set<string>();
    for (const member of row.movies as unknown[]) {
      if (
        typeof member !== "object" ||
        member === null ||
        !("tmdbId" in member && "title" in member) ||
        !isId(member.tmdbId) ||
        identifiers.has(member.tmdbId) ||
        !isTitle(member.title)
      )
        return null;
      identifiers.add(member.tmdbId);
      const movieId = nativeByTmdb.get(member.tmdbId) ?? null;
      if (movieId === null) {
        if (unresolvedTitles.has(member.title)) return null;
        unresolvedTitles.add(member.title);
      }
      members.push({ title: member.title, movieId });
    }
    result.push({ id: "collection-" + row.id, title: row.title, members });
  }
  return result;
}
