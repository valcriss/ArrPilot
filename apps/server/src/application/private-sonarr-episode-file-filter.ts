import { z } from "zod";
import type { SonarrDeclaredAudioSummary } from "./private-sonarr-native-audio.js";
import {
  audioChannels,
  audioCodec,
  dynamicRange,
  libraryCustomFormatScore,
  libraryLocalFileId,
  trackLanguage,
  videoCodec,
  type LibraryFileMetadata,
  type LibraryFileQualityMetadata,
} from "./private-library-file-metadata.js";

export const privateEpisodeFileFilter = z
  .strictObject({
    videoCodec: videoCodec.optional(),
    dynamicRange: dynamicRange.optional(),
    audioCodec: audioCodec.optional(),
    audioLanguage: trackLanguage.optional(),
    audioChannels: audioChannels.optional(),
    subtitleLanguage: trackLanguage.optional(),
    reportedAudioCodec: audioCodec.optional(),
    reportedAudioChannels: audioChannels.optional(),
    reportedAudioLanguage: trackLanguage.optional(),
    fileQualityId: libraryLocalFileId.optional(),
    customFormatId: libraryLocalFileId.optional(),
    minCustomFormatScore: libraryCustomFormatScore.optional(),
    maxCustomFormatScore: libraryCustomFormatScore.optional(),
  })
  .refine(
    (f) =>
      Object.values(f).some((value) => value !== undefined) &&
      (f.minCustomFormatScore === undefined ||
        f.maxCustomFormatScore === undefined ||
        f.minCustomFormatScore <= f.maxCustomFormatScore),
  );

export type PrivateEpisodeFileFilter = z.infer<typeof privateEpisodeFileFilter>;
type FileEvidence = {
  hasFile: boolean | null;
  declaredFile?:
    | {
        technical?: LibraryFileMetadata | undefined;
        quality?: LibraryFileQualityMetadata | undefined;
        audioSummary?: SonarrDeclaredAudioSummary | undefined;
      }
    | undefined;
};
type Verdict = true | false | null;

/** Pure shared Web/MCP rule. One explicit mismatch wins over unknown;
 * all selected audio attributes must belong to the same declared track.
 * A missing file is definitely excluded; an unverified declaration is unknown.
 * This function is also serialized into the local browser script, so
 * keep all helpers inside it and do not depend on external state. */
export function classifyPrivateEpisodeFile(
  row: FileEvidence,
  f: PrivateEpisodeFileFilter,
): Verdict {
  if (row.hasFile === false) return false;
  if (row.hasFile !== true || row.declaredFile === undefined) return null;
  const t = row.declaredFile.technical,
    q = row.declaredFile.quality,
    a = row.declaredFile.audioSummary;
  const matches = <T>(
    value: T | null | undefined,
    target: T | undefined,
  ): Verdict =>
    target === undefined ? true : value == null ? null : value === target;
  const combine = (values: Verdict[]): Verdict =>
    values.includes(false) ? false : values.includes(null) ? null : true;
  const any = (values: Verdict[]): Verdict =>
    values.includes(true) ? true : values.includes(null) ? null : false;
  const criteria: Verdict[] = [
    matches(t?.videoCodec, f.videoCodec),
    matches(t?.dynamicRange, f.dynamicRange),
    matches(q?.qualityId, f.fileQualityId),
    matches(a?.codec, f.reportedAudioCodec),
    matches(a?.channels, f.reportedAudioChannels),
  ];
  if (
    f.audioCodec !== undefined ||
    f.audioLanguage !== undefined ||
    f.audioChannels !== undefined
  )
    criteria.push(
      t?.audioTracks == null
        ? null
        : any(
            t.audioTracks.map((a) =>
              combine([
                matches(a.codec, f.audioCodec),
                matches(a.language, f.audioLanguage),
                matches(a.channels, f.audioChannels),
              ]),
            ),
          ),
    );
  if (f.reportedAudioLanguage !== undefined)
    criteria.push(
      a?.languages == null
        ? null
        : any(
            a.languages.map((lang) => matches(lang, f.reportedAudioLanguage)),
          ),
    );
  if (f.subtitleLanguage !== undefined)
    criteria.push(
      t?.subtitleLanguages == null
        ? null
        : any(
            t.subtitleLanguages.map((lang) =>
              matches(lang, f.subtitleLanguage),
            ),
          ),
    );
  if (f.customFormatId !== undefined)
    criteria.push(
      q?.customFormatIds == null
        ? null
        : q.customFormatIds.includes(f.customFormatId),
    );
  if (f.minCustomFormatScore !== undefined)
    criteria.push(
      q?.customFormatScore == null
        ? null
        : q.customFormatScore >= f.minCustomFormatScore,
    );
  if (f.maxCustomFormatScore !== undefined)
    criteria.push(
      q?.customFormatScore == null
        ? null
        : q.customFormatScore <= f.maxCustomFormatScore,
    );
  return combine(criteria);
}
