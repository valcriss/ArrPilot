import { demoFilmResolutions } from "@arrpilot/core";

/** A declared catalogue resolution, not measured video dimensions. Multiple
 * files are deliberately ambiguous until there is an explicit selection rule. */
export function projectDemoRadarrFile(movieId: number, value: unknown) {
  if (!Array.isArray(value) || value.length !== 1) return null;
  const row: unknown = value[0];
  if (
    typeof row !== "object" ||
    row === null ||
    !("id" in row && "movieId" in row && "quality" in row) ||
    typeof row.id !== "number" ||
    !Number.isSafeInteger(row.id) ||
    row.id < 1 ||
    row.movieId !== movieId
  )
    return null;
  const outer = row.quality;
  if (typeof outer !== "object" || outer === null || !("quality" in outer))
    return null;
  const inner = outer.quality;
  if (typeof inner !== "object" || inner === null || !("resolution" in inner))
    return null;
  const resolution = demoFilmResolutions.find(
    (value) => value === inner.resolution,
  );
  return resolution === undefined ? null : { resolution };
}
