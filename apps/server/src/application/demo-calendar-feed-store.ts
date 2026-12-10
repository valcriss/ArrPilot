import { demoCalendarKinds, demoSourceIdPattern } from "@arrpilot/core";
import { z } from "zod/v4";

export const maxDemoCalendarFeedClock = Date.UTC(9999, 0, 1);
export const demoCalendarFeedCapacity = 40;
export const demoCalendarFeedId = /^[a-f0-9]{32}$/u;
export const demoCalendarFeedSelectionSchema = z.strictObject({
  source: z.string().regex(demoSourceIdPattern).optional(),
  kind: z.enum(demoCalendarKinds).optional(),
  includeUnmonitored: z.boolean().optional(),
  horizonDays: z.union([
    z.literal(30),
    z.literal(90),
    z.literal(180),
    z.literal(365),
  ]),
  lifetimeDays: z.int().min(1).max(365),
});

const storedFeed = z.strictObject({
  id: z.string().regex(demoCalendarFeedId),
  owner: z.string().min(1).max(128),
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
  allowedSources: z.array(z.string().regex(demoSourceIdPattern)).min(1),
  selection: demoCalendarFeedSelectionSchema,
  expiresAt: z.int().min(1).max(maxDemoCalendarFeedClock),
});

export type DemoCalendarFeed = Readonly<z.infer<typeof storedFeed>>;

export function decodeDemoCalendarFeed(input: unknown): DemoCalendarFeed {
  const result = storedFeed.safeParse(input);
  if (!result.success) throw new Error("Invalid stored demo calendar feed");
  return result.data;
}

/** All operations advance a clock and purge expired rows before the callback.
 * The callback never awaits; the store commits its metadata changes before
 * returning. Only digests may be stored, never full credentials. */
export type DemoCalendarFeedStore = {
  transact<T>(
    raw: number,
    operation: (feeds: Map<string, DemoCalendarFeed>, at: number) => T,
  ): T;
};

export function isDemoCalendarFeedClock(raw: number) {
  return (
    Number.isSafeInteger(raw) && raw >= 0 && raw <= maxDemoCalendarFeedClock
  );
}

export function pruneDemoCalendarFeeds(
  feeds: Map<string, DemoCalendarFeed>,
  at: number,
) {
  for (const [id, feed] of feeds) if (feed.expiresAt <= at) feeds.delete(id);
}

export function createMemoryDemoCalendarFeedStore(): DemoCalendarFeedStore {
  let highWater = 0;
  let previous = new Map<string, DemoCalendarFeed>();
  return {
    transact(raw, operation) {
      if (!isDemoCalendarFeedClock(raw)) throw new Error("Invalid demo clock");
      const at = Math.max(highWater, raw);
      const feeds = new Map(previous);
      pruneDemoCalendarFeeds(feeds, at);
      const result = operation(feeds, at);
      previous = feeds;
      highWater = at;
      return result;
    },
  };
}
