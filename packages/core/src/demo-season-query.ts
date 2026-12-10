import type { DemoSeasonCompleteness } from "./demo-missing-episodes.js";

export const demoSeasonSorts = [
  "observed",
  "least-complete",
  "most-complete",
] as const;

export type DemoSeasonQuery = {
  source?: string;
  seriesId?: number;
  season?: number;
  sort?: (typeof demoSeasonSorts)[number];
};

export function filterDemoSeasons(
  seasons: readonly DemoSeasonCompleteness[],
  query: DemoSeasonQuery,
): DemoSeasonCompleteness[] {
  const { source, seriesId, season, sort } = query;
  if (source === undefined && (seriesId !== undefined || season !== undefined))
    return [];
  const visible = seasons.filter(
    (row) =>
      (source === undefined || row.source === source) &&
      (seriesId === undefined || row.series.id === seriesId) &&
      (season === undefined || row.season === season),
  );
  if (sort === undefined || sort === "observed") return visible;
  const direction = sort === "least-complete" ? 1 : -1;
  return visible.sort((a, b) => {
    if (a.aired === 0 && b.aired !== 0) return 1;
    if (a.aired !== 0 && b.aired === 0) return -1;
    // Compare the observed fractions, not rounded percentages.
    const ratio = (a.present * b.aired - b.present * a.aired) * direction;
    const sourceOrder = a.source < b.source ? -1 : a.source > b.source ? 1 : 0;
    return (
      ratio || sourceOrder || a.series.id - b.series.id || a.season - b.season
    );
  });
}
