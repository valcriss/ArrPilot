import { createHash, randomBytes } from "node:crypto";
import {
  demoMonitoringUndoDays,
  demoMonitoringHistoryIdPattern,
  maxDemoMonitoringUndoBatch,
  type DemoMonitoringUndoBatchRow,
  type DemoMonitoringUndoBatchResult,
  isDemoBroadcastInstant,
  projectDemoMixedMonitoringBatch,
  type DemoMixedMonitoringBatchItem,
  type DemoMixedMonitoringBatchRequest,
  type DemoMonitoringHistoryEvent,
  type DemoSeriesSnapshot,
} from "@arrpilot/core";

export type DemoSimulationRetry = {
  key: string;
  digest: string;
  nowMs: number;
  expiresMs: number;
};

export const demoSimulationRetryId = /^[a-f0-9]{32}$/u;
const retryWindowMs = 10 * 60_000;

type RetryInput = { retry?: { nonce: string; issuedAt: string } | undefined };

function makeRetry(
  channel: "mcp" | "web",
  input: DemoMixedMonitoringBatchRequest & RetryInput,
  now: string,
): DemoSimulationRetry | null {
  const hint = input.retry;
  if (
    !hint ||
    !demoSimulationRetryId.test(hint.nonce) ||
    !isDemoBroadcastInstant(hint.issuedAt)
  )
    return null;
  const issuedMs = Date.parse(hint.issuedAt);
  const nowMs = Date.parse(now);
  const expiresMs = issuedMs + retryWindowMs;
  if (
    new Date(issuedMs).toISOString() !== hint.issuedAt ||
    nowMs < issuedMs ||
    nowMs >= expiresMs
  )
    return null;
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        input.targetMonitored,
        input.items.map((item) => [
          item.kind,
          item.source,
          item.kind === "series" ? item.seriesId : item.movieId,
          item.title,
          item.year,
          item.expectedMonitored,
        ]),
      ]),
    )
    .digest("hex");
  return {
    key: `${channel}:${issuedMs}:${hint.nonce}`,
    digest,
    nowMs,
    expiresMs,
  };
}

export type DemoMonitoringSimulationStore = {
  /** Newest first, by insertion order even when timestamps tie. */
  read(owner: string): DemoMonitoringHistoryEvent[] | null;
  append(owner: string, events: readonly DemoMonitoringHistoryEvent[]): boolean;
  recordOnce?(
    owner: string,
    retry: DemoSimulationRetry,
    events: readonly DemoMonitoringHistoryEvent[],
  ): DemoMonitoringSimulationReceipt | null;
};

export type DemoMonitoringSimulationReceipt =
  | {
      state: "recorded";
      eventIds: string[];
    }
  | {
      state: "no-changes" | "stale";
    };

export type DemoMonitoringSimulationUndo =
  | {
      state: "preview";
      simulatedFrom: boolean;
      simulatedTo: boolean;
      observedMonitored: boolean;
    }
  | {
      state: "unavailable" | "expired" | "conflict";
    };

function identity(event: DemoMonitoringHistoryEvent) {
  return JSON.stringify([event.kind, event.source, event.nativeId]);
}

function itemFrom(
  event: DemoMonitoringHistoryEvent,
): DemoMixedMonitoringBatchItem {
  const common = {
    source: event.source,
    title: event.title,
    year: event.year,
    expectedMonitored: event.before,
  };
  return event.kind === "series"
    ? { ...common, kind: "series", seriesId: event.nativeId }
    : { ...common, kind: "movie", movieId: event.nativeId };
}

/** Only trusted fictitious snapshots, and only from a freshly verified
 * account scope. There is deliberately no command or external write port. */
