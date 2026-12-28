import { z } from "zod";
import type { projectPrivateSonarrEpisodes } from "./private-sonarr-episodes.js";

import {
  audioCodec,
  dynamicRange,
  trackLanguage,
  videoCodec,
} from "./private-library-file-metadata.js";

const count = z.int().min(0).max(1500);
function membership(key: z.ZodType<string>) {
  return z
    .strictObject({
      buckets: z.array(z.strictObject({ value: key, count })).max(64),
      taggedEpisodes: count,
      emptyEpisodes: count,
      unknownEpisodes: count,
      partialEpisodes: count,
      omittedMemberships: z
        .int()
        .min(0)
        .max(1500 * 64),
    })
    .refine(
      (d) =>
        d.partialEpisodes <= d.taggedEpisodes &&
        d.buckets.every((b) => b.count > 0 && b.count <= d.taggedEpisodes) &&
        new Set(d.buckets.map((b) => b.value)).size === d.buckets.length,
    );
}
const codec = z.string().refine((v) => videoCodec.safeParse(v).success);
const audio = z.string().refine((v) => audioCodec.safeParse(v).success);
const hdr = z.string().refine((v) => dynamicRange.safeParse(v).success);
const idKey = z
  .string()
  .regex(/^[1-9][0-9]{0,9}$/u)
  .refine((v) => Number(v) <= 2147483647);
export const privateEpisodeFileStatistics = z
  .strictObject({
    basis: z.literal(
      "filtered-episode-declarations-not-unique-files-or-physical-storage",
    ),
    episodes: count,
    reportedFileEpisodes: count,
    noFileEpisodes: count,
    unknownFileEpisodes: count,
    exactDeclarationEpisodes: count,
    distributions: z.strictObject({
      videoCodecs: membership(codec),
      dynamicRanges: membership(hdr),
      dimensions: membership(
        z.string().regex(/^[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/u),
      ),
      trackAudioCodecs: membership(audio),
      trackAudioLanguages: membership(trackLanguage),
      reportedAudioCodecs: membership(audio),
      reportedAudioLanguages: membership(trackLanguage),
      subtitleLanguages: membership(trackLanguage),
      qualityIds: membership(idKey),
      customFormatIds: membership(idKey),
      scoreSigns: membership(
        z.string().refine((v) => ["negative", "zero", "positive"].includes(v)),
      ),
    }),
  })
  .refine(
    (s) =>
      s.episodes ===
        s.reportedFileEpisodes + s.noFileEpisodes + s.unknownFileEpisodes &&
      s.exactDeclarationEpisodes <= s.reportedFileEpisodes &&
      Object.values(s.distributions).every(
        (d) =>
          d.taggedEpisodes + d.emptyEpisodes + d.unknownEpisodes ===
          s.reportedFileEpisodes,
      ),
  );
type Row = NonNullable<ReturnType<typeof projectPrivateSonarrEpisodes>>[number];

/** Same pure bounded projection in MCP and the already-loaded Web sheet.
 * Each membership is once per reported episode. Multiple episodes may
 * reference the same declared file: these are never unique file counts. */
export function summarizePrivateEpisodeFiles(
  rows: readonly Row[],
): z.infer<typeof privateEpisodeFileStatistics> {
  const reported = rows.filter((r) => r.hasFile === true);
  const noFile = rows.filter((r) => r.hasFile === false).length;
  function distribution(get: (row: Row) => Array<string | null> | null) {
    const counts = new Map<string, number>();
    let taggedEpisodes = 0,
      emptyEpisodes = 0,
      unknownEpisodes = 0,
      partialEpisodes = 0;
    for (const row of reported) {
      const values = get(row);
      if (values === null) {
        unknownEpisodes++;
        continue;
      }
      if (!values.length) {
        emptyEpisodes++;
        continue;
      }
      const known = [...new Set(values.filter((v): v is string => v !== null))];
      if (!known.length) {
        unknownEpisodes++;
        continue;
      }
      taggedEpisodes++;
      if (values.includes(null)) partialEpisodes++;
      for (const value of known)
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const ordered = [...counts].sort(
      ([a, ac], [b, bc]) => bc - ac || (a < b ? -1 : a > b ? 1 : 0),
    );
    return {
      buckets: ordered.slice(0, 64).map(([value, count]) => ({ value, count })),
      taggedEpisodes,
      emptyEpisodes,
      unknownEpisodes,
      partialEpisodes,
      omittedMemberships: ordered
        .slice(64)
        .reduce((sum, [, count]) => sum + count, 0),
    };
  }
  const scalar = (value: string | null | undefined) =>
    value == null ? null : [value];
  const id = (value: number | null | undefined) =>
    value == null ? null : [String(value)];
  return {
    basis: "filtered-episode-declarations-not-unique-files-or-physical-storage",
    episodes: rows.length,
    reportedFileEpisodes: reported.length,
    noFileEpisodes: noFile,
    unknownFileEpisodes: rows.length - reported.length - noFile,
    exactDeclarationEpisodes: reported.filter(
      (r) => r.declaredFile !== undefined,
    ).length,
    distributions: {
      videoCodecs: distribution((r) =>
        scalar(r.declaredFile?.technical?.videoCodec),
      ),
      dynamicRanges: distribution((r) =>
        scalar(r.declaredFile?.technical?.dynamicRange),
      ),
      dimensions: distribution((r) => scalar(r.declaredFile?.resolution)),
      trackAudioCodecs: distribution(
        (r) =>
          r.declaredFile?.technical?.audioTracks?.map((t) => t.codec) ?? null,
      ),
      trackAudioLanguages: distribution(
        (r) =>
          r.declaredFile?.technical?.audioTracks?.map((t) => t.language) ??
          null,
      ),
      reportedAudioCodecs: distribution((r) =>
        scalar(r.declaredFile?.audioSummary?.codec),
      ),
      reportedAudioLanguages: distribution(
        (r) => r.declaredFile?.audioSummary?.languages ?? null,
      ),
      subtitleLanguages: distribution(
        (r) => r.declaredFile?.technical?.subtitleLanguages ?? null,
      ),
      qualityIds: distribution((r) => id(r.declaredFile?.quality?.qualityId)),
      customFormatIds: distribution(
        (r) => r.declaredFile?.quality?.customFormatIds?.map(String) ?? null,
      ),
      scoreSigns: distribution((r) => {
        const score = r.declaredFile?.quality?.customFormatScore;
        return score == null
          ? null
          : [score < 0 ? "negative" : score === 0 ? "zero" : "positive"];
      }),
    },
  };
}
