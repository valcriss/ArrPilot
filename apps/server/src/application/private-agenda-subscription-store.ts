import { z } from "zod";
import type { AgendaSubscriptionHorizon } from "./private-agenda-subscription.js";

export const privateAgendaSubscriptionMaxTime = Date.UTC(9999, 0, 1);
export const privateAgendaSubscriptionCapacity = 40;
export const idPattern = /^[a-f0-9]{32}$/u;
const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const privateAgendaSubscriptionSelection = z
  .strictObject({
    sonarr: sourceId,
    radarr: sourceId,
    horizon: z.literal([
      30, 90, 180, 365,
    ] satisfies AgendaSubscriptionHorizon[]),
    lifetimeDays: z.int().min(1).max(365),
    includeUnmonitored: z.boolean().default(false),
  })
  .refine(({ sonarr, radarr }) => sonarr !== radarr);

export type PrivateAgendaSubscriptionSelection = Readonly<
  z.infer<typeof privateAgendaSubscriptionSelection>
>;
export type PrivateAgendaSubscriptionRecord = Readonly<{
  id: string;
  owner: string;
  selection: PrivateAgendaSubscriptionSelection;
  expiresAt: number;
  digest: string;
}>;

const record = z.strictObject({
  id: z.string().regex(idPattern),
  owner: z.string().min(1).max(128),
  selection: privateAgendaSubscriptionSelection,
  expiresAt: z.int().positive().max(privateAgendaSubscriptionMaxTime),
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
});

export function decodePrivateAgendaSubscription(
  input: unknown,
): PrivateAgendaSubscriptionRecord {
  const result = record.safeParse(input);
  if (!result.success)
    throw new Error("Invalid private agenda subscription record");
  return result.data;
}

export type PrivateAgendaSubscriptionStore = Readonly<{
  transact<T>(
    raw: number,
    operation: (
      feeds: Map<string, PrivateAgendaSubscriptionRecord>,
      at: number,
    ) => T,
  ): T;
}>;

export function isPrivateAgendaSubscriptionTime(raw: number) {
  return (
    Number.isSafeInteger(raw) &&
    raw >= 0 &&
    raw <= privateAgendaSubscriptionMaxTime
  );
}

export function prunePrivateAgendaSubscriptions(
  feeds: Map<string, PrivateAgendaSubscriptionRecord>,
  at: number,
) {
  for (const [id, feed] of feeds) if (feed.expiresAt <= at) feeds.delete(id);
}

export function createMemoryPrivateAgendaSubscriptionStore(): PrivateAgendaSubscriptionStore {
  let highWater = 0;
  let previous = new Map<string, PrivateAgendaSubscriptionRecord>();
  return {
    transact(raw, operation) {
      if (!isPrivateAgendaSubscriptionTime(raw))
        throw new Error("Invalid subscription clock");
      const at = Math.max(highWater, raw);
      const feeds = new Map(previous);
      prunePrivateAgendaSubscriptions(feeds, at);
      const result = operation(feeds, at);
      if (feeds.size > privateAgendaSubscriptionCapacity)
        throw new Error("Subscription capacity exceeded");
      previous = feeds;
      highWater = at;
      return result;
    },
  };
}
