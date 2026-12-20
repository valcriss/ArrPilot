/** Fixed synthetic scenarios for the isolated native Arr rehearsal.
 * No database, file, timer or network access occurs in this module. */
const profiles = Object.freeze({
  smoke: Object.freeze({ movies: 512, series: 512, episodes: 2 }),
  "v1-load": Object.freeze({ movies: 10_000, series: 100, episodes: 50_000 }),
});

export function nativeLibraryPlan(profile, kind) {
  if (
    !Object.hasOwn(profiles, profile) ||
    (kind !== "sonarr" && kind !== "radarr")
  )
    throw new TypeError("Unknown synthetic catalogue scenario.");
  const { movies, series, episodes } = profiles[profile];
  return kind === "radarr"
    ? { titles: movies, episodes: 0 }
    : {
        titles: series,
        episodes,
        episodesPerSeries: profile === "v1-load" ? 500 : null,
      };
}
