export const maxDemoAudioStreams = 16;
export const maxDemoSubtitleStreams = 32;
export const demoTrackLanguagePattern =
  /^(?!(?:und|mul|zxx|mis)(?:-|$))[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?$/i;
export const demoMediaLabelPattern = /^[A-Za-z0-9][A-Za-z0-9 .+()_-]{0,47}$/;
export type DemoFilmMediaInfo = {
  videoCodec: string | null;
  videoDynamicRangeType: string | null;
  audioStreams:
    | {
        codec: string | null;
        channels: number | null;
        language: string | null;
      }[]
    | null;
  subtitleStreams:
    | {
        language: string | null;
        format: string | null;
        forced: boolean | null;
        hearingImpaired: boolean | null;
      }[]
    | null;
};

function label(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 48 ||
    !demoMediaLabelPattern.test(value) ||
    value.trim() !== value
  )
    return null;
  return value;
}

function language(value: unknown): string | null {
  return typeof value === "string" &&
    value.trim() === value &&
    demoTrackLanguagePattern.test(value)
    ? value
    : null;
}

function audio(value: unknown): DemoFilmMediaInfo["audioStreams"] {
  if (!Array.isArray(value) || value.length > maxDemoAudioStreams) return null;
  const result: NonNullable<DemoFilmMediaInfo["audioStreams"]> = [];
  for (const raw of value as unknown[]) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      return null;
    const count = "channels" in raw ? raw.channels : null;
    const channels =
      typeof count === "number" &&
      count > 0 &&
      count <= 32 &&
      Number.isInteger(count * 10)
        ? count
        : null;
    result.push({
      codec: label("codec" in raw ? raw.codec : null),
      channels,
      language: language("language" in raw ? raw.language : null),
    });
  }
  return result;
}

function subtitles(value: unknown): DemoFilmMediaInfo["subtitleStreams"] {
  if (!Array.isArray(value) || value.length > maxDemoSubtitleStreams)
    return null;
  const result: NonNullable<DemoFilmMediaInfo["subtitleStreams"]> = [];
  for (const raw of value as unknown[]) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      return null;
    result.push({
      language: language("language" in raw ? raw.language : null),
      format: label("format" in raw ? raw.format : null),
      forced:
        "forced" in raw && typeof raw.forced === "boolean" ? raw.forced : null,
      hearingImpaired:
        "hearingImpaired" in raw && typeof raw.hearingImpaired === "boolean"
          ? raw.hearingImpaired
          : null,
    });
  }
  return result;
}

/** Radarr's own track labels. Empty means Radarr listed none, not proof of
 * absence in the file; null means the corresponding list is unverified. */
export function projectDemoFilmMediaInfo(
  value: unknown,
): DemoFilmMediaInfo | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const videoCodec = label("videoCodec" in value ? value.videoCodec : null);
  const videoDynamicRangeType = label(
    "videoDynamicRangeType" in value ? value.videoDynamicRangeType : null,
  );
  const audioStreams = audio(
    "audioStreams" in value ? value.audioStreams : null,
  );
  const subtitleStreams = subtitles(
    "subtitleStreams" in value ? value.subtitleStreams : null,
  );
  return videoCodec === null &&
    videoDynamicRangeType === null &&
    audioStreams === null &&
    subtitleStreams === null
    ? null
    : { videoCodec, videoDynamicRangeType, audioStreams, subtitleStreams };
}
