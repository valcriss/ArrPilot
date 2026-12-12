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
