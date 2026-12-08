// Fixed synthetic subset of Sonarr GET /api/v3/series. Do not query an instance.
export const demoSonarrResponse = [
  {
    id: 21,
    title: "Latitude Zéro",
    year: 2022,
    monitored: true,
    tvdbId: 900021,
    seasons: [{ seasonNumber: 1, monitored: true }],
  },
  {
    id: 22,
    title: "Les Jardins du Nord",
    year: 2025,
    monitored: true,
    tvdbId: 900022,
    seasons: [{ seasonNumber: 1, monitored: true }],
  },
  {
    id: 23,
    title: "Après la brume",
    year: 2021,
    monitored: false,
    tvdbId: 900023,
    seasons: [{ seasonNumber: 1, monitored: false }],
  },
] as const;
