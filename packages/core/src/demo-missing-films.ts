import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoLibraryResult,
} from "./demo-library.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";
import {
  projectDemoFilmQuality,
  readDemoFilmQuality,
  type DemoFilmQuality,
  type DemoFilmQualityFacts,
} from "./demo-film-quality.js";

export const demoMissingFilmsPath = "/api/v1/demo/library/missing-films";
export const demoMissingFilmStates = [
  "eligible",
  "unmonitored",
  "upcoming",
  "unknown",
  "in-progress",
] as const;
type State = (typeof demoMissingFilmStates)[number];
export const demoCollectionMemberStates = [
  ...demoMissingFilmStates,
  "present",
  "unobserved",
] as const;
export const maxDemoCollectionsPerSource = 8;
export const maxDemoCollectionMembers = 12;
type Member = {
  title: string;
  movieId: number | null;
  state: (typeof demoCollectionMemberStates)[number];
};
type CollectionFixture = {
  id: string;
  title: string;
  members: readonly { title: string; movieId: number | null }[];
};
type Collection = {
  source: string;
  id: string;
  title: string;
  members: Member[];
};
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
  collections: Collection[];
  quality: DemoFilmQuality[];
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
  collectionsFor: (source: string) => readonly CollectionFixture[] = () => [],
  qualityFor: (
    source: string,
    id: number,
  ) => DemoFilmQualityFacts | undefined = () => undefined,
): DemoMissingFilms | null {
  if (!isDay(asOf)) return null;
  const rows: DemoMissingFilm[] = [];
  const sources: DemoMissingFilms["sources"] = [];
  const collections: Collection[] = [];
  for (const row of library.sources) {
    if (row.kind !== "radarr") continue;
    sources.push({ id: row.id, status: row.status });
    if (row.status !== "available") continue;
    const missing = new Map<number, State>();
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
      missing.set(film.id, state);
    }
    const catalogue = new Map(
      row.library.movies.map((film) => [film.id, film]),
    );
    const fixtures = collectionsFor(row.id);
    if (fixtures.length > maxDemoCollectionsPerSource) return null;
    for (const fixture of fixtures) {
      if (
        fixture.members.length === 0 ||
        fixture.members.length > maxDemoCollectionMembers
      )
        return null;
      const members: Member[] = fixture.members.map(({ movieId, title }) => {
        const film = movieId === null ? undefined : catalogue.get(movieId);
        if (!film) return { movieId: null, title, state: "unobserved" };
        return {
          movieId: film.id,
          title: film.title,
          state: missing.get(film.id) ?? "present",
        };
      });
      collections.push({
        source: row.id,
        id: fixture.id,
        title: fixture.title,
        members,
      });
    }
  }
  return {
    asOf,
    sources,
    rows,
    collections,
    quality: projectDemoFilmQuality(library, qualityFor),
  };
}

export function readDemoMissingFilms(value: unknown): DemoMissingFilms | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !(
      "asOf" in value &&
      "sources" in value &&
      "rows" in value &&
      "collections" in value &&
      "quality" in value
    ) ||
    !isDay(value.asOf) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources ||
    !Array.isArray(value.rows) ||
    value.rows.length > maxDemoSources * 20 ||
    !Array.isArray(value.collections) ||
    value.collections.length > maxDemoSources * maxDemoCollectionsPerSource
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
  const collections = readCollections(value.collections, scope, rows);
  const quality = readDemoFilmQuality(value.quality, scope, seen);
  return collections === null || quality === null
    ? null
    : { asOf: value.asOf, sources, rows, collections, quality };
}

function isTitle(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && value.length <= 160
  );
}
function isMemberState(value: unknown): value is Member["state"] {
  return demoCollectionMemberStates.some((state) => state === value);
}
function readCollections(
  input: readonly unknown[],
  scope: ReadonlyMap<string, "available" | "unavailable">,
  rows: DemoMissingFilm[],
): Collection[] | null {
  const result: Collection[] = [];
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  const missing = new Map(
    rows.map((row) => [row.source + ":" + row.film.id, row]),
  );
  for (const row of input) {
    if (
      typeof row !== "object" ||
      row === null ||
      !("source" in row && "id" in row && "title" in row && "members" in row) ||
      typeof row.source !== "string" ||
      scope.get(row.source) !== "available" ||
      typeof row.id !== "string" ||
      !demoSourceIdPattern.test(row.id) ||
      !isTitle(row.title) ||
      !Array.isArray(row.members) ||
      row.members.length === 0 ||
      row.members.length > maxDemoCollectionMembers
    )
      return null;
    const { source, id, title } = row;
    const key = source + ":" + id;
    const count = counts.get(source) ?? 0;
    if (seen.has(key) || count === maxDemoCollectionsPerSource) return null;
    seen.add(key);
    counts.set(source, count + 1);
    const members: Member[] = [];
    const memberKeys = new Set<string>();
    for (const member of row.members as unknown[]) {
      if (
        typeof member !== "object" ||
        member === null ||
        !("movieId" in member && "title" in member && "state" in member) ||
        !isTitle(member.title) ||
        !isMemberState(member.state)
      )
        return null;
      const { movieId, title, state } = member;
      if (
        movieId !== null &&
        (typeof movieId !== "number" ||
          !Number.isSafeInteger(movieId) ||
          movieId <= 0)
      )
        return null;
      if ((state === "unobserved") !== (movieId === null)) return null;
      const memberKey =
        movieId === null ? "title:" + title : "id:" + String(movieId);
      if (memberKeys.has(memberKey)) return null;
      memberKeys.add(memberKey);
      if (movieId !== null) {
        const absent = missing.get(source + ":" + String(movieId));
        if (
          state === "present"
            ? absent !== undefined
            : absent?.state !== state || absent.film.title !== title
        )
          return null;
      }
      members.push({ title, movieId, state });
    }
    result.push({ source, id, title, members });
  }
  return result;
}
