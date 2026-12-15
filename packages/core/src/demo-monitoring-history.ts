import { isDemoBroadcastInstant } from "./demo-calendar-time.js";
import { demoSourceIdPattern } from "./demo-library.js";
import {
  demoMixedMonitoringItemKey,
  projectDemoMixedMonitoringBatch,
  type DemoMixedMonitoringBatchItem,
} from "./demo-series-monitoring-batch.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

export const demoMonitoringRuleListPath =
  "/api/v1/demo/library/rule-suspensions";
export const demoMonitoringRuleReviewPath =
  "/api/v1/demo/library/monitoring-rule-review";
export const demoMonitoringHistoryPath =
  "/api/v1/demo/library/monitoring-history";
export const demoMonitoringUndoPreviewPath =
  "/api/v1/demo/library/monitoring-undo-preview";
export const demoMonitoringSimulationPath =
  "/api/v1/demo/library/monitoring-simulations";
export const demoMonitoringSimulationUndoPath =
  "/api/v1/demo/library/monitoring-simulation-undo-preview";
export const demoMonitoringSimulationUndoBatchPath =
  "/api/v1/demo/library/monitoring-simulation-undo-batch-preview";
export const maxDemoMonitoringUndoBatch = 8;
export const demoMonitoringUndoBatchBlockers = [
  "unavailable",
  "expired",
  "superseded",
  "observed-change",
] as const;
export type DemoMonitoringUndoBatchRequest = { eventIds: readonly string[] };
export type DemoMonitoringUndoBatchRow =
  | { state: (typeof demoMonitoringUndoBatchBlockers)[number] }
  | {
      state: "preview";
      simulatedFrom: boolean;
      simulatedTo: boolean;
      observedMonitored: boolean;
    };
export type DemoMonitoringUndoBatchResult = {
  rows: DemoMonitoringUndoBatchRow[];
};
export const demoMonitoringHistoryIdPattern =
  /^mh-[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/u;
export const demoMonitoringHistoryActors = ["operator", "assistant"] as const;
export const demoMonitoringHistoryChannels = ["web", "mcp"] as const;
export const demoMonitoringHistoryKinds = ["movie", "series"] as const;
export const maxDemoMonitoringHistory = 24;
export const demoMonitoringUndoDays = 30;
const undoDuration = demoMonitoringUndoDays * 86_400_000;

export type DemoMonitoringHistoryEvent = {
  id: string;
  kind: (typeof demoMonitoringHistoryKinds)[number];
  source: string;
  nativeId: number;
  title: string;
  year: number;
  actor: (typeof demoMonitoringHistoryActors)[number];
  channel: (typeof demoMonitoringHistoryChannels)[number];
  changedAt: string;
  before: boolean;
  after: boolean;
};

export type DemoMonitoringHistory = {
  asOf: string;
  events: DemoMonitoringHistoryEvent[];
};
export type DemoMonitoringUndoRequest = { eventId: string };
export const demoMonitoringUndoFailures = [
  "unavailable",
  "no-observation",
  "expired",
  "conflict",
] as const;
export type DemoMonitoringUndoPreview =
  | {
      state: "preview";
      eventId: string;
      observedMonitored: boolean;
      simulatedMonitored: boolean;
    }
  | { state: (typeof demoMonitoringUndoFailures)[number] };

function readEvent(raw: unknown): DemoMonitoringHistoryEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const event = raw as Record<string, unknown>;
  const {
    id,
    kind,
    source,
    nativeId,
    title,
    year,
    actor,
    channel,
    changedAt,
    before,
    after,
  } = event;
  if (
    typeof id !== "string" ||
    !demoMonitoringHistoryIdPattern.test(id) ||
    (kind !== "movie" && kind !== "series") ||
    typeof source !== "string" ||
    !demoSourceIdPattern.test(source) ||
    typeof nativeId !== "number" ||
    !Number.isSafeInteger(nativeId) ||
    nativeId < 1 ||
    typeof title !== "string" ||
    title.length < 1 ||
    title.length > 160 ||
    typeof year !== "number" ||
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2200 ||
    (actor !== "operator" && actor !== "assistant") ||
    (channel !== "web" && channel !== "mcp") ||
    !isDemoBroadcastInstant(changedAt) ||
    typeof before !== "boolean" ||
    typeof after !== "boolean" ||
    before === after
  )
    return null;
  return {
    id,
    kind,
    source,
    nativeId,
    title,
    year,
    actor,
    channel,
    changedAt,
    before,
    after,
  };
}

