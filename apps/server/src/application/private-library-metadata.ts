import { z } from "zod";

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
export type LibraryRowMetadata = {
  rating?: { provider: "tmdb" | "sonarr-reported"; tenths: number };
  endedSeries?: boolean;
  genreKeys?: LibraryGenre[];
  reportedSeriesBytes?: number;
  nativeAddedAt?: string;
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
  const added = z.iso.datetime({ offset: true }).safeParse(data.added);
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
