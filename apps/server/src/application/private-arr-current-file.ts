import { z } from "zod";
import type { IsolatedReleaseTarget } from "./isolated-arr-release-projection.js";

const nativeId = z.int().positive().max(2_147_483_647);
const nativePosition = z.int().min(0).max(2_147_483_647);
const filePointerId = z.int().min(0).max(2_147_483_647);
const filePointer = z
  .object({ hasFile: z.boolean(), fileId: filePointerId })
  .refine((value) => value.hasFile === value.fileId > 0);
export type CurrentFilePointer =
  | { state: "none" | "ambiguous" | "shared" }
  | { state: "present"; fileId: number };

function readPointer(hasFile: unknown, fileId: unknown) {
  const pointer = filePointer.safeParse({ hasFile, fileId });
  return pointer.success ? pointer.data : null;
}

/** All episode identities must be unambiguous. A file shared by multiple
 * episodes is not equivalent to a single-episode release. */
export function resolveCurrentFilePointer(
  target: IsolatedReleaseTarget,
  raw: unknown,
): CurrentFilePointer {
  if (target.kind === "film") {
    const movie = z
      .object({
        id: nativeId,
        tmdbId: nativeId,
        hasFile: z.unknown(),
        movieFileId: z.unknown(),
      })
      .safeParse(raw);
    if (
      !movie.success ||
      movie.data.id !== target.movieId ||
      movie.data.tmdbId !== target.tmdbId
    )
      return { state: "ambiguous" };
    const pointer = readPointer(movie.data.hasFile, movie.data.movieFileId);
    return pointer === null
      ? { state: "ambiguous" }
      : pointer.hasFile
        ? { state: "present", fileId: pointer.fileId }
        : { state: "none" };
  }
  if (!Array.isArray(raw) || raw.length > 1500) return { state: "ambiguous" };
  const episodes = z
    .array(
      z.object({
        id: nativeId,
        seriesId: nativeId,
        seasonNumber: nativePosition,
        episodeNumber: nativePosition,
        hasFile: z.unknown(),
        episodeFileId: z.unknown(),
      }),
    )
    .safeParse(raw);
  if (!episodes.success) return { state: "ambiguous" };
  const ids = new Set<number>(),
    positions = new Set<string>(),
    pointers = new Map<number, number>();
  let selected: number | undefined;
  for (const episode of episodes.data) {
    const position = episode.seasonNumber + ":" + episode.episodeNumber;
    if (
      episode.seriesId !== target.seriesId ||
      ids.has(episode.id) ||
      positions.has(position)
    )
      return { state: "ambiguous" };
    ids.add(episode.id);
    positions.add(position);
    const pointer = readPointer(episode.hasFile, episode.episodeFileId);
    if (pointer === null) return { state: "ambiguous" };
    if (pointer.fileId > 0)
      pointers.set(pointer.fileId, (pointers.get(pointer.fileId) ?? 0) + 1);
    if (episode.id === target.episodeId) {
      if (
        episode.seasonNumber !== target.seasonNumber ||
        episode.episodeNumber !== target.episodeNumber
      )
        return { state: "ambiguous" };
      selected = pointer.fileId;
    }
  }
  if (selected === undefined) return { state: "ambiguous" };
  if (selected === 0) return { state: "none" };
  return pointers.get(selected) === 1
    ? { state: "present", fileId: selected }
    : { state: "shared" };
}

const safeFileText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        !Array.from(value).some((ch) => {
          const code = ch.charCodeAt(0);
          return code < 32 || code === 127 || "<>/\\".includes(ch);
        }) && !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(value),
    );
const resolution = z.literal([480, 576, 720, 1080, 2160]);
const mediaResolution = z.string().regex(/^[1-9][0-9]{1,4}x[1-9][0-9]{1,4}$/u);
const score = z.int().min(-2_147_483_648).max(2_147_483_647);
export const privateCurrentFile = z.strictObject({
  fileId: nativeId,
  sizeBytes: z.int().positive().nullable(),
  qualityId: nativeId.nullable(),
  qualityName: safeFileText(120).nullable(),
  qualitySource: safeFileText(80).nullable(),
  reportedResolution: resolution.nullable(),
  customFormatScore: score.nullable(),
  customFormatNames: z.array(safeFileText(120)).max(32).nullable(),
  languageNames: z.array(safeFileText(80)).max(32).nullable(),
  mediaResolution: mediaResolution.nullable(),
});
export type PrivateCurrentFile = z.infer<typeof privateCurrentFile>;
const nativeFile = z.object({
  id: nativeId,
  movieId: nativeId.optional(),
  seriesId: nativeId.optional(),
  seasonNumber: nativePosition.optional(),
  size: z.int().positive().nullable().catch(null),
  quality: z
    .object({
      quality: z.object({
        id: nativeId.nullable().catch(null),
        name: safeFileText(120).nullable().catch(null),
        source: safeFileText(80).nullable().catch(null),
        resolution: resolution.nullable().catch(null),
      }),
    })
    .nullable()
    .catch(null),
  customFormatScore: score.nullable().catch(null),
  customFormats: z
    .array(z.object({ name: safeFileText(120) }))
    .max(32)
    .nullable()
    .catch(null),
  languages: z
    .array(z.object({ id: nativePosition, name: safeFileText(80) }))
    .max(32)
    .nullable()
    .catch(null),
  mediaInfo: z
    .object({ resolution: mediaResolution.nullable().catch(null) })
    .nullable()
    .catch(null),
});

/** Only numeric identity and safe declared metadata; never any filesystem path. */
export function projectCurrentFile(
  target: IsolatedReleaseTarget,
  fileId: number,
  raw: unknown,
): PrivateCurrentFile | null {
  const result = nativeFile.safeParse(raw);
  if (!result.success) return null;
  const f = result.data;
  if (
    f.id !== fileId ||
    (target.kind === "film"
      ? f.movieId !== target.movieId || f.seriesId !== undefined
      : f.seriesId !== target.seriesId ||
        f.seasonNumber !== target.seasonNumber ||
        f.movieId !== undefined)
  )
    return null;
  return {
    fileId,
    sizeBytes: f.size,
    qualityId: f.quality?.quality.id ?? null,
    qualityName: f.quality?.quality.name ?? null,
    qualitySource: f.quality?.quality.source ?? null,
    reportedResolution: f.quality?.quality.resolution ?? null,
    customFormatScore: f.customFormatScore,
    customFormatNames: f.customFormats?.map((format) => format.name) ?? null,
    languageNames:
      f.languages === null
        ? null
        : [...new Set(f.languages.map((lang) => lang.name))],
    mediaResolution: f.mediaInfo?.resolution ?? null,
  };
}
