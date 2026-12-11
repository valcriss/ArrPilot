import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoLibraryResult,
} from "./demo-library.js";
import { readDemoMoviesResult, type DemoMovie } from "./demo-movies.js";
import { readDemoSeriesResult, type DemoSeries } from "./demo-series.js";

type MediaKind = "sonarr" | "radarr";
export type DemoLibraryQuery = {
  kind: MediaKind;
  source?: string;
  title?: string;
  year?: number;
  after?: string;
  limit?: number;
};

type DemoLibraryRow =
  | { kind: "sonarr"; source: string; media: DemoSeries }
  | { kind: "radarr"; source: string; media: DemoMovie };
export type DemoLibraryPage = {
  rows: DemoLibraryRow[];
  sources: { id: string; status: "available" | "unavailable" }[];
  nextCursor: string | null;
};

export const demoLibrarySearchPath = "/api/v1/demo/library/search";
export const demoLibraryCursorPattern =
  /^[a-z][a-z0-9-]{0,39}:[1-9][0-9]{0,15}$/;

function normalized(title: string): string {
  return title
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function rowKey(row: DemoLibraryRow): string {
  return row.source + ":" + row.media.id;
}

/** Applies only to an already-authorized, immutable demo snapshot. A source
 * that is unavailable remains visible even when its rows cannot be read. */
export function queryDemoLibrary(
  snapshot: DemoLibraryResult,
  { kind, source, title = "", year, after, limit = 20 }: DemoLibraryQuery,
): DemoLibraryPage | null {
  if (
    (kind !== "sonarr" && kind !== "radarr") ||
    (source !== undefined && !demoSourceIdPattern.test(source)) ||
    title.length > 160 ||
    (year !== undefined &&
      (!Number.isSafeInteger(year) || year < 1000 || year > 9999)) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (after !== undefined && !demoLibraryCursorPattern.test(after))
  )
    return null;

  const sources: DemoLibraryPage["sources"] = [];
  const rows: DemoLibraryRow[] = [];
  const match = normalized(title);
  for (const candidate of snapshot.sources) {
    if (candidate.kind !== kind) continue;
    const { id, status } = candidate;
    sources.push({ id, status });
    if ((source !== undefined && source !== id) || status === "unavailable")
      continue;
    if (candidate.kind === "sonarr") {
      for (const media of candidate.library.series)
        if (
          normalized(media.title).includes(match) &&
          (year === undefined || media.year === year)
        )
          rows.push({ kind: "sonarr", source: id, media });
    } else {
      for (const media of candidate.library.movies)
        if (
          normalized(media.title).includes(match) &&
          (year === undefined || media.year === year)
        )
          rows.push({ kind: "radarr", source: id, media });
    }
  }
  if (source !== undefined && !sources.some(({ id }) => id === source))
    return null;
  rows.sort((a, b) =>
    a.source === b.source
      ? a.media.id - b.media.id
      : a.source < b.source
        ? -1
        : 1,
  );
  sources.sort((a, b) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1));
  const position =
    after === undefined ? -1 : rows.findIndex((row) => rowKey(row) === after);
  if (after !== undefined && position === -1) return null;
  const start = position + 1;
  const page = rows.slice(start, start + limit);
  const last = page.at(-1);
  return {
    rows: page,
    sources,
    nextCursor:
      last !== undefined && start + limit < rows.length ? rowKey(last) : null,
  };
}

export function readDemoLibraryPage(value: unknown): DemoLibraryPage | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("rows" in value) ||
    !Array.isArray(value.rows) ||
    value.rows.length > 100 ||
    !("sources" in value) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources ||
    !("nextCursor" in value)
  )
    return null;
  const sources: DemoLibraryPage["sources"] = [];
  const statuses = new Map<string, "available" | "unavailable">();
  for (const source of value.sources as unknown[]) {
    if (
      typeof source !== "object" ||
      source === null ||
      !("id" in source) ||
      typeof source.id !== "string" ||
      !demoSourceIdPattern.test(source.id) ||
      statuses.has(source.id) ||
      !("status" in source) ||
      (source.status !== "available" && source.status !== "unavailable")
    )
      return null;
    const { id, status } = source;
    statuses.set(id, status);
    sources.push({ id, status });
  }
  const rows: DemoLibraryRow[] = [];
  const identities = new Set<string>();
  for (const row of value.rows as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !("kind" in row) ||
      !("media" in row) ||
      !("source" in row) ||
      typeof row.source !== "string" ||
      statuses.get(row.source) !== "available"
    )
      return null;
    const { source, kind, media } = row;
    let projected: DemoLibraryRow;
    if (kind === "sonarr") {
      const row = readDemoSeriesResult({ series: [media] })?.series[0];
      if (row === undefined) return null;
      projected = { source, kind, media: row };
    } else if (kind === "radarr") {
      const row = readDemoMoviesResult({ movies: [media] })?.movies[0];
      if (row === undefined) return null;
      projected = { source, kind, media: row };
    } else return null;
    const id = rowKey(projected);
    if (identities.has(id)) return null;
    identities.add(id);
    rows.push(projected);
  }
  const { nextCursor } = value;
  const last = rows.at(-1);
  if (
    nextCursor !== null &&
    (last === undefined || nextCursor !== rowKey(last))
  )
    return null;
  return { rows, sources, nextCursor };
}
