import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createPrivateRead } from "./private-arr-draft-inspection.js";
import { qualityGoalNoticeListOutput } from "./private-library-quality-goals.js";
import {
  matchesNotificationEvents,
  notificationEvent,
  notificationInbox,
} from "./private-notifications.js";

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<Lease, "readNotificationOverview">;
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type Authorization = Parameters<Store["readNotificationOverview"]>[2];
const source = notificationInbox.shape.source;
const time = z.int().positive();
const count = z.int().min(0).max(Number.MAX_SAFE_INTEGER);
const days = z.union([
  z.literal(1),
  z.literal(7),
  z.literal(30),
  z.literal(365),
]);
const sourceSet = z
  .array(source)
  .min(1)
  .max(16)
  .refine((v) => new Set(v).size === v.length);
export const notificationOverviewInput = z.strictObject({
  sources: sourceSet,
  days,
});
const goalNotice = qualityGoalNoticeListOutput.shape.notices.element;
const overviewItem = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("source"), event: notificationEvent }),
  z.strictObject({ kind: z.literal("goal"), notice: goalNotice }),
]);
type Item = z.infer<typeof overviewItem>;
const itemTime = (item: Item) =>
  item.kind === "source" ? item.event.observedAtMs : item.notice.observedAtMs;
const itemId = (item: Item) =>
  item.kind === "source" ? item.event.id : item.notice.id;
const order = (a: Item, b: Item) =>
  itemTime(b) - itemTime(a) ||
  itemId(b).localeCompare(itemId(a)) ||
  a.kind.localeCompare(b.kind);
const sourceEventVisible = (
  event: z.infer<typeof notificationEvent>,
  sourceId: string,
  at: number,
  lookback: number,
) =>
  event.observedAtMs >= at - lookback * 86400000 &&
  (event.category !== "health" ||
    [
      "source-incident",
      "native-health-warning",
      "native-health-error",
      "storage-warning",
      "storage-critical",
      "latency-warning",
    ].includes(event.code)) &&
  matchesNotificationEvents([event], sourceId, at);
export const notificationOverviewOutput = z
  .strictObject({
    state: z.literal("overview"),
    observedAtMs: time,
    sourceDays: days,
    sources: z
      .array(
        z.strictObject({
          source,
          observedAtMs: time,
          unread: count,
          more: z.boolean(),
        }),
      )
      .min(1)
      .max(16),
    goals: z.strictObject({
      retentionDays: z.literal(366),
      total: count.max(500),
      unread: count.max(500),
    }),
    items: z.array(overviewItem).max(20),
    truncated: z.boolean(),
  })
  .refine(
    (value) =>
      new Set(value.sources.map((s) => s.source)).size ===
        value.sources.length &&
      value.sources.every((s) => s.observedAtMs === value.observedAtMs) &&
      value.goals.unread <= value.goals.total &&
      (value.truncated ||
        (!value.sources.some((s) => s.more) &&
          value.goals.total ===
            value.items.filter((i) => i.kind === "goal").length)) &&
      value.items.filter((i) => i.kind === "goal").length <=
        value.goals.total &&
      value.items.filter((i) => i.kind === "goal" && i.notice.readAtMs === null)
        .length <= value.goals.unread &&
      value.sources.every(
        (s) =>
          value.items.filter(
            (i) =>
              i.kind === "source" &&
              i.event.source === s.source &&
              i.event.readAtMs === null,
          ).length <= s.unread,
      ) &&
      new Set(value.items.map((i) => i.kind + ":" + itemId(i))).size ===
        value.items.length &&
      value.items.every(
        (i, index) =>
          itemTime(i) <= value.observedAtMs &&
          (index === 0 || order(value.items[index - 1]!, i) <= 0) &&
          (i.kind === "goal"
            ? i.notice.observedAtMs >= value.observedAtMs - 366 * 86400000 &&
              (i.notice.readAtMs === null ||
                i.notice.readAtMs <= value.observedAtMs)
            : value.sources.some(
                (s) =>
                  s.source === i.event.source &&
                  sourceEventVisible(
                    i.event,
                    s.source,
                    s.observedAtMs,
                    value.sourceDays,
                  ),
              )),
      ),
  );
