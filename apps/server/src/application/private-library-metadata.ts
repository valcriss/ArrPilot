import { z } from "zod";
import {
  readExactRadarrFileMetadata,
  readExactRadarrFileQuality,
  type LibraryFileMetadata,
  type LibraryFileQualityMetadata,
} from "./private-library-file-metadata.js";

/** Closed genre vocabulary. Native labels are never returned or persisted.
 * Unrecognized valid labels share the 'other' bucket; an invalid/absent
 * array is unknown, and an explicitly empty array is distinct. */
export const libraryGenreKeys = [
  "action",
  "adventure",
  "animation",
  "biography",
  "children",
  "comedy",
  "crime",
  "documentary",
  "drama",
  "family",
  "fantasy",
  "film-noir",
  "game-show",
  "history",
  "horror",
  "music",
  "musical",
  "mystery",
  "news",
  "reality",
  "romance",
  "science-fiction",
  "short",
  "soap",
  "sport",
  "talk-show",
  "thriller",
  "war",
  "western",
  "other",
] as const;
export type LibraryGenre = (typeof libraryGenreKeys)[number];
const vocabulary = new Set<string>(libraryGenreKeys);
const nativeTimestamp = z.iso.datetime({ offset: true });
export const libraryRuntime = z.int().positive().max(1440);
export function parseLibraryGenres(raw: unknown): LibraryGenre[] | undefined {
  if (!Array.isArray(raw) || raw.length > 32) return undefined;
  const genres = new Set<LibraryGenre>();
  for (const label of raw) {
    if (
      typeof label !== "string" ||
      label.length > 64 ||
      !label.trim() ||
      /[\p{Cc}\p{Cf}]/u.test(label)
    )
      return undefined;
    const folded = label.trim().toLowerCase().replace(/\s+/gu, "-");
    const key =
      folded === "sci-fi" || folded === "sciencefiction"
        ? "science-fiction"
        : folded === "sports"
          ? "sport"
          : folded === "reality-tv"
            ? "reality"
            : folded === "kids"
              ? "children"
              : folded;
    genres.add(vocabulary.has(key) ? (key as LibraryGenre) : "other");
  }
  return libraryGenreKeys.filter((key) => genres.has(key));
}
/** Only explicitly requested internal metadata; no path or raw label. */
const nativeId = z.int().positive().max(2147483647);
export const libraryTagIds = z
  .array(nativeId)
  .max(64)
  .refine((ids) => new Set(ids).size === ids.length);
export const libraryProfileId = nativeId;
export const libraryPersonName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((name) => !/[\p{Cc}\p{Cf}\\/:@]/u.test(name));
export const libraryCastNames = z
  .array(libraryPersonName)
  .max(20)
  .refine((names) => new Set(names).size === names.length);
const nativeEpisodeCount = z.int().min(0).max(2147483647);
export const librarySeasonNumber = z.int().min(0).max(10000);
const explicitSeasonNumbers = z
  .array(librarySeasonNumber)
  .max(512)
  .refine((numbers) =>
    numbers.every((number, i) => i === 0 || number > numbers[i - 1]!),
  );
export const librarySeriesStructure = z
  .strictObject({
    declaredTotalEpisodes: nativeEpisodeCount.nullable(),
    seasonNumbers: explicitSeasonNumbers.nullable(),
  })
  .refine((v) => v.declaredTotalEpisodes !== null || v.seasonNumbers !== null);
