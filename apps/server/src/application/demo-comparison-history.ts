import {
  demoComparisonHistoryLimit,
  projectDemoObservationInbox,
  readDemoComparisonHistory,
  type DemoCalendar,
  type DemoComparison,
} from "@arrpilot/core";

/** Keep aggregate fixture counts only. No raw calendar, preferences or read state. */
export function createDemoComparisonHistory() {
  const entries: DemoComparison[] = [];
  return {
    record(generation: number, checkedAt: string, calendar: DemoCalendar) {
      const current = entries[0];
      if (current !== undefined && generation <= current.generation) return;
      const inbox = projectDemoObservationInbox(calendar, {
        includeUnmonitored: true,
      });
      const sources = inbox.sources.map(({ id, compared }) => ({
        id,
        counts: compared ? { changes: 0, files: 0 } : null,
      }));
      for (const item of inbox.items) {
        const counts = sources.find(({ id }) => id === item.source)?.counts;
        if (counts == null) continue;
        if (item.kind === "schedule-changed") counts.changes++;
        else counts.files++;
      }
      const parsed = readDemoComparisonHistory([
        { generation, checkedAt, sources },
      ]);
      const row = parsed?.[0];
      if (row === undefined) return;
      entries.unshift(row);
      if (entries.length > demoComparisonHistoryLimit) entries.pop();
    },
    read(grants: ReadonlySet<string>, since: ReadonlyMap<string, number>) {
      return entries.flatMap(({ generation, checkedAt, sources }) => {
        const rows = sources.flatMap(({ id, counts }) =>
          grants.has(id) && generation >= (since.get(id) ?? 0)
            ? [{ id, counts: counts === null ? null : { ...counts } }]
            : [],
        );
        return rows.length === 0
          ? []
          : [{ generation, checkedAt, sources: rows }];
      });
    },
  };
}
