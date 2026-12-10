import {
  projectDemoMissingFilmWorks,
  readDemoMissingFilmWorks,
  type DemoMissingFilmWork,
} from "./demo-missing-film-works.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoLibraryResult,
} from "./demo-library.js";
import {
  isDemoQueueObservation,
  type DemoQueueObservation,
} from "./demo-queue-observation.js";
import { readDemoGenres, type DemoGenre } from "./demo-genres.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";
import {
  projectDemoFilmQuality,
  readDemoFilmQuality,
  type DemoFilmQuality,
  type DemoFilmQualityFacts,
} from "./demo-film-quality.js";

import {
  readDemoFilmQualitySummary,
  summarizeDemoFilmQuality,
  type DemoFilmQualitySummary,
} from "./demo-film-quality-summary.js";

import {
  projectDemoFilmQualityComparisons,
  readDemoFilmQualityComparisons,
  type DemoFilmQualityComparison,
} from "./demo-film-quality-comparisons.js";

import {
  readDemoFilmCandidates,
  type DemoFilmCandidates,
} from "./demo-film-candidates.js";

import {
  projectDemoCandidateObservation,
  readDemoCandidateObservation,
  type DemoCandidateFixture,
  type DemoCandidateObservation,
} from "./demo-candidate-observation.js";

export const demoMissingFilmsPath = "/api/v1/demo/library/missing-films";
export const demoMissingFilmStates = [
  "eligible",
  "unmonitored",
  "upcoming",
  "unknown",
  "in-progress",
  "transfer-unknown",
] as const;
type State = (typeof demoMissingFilmStates)[number];
export const demoCollectionMemberStates = [
  ...demoMissingFilmStates,
  "present",
  "unobserved",
] as const;
export const demoCollectionObservations = [
  "observed",
  "empty",
  "unavailable",
] as const;
type CollectionObservation = (typeof demoCollectionObservations)[number];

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
export const demoFilmMinimums = ["theatrical", "released"] as const;
export const demoFilmDateSources = [
  "theatrical",
  "digital",
  "physical",
] as const;
type Minimum = (typeof demoFilmMinimums)[number];
type DateSource = (typeof demoFilmDateSources)[number];
export type DemoMissingFilm = {
  source: string;
  film: DemoMovie;
  genres: readonly DemoGenre[] | null;
  state: State;
  eligibleOn: string | null;
  minimum: Minimum | null;
  dateSources: DateSource[];
};
export type DemoMissingFilms = {
  asOf: string;
  sources: {
    id: string;
    status: "available" | "unavailable";
    queueObservation?: DemoQueueObservation;
    collectionsObservation?: CollectionObservation;
  }[];
  rows: DemoMissingFilm[];
  collections: Collection[];
  works?: DemoMissingFilmWork[];
  quality: DemoFilmQuality[];
  qualitySummary?: DemoFilmQualitySummary[];
  qualityComparisons?: DemoFilmQualityComparison[];
  candidateComparisons?: DemoFilmCandidates[];
  candidateObservation?: DemoCandidateObservation;
};
export type DemoFilmReleaseEvidence = {
  minimum?: Minimum;
  theatricalOn?: string;
  digitalOn?: string;
  physicalOn?: string;
};
type Evidence = Partial<DemoFilmReleaseEvidence> & { inProgress?: boolean };

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value))
    return false;
  const ms = Date.parse(value);
  return (
    Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
  );
}

function filmDates(
  fact: Evidence | undefined,
): Pick<DemoMissingFilm, "minimum" | "eligibleOn" | "dateSources"> {
  const minimum = fact?.minimum ?? null;
  const candidates: [DateSource, unknown][] =
    minimum === "theatrical"
      ? [["theatrical", fact?.theatricalOn]]
      : minimum === "released"
        ? [
            ["digital", fact?.digitalOn],
            ["physical", fact?.physicalOn],
          ]
        : [];
  let eligibleOn: string | null = null;
  let dateSources: DateSource[] = [];
  for (const [source, candidate] of candidates) {
    if (!isDay(candidate)) continue;
    if (eligibleOn === null || candidate < eligibleOn) {
      eligibleOn = candidate;
      dateSources = [source];
    } else if (candidate === eligibleOn) dateSources.push(source);
  }
  return { minimum, eligibleOn, dateSources };
}