export const declaredSeriesCoverage = z.enum([
  "equal",
  "below",
  "empty",
  "unknown",
]);
export function projectDeclaredSeriesCoverage(
  total: number | null,
  files: number | null,
) {
  if (
    total === null ||
    files === null ||
    !nativeEpisodeCount.safeParse(total).success ||
    !nativeEpisodeCount.safeParse(files).success ||
    files > total
  )
    return "unknown" as const;
  if (total === 0) return "empty" as const;
  return files === total ? ("equal" as const) : ("below" as const);
}
export type LibraryRowMetadata = {
  rating?: { provider: "tmdb" | "sonarr-reported"; tenths: number };
  endedSeries?: boolean;
  genreKeys?: LibraryGenre[];
  reportedSeriesBytes?: number;
  nativeAddedAt?: string;
  runtimeMinutes?: number;
  tagIds?: number[];
  qualityProfileId?: number;
  director?: string;
  cast?: string[];
  fileMetadata?: LibraryFileMetadata;
  fileQualityMetadata?: LibraryFileQualityMetadata;
  seriesStructure?: z.infer<typeof librarySeriesStructure>;
};
export function readLibraryRowMetadata(
  raw: unknown,
  kind: "radarr" | "sonarr",
): LibraryRowMetadata {
  if (!raw || typeof raw !== "object") return {};
  const data = raw as Record<string, unknown>,
    genreKeys = parseLibraryGenres(data.genres);
  const fields: LibraryRowMetadata =
    genreKeys === undefined ? {} : { genreKeys };
  // Only the explicit native registration timestamp, never a release date.
  const added = nativeTimestamp.safeParse(data.added);
  const runtime = libraryRuntime.safeParse(data.runtime);
  if (runtime.success) fields.runtimeMinutes = runtime.data;
  const tags = libraryTagIds.safeParse(data.tags);
  if (tags.success) fields.tagIds = tags.data;
  const profile = libraryProfileId.safeParse(data.qualityProfileId);
  if (profile.success) fields.qualityProfileId = profile.data;
  const director = libraryPersonName.safeParse(data.director);
  if (director.success) fields.director = director.data;
  const cast = libraryCastNames.safeParse(data.cast);
  if (cast.success) fields.cast = cast.data;
  const fileMetadata =
    kind === "radarr" ? readExactRadarrFileMetadata(raw) : undefined;
  if (fileMetadata !== undefined) fields.fileMetadata = fileMetadata;
  const fileQualityMetadata =
    kind === "radarr" ? readExactRadarrFileQuality(raw) : undefined;
  if (fileQualityMetadata !== undefined)
    fields.fileQualityMetadata = fileQualityMetadata;
  if (added.success && Number.isFinite(Date.parse(added.data)))
    fields.nativeAddedAt = new Date(added.data).toISOString();
  if (
    kind === "sonarr" &&
    data.statistics &&
    typeof data.statistics === "object"
  ) {
    const s = data.statistics as Record<string, unknown>;
    const n = s.episodeFileCount,
      size = s.sizeOnDisk;
    if (
      typeof n === "number" &&
      Number.isSafeInteger(n) &&
      n >= 0 &&
      n <= 2147483647 &&
      typeof size === "number" &&
      Number.isSafeInteger(size) &&
      size >= 0 &&
      ((n === 0 && size === 0) || (n > 0 && size > 0))
    )
      fields.reportedSeriesBytes = size;
  }
  if (kind === "sonarr") {
    const statistics =
      data.statistics &&
      typeof data.statistics === "object" &&
      !Array.isArray(data.statistics)
        ? (data.statistics as Record<string, unknown>)
        : null;
    const total = nativeEpisodeCount.safeParse(statistics?.totalEpisodeCount);
    const seasons = z
      .array(z.object({ seasonNumber: librarySeasonNumber }))
      .max(512)
      .safeParse(data.seasons);
    const numbers = seasons.success
      ? explicitSeasonNumbers.safeParse(
          seasons.data.map((row) => row.seasonNumber).sort((a, b) => a - b),
        )
      : null;
    const structure = librarySeriesStructure.safeParse({
      declaredTotalEpisodes: total.success ? total.data : null,
      seasonNumbers: numbers?.success ? numbers.data : null,
    });
    if (structure.success) fields.seriesStructure = structure.data;
  }
  const ratings = raw && (raw as Record<string, unknown>).ratings;
  const rating =
    ratings && typeof ratings === "object" && !Array.isArray(ratings)
      ? kind === "radarr"
        ? (ratings as Record<string, unknown>).tmdb
        : ratings
      : null;
  if (rating && typeof rating === "object" && !Array.isArray(rating)) {
    const row = rating as Record<string, unknown>,
      n = row.value,
      votes = row.votes;
    if (
      typeof n === "number" &&
      Number.isFinite(n) &&
      n >= 0 &&
      n <= 10 &&
      typeof votes === "number" &&
      Number.isSafeInteger(votes) &&
      votes > 0
    )
      fields.rating = {
        provider: kind === "radarr" ? "tmdb" : "sonarr-reported",
        tenths: Math.floor(n * 10),
      };
  }
  if (
    kind === "sonarr" &&
    (data.status === "ended" || data.status === "continuing")
  )
    fields.endedSeries = data.status === "ended";
  return fields;
}
