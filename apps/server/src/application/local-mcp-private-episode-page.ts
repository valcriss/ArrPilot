import {
  previewPrivateSonarrSeasons,
  privateSonarrSeasonChoice,
  privateSonarrSeasonPreview,
} from "./private-sonarr-season-preview.js";
import { z } from "zod";
import {
  classifyPrivateEpisodeAvailability,
  privateEpisodeAvailability,
  privateSonarrSeasonCoverage,
  type PrivateSonarrSeasonCoverage,
} from "./private-sonarr-season-coverage.js";
import {
  maxPrivateSonarrEpisodes,
  type projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";

const pageSize = 20;
export const privateEpisodeRef = z.string().regex(/^eps_[A-Za-z0-9_-]{43}$/u);
export const privateEpisodePageInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  episodeRef: privateEpisodeRef,
  includeFileDetails: z.boolean().optional(),
  seasonChoice: privateSonarrSeasonChoice.optional(),
  availability: privateEpisodeAvailability.optional(),
  season: z.int().min(0).max(2147483647).optional(),
  page: z
    .int()
    .min(1)
    .max(Math.ceil(maxPrivateSonarrEpisodes / pageSize))
    .default(1),
});
const episodeRow = z.strictObject({
  seasonNumber: z.int().min(0),
  episodeNumber: z.int().min(0),
  title: z.string().max(160).nullable(),
  monitored: z.boolean().nullable(),
  hasFile: z.boolean().nullable(),
  declaredFile: z
    .strictObject({
      sizeBytes: z.int().positive().nullable(),
      resolution: z
        .string()
        .regex(/^[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/u)
        .nullable(),
    })
    .optional(),
  airDateUtc: z.iso.datetime({ offset: true }).nullable(),
  airDate: z.iso.date().nullable(),
});
export const privateEpisodePageOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    state: z.literal("observed"),
    season: z.int().min(0).nullable(),
    seasons: z.array(z.int().min(0)).max(maxPrivateSonarrEpisodes),
    seasonCoverage: z
      .array(privateSonarrSeasonCoverage)
      .max(maxPrivateSonarrEpisodes),
    seasonPreview: privateSonarrSeasonPreview.optional(),
    page: z.int().positive(),
    totalMatches: z.int().min(0).max(maxPrivateSonarrEpisodes),
    nextPage: z.int().positive().nullable(),
    rows: z.array(episodeRow).max(pageSize),
  }),
]);

export function projectPrivateEpisodePage(
  episodes: NonNullable<ReturnType<typeof projectPrivateSonarrEpisodes>>,
  input: z.infer<typeof privateEpisodePageInput>,
  seasonCoverage: readonly PrivateSonarrSeasonCoverage[],
  observedAt: number,
): z.infer<typeof privateEpisodePageOutput> {
  const seasons = [
    ...new Set(episodes.map(({ seasonNumber }) => seasonNumber)),
  ];
  const matches = episodes.filter(
    (episode) =>
      (input.season === undefined || episode.seasonNumber === input.season) &&
      (input.availability === undefined ||
        classifyPrivateEpisodeAvailability(episode, observedAt) ===
          input.availability),
  );
  const offset = (input.page - 1) * pageSize;
  return {
    state: "observed",
    season: input.season ?? null,
    seasons,
    seasonCoverage: [...seasonCoverage],
    ...(input.seasonChoice === undefined
      ? {}
      : {
          seasonPreview: previewPrivateSonarrSeasons(
            seasonCoverage,
            input.seasonChoice,
          ),
        }),
    page: input.page,
    totalMatches: matches.length,
    nextPage: offset + pageSize < matches.length ? input.page + 1 : null,
    rows: matches
      .slice(offset, offset + pageSize)
      .map((row) => episodeRow.parse(row)),
  };
}
