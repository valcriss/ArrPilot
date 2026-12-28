import { z } from "zod";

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
    mediaInfo: z
      .object({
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
});

export function isPrivateSonarrSeriesId(value: unknown): value is number {
  return id.safeParse(value).success;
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
  return parsed.data
    .sort(
      (a, b) =>
        a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber,
    )
    .map(
      ({
        id: episodeId,
        seasonNumber,
        episodeNumber,
        title,
        monitored,
        hasFile,
        episodeFileId,
        episodeFile,
        airDateUtc,
        airDate,
      }) => ({
        seasonNumber,
        episodeNumber,
        title,
        monitored,
        hasFile,
        airDateUtc,
        airDate,
        ...(includeNativeIdentity ? { episodeId } : {}),
        ...(includeFileDetails &&
        hasFile === true &&
        episodeFile &&
        episodeFile.id === episodeFileId &&
        episodeFile.seriesId === seriesId &&
        (episodeFile.size !== null || episodeFile.mediaInfo?.resolution != null)
          ? {
              declaredFile: {
                sizeBytes: episodeFile.size,
                resolution: episodeFile.mediaInfo?.resolution ?? null,
              },
            }
          : {}),
      }),
    );
}
