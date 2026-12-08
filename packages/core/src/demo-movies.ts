import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

export type DemoMovie = DemoSeries & { hasFile: boolean };
export type DemoMoviesResult = { movies: DemoMovie[] };
export const demoMoviesPath = "/api/v1/demo/movies";

export function readDemoMoviesResult(value: unknown): DemoMoviesResult | null {
  if (typeof value !== "object" || value === null || !("movies" in value))
    return null;
  const raw: unknown = value.movies;
  if (!Array.isArray(raw)) return null;
  const result = readDemoSeriesResult({ series: raw });
  if (result === null) return null;
  const movies: DemoMovie[] = [];
  for (const [index, common] of result.series.entries()) {
    const row: unknown = raw[index];
    if (
      typeof row !== "object" ||
      row === null ||
      !("hasFile" in row) ||
      typeof row.hasFile !== "boolean"
    )
      return null;
    movies.push({ ...common, hasFile: row.hasFile });
  }
  return { movies };
}
