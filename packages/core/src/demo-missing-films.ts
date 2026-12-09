import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoLibraryResult,
} from "./demo-library.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";

export const demoMissingFilmsPath = "/api/v1/demo/library/missing-films";
export const demoMissingFilmStates = [
  "eligible",
  "unmonitored",
  "upcoming",
  "unknown",
  "in-progress",
] as const;
type State = (typeof demoMissingFilmStates)[number];
export type DemoMissingFilm = {
  source: string;
  film: DemoMovie;
  state: State;
  eligibleOn: string | null;
};
export type DemoMissingFilms = {
  asOf: string;
  sources: { id: string; status: "available" | "unavailable" }[];
  rows: DemoMissingFilm[];
};
type Evidence = {
  minimum: "theatrical" | "released";
  theatricalOn?: string;
  digitalOn?: string;
  physicalOn?: string;
  inProgress?: boolean;
};

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value))
    return false;
  const ms = Date.parse(value);
  return (
    Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
  );
}

/** Fixture evidence only, not a Radarr adapter or a release search. */
export function summarizeDemoMissingFilms(
  library: DemoLibraryResult,
  asOf: string,
  evidence: (source: string, id: number) => Evidence | undefined,
): DemoMissingFilms | null {
  if (!isDay(asOf)) return null;
  const rows: DemoMissingFilm[] = [];
  const sources: DemoMissingFilms["sources"] = [];
  for (const row of library.sources) {
    if (row.kind !== "radarr") continue;
    sources.push({ id: row.id, status: row.status });
    if (row.status !== "available") continue;
    for (const film of row.library.movies) {
      if (film.hasFile) continue;
      const fact = evidence(row.id, film.id);
      const possible =
        fact?.minimum === "theatrical"
          ? [fact.theatricalOn]
          : fact?.minimum === "released"
            ? [fact.digitalOn, fact.physicalOn]
            : [];
      const dates = possible.filter(isDay).sort();
      const eligibleOn = dates[0] ?? null;
      const state = !film.monitored
        ? "unmonitored"
        : fact?.inProgress === true
          ? "in-progress"
          : eligibleOn === null
            ? "unknown"
            : eligibleOn > asOf
              ? "upcoming"
              : "eligible";
      rows.push({ source: row.id, film, state, eligibleOn });
    }
  }
  return { asOf, sources, rows };
}

export function readDemoMissingFilms(value: unknown): DemoMissingFilms | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("asOf" in value && "sources" in value && "rows" in value) ||
    !isDay(value.asOf) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources ||
    !Array.isArray(value.rows) ||
    value.rows.length > maxDemoSources * 20
  )
    return null;
  const sources: DemoMissingFilms["sources"] = [];
  const scope = new Map<string, "available" | "unavailable">();
  for (const item of value.sources as unknown[]) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("id" in item && "status" in item) ||
      typeof item.id !== "string" ||
      !demoSourceIdPattern.test(item.id) ||
      scope.has(item.id) ||
      (item.status !== "available" && item.status !== "unavailable")
    )
      return null;
    scope.set(item.id, item.status);
    sources.push({ id: item.id, status: item.status });
  }
  const rows: DemoMissingFilm[] = [];
  const seen = new Set<string>();
  for (const row of value.rows as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "source" in row &&
        "film" in row &&
        "state" in row &&
        "eligibleOn" in row
      ) ||
      typeof row.source !== "string" ||
      scope.get(row.source) !== "available"
    )
      return null;
    const film = readDemoMoviesResult({ movies: [row.film] })?.movies[0];
    const { source, state, eligibleOn } = row;
    if (
      !film ||
      film.hasFile ||
      seen.has(source + ":" + film.id) ||
      (eligibleOn !== null && !isDay(eligibleOn)) ||
      (state !== "unmonitored" &&
        state !== "in-progress" &&
        state !== "eligible" &&
        state !== "unknown" &&
        state !== "upcoming")
    )
      return null;
    if (
      !film.monitored !== (state === "unmonitored") ||
      (state === "eligible" &&
        (eligibleOn === null || eligibleOn > value.asOf)) ||
      (state === "upcoming" &&
        (eligibleOn === null || eligibleOn <= value.asOf)) ||
      (state === "unknown" && eligibleOn !== null)
    )
      return null;
    seen.add(source + ":" + film.id);
    rows.push({ source, film, state, eligibleOn });
  }
  return { asOf: value.asOf, sources, rows };
}
