import { filterDemoCalendar, type DemoCalendar } from "./demo-calendar.js";

export const demoInboxKinds = ["schedule-changed", "file-appeared"] as const;
export const demoInboxReadPath = "/api/v1/demo/library/observation-read-state";
export const maxDemoInboxReadBatch = 128;
export type DemoInboxKind = (typeof demoInboxKinds)[number];
export const demoInboxCoverageStates = [
  "complete",
  "partial",
  "unavailable",
  "pending",
  "no-sources",
] as const;

type Media = {
  source: string;
  mediaId: number;
  nativeEpisodeId: number | null;
  season: number | null;
  episode: number | null;
  title: string;
};
type Item = Media &
  (
    | { kind: "file-appeared" }
    | {
        kind: "schedule-changed";
        eventKind: DemoCalendar["events"][number]["kind"];
        before: { date: string; broadcastAt: string | null };
        after: { date: string; broadcastAt: string | null };
      }
  );
export type DemoObservationInbox = {
  coverage: (typeof demoInboxCoverageStates)[number];
  sources: (DemoCalendar["sources"][number] & { compared: boolean })[];
  items: Item[];
};

export type DemoInboxFilter = {
  source?: string | undefined;
  kind?: DemoInboxKind | undefined;
  includeUnmonitored?: boolean | undefined;
};

/** Joins read-state rows to the same calendar response, not across observations. */
export function demoInboxItemKey(item: Item) {
  return [
    item.source,
    item.kind,
    item.mediaId,
    item.nativeEpisodeId,
    item.season,
    item.episode,
    item.kind === "schedule-changed" ? item.eventKind : "",
  ].join(":");
}

/** Derive display-only notices from the same authorized calendar observation;
 * no history, fan-out, delivery, or implicit read state. */
export function projectDemoObservationInbox(
  calendar: DemoCalendar,
  { source, kind, includeUnmonitored }: DemoInboxFilter = {},
): DemoObservationInbox {
  const view = filterDemoCalendar(calendar, { source, includeUnmonitored });
  const comparable = new Set(view.comparisonSources);
  const sources = view.sources.map((row) => ({
    ...row,
    compared: row.status === "available" && comparable.has(row.id),
  }));
  const compared = sources.filter((row) => row.compared).length;
  const coverage =
    sources.length === 0
      ? "no-sources"
      : compared === sources.length
        ? "complete"
        : compared > 0
          ? "partial"
          : sources.some(({ status }) => status === "available")
            ? "pending"
            : "unavailable";
  const rows = new Map<string, Item | null>();
  function add(item: Item) {
    if (!comparable.has(item.source)) return;
    const id = demoInboxItemKey(item);
    const existing = rows.get(id);
    rows.set(
      id,
      existing === undefined ||
        JSON.stringify(existing) === JSON.stringify(item)
        ? item
        : null,
    );
  }
  if (kind !== "schedule-changed") {
    for (const {
      source,
      mediaId,
      nativeEpisodeId,
      title,
      season,
      episode,
    } of view.newFiles ?? [])
      add({
        kind: "file-appeared",
        source,
        mediaId,
        nativeEpisodeId,
        title,
        season,
        episode,
      });
  }
  if (kind !== "file-appeared") {
    for (const event of view.events) {
      if (event.date === null) continue;
      for (const copy of event.copies) {
        if (copy.previousSchedule === undefined) continue;
        add({
          kind: "schedule-changed",
          eventKind: event.kind,
          source: copy.source,
          mediaId: copy.mediaId,
          nativeEpisodeId: copy.nativeEpisodeId ?? null,
          title: copy.title,
          season: event.season,
          episode: event.episode,
          before: {
            date: copy.previousSchedule.date,
            broadcastAt: copy.previousSchedule.broadcastAt,
          },
          after: { date: event.date, broadcastAt: copy.broadcastAt },
        });
      }
    }
  }
  return {
    coverage,
    sources,
    items: [...rows]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .flatMap(([, item]) => (item === null ? [] : [item])),
  };
}
