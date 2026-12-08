export type DemoSeries = {
  id: number;
  title: string;
  year: number;
  monitored: boolean;
};

export type DemoSeriesResult = { series: DemoSeries[] };

export const demoSeriesPath = "/api/v1/demo/series";

function isSeries(value: unknown): value is DemoSeries {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    !("title" in value) ||
    !("year" in value) ||
    !("monitored" in value)
  ) {
    return false;
  }
  const { id, title, year, monitored } = value;
  return (
    typeof id === "number" &&
    Number.isSafeInteger(id) &&
    id > 0 &&
    typeof title === "string" &&
    title.trim().length > 0 &&
    title.length <= 160 &&
    typeof year === "number" &&
    Number.isSafeInteger(year) &&
    year >= 1900 &&
    year <= 2200 &&
    typeof monitored === "boolean"
  );
}

export function readDemoSeriesResult(value: unknown): DemoSeriesResult | null {
  if (typeof value !== "object" || value === null || !("series" in value)) {
    return null;
  }
  const series: unknown = value.series;
  if (!Array.isArray(series) || series.length > 20) return null;
  const seen = new Set<number>();
  const rows: DemoSeries[] = [];
  for (const row of series) {
    if (!isSeries(row) || seen.has(row.id)) return null;
    const { id, title, year, monitored } = row;
    seen.add(id);
    rows.push({ id, title, year, monitored });
  }
  return { series: rows };
}
