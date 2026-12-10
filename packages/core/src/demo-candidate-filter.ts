import type { DemoFilmCandidates } from "./demo-film-candidates.js";

export const demoCandidateFilters = [
  "compatible",
  "rejected",
  "unknown",
  "all",
] as const;
export type DemoCandidateFilter = (typeof demoCandidateFilters)[number];
export const defaultDemoCandidateFilter: DemoCandidateFilter = "compatible";

export function isDemoCandidateFilter(
  value: unknown,
): value is DemoCandidateFilter {
  return demoCandidateFilters.some((filter) => filter === value);
}

/** Presentation only: preserve the recorded decision, score and order. */
export function filterDemoFilmCandidates(
  groups: readonly DemoFilmCandidates[],
  filter: DemoCandidateFilter = defaultDemoCandidateFilter,
  source?: string,
) {
  const counts = { compatible: 0, rejected: 0, unknown: 0 };
  const visible: DemoFilmCandidates[] = [];
  for (const group of groups) {
    if (source !== undefined && group.source !== source) continue;
    const candidates = group.candidates.filter(({ decision }) => {
      const bucket =
        decision === "approved"
          ? "compatible"
          : decision === "unknown"
            ? "unknown"
            : "rejected";
      counts[bucket] += 1;
      return filter === "all" || bucket === filter;
    });
    if (candidates.length > 0) visible.push({ ...group, candidates });
  }
  return { filter, counts, groups: visible };
}
