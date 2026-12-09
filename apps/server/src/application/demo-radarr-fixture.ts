// Fixed synthetic subset of Radarr GET /api/v3/movie, not actual media.
export const demoRadarrResponse = [
  {
    id: 31,
    title: "L’Écho des dunes",
    year: 2022,
    monitored: true,
    hasFile: true,
    tmdbId: 900031,
    qualityProfileId: 7,
  },
  {
    id: 32,
    title: "Un ciel de papier",
    year: 2025,
    monitored: true,
    hasFile: false,
    tmdbId: 900032,
    genres: ["Drama", "Science Fiction"],
    minimumAvailability: "released",
    inCinemas: "2026-10-10",
    digitalRelease: "2026-12-09T23:59:59.0000000Z",
    physicalRelease: "2026-12-09",
  },
  {
    id: 33,
    title: "La Gare des étoiles",
    year: 2021,
    monitored: false,
    hasFile: false,
    tmdbId: 900033,
  },
] as const;
