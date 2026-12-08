import { readDemoMoviesResult, type DemoMoviesResult } from "./demo-movies.js";
import { readDemoSeriesResult, type DemoSeriesResult } from "./demo-series.js";

export const demoLibraryPath = "/api/v1/demo/library";
export const maxDemoSources = 8;
export const demoSourceIdPattern = /^[a-z][a-z0-9-]{0,39}$/;

type SourceIdentity = { id: string; kind: "sonarr" | "radarr" };
export type DemoSourceResult =
  | (SourceIdentity & { status: "unavailable" })
  | {
      id: string;
      kind: "sonarr";
      status: "available";
      library: DemoSeriesResult;
    }
  | {
      id: string;
      kind: "radarr";
      status: "available";
      library: DemoMoviesResult;
    };
export type DemoLibraryResult = { sources: DemoSourceResult[] };

export function readDemoLibraryResult(
  value: unknown,
): DemoLibraryResult | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("sources" in value) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources
  )
    return null;
  const ids = new Set<string>();
  const sources: DemoSourceResult[] = [];
  for (const row of value.sources as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !("id" in row) ||
      typeof row.id !== "string" ||
      !demoSourceIdPattern.test(row.id) ||
      ids.has(row.id) ||
      !("kind" in row) ||
      (row.kind !== "sonarr" && row.kind !== "radarr") ||
      !("status" in row)
    )
      return null;
    const { id, kind, status } = row;
    ids.add(id);
    if (status === "unavailable") {
      sources.push({ id, kind, status });
      continue;
    }
    if (status !== "available" || !("library" in row)) return null;
    if (kind === "sonarr") {
      const library = readDemoSeriesResult(row.library);
      if (library === null) return null;
      sources.push({ id, kind, status, library });
    } else {
      const library = readDemoMoviesResult(row.library);
      if (library === null) return null;
      sources.push({ id, kind, status, library });
    }
  }
  return { sources };
}
