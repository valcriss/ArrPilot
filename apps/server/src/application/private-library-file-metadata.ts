import { z } from "zod";

// Closed vocabulary for exported native declarations; raw media strings are never returned.
export const videoCodecs = [
  "h264",
  "hevc",
  "av1",
  "mpeg2",
  "mpeg4",
  "vp8",
  "vp9",
  "vc1",
] as const;
export const audioCodecs = [
  "aac",
  "ac3",
  "eac3",
  "dts",
  "dts-hd",
  "truehd",
  "flac",
  "opus",
  "mp3",
  "pcm",
  "vorbis",
] as const;
export const dynamicRanges = [
  "sdr",
  "hdr10",
  "hdr10plus",
  "hlg",
  "dolby-vision",
  "dv-hdr10",
  "dv-hdr10plus",
] as const;
// Exact, explicit language tags only; no inferred language from a filename or track title.
export const trackLanguage = z
  .string()
  .regex(
    /^(?!(?:und|mul|zxx|mis)(?:-|$))[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?$/u,
  );
export const audioChannels = z
  .number()
  .min(0.1)
  .max(32)
  .refine((n) => Number.isInteger(n * 10));
export const videoCodec = z.enum(videoCodecs);
export const audioCodec = z.enum(audioCodecs);
export const dynamicRange = z.enum(dynamicRanges);
const audioTrack = z.strictObject({
  codec: audioCodec.nullable(),
  language: trackLanguage.nullable(),
  channels: audioChannels.nullable(),
});
export const libraryFileMetadata = z.strictObject({
  videoCodec: videoCodec.nullable(),
  dynamicRange: dynamicRange.nullable(),
  audioTracks: z.array(audioTrack).max(16).nullable(),
  subtitleLanguages: z.array(trackLanguage.nullable()).max(32).nullable(),
});
export type LibraryFileMetadata = z.infer<typeof libraryFileMetadata>;
const videoAliases: Record<string, (typeof videoCodecs)[number]> = {
  h264: "h264",
  x264: "h264",
  avc: "h264",
  avc1: "h264",
  hevc: "hevc",
  h265: "hevc",
  x265: "hevc",
  av1: "av1",
  mpeg2: "mpeg2",
  mpeg4: "mpeg4",
  vp8: "vp8",
  vp9: "vp9",
  vc1: "vc1",
};
const audioAliases: Record<string, (typeof audioCodecs)[number]> = {
  aac: "aac",
  ac3: "ac3",
  eac3: "eac3",
  dts: "dts",
  dtshd: "dts-hd",
  dtshdma: "dts-hd",
  truehd: "truehd",
  truehdatmos: "truehd",
  eac3atmos: "eac3",
  heaac: "aac",
  dtshdhra: "dts-hd",
  flac: "flac",
  opus: "opus",
  mp3: "mp3",
  pcm: "pcm",
  vorbis: "vorbis",
};
const rangeAliases: Record<string, (typeof dynamicRanges)[number]> = {
  sdr: "sdr",
  hdr10: "hdr10",
  "hdr10+": "hdr10plus",
  hdr10plus: "hdr10plus",
  hlg: "hlg",
  dolbyvision: "dolby-vision",
  dv: "dolby-vision",
  dvhdr10: "dv-hdr10",
  "dvhdr10+": "dv-hdr10plus",
  dvhdr10plus: "dv-hdr10plus",
};
function alias<T>(value: unknown, aliases: Record<string, T>): T | null {
  if (typeof value !== "string" || value.length > 48) return null;
  const key = value.toLowerCase().replace(/[ ._-]/gu, "");
  return Object.hasOwn(aliases, key) ? aliases[key]! : null;
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
export function projectDeclaredAudioCodec(value: unknown) {
  return alias(value, audioAliases);
}
export function normalizeDeclaredLanguage(value: unknown) {
  if (typeof value !== "string") return null;
  const result = trackLanguage.safeParse(value.toLowerCase());
  return result.success ? result.data : null;
}
function tracks<T>(
  raw: unknown,
  max: number,
  map: (row: Record<string, unknown>) => T,
): T[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const result: T[] = [];
  for (const entry of raw) {
    const row = record(entry);
    if (!row) return null;
    result.push(map(row));
  }
  return result;
}
/** Shared exact current-file identity check. Never borrow evidence from a sibling/stale file. */
function exactRadarrFile(raw: unknown) {
  const movie = record(raw);
  if (!movie || movie.hasFile !== true) return undefined;
  const file = record(movie.movieFile);
  if (
    !file ||
    !Number.isSafeInteger(movie.id) ||
    !Number.isSafeInteger(movie.movieFileId) ||
    typeof movie.id !== "number" ||
    movie.id <= 0 ||
    typeof movie.movieFileId !== "number" ||
    movie.movieFileId <= 0 ||
    file.id !== movie.movieFileId ||
    file.movieId !== movie.id
  )
    return undefined;
  return file;
}
export const libraryLocalFileId = z.int().positive().max(2147483647);
export const libraryCustomFormatScore = z
  .int()
  .min(-2147483648)
  .max(2147483647);
const formatIds = z
  .array(libraryLocalFileId)
  .max(64)
  .refine((ids) => ids.every((id, i) => i === 0 || id > ids[i - 1]!));
export const libraryFileQualityMetadata = z
  .strictObject({
    qualityId: libraryLocalFileId.nullable(),
    customFormatIds: formatIds.nullable(),
    customFormatScore: libraryCustomFormatScore.nullable(),
  })
  .refine((value) => Object.values(value).some((v) => v !== null));
export type LibraryFileQualityMetadata = z.infer<
  typeof libraryFileQualityMetadata
>;
/** Source-local IDs, no native names, matching rules, paths or inferred score. */
/** Project normalized declarations only after the caller has checked file identity. */
export function projectDeclaredFileQuality(
  raw: unknown,
): LibraryFileQualityMetadata | undefined {
  const file = record(raw);
  if (!file) return undefined;
  const quality = libraryLocalFileId.safeParse(
    record(record(file.quality)?.quality)?.id,
  );
  const score = libraryCustomFormatScore.safeParse(file.customFormatScore);
  const formats = z
    .array(z.object({ id: libraryLocalFileId }))
    .max(64)
    .safeParse(file.customFormats);
  const ids = formats.success
    ? formatIds.safeParse(formats.data.map((f) => f.id).sort((a, b) => a - b))
    : null;
  const result = libraryFileQualityMetadata.safeParse({
    qualityId: quality.success ? quality.data : null,
    customFormatIds: ids?.success ? ids.data : null,
    customFormatScore: score.success ? score.data : null,
  });
  return result.success ? result.data : undefined;
}
export function readExactRadarrFileQuality(
  raw: unknown,
): LibraryFileQualityMetadata | undefined {
  return projectDeclaredFileQuality(exactRadarrFile(raw));
}
/** Caller must verify exact embedded file identity first. */
export function projectDeclaredTechnicalMetadata(
  raw: unknown,
): LibraryFileMetadata | undefined {
  const info = record(record(raw)?.mediaInfo);
  if (!info) return undefined;
  const value = {
    videoCodec: alias(info.videoCodec, videoAliases),
    dynamicRange: alias(info.videoDynamicRangeType, rangeAliases),
    audioTracks: tracks(info.audioStreams, 16, (row) => {
      const channels = audioChannels.safeParse(row.channels);
      return {
        codec: alias(row.codec, audioAliases),
        language: normalizeDeclaredLanguage(row.language),
        channels: channels.success ? channels.data : null,
      };
    }),
    subtitleLanguages: tracks(info.subtitleStreams, 32, (row) =>
      normalizeDeclaredLanguage(row.language),
    ),
  };
  return Object.values(value).every((field) => field === null)
    ? undefined
    : value;
}

/** Only an exact current embedded movie file can establish its declared metadata.
 * Sonarr aggregate series never supply episode-file attributes. */
export function readExactRadarrFileMetadata(
  raw: unknown,
): LibraryFileMetadata | undefined {
  return projectDeclaredTechnicalMetadata(exactRadarrFile(raw));
}
