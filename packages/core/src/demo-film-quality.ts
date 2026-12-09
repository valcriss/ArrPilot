import {
  readDemoNativeFilmProfile,
  readDemoNativeQuality,
  type DemoNativeQuality,
  type DemoNativeFilmProfile,
} from "./demo-native-film-profile.js";
import { maxDemoSources, type DemoLibraryResult } from "./demo-library.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";

export const demoFilmResolutions = [720, 1080, 2160] as const;
export const demoFilmQualityStates = [
  "below-target",
  "meets-target",
  "unknown",
] as const;

type Resolution = (typeof demoFilmResolutions)[number];
export type DemoFilmQualityFacts = {
  target: Resolution;
  observed?: Resolution;
  nativeProfile?: DemoNativeFilmProfile | null;
  nativeQuality?: DemoNativeQuality;
};
export type DemoFilmQuality = {
  source: string;
  film: DemoMovie & { hasFile: true };
  target: Resolution;
  observed: Resolution | null;
  nativeProfile?: DemoNativeFilmProfile | null;
  nativeQuality?: DemoNativeQuality;
  state: (typeof demoFilmQualityStates)[number];
};

function resolution(value: unknown): value is Resolution {
  return demoFilmResolutions.some((candidate) => value === candidate);
}

function classify(
  target: Resolution,
  observed: Resolution | null,
): DemoFilmQuality["state"] {
  if (observed === null) return "unknown";
  return observed < target ? "below-target" : "meets-target";
}

export function projectDemoFilmQuality(
  library: DemoLibraryResult,
  evidence: (source: string, id: number) => DemoFilmQualityFacts | undefined,
): DemoFilmQuality[] {
  const result: DemoFilmQuality[] = [];
  for (const row of library.sources) {
    if (row.kind !== "radarr" || row.status !== "available") continue;
    for (const film of row.library.movies) {
      if (!film.hasFile) continue;
      const fact = evidence(row.id, film.id);
      if (!fact || !resolution(fact.target)) continue;
      const { target } = fact;
      const observed = resolution(fact.observed) ? fact.observed : null;
      result.push({
        source: row.id,
        film: { ...film, hasFile: true },
        target,
        observed,
        state: classify(target, observed),
        ...(fact.nativeProfile === undefined
          ? {}
          : { nativeProfile: fact.nativeProfile }),
        ...(fact.nativeQuality === undefined
          ? {}
          : { nativeQuality: fact.nativeQuality }),
      });
    }
  }
  return result;
}

export function readDemoFilmQuality(
  input: unknown,
  scope: ReadonlyMap<string, "available" | "unavailable">,
  absent: ReadonlySet<string>,
): DemoFilmQuality[] | null {
  if (!Array.isArray(input) || input.length > maxDemoSources * 20) return null;
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  const result: DemoFilmQuality[] = [];
  for (const row of input as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !(
        "source" in row &&
        "film" in row &&
        "target" in row &&
        "observed" in row &&
        "state" in row
      ) ||
      typeof row.source !== "string" ||
      scope.get(row.source) !== "available" ||
      !resolution(row.target) ||
      (row.observed !== null && !resolution(row.observed))
    )
      return null;
    const { source, target, observed } = row;
    const film = readDemoMoviesResult({ movies: [row.film] })?.movies[0];
    const state = classify(target, observed);
    if (!film?.hasFile || row.state !== state) return null;
    const key = source + ":" + film.id;
    const count = counts.get(source) ?? 0;
    if (absent.has(key) || seen.has(key) || count === 20) return null;
    const rawProfile = "nativeProfile" in row ? row.nativeProfile : undefined;
    const nativeProfile =
      rawProfile === undefined || rawProfile === null
        ? rawProfile
        : readDemoNativeFilmProfile(rawProfile);
    if (
      rawProfile !== undefined &&
      rawProfile !== null &&
      nativeProfile === null
    )
      return null;
    const rawQuality = "nativeQuality" in row ? row.nativeQuality : undefined;
    const nativeQuality =
      rawQuality === undefined ? undefined : readDemoNativeQuality(rawQuality);
    if (
      nativeQuality === null ||
      (nativeQuality !== undefined &&
        nativeQuality.state !== "unknown" &&
        !nativeProfile)
    )
      return null;
    seen.add(key);
    counts.set(source, count + 1);
    result.push({
      source,
      film: { ...film, hasFile: true },
      target,
      observed,
      state,
      ...(nativeProfile === undefined ? {} : { nativeProfile }),
      ...(nativeQuality === undefined ? {} : { nativeQuality }),
    });
  }
  return result;
}
