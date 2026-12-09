import { indexDemoWorks, type DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoFilmQuality } from "./demo-film-quality.js";
import { maxDemoSources } from "./demo-library.js";

type Reference = { source: string; filmId: number };
export type DemoFilmQualityComparison = { tmdbId: number; copies: Reference[] };
const key = (source: string, id: number) => source + ":" + id;

export function projectDemoFilmQualityComparisons(
  copies: readonly DemoWorkCopy[],
  rows: readonly DemoFilmQuality[],
  available: ReadonlySet<string>,
): DemoFilmQualityComparison[] {
  const quality = new Set(rows.map(({ source, film }) => key(source, film.id)));
  const index = indexDemoWorks(
    copies.filter(
      ({ kind, source }) => kind === "radarr" && available.has(source),
    ),
  );
  const result: DemoFilmQualityComparison[] = [];
  for (const work of index.works) {
    const present = work.copies.filter(
      (copy) => copy.kind === "radarr" && copy.media.hasFile,
    );
    // Two editions on the same instance are ambiguous: don't pick arbitrarily.
    if (new Set(present.map((copy) => copy.source)).size !== present.length)
      continue;
    const comparable = present.filter((copy) =>
      quality.has(key(copy.source, copy.media.id)),
    );
    if (comparable.length >= 2) {
      result.push({
        tmdbId: work.identity.id,
        copies: comparable.map((copy) => ({
          source: copy.source,
          filmId: copy.media.id,
        })),
      });
    }
  }
  return result;
}

export function readDemoFilmQualityComparisons(
  value: unknown,
  rows: readonly DemoFilmQuality[],
): DemoFilmQualityComparison[] | null {
  if (!Array.isArray(value) || value.length > maxDemoSources * 10) return null;
  const keys = new Set(rows.map(({ source, film }) => key(source, film.id)));
  const ids = new Set<number>();
  const result: DemoFilmQualityComparison[] = [];
  for (const group of value as unknown[]) {
    if (
      typeof group !== "object" ||
      group === null ||
      !("tmdbId" in group && "copies" in group) ||
      typeof group.tmdbId !== "number" ||
      !Number.isSafeInteger(group.tmdbId) ||
      group.tmdbId < 1 ||
      ids.has(group.tmdbId) ||
      !Array.isArray(group.copies) ||
      group.copies.length < 2 ||
      group.copies.length > maxDemoSources
    )
      return null;
    const sources = new Set<string>();
    const copies: Reference[] = [];
    for (const copy of group.copies as unknown[]) {
      if (
        typeof copy !== "object" ||
        copy === null ||
        !("source" in copy && "filmId" in copy) ||
        typeof copy.source !== "string" ||
        typeof copy.filmId !== "number" ||
        !Number.isSafeInteger(copy.filmId) ||
        copy.filmId < 1 ||
        sources.has(copy.source) ||
        !keys.delete(key(copy.source, copy.filmId))
      )
        return null;
      sources.add(copy.source);
      copies.push({ source: copy.source, filmId: copy.filmId });
    }
    ids.add(group.tmdbId);
    result.push({ tmdbId: group.tmdbId, copies });
  }
  return result;
}