/** Fixture evidence only, not a Radarr adapter or a release search. */
export function summarizeDemoMissingFilms(
  library: DemoLibraryResult,
  asOf: string,
  evidence: (source: string, id: number) => Evidence | undefined,
  collectionsFor?: (source: string) => readonly CollectionFixture[] | null,
  qualityFor: (
    source: string,
    id: number,
  ) => DemoFilmQualityFacts | undefined = () => undefined,
  genresFor: (
    source: string,
    id: number,
  ) => readonly DemoGenre[] | undefined = () => undefined,
  queueFor: (source: string) => DemoQueueObservation | undefined = () =>
    undefined,
  workCopies?: readonly DemoWorkCopy[],
  candidateFixture?: DemoCandidateFixture,
): DemoMissingFilms | null {
  if (!isDay(asOf)) return null;
  const rows: DemoMissingFilm[] = [];
  const sources: DemoMissingFilms["sources"] = [];
  const collections: Collection[] = [];
  for (const row of library.sources) {
    if (row.kind !== "radarr") continue;
    const queueObservation =
      row.status === "available" ? queueFor(row.id) : undefined;
    const collectionRows =
      row.status === "available" ? collectionsFor?.(row.id) : undefined;
    const collectionsObservation =
      collectionRows === undefined
        ? undefined
        : collectionRows === null
          ? "unavailable"
          : collectionRows.length === 0
            ? "empty"
            : "observed";
    sources.push({
      id: row.id,
      status: row.status,
      ...(queueObservation === undefined ? {} : { queueObservation }),
      ...(collectionsObservation === undefined
        ? {}
        : { collectionsObservation }),
    });
    if (row.status !== "available") continue;
    const missing = new Map<number, State>();
    for (const film of row.library.movies) {
      if (film.hasFile) continue;
      const fact = evidence(row.id, film.id);
      const dates = filmDates(fact);
      const { eligibleOn } = dates;
      const state = !film.monitored
        ? "unmonitored"
        : fact?.inProgress === true && queueObservation !== "unavailable"
          ? "in-progress"
          : eligibleOn === null
            ? "unknown"
            : eligibleOn > asOf
              ? "upcoming"
              : queueObservation === "unavailable"
                ? "transfer-unknown"
                : "eligible";
      rows.push({
        source: row.id,
        film,
        genres: genresFor(row.id, film.id) ?? null,
        state,
        ...dates,
      });
      missing.set(film.id, state);
    }
    const catalogue = new Map(
      row.library.movies.map((film) => [film.id, film]),
    );
    const fixtures = collectionRows ?? [];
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
  const quality = projectDemoFilmQuality(library, qualityFor);
  return {
    asOf,
    sources,
    rows,
    collections,
    ...(workCopies === undefined
      ? {}
      : {
          works: projectDemoMissingFilmWorks(
            rows,
            workCopies,
            new Set(
              sources
                .filter(({ status }) => status === "available")
                .map(({ id }) => id),
            ),
          ),
        }),
    quality,
    qualitySummary: summarizeDemoFilmQuality(sources, quality),
    ...(candidateFixture === undefined
      ? {}
      : projectDemoCandidateObservation(sources, quality, candidateFixture)),
    ...(workCopies === undefined
      ? {}
      : {
          qualityComparisons: projectDemoFilmQualityComparisons(
            workCopies,
            quality,
            new Set(
              sources
                .filter(({ status }) => status === "available")
                .map(({ id }) => id),
            ),
          ),
        }),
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
  const unavailableQueues = new Set<string>();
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
    const queueObservation =
      "queueObservation" in item ? item.queueObservation : undefined;
    if (
      queueObservation !== undefined &&
      (item.status !== "available" || !isDemoQueueObservation(queueObservation))
    )
      return null;
    if (queueObservation === "unavailable") unavailableQueues.add(item.id);
    const rawCollections =
      "collectionsObservation" in item
        ? item.collectionsObservation
        : undefined;
    const collectionsObservation = demoCollectionObservations.find(
      (observation) => observation === rawCollections,
    );
    if (
      rawCollections !== undefined &&
      (collectionsObservation === undefined || item.status !== "available")
    )
      return null;
    sources.push({
      id: item.id,
      status: item.status,
      ...(queueObservation === undefined ? {} : { queueObservation }),
      ...(collectionsObservation === undefined
        ? {}
        : { collectionsObservation }),
    });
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
        "genres" in row &&
        "state" in row &&
        "eligibleOn" in row &&
        "minimum" in row &&
        "dateSources" in row
      ) ||
      typeof row.source !== "string" ||
      scope.get(row.source) !== "available"
    )
      return null;
    const film = readDemoMoviesResult({ movies: [row.film] })?.movies[0];
    const { source, state, eligibleOn, minimum, dateSources: rawSources } = row;
    const genres = readDemoGenres(row.genres);
    if (
      !film ||
      genres === undefined ||
      film.hasFile ||
      seen.has(source + ":" + film.id) ||
      (eligibleOn !== null && !isDay(eligibleOn)) ||
      (state !== "unmonitored" &&
        state !== "in-progress" &&
        state !== "eligible" &&
        state !== "unknown" &&
        state !== "upcoming" &&
        state !== "transfer-unknown")
    )
      return null;
    if (
      !film.monitored !== (state === "unmonitored") ||
      (state === "eligible" &&
        (eligibleOn === null ||
          eligibleOn > value.asOf ||
          unavailableQueues.has(source))) ||
      (state === "transfer-unknown" &&
        (!unavailableQueues.has(source) ||
          eligibleOn === null ||
          eligibleOn > value.asOf)) ||
      (state === "in-progress" && unavailableQueues.has(source)) ||
      (state === "upcoming" &&
        (eligibleOn === null || eligibleOn <= value.asOf)) ||
      (state === "unknown" && eligibleOn !== null)
    )
      return null;
    if (minimum !== null && minimum !== "theatrical" && minimum !== "released")
      return null;
    const dateSources = readDateSources(rawSources, minimum, eligibleOn);
    if (dateSources === null) return null;
    seen.add(source + ":" + film.id);
    rows.push({
      source,
      film,
      genres,
      state,
      eligibleOn,
      minimum,
      dateSources,
    });
  }
  const collections = readCollections(value.collections, scope, rows);
  const quality = readDemoFilmQuality(value.quality, scope, seen);
  if (collections === null || quality === null) return null;
  const qualitySummary =
    "qualitySummary" in value
      ? readDemoFilmQualitySummary(value.qualitySummary, sources, quality)
      : undefined;
  if (qualitySummary === null) return null;
  const qualityComparisons =
    "qualityComparisons" in value
      ? readDemoFilmQualityComparisons(value.qualityComparisons, quality)
      : undefined;
  if (qualityComparisons === null) return null;
  const candidateComparisons =
    "candidateComparisons" in value
      ? readDemoFilmCandidates(value.candidateComparisons, quality)
      : undefined;
  if (candidateComparisons === null) return null;
  const candidateObservation =
    "candidateObservation" in value
      ? candidateComparisons === undefined
        ? null
        : readDemoCandidateObservation(
            value.candidateObservation,
            sources,
            candidateComparisons,
          )
      : candidateComparisons === undefined
        ? undefined
        : null;
  if (candidateObservation === null) return null;
  const sourcesWithCollections = new Set(
    collections.map(({ source }) => source),
  );
  for (const { id, collectionsObservation } of sources) {
    if (
      collectionsObservation !== undefined &&
      (collectionsObservation === "observed") !== sourcesWithCollections.has(id)
    )
      return null;
  }
  const works =
    "works" in value
      ? readDemoMissingFilmWorks(value.works, rows, scope)
      : undefined;
  if (works === null) return null;
  return {
    asOf: value.asOf,
    sources,
    rows,
    collections,
    quality,
    ...(qualitySummary === undefined ? {} : { qualitySummary }),
    ...(qualityComparisons === undefined ? {} : { qualityComparisons }),
    ...(candidateComparisons === undefined ? {} : { candidateComparisons }),
    ...(candidateObservation === undefined ? {} : { candidateObservation }),
    ...(works === undefined ? {} : { works }),
  };
}

function readDateSources(
  input: unknown,
  minimum: Minimum | null,
  date: string | null,
): DateSource[] | null {
  if (!Array.isArray(input)) return null;
  if (date === null) return input.length === 0 ? [] : null;
  if (minimum === "theatrical")
    return input.length === 1 && input[0] === "theatrical"
      ? ["theatrical"]
      : null;
  if (minimum !== "released") return null;
  if (input.length === 1 && (input[0] === "digital" || input[0] === "physical"))
    return [input[0]];
  return input.length === 2 && input[0] === "digital" && input[1] === "physical"
    ? ["digital", "physical"]
    : null;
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
