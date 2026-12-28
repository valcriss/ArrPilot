import { z } from "zod";
import {
  audioChannels,
  audioCodec,
  normalizeDeclaredLanguage,
  projectDeclaredAudioCodec,
  trackLanguage,
} from "./private-library-file-metadata.js";

/** Pinned Sonarr 4.0.20.3014 MediaInfoResource declares flat fields, not
 * per-track associations. Do not manufacture a track or combine it with
 * one of its listed languages. Empty strings/default zero mean unknown. */
export const sonarrDeclaredAudioSummary = z
  .strictObject({
    codec: audioCodec.nullable(),
    channels: audioChannels.nullable(),
    streamCount: z.int().positive().max(64).nullable(),
    languages: z.array(trackLanguage.nullable()).min(1).max(64).nullable(),
  })
  .refine((a) => Object.values(a).some((v) => v !== null));

export type SonarrDeclaredAudioSummary = z.infer<
  typeof sonarrDeclaredAudioSummary
>;

export function projectSonarrDeclaredLanguages(
  raw: unknown,
  maximum: number,
): (string | null)[] | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 1024)
    return null;
  const parts = raw.split("/");
  if (parts.length > maximum) return null;
  const languages = parts.map((part) => normalizeDeclaredLanguage(part.trim()));
  return languages.some((language) => language !== null) ? languages : null;
}
export function projectSonarrDeclaredAudio(
  info: {
    audioCodec?: unknown;
    audioChannels?: unknown;
    audioStreamCount?: unknown;
    audioLanguages?: unknown;
  } | null,
): SonarrDeclaredAudioSummary | undefined {
  if (!info) return undefined;
  const channels = audioChannels.safeParse(info.audioChannels);
  const count = z.int().positive().max(64).safeParse(info.audioStreamCount);
  const summary = sonarrDeclaredAudioSummary.safeParse({
    codec: projectDeclaredAudioCodec(info.audioCodec),
    channels: channels.success ? channels.data : null,
    streamCount: count.success ? count.data : null,
    languages: projectSonarrDeclaredLanguages(info.audioLanguages, 64),
  });
  return summary.success ? summary.data : undefined;
}