const snapshot = z.strictObject({
  state: z.literal("overview"),
  observedAtMs: time,
  inboxes: z.array(notificationInbox).min(1).max(16),
  goals: qualityGoalNoticeListOutput,
});
export function matchesNotificationOverview(
  value: z.infer<typeof notificationOverviewOutput>,
  input: z.infer<typeof notificationOverviewInput>,
) {
  return (
    value.sourceDays === input.days &&
    value.sources.length === input.sources.length &&
    value.sources.every((s, i) => s.source === input.sources[i])
  );
}
/** A bounded chronological prefix, not a global count. Source time windows and
 * the independent goal-retention horizon stay visible and separate. */
export function projectNotificationOverview(
  raw: unknown,
  input: z.infer<typeof notificationOverviewInput>,
  now: number,
) {
  const validated = snapshot.safeParse(raw);
  if (!validated.success) return null;
  const { observedAtMs, inboxes, goals } = validated.data;
  if (
    observedAtMs > now ||
    inboxes.length !== input.sources.length ||
    goals.page !== 1 ||
    goals.unread > goals.total ||
    goals.notices.filter((n) => n.readAtMs === null).length > goals.unread ||
    (goals.total <= 20 &&
      goals.notices.filter((n) => n.readAtMs === null).length !==
        goals.unread) ||
    goals.notices.some(
      (n) =>
        n.observedAtMs > observedAtMs ||
        n.observedAtMs < observedAtMs - 366 * 86400000 ||
        (n.readAtMs !== null && n.readAtMs > observedAtMs),
    )
  )
    return null;
  const events = [];
  for (const [index, inbox] of inboxes.entries()) {
    if (
      inbox.source !== input.sources[index] ||
      inbox.observedAtMs !== observedAtMs ||
      inbox.page !== 1 ||
      (inbox.nextPage !== null &&
        (inbox.nextPage !== 2 || inbox.items.length !== 30)) ||
      inbox.items.filter((i) => i.readAtMs === null).length > inbox.unread ||
      (inbox.nextPage === null &&
        inbox.items.filter((i) => i.readAtMs === null).length !==
          inbox.unread) ||
      inbox.items.some(
        (i) =>
          !sourceEventVisible(i, inbox.source, inbox.observedAtMs, input.days),
      ) ||
      !matchesNotificationEvents(inbox.items, inbox.source, inbox.observedAtMs)
    )
      return null;
    events.push(...inbox.items);
  }
  if (new Set(events.map((e) => e.id)).size !== events.length) return null;
  const items: Item[] = [
    ...events.map((event) => ({ kind: "source" as const, event })),
    ...goals.notices.map((notice) => ({ kind: "goal" as const, notice })),
  ];
  items.sort(order);
  const out = notificationOverviewOutput.safeParse({
    state: "overview",
    observedAtMs,
    sourceDays: input.days,
    sources: inboxes.map((i) => ({
      source: i.source,
      observedAtMs: i.observedAtMs,
      unread: i.unread,
      more: i.nextPage !== null,
    })),
    goals: { retentionDays: 366, total: goals.total, unread: goals.unread },
    items: items.slice(0, 20),
    truncated:
      items.length > 20 ||
      inboxes.some((i) => i.nextPage !== null) ||
      goals.total > 20,
  });
  return out.success ? out.data : null;
}
export function createPrivateNotificationOverview(store: Store) {
  const live = async (p: Permission) =>
    !p.signal.aborted && (await p.stillSignedIn()) && !p.signal.aborted;
  return async (
    actor: string,
    input: unknown,
    p: Permission,
    authorization: Authorization,
  ) => {
    const q = notificationOverviewInput.safeParse(input);
    if (!q.success) return null;
    try {
      if (!(await live(p))) return null;
      const r = await store.readNotificationOverview(
        actor,
        q.data,
        authorization,
      );
      if (!(await live(p))) return null;
      return projectNotificationOverview(r, q.data, Date.now());
    } catch {
      return null;
    }
  };
}
