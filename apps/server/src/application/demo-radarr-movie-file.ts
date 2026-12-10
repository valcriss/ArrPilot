import {
  demoFilmResolutions,
  integer32,
  projectDemoFilmMediaInfo,
  readDemoFileSize,
  readDemoMatchedRadarrFormats,
} from "@arrpilot/core";

/** A declared catalogue resolution, not measured video dimensions. Multiple
 * files are deliberately ambiguous until there is an explicit selection rule. */
export function projectDemoRadarrFile(movieId: number, value: unknown) {
  if (!Array.isArray(value) || value.length !== 1) return null;
  const row: unknown = value[0];
  if (
    typeof row !== "object" ||
    row === null ||
    !("id" in row && "movieId" in row) ||
    typeof row.id !== "number" ||
    !Number.isSafeInteger(row.id) ||
    row.id < 1 ||
    row.movieId !== movieId
  )
    return null;
  const fileSizeBytes = readDemoFileSize("size" in row ? row.size : null);
  const customFormatScore =
    "customFormatScore" in row && integer32(row.customFormatScore)
      ? row.customFormatScore
      : undefined;
  const mediaInfo = projectDemoFilmMediaInfo(
    "mediaInfo" in row ? row.mediaInfo : null,
  );
  const matchedFormats =
    "customFormats" in row
      ? readDemoMatchedRadarrFormats(row.customFormats)
      : null;
  const outer = "quality" in row ? row.quality : undefined;
  const nested =
    typeof outer === "object" && outer !== null && "quality" in outer
      ? outer.quality
      : undefined;
  const inner = typeof nested === "object" && nested !== null ? nested : {};
  const resolution = demoFilmResolutions.find(
    (value) => "resolution" in inner && value === inner.resolution,
  );
  const qualityId =
    "id" in inner &&
    typeof inner.id === "number" &&
    Number.isInteger(inner.id) &&
    inner.id > 0 &&
    inner.id <= 2147483647
      ? inner.id
      : undefined;
  return resolution === undefined &&
    qualityId === undefined &&
    customFormatScore === undefined &&
    matchedFormats === null &&
    mediaInfo === null &&
    fileSizeBytes === null
    ? null
    : {
        ...(resolution === undefined ? {} : { resolution }),
        ...(fileSizeBytes === null ? {} : { fileSizeBytes }),
        ...(qualityId === undefined ? {} : { qualityId }),
        ...(matchedFormats === null ? {} : { matchedFormats }),
        ...(mediaInfo === null ? {} : { mediaInfo }),
        ...(customFormatScore === undefined ? {} : { customFormatScore }),
      };
}
