export const demoMovieMatches = [
  { id: "demo-ambre-2025", title: "Le Signal d’Ambre", year: 2025 },
  { id: "demo-ambre-1989", title: "Le Signal d’Ambre", year: 1989 },
  { id: "demo-ciel-papier-2025", title: "Un ciel de papier", year: 2025 },
] as const;

export const demoMovieSearchTitleLimit = 120;

export type DemoMovieMatch = (typeof demoMovieMatches)[number];

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Mark}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim();
}

/** Searches the fixed, fictional catalogue only. No provider request. */
export function searchDemoMovies(
  title: string,
  year?: number,
): readonly DemoMovieMatch[] {
  if (
    title.length > demoMovieSearchTitleLimit ||
    (year !== undefined &&
      (!Number.isInteger(year) || year < 1000 || year > 9999))
  )
    return [];
  const query = normalize(title);
  if (!query) return [];
  return demoMovieMatches.filter(
    (movie) =>
      normalize(movie.title).includes(query) &&
      (year === undefined || movie.year === year),
  );
}
