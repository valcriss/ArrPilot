import {
  demoComparisonHistoryLimit,
  projectDemoObservationInbox,
  readDemoComparisonHistory,
  type DemoCalendar,
  type DemoComparison,
} from "@arrpilot/core";

export type DemoComparisonHistoryStore = {
  record(entry: DemoComparison): boolean;
  read(): DemoComparison[] | null;
};

function memoryStore(): DemoComparisonHistoryStore {
  const entries: DemoComparison[] = [];
  return {
    record(entry) {
      if (entries[0] !== undefined && entry.generation <= entries[0].generation)
        return false;
      entries.unshift(entry);
      if (entries.length > demoComparisonHistoryLimit) entries.pop();
      return true;
    },
    read: () => entries,
  };
}

/** Keep aggregate fixture counts only. No raw calendar, preferences or read state. */
export function createDemoComparisonHistory(
  store: DemoComparisonHistoryStore = memoryStore(),
) {
  let latest = 0;
  let available = true;
  return {
    record(generation: number, checkedAt: string, calendar: DemoCalendar) {
      if (generation <= latest) return;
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
      latest = generation;
      available = row !== undefined && store.record(row);
    },
    read(grants: ReadonlySet<string>, since: ReadonlyMap<string, number>) {
      const entries = available ? store.read() : null;
      if (entries === null || (latest > 0 && entries[0]?.generation !== latest))
        return null;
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
