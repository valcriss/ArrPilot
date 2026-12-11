import type {
  DemoMovieMatch,
  DemoMovieRegistration,
  DemoSourceResult,
  DemoWorkCopy,
} from "@arrpilot/core";

// Explicit synthetic catalogue links. Never derive an identity from title or year.
const canonicalIds = {
  "demo-ambre-1989": 990089,
  "demo-ambre-2025": 990025,
  "demo-ciel-papier-2025": 900032,
} satisfies Record<DemoMovieMatch["id"], number>;

export type DemoMovieRegistrationReader = (
  movieId: DemoMovieMatch["id"],
  source: string,
) => Promise<DemoMovieRegistration | null>;

export function projectDemoMovieRegistration(
  movieId: DemoMovieMatch["id"],
  library: DemoSourceResult,
  evidence: readonly DemoWorkCopy[],
): DemoMovieRegistration {
  if (library.kind !== "radarr" || library.status !== "available")
    return { state: "unverified" };
  const id = canonicalIds[movieId];
  const copies = evidence.filter(
    (row) => row.source === library.id && row.kind === "radarr",
  );
  const matches = copies.filter((row) => row.canonicalId === id);
  const known =
    matches.length === 1
      ? library.library.movies.find((row) => row.id === matches[0]!.media.id)
      : undefined;
  if (
    known !== undefined &&
    copies.filter(({ media }) => media.id === known.id).length === 1
  )
    return { state: "registered", hasFile: known.hasFile };
  // An unmatched, missing, or conflicting alias cannot prove absence.
  const nativeIds = new Set(copies.map((row) => row.media.id));
  const canonical = new Set(copies.map((row) => row.canonicalId));
  const complete =
    nativeIds.size === copies.length &&
    canonical.size === copies.length &&
    !canonical.has(undefined) &&
    copies.length === library.library.movies.length &&
    library.library.movies.every((movie) => nativeIds.has(movie.id));
  return matches.length === 0 && complete
    ? { state: "not-registered" }
    : { state: "unverified" };
}
