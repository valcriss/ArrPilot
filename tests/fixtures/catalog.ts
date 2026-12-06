const profiles = {
  minimal: { movies: 2, series: 2, seasons: 1, episodesPerSeason: 2 },
  standard: { movies: 100, series: 20, seasons: 2, episodesPerSeason: 8 },
  large: { movies: 10_000, series: 1_000, seasons: 5, episodesPerSeason: 10 },
} as const;

export type FixtureProfile = keyof typeof profiles;

export function makeCatalog(profile: FixtureProfile) {
  const shape = profiles[profile];
  return {
    movies: Array.from({ length: shape.movies }, (_, i) => ({
      fixtureId: `movie-${i + 1}`,
      title: `Fixture Movie ${i + 1}`,
      year: 2000 + (i % 25),
    })),
    series: Array.from({ length: shape.series }, (_, i) => {
      const fixtureId = `series-${i + 1}`;
      return {
        fixtureId,
        title: `Fixture Series ${i + 1}`,
        seasons: Array.from({ length: shape.seasons }, (_, j) => ({
          seasonNumber: j + 1,
          episodes: Array.from({ length: shape.episodesPerSeason }, (_, k) => ({
            fixtureId: `${fixtureId}-s${j + 1}-e${k + 1}`,
            episodeNumber: k + 1,
          })),
        })),
      };
    }),
  };
}