export function createDemoMonitoringSimulationJournal({
  observationFor,
  store,
  now = () => new Date().toISOString(),
}: {
  observationFor(owner: string): Promise<DemoSeriesSnapshot | null>;
  store: DemoMonitoringSimulationStore;
  now?: () => string;
}) {
  async function scoped(owner: string) {
    const snapshot = await observationFor(owner);
    if (snapshot === null) return null;
    const asOf = now();
    if (!isDemoBroadcastInstant(asOf)) return null;
    const records = store.read(owner);
    if (records === null) return null;
    const sources = new Map(
      snapshot.library.sources.map(({ id, kind }) => [id, kind]),
    );
    const events = records.filter(
      (event) =>
        sources.get(event.source) ===
        (event.kind === "series" ? "sonarr" : "radarr"),
    );
    if (events.some((event) => event.changedAt > asOf)) return null;
    return { asOf, snapshot, events };
  }
  function preview(
    current: NonNullable<Awaited<ReturnType<typeof scoped>>>,
    eventId: string,
  ): DemoMonitoringUndoBatchRow {
    const index = current.events.findIndex(({ id }) => id === eventId);
    const event = current.events[index];
    if (!event) return { state: "unavailable" };
    if (
      Date.parse(current.asOf) - Date.parse(event.changedAt) >=
      demoMonitoringUndoDays * 86_400_000
    )
      return { state: "expired" };
    if (
      current.events
        .slice(0, index)
        .some((other) => identity(other) === identity(event))
    )
      return { state: "superseded" };
    // Nothing actually changed. Current catalogue must still match the
    // *before* value, not the hypothetical outcome of the saved simulation.
    const row = projectDemoMixedMonitoringBatch(current.snapshot, {
      items: [itemFrom(event)],
      targetMonitored: event.after,
    })?.rows[0];
    if (!row || row.state === "unavailable") return { state: "unavailable" };
    if (row.state !== "will-change") return { state: "observed-change" };
    return {
      state: "preview",
      simulatedFrom: event.after,
      simulatedTo: event.before,
      observedMonitored: row.observedMonitored,
    };
  }
  return {
    async record(
      owner: string,
      channel: "mcp" | "web",
      input: DemoMixedMonitoringBatchRequest & { confirmed: true } & RetryInput,
    ): Promise<DemoMonitoringSimulationReceipt | null> {
      if (input.confirmed !== true) return null;
      const snapshot = await observationFor(owner);
      if (snapshot === null) return null;
      const changedAt = now();
      if (!isDemoBroadcastInstant(changedAt)) return null;
      const projected = projectDemoMixedMonitoringBatch(snapshot, input);
      if (projected === null) return null;
      // Do not partially record a group whose review is stale or no longer permitted.
      if (
        projected.rows.some(
          (row) => row.state === "conflict" || row.state === "unavailable",
        )
      )
        return { state: "stale" };
      const events = projected.rows.flatMap(
        (row): DemoMonitoringHistoryEvent[] => {
          if (row.state !== "will-change") return [];
          const item = input.items[row.index];
          if (!item) return [];
          return [
            {
              id: "mh-" + randomBytes(12).toString("hex"),
              kind: item.kind,
              source: item.source,
              nativeId: item.kind === "series" ? item.seriesId : item.movieId,
              title: item.title,
              year: item.year,
              actor: channel === "web" ? "operator" : "assistant",
              channel,
              changedAt,
              before: row.observedMonitored,
              after: input.targetMonitored,
            },
          ];
        },
      );
      if (input.retry !== undefined) {
        const retry = makeRetry(channel, input, changedAt);
        if (!retry) return { state: "stale" };
        return store.recordOnce?.(owner, retry, events) ?? null;
      }
      if (!events.length) return { state: "no-changes" };
      return store.append(owner, events)
        ? { state: "recorded", eventIds: events.map(({ id }) => id) }
        : null;
    },
    async read(owner: string) {
      const current = await scoped(owner);
      return current === null
        ? null
        : { asOf: current.asOf, events: current.events };
    },
    async undo(
      owner: string,
      eventId: string,
    ): Promise<DemoMonitoringSimulationUndo | null> {
      const current = await scoped(owner);
      if (current === null) return null;
      const row = preview(current, eventId);
      switch (row.state) {
        case "expired":
        case "unavailable":
          return { state: row.state };
        case "preview":
          return row;
        default:
          return { state: "conflict" };
      }
    },
    async undoBatch(
      owner: string,
      eventIds: readonly string[],
    ): Promise<DemoMonitoringUndoBatchResult | null> {
      if (
        eventIds.length < 1 ||
        eventIds.length > maxDemoMonitoringUndoBatch ||
        new Set(eventIds).size !== eventIds.length ||
        eventIds.some(
          (id) => !id || demoMonitoringHistoryIdPattern.exec(id)?.[0] !== id,
        )
      )
        return null;
      const current = await scoped(owner);
      if (current === null) return null;
      return { rows: eventIds.map((id) => preview(current, id)) };
    },
  };
}
