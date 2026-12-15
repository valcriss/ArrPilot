import { z } from "zod";

const int32 = z.int().min(-2_147_483_648).max(2_147_483_647);
const positiveId = int32.min(1);
const nonnegative = int32.min(0);
const unknownId = positiveId.nullable().optional();

export const isolatedReleaseTarget = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("episode"),
    episodeId: positiveId,
    seriesId: positiveId,
    seasonNumber: nonnegative,
    episodeNumber: positiveId,
  }),
  z.strictObject({
    kind: z.literal("film"),
    movieId: positiveId,
    tmdbId: positiveId,
  }),
]);

export type IsolatedReleaseTarget = z.infer<typeof isolatedReleaseTarget>;

// A Web row supplies its catalogue coordinates. A caller that already
// knows the exact native/canonical ID can additionally pin it.
export const isolatedReleaseLookup = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("episode"),
    episodeId: positiveId.optional(),
    seriesId: positiveId,
    seasonNumber: nonnegative,
    episodeNumber: positiveId,
  }),
  z.strictObject({
    kind: z.literal("film"),
    movieId: positiveId,
    tmdbId: positiveId.optional(),
  }),
]);
export type IsolatedReleaseLookup = z.infer<typeof isolatedReleaseLookup>;

export const isolatedReleaseComparisonRequest = z.strictObject({
  source: z.enum(["sonarr-main", "radarr-main"]),
  target: isolatedReleaseLookup,
});
export type IsolatedReleaseComparisonRequest = z.infer<
  typeof isolatedReleaseComparisonRequest
>;
export const isolatedReleaseRow = z.strictObject({
  rank: z.int().min(1).max(120),
  scope: z.enum(["film", "episode", "pack"]),
  decision: z.enum(["approved", "rejected", "temporary", "unverified"]),
  qualityId: positiveId.nullable(),
  customFormatScore: int32.nullable(),
  sizeBytes: z.int().min(0).nullable(),
  rejectionCount: z.int().min(0).max(32).nullable(),
});
export const isolatedReleaseObservation = z.strictObject({
  status: z.enum(["empty", "observed", "partial"]),
  rows: z.array(isolatedReleaseRow).max(120),
  omitted: z.int().min(0).max(120),
});
export const isolatedReleaseComparison = z.union([
  z.strictObject({ status: z.literal("unavailable") }),
  isolatedReleaseObservation,
]);
export type IsolatedReleaseComparison = z.infer<
  typeof isolatedReleaseComparison
>;

const release = z.object({
  quality: z
    .object({ quality: z.object({ id: positiveId }) })
    .nullable()
    .optional(),
  customFormatScore: int32.nullable().optional(),
  size: z.int().min(0).nullable().optional(),
  approved: z.boolean(),
  rejected: z.boolean(),
  temporarilyRejected: z.boolean(),
  downloadAllowed: z.boolean(),
  // Reasons are intentionally counted, not returned: an upstream message can
  // contain paths, links or configuration. Extra response fields are ignored.
  rejections: z.array(z.unknown()).max(32).nullable().optional(),
});
const film = release.extend({
  mappedMovieId: unknownId,
  tmdbId: nonnegative.nullable().optional(),
});
const episode = release.extend({
  mappedSeriesId: unknownId,
  mappedSeasonNumber: nonnegative.nullable().optional(),
  mappedEpisodeNumbers: z.array(positiveId).max(120).nullable().optional(),
  fullSeason: z.boolean(),
});

type ObservedRelease = {
  rank: number;
  scope: "film" | "episode" | "pack";
  decision: "approved" | "rejected" | "temporary" | "unverified";
  qualityId: number | null;
  customFormatScore: number | null;
  sizeBytes: number | null;
  rejectionCount: number | null;
};

function evidence(value: z.infer<typeof release>) {
  const decision: ObservedRelease["decision"] = value.rejected
    ? "rejected"
    : value.temporarilyRejected
      ? "temporary"
      : value.approved && value.downloadAllowed && !value.rejections?.length
        ? "approved"
        : "unverified";

  return {
    decision,
    qualityId: value.quality?.quality.id ?? null,
    customFormatScore: value.customFormatScore ?? null,
    sizeBytes: value.size ?? null,
    rejectionCount: value.rejections?.length ?? null,
  };
}

function one(
  target: IsolatedReleaseTarget,
  value: unknown,
  rank: number,
): ObservedRelease | null {
  if (target.kind === "film") {
    const row = film.safeParse(value);
    return row.success &&
      row.data.mappedMovieId === target.movieId &&
      (!row.data.tmdbId || row.data.tmdbId === target.tmdbId)
      ? { rank, scope: "film", ...evidence(row.data) }
      : null;
  }
  const row = episode.safeParse(value);
  if (!row.success) return null;
  const {
    mappedSeriesId,
    mappedSeasonNumber,
    mappedEpisodeNumbers,
    fullSeason,
  } = row.data;
  if (
    mappedSeriesId !== target.seriesId ||
    mappedSeasonNumber !== target.seasonNumber ||
    !mappedEpisodeNumbers?.includes(target.episodeNumber)
  )
    return null;
  return {
    rank,
    scope: fullSeason || mappedEpisodeNumbers.length > 1 ? "pack" : "episode",
    ...evidence(row.data),
  };
}

/** Reports only native scalar evidence, not source strings, GUIDs or links.
 * Rank is the source's row order, not a local reranking or a selection token. */
export function projectIsolatedArrReleases(
  target: IsolatedReleaseTarget,
  value: unknown,
): {
  status: "empty" | "observed" | "partial";
  rows: ObservedRelease[];
  omitted: number;
} | null {
  if (!Array.isArray(value) || value.length > 120) return null;
  const rows = value.flatMap((item: unknown, offset) => {
    const row = one(target, item, offset + 1);
    return row === null ? [] : [row];
  });
  const omitted = value.length - rows.length;
  return {
    status:
      value.length === 0 ? "empty" : omitted === 0 ? "observed" : "partial",
    rows,
    omitted,
  };
}
