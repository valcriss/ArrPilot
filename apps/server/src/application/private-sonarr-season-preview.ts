import { z } from "zod";
import {
  privateSonarrSeasonCoverage,
  type PrivateSonarrSeasonCoverage,
} from "./private-sonarr-season-coverage.js";
import { maxPrivateSonarrEpisodes } from "./private-sonarr-episodes.js";

const season = z.int().min(0).max(2147483647);
export const privateSonarrSeasonChoice = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("all-observed"),
    includeSpecials: z.boolean().default(false),
  }),
  z.strictObject({
    mode: z.literal("latest"),
    count: z.int().min(1).max(20),
    includeSpecials: z.boolean().default(false),
  }),
  z.strictObject({
    mode: z.literal("exact"),
    seasons: z
      .array(season)
      .min(1)
      .max(20)
      .refine((seasons) => new Set(seasons).size === seasons.length),
  }),
]);

export const privateSonarrSeasonPreview = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("observed"),
    rows: z.array(privateSonarrSeasonCoverage).max(maxPrivateSonarrEpisodes),
  }),
  z.strictObject({
    state: z.literal("not-observed"),
    seasons: z.array(season).min(1).max(20),
  }),
]);

/** An observation of episodes returned by Sonarr, not a series-wide inventory
 * or a statement that selected seasons are complete. No write or search. */
export function previewPrivateSonarrSeasons(
  coverage: readonly PrivateSonarrSeasonCoverage[],
  choice: z.infer<typeof privateSonarrSeasonChoice>,
) {
  const regular = coverage
    .filter((row) => row.seasonNumber !== 0)
    .sort((a, b) => a.seasonNumber - b.seasonNumber);
  if (choice.mode === "exact") {
    const wanted = new Set(choice.seasons);
    const rows = coverage.filter((row) => wanted.delete(row.seasonNumber));
    if (wanted.size > 0) {
      return {
        state: "not-observed",
        seasons: [...wanted].sort((a, b) => a - b),
      } as const;
    }
    return {
      state: "observed",
      rows: rows.sort((a, b) => a.seasonNumber - b.seasonNumber),
    } as const;
  }
  const picked =
    choice.mode === "latest" ? regular.slice(-choice.count) : regular;
  const specials = choice.includeSpecials
    ? coverage.find((row) => row.seasonNumber === 0)
    : undefined;
  return {
    state: "observed",
    rows: specials ? [specials, ...picked] : picked,
  } as const;
}