function allowedEvents(
  snapshot: DemoSeriesSnapshot,
  journal: readonly DemoMonitoringHistoryEvent[],
  asOf: string,
) {
  const sources = new Map(
    snapshot.library.sources.map(({ id, kind }) => [id, kind]),
  );
  return journal
    .filter(
      (entry) =>
        sources.get(entry.source) ===
        (entry.kind === "series" ? "sonarr" : "radarr"),
    )
    .map(readEvent)
    .filter(
      (entry): entry is DemoMonitoringHistoryEvent =>
        entry !== null && entry.changedAt <= asOf,
    );
}

export function projectDemoMonitoringHistory(
  snapshot: DemoSeriesSnapshot,
  journal: readonly DemoMonitoringHistoryEvent[],
  asOf: string,
): DemoMonitoringHistory | null {
  if (
    !isDemoBroadcastInstant(asOf) ||
    journal.length > maxDemoMonitoringHistory
  )
    return null;
  const events = allowedEvents(snapshot, journal, asOf);
  if (new Set(events.map(({ id }) => id)).size !== events.length) return null;
  return {
    asOf,
    events: events.sort(
      (a, b) =>
        b.changedAt.localeCompare(a.changedAt) || a.id.localeCompare(b.id),
    ),
  };
}

function itemFor(
  event: DemoMonitoringHistoryEvent,
): DemoMixedMonitoringBatchItem {
  const { title, year, source, after, nativeId } = event;
  const common = { title, year, source, expectedMonitored: after };
  return event.kind === "series"
    ? { ...common, kind: "series", seriesId: nativeId }
    : { ...common, kind: "movie", movieId: nativeId };
}

/** Preview only. We do not infer that a real change, download or rule is reversible. */
export function projectDemoMonitoringUndo(
  snapshot: DemoSeriesSnapshot,
  journal: readonly DemoMonitoringHistoryEvent[],
  asOf: string,
  request: DemoMonitoringUndoRequest,
): DemoMonitoringUndoPreview {
  const history = projectDemoMonitoringHistory(snapshot, journal, asOf);
  const event = history?.events.find(({ id }) => id === request.eventId);
  if (!event || !history) return { state: "unavailable" };
  if (Date.parse(asOf) - Date.parse(event.changedAt) >= undoDuration)
    return { state: "expired" };
  const item = itemFor(event);
  const key = demoMixedMonitoringItemKey(item);
  if (
    history.events.some(
      (other) =>
        other.id !== event.id &&
        other.changedAt >= event.changedAt &&
        demoMixedMonitoringItemKey(itemFor(other)) === key,
    )
  )
    return { state: "conflict" };
  const row = projectDemoMixedMonitoringBatch(snapshot, {
    items: [item],
    targetMonitored: event.before,
  })?.rows[0];
  if (!row || row.state === "unavailable") return { state: "no-observation" };
  if (row.state !== "will-change") return { state: "conflict" };
  return {
    state: "preview",
    eventId: event.id,
    observedMonitored: event.after,
    simulatedMonitored: event.before,
  };
}

export function readDemoMonitoringHistory(
  input: unknown,
): DemoMonitoringHistory | null {
  if (
    typeof input !== "object" ||
    input === null ||
    !("asOf" in input) ||
    !isDemoBroadcastInstant(input.asOf) ||
    !("events" in input) ||
    !Array.isArray(input.events) ||
    input.events.length > maxDemoMonitoringHistory
  )
    return null;
  const { asOf } = input;
  const events: DemoMonitoringHistoryEvent[] = [];
  const ids = new Set<string>();
  let latest = asOf;
  for (const raw of input.events as unknown[]) {
    const event = readEvent(raw);
    if (!event || event.changedAt > latest || ids.has(event.id)) return null;
    ids.add(event.id);
    latest = event.changedAt;
    events.push(event);
  }
  return { asOf, events };
}

export function readDemoMonitoringUndo(
  input: unknown,
  request: DemoMonitoringUndoRequest,
): DemoMonitoringUndoPreview | null {
  if (typeof input !== "object" || input === null || !("state" in input))
    return null;
  const state = demoMonitoringUndoFailures.find(
    (value) => value === input.state,
  );
  if (state !== undefined)
    return Object.keys(input).length === 1 ? { state } : null;
  if (
    input.state !== "preview" ||
    Object.keys(input).length !== 4 ||
    !("eventId" in input) ||
    input.eventId !== request.eventId ||
    !("observedMonitored" in input) ||
    typeof input.observedMonitored !== "boolean" ||
    !("simulatedMonitored" in input) ||
    input.simulatedMonitored !== !input.observedMonitored
  )
    return null;
  return {
    state: "preview",
    eventId: request.eventId,
    observedMonitored: input.observedMonitored,
    simulatedMonitored: input.simulatedMonitored,
  };
}
