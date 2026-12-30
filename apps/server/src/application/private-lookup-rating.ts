import { z } from "zod";

// Native metadata only. Values without at least one reported vote are unknown;
// do not substitute a different provider or expose opaque provider fields.
const ratingFields = {
  tenths: z.int().min(0).max(100),
  votes: z.int().positive().max(2147483647),
};
export const radarrLookupRating = z.strictObject({
  provider: z.literal("tmdb"),
  ...ratingFields,
});
export const sonarrLookupRating = z.strictObject({
  provider: z.literal("sonarr-reported"),
  ...ratingFields,
});
const nativeRating = z.object({
  value: z.number().min(0).max(10),
  votes: ratingFields.votes,
});
export function projectRadarrLookupRating(raw: unknown) {
  const row = z.object({ tmdb: nativeRating }).safeParse(raw);
  return row.success
    ? {
        provider: "tmdb" as const,
        tenths: Math.floor(row.data.tmdb.value * 10),
        votes: row.data.tmdb.votes,
      }
    : null;
}
export function projectSonarrLookupRating(raw: unknown) {
  const row = nativeRating.safeParse(raw);
  return row.success
    ? {
        provider: "sonarr-reported" as const,
        tenths: Math.floor(row.data.value * 10),
        votes: row.data.votes,
      }
    : null;
}
