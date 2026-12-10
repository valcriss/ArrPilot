import {
  demoGenres,
  isDemoGenre,
  readDemoMoviesResult,
  readDemoSeriesResult,
  readDemoWorkEvidence,
  type DemoFilmReleaseEvidence,
  type DemoGenre,
  type DemoWorkCopy,
} from "@arrpilot/core";
import { readFixtureDay } from "./demo-fixture-day.js";

function readCatalogueGenres(value: unknown): readonly DemoGenre[] | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("genres" in value) ||
    !Array.isArray(value.genres) ||
    value.genres.length > 32
  )
    return undefined;
  if (value.genres.length === 0) return [];
  const found = new Set<DemoGenre>();
  for (const raw of value.genres as unknown[]) {
    if (typeof raw !== "string" || raw.length > 48) continue;
    const label = raw.trim().toLowerCase().replace(/ +/g, "-");
    const genre = label === "sci-fi" ? "science-fiction" : label;
    if (isDemoGenre(genre)) found.add(genre);
  }
  return found.size === 0
    ? undefined
    : demoGenres.filter((genre) => found.has(genre));
}

export function projectDemoSonarrWorks(source: string, value: unknown) {
  if (!Array.isArray(value)) return null;
  const catalogue = readDemoSeriesResult({ series: value });
  if (catalogue === null) return null;
  const copies: DemoWorkCopy[] = catalogue.series.map((media, index) => {
    const raw: unknown = value[index];
    const genres = readCatalogueGenres(raw);
    return {
      ...readDemoWorkEvidence("sonarr", raw),
      kind: "sonarr",
      source,
      media,
      ...(genres === undefined ? {} : { genres }),
    };
  });
  return { catalogue, copies };
}

function readRadarrReleaseEvidence(
  value: unknown,
): DemoFilmReleaseEvidence | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const availability =
    "minimumAvailability" in value ? value.minimumAvailability : null;
  const minimum =
    availability === "inCinemas"
      ? "theatrical"
      : availability === "released"
        ? "released"
        : undefined;
  const theatricalOn = readFixtureDay(
    "inCinemas" in value ? value.inCinemas : undefined,
  );
  const digitalOn = readFixtureDay(
    "digitalRelease" in value ? value.digitalRelease : undefined,
  );
  const physicalOn = readFixtureDay(
    "physicalRelease" in value ? value.physicalRelease : undefined,
  );
  if (
    [minimum, theatricalOn, digitalOn, physicalOn].every(
      (part) => part === undefined,
    )
  )
    return undefined;
  return {
    ...(minimum === undefined ? {} : { minimum }),
    ...(theatricalOn === undefined ? {} : { theatricalOn }),
    ...(digitalOn === undefined ? {} : { digitalOn }),
    ...(physicalOn === undefined ? {} : { physicalOn }),
  };
}

export function projectDemoRadarrWorks(source: string, value: unknown) {
  if (!Array.isArray(value)) return null;
  const catalogue = readDemoMoviesResult({ movies: value });
  if (catalogue === null) return null;
  const copies: DemoWorkCopy[] = catalogue.movies.map((media, index) => {
    const raw: unknown = value[index];
    const releaseEvidence = readRadarrReleaseEvidence(raw);
    const nativeProfileId =
      typeof raw === "object" &&
      raw !== null &&
      "qualityProfileId" in raw &&
      typeof raw.qualityProfileId === "number" &&
      Number.isInteger(raw.qualityProfileId) &&
      raw.qualityProfileId > 0 &&
      raw.qualityProfileId <= 2147483647
        ? raw.qualityProfileId
        : undefined;
    const genres = readCatalogueGenres(raw);
    return {
      ...readDemoWorkEvidence("radarr", raw),
      kind: "radarr",
      source,
      media,
      ...(releaseEvidence === undefined ? {} : { releaseEvidence }),
      ...(nativeProfileId === undefined ? {} : { nativeProfileId }),
      ...(genres === undefined ? {} : { genres }),
    };
  });
  return { catalogue, copies };
}
