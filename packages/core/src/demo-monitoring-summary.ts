import { demoSourceIdPattern, maxDemoSources } from "./demo-library.js";
import { maxDemoEpisodesPerSource } from "./demo-missing-episodes.js";
import { projectDemoSeriesEpisodes } from "./demo-series-episodes.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

export const demoMonitoringSummaryPath =
  "/api/v1/demo/library/monitoring-summary";

type SourceKind = "sonarr" | "radarr";
type ContentCounts = { monitored: number; unmonitored: number };
type EpisodeCounts = {
  observed: number;
  configured: number;
  effective: number;
};
type EpisodeSummary = {
  state: "observed" | "empty" | "partial" | "unavailable";
  scope: "observed-only";
  seriesWithEvidence: number;
  seriesWithoutEvidence: number;
  counts: EpisodeCounts | null;
};
type SourceSummary =
  | { id: string; kind: SourceKind; status: "unavailable" }
  | { id: string; kind: "radarr"; status: "available"; contents: ContentCounts }
  | {
      id: string;
      kind: "sonarr";
      status: "available";
      contents: ContentCounts;
      episodes: EpisodeSummary;
    };

export type DemoMonitoringSummary = { sources: SourceSummary[] };

function contentCounts(
  items: readonly { monitored: boolean }[],
): ContentCounts {
  const monitored = items.filter((item) => item.monitored).length;
  return { monitored, unmonitored: items.length - monitored };
}

function summarizeEpisodes(
  snapshot: DemoSeriesSnapshot,
  source: Extract<
    DemoSeriesSnapshot["library"]["sources"][number],
    { kind: "sonarr"; status: "available" }
  >,
): EpisodeSummary {
  const counts = { observed: 0, configured: 0, effective: 0 };
  let seriesWithoutEvidence = 0;
  for (const { id, title, year, monitored } of source.library.series) {
    const result = projectDemoSeriesEpisodes(snapshot, {
      source: source.id,
      seriesId: id,
      title,
      year,
    });
    const details = result?.observations;
    if (
      result?.observation !== "empty" &&
      (details === undefined || details.seriesMonitored !== monitored)
    ) {
      seriesWithoutEvidence++;
      continue;
    }
    for (const episode of details?.episodes ?? []) {
      counts.observed++;
      if (episode.monitored) counts.configured++;
      if (episode.effectivelyMonitored) counts.effective++;
    }
  }

  const total = source.library.series.length;
  const seriesWithEvidence = total - seriesWithoutEvidence;
  const unavailable = total > 0 && seriesWithEvidence === 0;
  return {
    state: unavailable
      ? "unavailable"
      : seriesWithoutEvidence > 0
        ? "partial"
        : counts.observed > 0
          ? "observed"
          : "empty",
    scope: "observed-only",
    seriesWithEvidence,
    seriesWithoutEvidence,
    counts: unavailable ? null : counts,
  };
}

/** Summarize only the authorized fictional snapshot. No global or future totals. */
export function summarizeDemoMonitoring(
  snapshot: DemoSeriesSnapshot,
): DemoMonitoringSummary {
  return {
    sources: snapshot.library.sources.map((row): SourceSummary => {
      const { id, kind, status } = row;
      if (status === "unavailable") return { id, kind, status };
      return row.kind === "radarr"
        ? {
            id,
            kind: row.kind,
            status,
            contents: contentCounts(row.library.movies),
          }
        : {
            id,
            kind: row.kind,
            status,
            contents: contentCounts(row.library.series),
            episodes: summarizeEpisodes(snapshot, row),
          };
    }),
  };
}

function record(input: unknown): Record<string, unknown> | null {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function isCount(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

function readEpisodes(
  input: unknown,
  seriesCount: number,
): EpisodeSummary | null {
  const item = record(input);
  if (!item || item.scope !== "observed-only") return null;
  const { state, scope, seriesWithEvidence, seriesWithoutEvidence, counts } =
    item;
  if (
    !isCount(seriesWithEvidence, seriesCount) ||
    !isCount(seriesWithoutEvidence, seriesCount) ||
    seriesWithEvidence + seriesWithoutEvidence !== seriesCount
  )
    return null;
  const coverage = {
    scope,
    seriesWithEvidence,
    seriesWithoutEvidence,
  } as const;
  if (seriesCount > 0 && seriesWithEvidence === 0)
    return state === "unavailable" && counts === null
      ? { ...coverage, state, counts }
      : null;
  const numbers = record(counts);
  if (!numbers) return null;
  const { observed, configured, effective } = numbers;
  if (
    !isCount(observed, seriesWithEvidence * maxDemoEpisodesPerSource) ||
    !isCount(configured, observed) ||
    !isCount(effective, configured)
  )
    return null;
  const expected =
    seriesWithoutEvidence > 0
      ? "partial"
      : observed === 0
        ? "empty"
        : "observed";
  return state === expected
    ? {
        ...coverage,
        state: expected,
        counts: { observed, configured, effective },
      }
    : null;
}

/** Validate the bounded, internally consistent fixture result before rendering it. */
export function readDemoMonitoringSummary(
  input: unknown,
): DemoMonitoringSummary | null {
  const value = record(input);
  if (
    !value ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources
  )
    return null;
  const sources: SourceSummary[] = [];
  const seen = new Set<string>();
  for (const raw of value.sources as unknown[]) {
    const row = record(raw);
    if (!row) return null;
    const { id, kind, status } = row;
    if (
      typeof id !== "string" ||
      !demoSourceIdPattern.test(id) ||
      seen.has(id) ||
      (kind !== "sonarr" && kind !== "radarr")
    )
      return null;
    seen.add(id);
    if (status === "unavailable") {
      if (row.contents !== undefined || row.episodes !== undefined) return null;
      sources.push({ id, kind, status });
      continue;
    }
    const contents = record(row.contents);
    if (status !== "available" || !contents) return null;
    const { monitored, unmonitored } = contents;
    if (!isCount(monitored, 20) || !isCount(unmonitored, 20 - monitored))
      return null;
    const base = { id, status, contents: { monitored, unmonitored } } as const;
    if (kind === "radarr") {
      if (row.episodes !== undefined) return null;
      sources.push({ ...base, kind });
    } else {
      const episodes = readEpisodes(row.episodes, monitored + unmonitored);
      if (
        episodes === null ||
        (monitored === 0 && (episodes.counts?.effective ?? 0) > 0)
      )
        return null;
      sources.push({ ...base, kind, episodes });
    }
  }
  return { sources };
}
