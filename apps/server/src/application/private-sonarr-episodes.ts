import { z } from "zod";
import {
  projectSonarrDeclaredAudio,
  projectSonarrDeclaredLanguages,
} from "./private-sonarr-native-audio.js";
import {
  projectDeclaredFileQuality,
  projectDeclaredTechnicalMetadata,
} from "./private-library-file-metadata.js";

/** Bounds for one deliberate lookup of one already-observed series. */
export const maxPrivateSonarrEpisodes = 1500;
export const maxPrivateSonarrEpisodeBytes = 1024 * 1024;

const id = z.int().positive().max(2_147_483_647);
const number = z.int().min(0).max(2_147_483_647);
const optionalBoolean = z.boolean().nullable().catch(null);
const fileMetadata = z
  .object({
    id,
    seriesId: id,
    size: z.int().positive().nullable().catch(null),
    quality: z.unknown().optional(),
    customFormats: z.unknown().optional(),
    customFormatScore: z.unknown().optional(),
    mediaInfo: z
      .object({
        videoCodec: z.unknown().optional(),
        videoDynamicRangeType: z.unknown().optional(),
        audioStreams: z.unknown().optional(),
        subtitleStreams: z.unknown().optional(),
        subtitles: z.unknown().optional(),
        audioCodec: z.unknown().optional(),
        audioChannels: z.unknown().optional(),
        audioStreamCount: z.unknown().optional(),
        audioLanguages: z.unknown().optional(),
        resolution: z
          .string()
          .regex(/^[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/)
          .nullable()
          .catch(null),
      })
      .nullable()
      .catch(null),
  })
  .nullable()
  .catch(null);

const episode = z.object({
  id,
  seriesId: id,
  seasonNumber: number,
  episodeNumber: number,
  title: z.string().trim().min(1).max(160).nullable().catch(null),
  monitored: optionalBoolean,
  hasFile: optionalBoolean,
  episodeFileId: id.nullable().catch(null),
  episodeFile: fileMetadata,
  airDateUtc: z.iso.datetime({ offset: true }).nullable().catch(null),
  airDate: z.iso.date().nullable().catch(null),
  finaleType: z.enum(["season", "series", "midseason"]).nullable().catch(null),
});
const episodeFinales = new WeakMap<object, "season" | "series" | "midseason">();
/** Source-declared metadata only; never infer a finale from row position. */
export function privateSonarrDeclaredFinale(row: object) {
  return episodeFinales.get(row) ?? null;
}

export function isPrivateSonarrSeriesId(value: unknown): value is number {
  return id.safeParse(value).success;
}

/** No raw file object crosses boundaries. Multi-episode files can be referenced by
 * multiple episodes; this is a per-episode declaration, not a unique file count. */
function exactEpisodeFileDetails(
  seriesId: number,
  row: z.infer<typeof episode>,
  include: boolean,
) {
  const file = row.episodeFile;
  if (
    !include ||
    row.hasFile !== true ||
    !file ||
    file.id !== row.episodeFileId ||
    file.seriesId !== seriesId
  )
    return {};
  const explicitTechnical = projectDeclaredTechnicalMetadata(file);
  const subtitles = projectSonarrDeclaredLanguages(
    file.mediaInfo?.subtitles,
    32,
  );
  const technical =
    explicitTechnical?.subtitleLanguages != null || subtitles === null
      ? explicitTechnical
      : {
          videoCodec: null,
          dynamicRange: null,
          audioTracks: null,
          ...explicitTechnical,
          subtitleLanguages: subtitles,
        };
  const quality = projectDeclaredFileQuality(file);
  const audioSummary = projectSonarrDeclaredAudio(file.mediaInfo);
  const resolution = file.mediaInfo?.resolution ?? null;
  if (
    file.size === null &&
    resolution === null &&
    technical === undefined &&
    quality === undefined &&
    audioSummary === undefined
  )
    return {};
  return {
    declaredFile: {
      sizeBytes: file.size,
      resolution,
      ...(technical ? { technical } : {}),
      ...(quality ? { quality } : {}),
      ...(audioSummary ? { audioSummary } : {}),
    },
  };
}
export function projectPrivateSonarrEpisodes(
  seriesId: number,
  raw: unknown,
  includeFileDetails = false,
  includeNativeIdentity = false,
) {
  if (
    !isPrivateSonarrSeriesId(seriesId) ||
    !Array.isArray(raw) ||
    raw.length > maxPrivateSonarrEpisodes
  )
    return null;
  const parsed = z.array(episode).safeParse(raw);
  if (!parsed.success) return null;
  const positions = new Set<string>();
  const ids = new Set<number>();
  for (const row of parsed.data) {
    const position = row.seasonNumber + ":" + row.episodeNumber;
    if (row.seriesId !== seriesId || ids.has(row.id) || positions.has(position))
      return null;
    ids.add(row.id);
    positions.add(position);
  }
  const projected = parsed.data
    .sort(
      (a, b) =>
        a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber,
    )
    .map((row) => {
      const result = {
        seasonNumber: row.seasonNumber,
        episodeNumber: row.episodeNumber,
        title: row.title,
        monitored: row.monitored,
        hasFile: row.hasFile,
        airDateUtc: row.airDateUtc,
        airDate: row.airDate,
        ...(includeNativeIdentity ? { episodeId: row.id } : {}),
        ...exactEpisodeFileDetails(seriesId, row, includeFileDetails),
      };
      if (row.finaleType !== null) episodeFinales.set(result, row.finaleType);
      return result;
    });
  // Normalized unknown track fields can expand compact native objects. Refuse
  // the whole observation rather than silently truncating a season or page.
  return Buffer.byteLength(JSON.stringify(projected)) <=
    maxPrivateSonarrEpisodeBytes
    ? projected
    : null;
}
