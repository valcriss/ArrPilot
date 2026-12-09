export const demoGenres = [
  "action",
  "adventure",
  "animation",
  "comedy",
  "crime",
  "documentary",
  "drama",
  "family",
  "fantasy",
  "history",
  "horror",
  "music",
  "mystery",
  "romance",
  "science-fiction",
  "thriller",
  "war",
  "western",
] as const;
export type DemoGenre = (typeof demoGenres)[number];

export function isDemoGenre(value: unknown): value is DemoGenre {
  return (
    typeof value === "string" && demoGenres.some((genre) => genre === value)
  );
}

/** Strict transport shape. Null means no supported observation; [] is observed empty. */
export function readDemoGenres(value: unknown): DemoGenre[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > demoGenres.length)
    return undefined;
  const result: DemoGenre[] = [];
  for (const raw of value as unknown[]) {
    if (!isDemoGenre(raw) || result.includes(raw)) return undefined;
    result.push(raw);
  }
  return result;
}
