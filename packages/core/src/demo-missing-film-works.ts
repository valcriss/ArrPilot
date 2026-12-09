import { maxDemoSources } from "./demo-library.js";
import { indexDemoWorks, type DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoMissingFilm } from "./demo-missing-films.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";

export const demoMissingWorkUnresolvedReasons = [
  "missing-id",
  "conflicting-ids",
] as const;
type Reason = (typeof demoMissingWorkUnresolvedReasons)[number];
type Copy = {
  source: string;
  film: DemoMovie;
  state: DemoMissingFilm["state"] | "present";
};
export type DemoMissingFilmWork = {
  tmdbId: number | null;
  unresolved: Reason | null;
  copies: Copy[];
};

const reference = (source: string, id: number) => source + ":" + id;

export function projectDemoMissingFilmWorks(
  rows: readonly DemoMissingFilm[],
  copies: readonly DemoWorkCopy[],
  availableRadarr: ReadonlySet<string>,
): DemoMissingFilmWork[] {
  const missing = new Map(
    rows.map((row) => [reference(row.source, row.film.id), row]),
  );
  const { works, unresolved } = indexDemoWorks(
    copies.filter(
      ({ source, kind }) => kind === "radarr" && availableRadarr.has(source),
    ),
  );
  function select(
    tmdbId: number | null,
    reason: Reason | null,
    evidence: readonly DemoWorkCopy[],
  ) {
    const copies: Copy[] = [];
    let hasMissing = false;
    for (const copy of evidence) {
      if (copy.kind !== "radarr") continue;
      const row = missing.get(reference(copy.source, copy.media.id));
      if (row !== undefined) {
        copies.push({ source: row.source, film: row.film, state: row.state });
        hasMissing = true;
      } else if (copy.media.hasFile) {
        copies.push({
          source: copy.source,
          film: copy.media,
          state: "present",
        });
      }
    }
    return hasMissing ? [{ tmdbId, unresolved: reason, copies }] : [];
  }
  return [
    ...works.flatMap(({ identity, copies }) =>
      select(identity.id, null, copies),
    ),
    ...unresolved.flatMap(({ reason, copy }) => select(null, reason, [copy])),
  ];
}

const maxCopies = maxDemoSources * 20;

export function readDemoMissingFilmWorks(
  value: unknown,
  rows: readonly DemoMissingFilm[],
  scope: ReadonlyMap<string, "available" | "unavailable">,
): DemoMissingFilmWork[] | null {
  if (!Array.isArray(value) || value.length > maxCopies) return null;
  const missing = new Map(
    rows.map((row) => [reference(row.source, row.film.id), row]),
  );
  const seen = new Set<string>();
  const identities = new Set<number>();
  const result: DemoMissingFilmWork[] = [];
  let missingCount = 0;
  for (const group of value as unknown[]) {
    if (
      typeof group !== "object" ||
      group === null ||
      !("tmdbId" in group && "unresolved" in group && "copies" in group) ||
      !Array.isArray(group.copies) ||
      group.copies.length === 0 ||
      group.copies.length > maxCopies
    )
      return null;
    const { tmdbId, unresolved } = group;
    const reason = demoMissingWorkUnresolvedReasons.find(
      (entry) => entry === unresolved,
    );
    if (tmdbId === null) {
      if (reason === undefined || group.copies.length !== 1) return null;
    } else {
      if (
        typeof tmdbId !== "number" ||
        !Number.isSafeInteger(tmdbId) ||
        tmdbId < 1 ||
        unresolved !== null ||
        identities.has(tmdbId)
      )
        return null;
      identities.add(tmdbId);
    }
    const copies: Copy[] = [];
    let hasMissing = false;
    for (const raw of group.copies as unknown[]) {
      if (
        typeof raw !== "object" ||
        raw === null ||
        !("source" in raw && "film" in raw && "state" in raw) ||
        typeof raw.source !== "string" ||
        scope.get(raw.source) !== "available"
      )
        return null;
      const film = readDemoMoviesResult({ movies: [raw.film] })?.movies[0];
      if (film === undefined) return null;
      const key = reference(raw.source, film.id);
      if (seen.has(key) || seen.size >= maxCopies) return null;
      seen.add(key);
      const row = missing.get(key);
      if (row === undefined) {
        if (raw.state !== "present" || !film.hasFile) return null;
        copies.push({ source: raw.source, film, state: "present" });
      } else {
        if (
          row.state !== raw.state ||
          film.hasFile ||
          row.film.title !== film.title ||
          row.film.year !== film.year ||
          row.film.monitored !== film.monitored
        )
          return null;
        copies.push({ source: raw.source, film, state: row.state });
        hasMissing = true;
        missingCount += 1;
      }
    }
    if (!hasMissing) return null;
    result.push({ tmdbId, unresolved: reason ?? null, copies });
  }
  return missingCount === missing.size ? result : null;
}
