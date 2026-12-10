import type { DemoCalendar } from "./demo-calendar.js";

export const demoCalendarCoverageStates = [
  "complete",
  "partial",
  "unavailable",
  "no-sources",
] as const;

type Totals = {
  events: number;
  copies: number;
  upcomingEvents: number;
  unknownDateEvents: number;
  changedEvents: number;
  changedCopies: number;
};
type CopyCounts = {
  copies: number;
  upcomingCopies: number;
  unknownDateCopies: number;
  changedCopies: number;
};

export type DemoCalendarStatistics = {
  asOf: string;
  coverage: (typeof demoCalendarCoverageStates)[number];
  totals: Totals | null;
  sources: (DemoCalendar["sources"][number] & { counts: CopyCounts | null })[];
};

function emptyCopyCounts(): CopyCounts {
  return {
    copies: 0,
    upcomingCopies: 0,
    unknownDateCopies: 0,
    changedCopies: 0,
  };
}

/** Summarize only the already authorized and filtered calendar, never a global total. */
export function summarizeDemoCalendar(
  calendar: DemoCalendar,
): DemoCalendarStatistics {
  const sources = calendar.sources.map((row) => ({
    ...row,
    counts: row.status === "unavailable" ? null : emptyCopyCounts(),
  }));
  const countsBySource = new Map(
    sources.flatMap(({ id, counts }) =>
      counts === null ? [] : [[id, counts] as const],
    ),
  );
  const coverage =
    sources.length === 0
      ? "no-sources"
      : countsBySource.size === 0
        ? "unavailable"
        : sources.some(({ status }) => status !== "available")
          ? "partial"
          : "complete";
  if (coverage === "unavailable" || coverage === "no-sources")
    return { asOf: calendar.asOf, coverage, totals: null, sources };

  const totals: Totals = {
    events: 0,
    copies: 0,
    upcomingEvents: 0,
    unknownDateEvents: 0,
    changedEvents: 0,
    changedCopies: 0,
  };
  for (const event of calendar.events) {
    const isUpcoming = event.date !== null && event.date > calendar.asOf;
    const isUndated = event.date === null;
    let observed = false;
    let changed = false;
    for (const copy of event.copies) {
      const bySource = countsBySource.get(copy.source);
      if (bySource === undefined) continue;
      observed = true;
      totals.copies++;
      bySource.copies++;
      if (isUpcoming) bySource.upcomingCopies++;
      if (isUndated) bySource.unknownDateCopies++;
      if (copy.previousSchedule !== undefined) {
        changed = true;
        totals.changedCopies++;
        bySource.changedCopies++;
      }
    }
    if (!observed) continue;
    totals.events++;
    if (isUpcoming) totals.upcomingEvents++;
    if (isUndated) totals.unknownDateEvents++;
    if (changed) totals.changedEvents++;
  }
  return { asOf: calendar.asOf, coverage, totals, sources };
}
