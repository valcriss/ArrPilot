import { z } from "zod";
import {
  libraryFileQualityMetadata,
  libraryLocalFileId,
  type LibraryFileQualityMetadata,
} from "./private-library-file-metadata.js";
import { maxStreamedRadarrCatalogueRows } from "./private-arr-catalogue-limits.js";

const count = z.int().min(0).max(maxStreamedRadarrCatalogueRows);
export const maxLocalQualityBuckets = 64;
const membership = z.strictObject({
  buckets: z
    .array(z.strictObject({ id: libraryLocalFileId, count }))
    .max(maxLocalQualityBuckets),
  taggedFiles: count,
  emptyFiles: count,
  unknownFiles: count,
  omittedMemberships: z
    .int()
    .min(0)
    .max(maxStreamedRadarrCatalogueRows * 64),
});
export const libraryQualityStatistics = z.strictObject({
  basis: z.literal(
    "source-local-reported-movie-file-quality-not-cross-profile",
  ),
  qualityIds: membership,
  customFormatIds: membership,
  scoreSigns: z.strictObject({
    negative: count,
    zero: count,
    positive: count,
    unknown: count,
  }),
});
type Membership = z.infer<typeof membership>;
function memberships() {
  const map = new Map<number, number>();
  let taggedFiles = 0,
    emptyFiles = 0,
    unknownFiles = 0;
  return {
    add(values: number[] | null) {
      if (values === null) {
        unknownFiles++;
        return;
      }
      if (!values.length) {
        emptyFiles++;
        return;
      }
      taggedFiles++;
      for (const id of new Set(values)) map.set(id, (map.get(id) ?? 0) + 1);
    },
    result(): Membership {
      const all = [...map].sort(([ia, a], [ib, b]) => b - a || ia - ib);
      return {
        buckets: all
          .slice(0, maxLocalQualityBuckets)
          .map(([id, count]) => ({ id, count })),
        taggedFiles,
        emptyFiles,
        unknownFiles,
        omittedMemberships: all
          .slice(maxLocalQualityBuckets)
          .reduce((n, [, c]) => n + c, 0),
      };
    },
  };
}
export function libraryQualityAccumulator() {
  const qualities = memberships(),
    formats = memberships(),
    scoreSigns = { negative: 0, zero: 0, positive: 0, unknown: 0 };
  return {
    add(raw: LibraryFileQualityMetadata | undefined) {
      const parsed =
        raw === undefined ? null : libraryFileQualityMetadata.safeParse(raw);
      const v = parsed?.success ? parsed.data : null;
      qualities.add(v?.qualityId == null ? null : [v.qualityId]);
      formats.add(v?.customFormatIds ?? null);
      const score = v?.customFormatScore;
      scoreSigns[
        score == null
          ? "unknown"
          : score < 0
            ? "negative"
            : score === 0
              ? "zero"
              : "positive"
      ]++;
    },
    result() {
      return libraryQualityStatistics.parse({
        basis: "source-local-reported-movie-file-quality-not-cross-profile",
        qualityIds: qualities.result(),
        customFormatIds: formats.result(),
        scoreSigns,
      });
    },
  };
}
/** The native IDs only have meaning within this one source, and score values
 * are not comparable across profiles. Counts never imply a cutoff was met. */
export function validQualityStatistics(
  v: z.infer<typeof libraryQualityStatistics>,
  files: number,
) {
  const check = (m: Membership, max: number) => {
    const sum = m.buckets.reduce((n, b) => n + b.count, m.omittedMemberships);
    return (
      m.taggedFiles + m.emptyFiles + m.unknownFiles === files &&
      new Set(m.buckets.map((b) => b.id)).size === m.buckets.length &&
      m.buckets.every((b) => b.count > 0 && b.count <= m.taggedFiles) &&
      (m.omittedMemberships === 0 ||
        m.buckets.length === maxLocalQualityBuckets) &&
      sum >= m.taggedFiles &&
      sum <= m.taggedFiles * max
    );
  };
  return (
    check(v.qualityIds, 1) &&
    v.qualityIds.emptyFiles === 0 &&
    check(v.customFormatIds, 64) &&
    Object.values(v.scoreSigns).reduce((n, c) => n + c, 0) === files
  );
}
