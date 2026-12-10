export const maxDemoAudioStreams = 16;
export const demoMediaLabelPattern = /^[A-Za-z0-9][A-Za-z0-9 .+()_-]{0,47}$/;
export type DemoFilmMediaInfo = {
  videoCodec: string | null;
  videoDynamicRangeType: string | null;
  audioStreams: { codec: string | null; channels: number | null }[] | null;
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
    result.push({ codec: label("codec" in raw ? raw.codec : null), channels });
  }
  return result;
}

/** Radarr's own labels for a file. No filename inference, stream paths or
 * language claims. Null audio is unverified; [] was declared empty. */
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
  return videoCodec === null &&
    videoDynamicRangeType === null &&
    audioStreams === null
    ? null
    : { videoCodec, videoDynamicRangeType, audioStreams };
}
