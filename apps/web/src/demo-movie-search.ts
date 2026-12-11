import { demoMovieMatches } from "./mcp-selection";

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
  year: string,
): readonly DemoMovieMatch[] {
  if (title.length > 120 || (year !== "" && !/^[0-9]{4}$/u.test(year)))
    return [];
  const query = normalize(title);
  if (!query) return [];
  return demoMovieMatches.filter(
    (movie) =>
      normalize(movie.title).includes(query) &&
      (year === "" || String(movie.year) === year),
  );
}
