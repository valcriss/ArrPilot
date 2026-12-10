import { createHash, randomBytes } from "node:crypto";
import {
  filterDemoCalendar,
  readDemoCalendar,
  serializeDemoCalendarIcs,
  type DemoCalendar,
  type DemoCalendarKind,
} from "@arrpilot/core";

import {
  createMemoryDemoCalendarFeedStore,
  demoCalendarFeedCapacity,
  demoCalendarFeedId,
  demoCalendarFeedSelectionSchema,
  isDemoCalendarFeedClock,
  maxDemoCalendarFeedClock,
  type DemoCalendarFeed,
  type DemoCalendarFeedStore,
} from "./demo-calendar-feed-store.js";
export { demoCalendarFeedSelectionSchema } from "./demo-calendar-feed-store.js";

const dayMs = 86_400_000;
const ownerCapacity = 5;
const tokenShape = /^[A-Za-z0-9_-]{43}$/u;

type Reader = (
  verifiedOwner: string,
) => Promise<DemoCalendar | null> | DemoCalendar | null;
const labels: Readonly<Record<DemoCalendarKind, string>> = {
  broadcast: "Broadcast",
  theatrical: "Theatrical release",
  digital: "Digital release",
  physical: "Physical release",
  "release-unknown": "Release type unobserved",
};

function hash(secret: string) {
  return createHash("sha256").update(secret, "ascii").digest("hex");
}
function acceptedOwner(owner: string) {
  return typeof owner === "string" && owner.length >= 1 && owner.length <= 128;
}
function metadata({ id, selection, expiresAt }: DemoCalendarFeed) {
  return { id, selection: { ...selection }, expiresAt };
}
function intersects(feed: DemoCalendarFeed, report: DemoCalendar) {
  return report.sources.filter(({ id }) => feed.allowedSources.includes(id));
}

function byDigest(
  feeds: ReadonlyMap<string, DemoCalendarFeed>,
  digest: string,
) {
  return [...feeds.values()].find((feed) => feed.digest === digest);
}

/** Fixture-only capability service. The default store is ephemeral.
 * A trusted caller supplies the verified owner for management operations;
 * readCalendar rechecks account state and actual read grants on every call. */
export function createDemoPrivateCalendarFeeds({
  readCalendar,
  clock = Date.now,
  store = createMemoryDemoCalendarFeedStore(),
}: {
  readCalendar: Reader;
  clock?: () => number;
  store?: DemoCalendarFeedStore;
}) {
  function transact<T>(
    operation: (feeds: Map<string, DemoCalendarFeed>, at: number) => T,
  ): T | null {
    const raw = clock();
    return isDemoCalendarFeedClock(raw) ? store.transact(raw, operation) : null;
  }
  async function observe(owner: string) {
    try {
      return readDemoCalendar(await readCalendar(owner));
    } catch {
      return null;
    }
  }
  return {
    async issue(owner: string, input: unknown) {
      if (!acceptedOwner(owner) || transact(() => true) === null) return null;
      const parsed = demoCalendarFeedSelectionSchema.safeParse(input);
      if (!parsed.success) return null;
      const selection = parsed.data;
      const report = await observe(owner);
      if (report === null) return null;
      const scoped = filterDemoCalendar(report, selection).sources;
      if (
        scoped.length === 0 ||
        scoped.some(({ status }) => status !== "available")
      )
        return null;
      return transact((feeds, at) => {
        if (
          at + selection.lifetimeDays * dayMs > maxDemoCalendarFeedClock ||
          feeds.size >= demoCalendarFeedCapacity ||
          [...feeds.values()].filter((feed) => feed.owner === owner).length >=
            ownerCapacity
        )
          return null;
        const secret = randomBytes(32).toString("base64url");
        const digest = hash(secret);
        const id = randomBytes(16).toString("hex");
        if (byDigest(feeds, digest) !== undefined || feeds.has(id)) return null;
        const feed = {
          id,
          owner,
          digest,
          selection,
          expiresAt: at + selection.lifetimeDays * dayMs,
          allowedSources: scoped.map(({ id }) => id),
        };
        feeds.set(id, feed);
        return { ...metadata(feed), secret };
      });
    },
    async list(owner: string) {
      if (!acceptedOwner(owner) || transact(() => true) === null) return [];
      const report = await observe(owner);
      if (report === null) return [];
      return (
        transact((feeds) =>
          [...feeds.values()]
            .filter(
              (feed) =>
                feed.owner === owner && intersects(feed, report).length > 0,
            )
            .map(metadata),
        ) ?? []
      );
    },
    revoke(owner: string, id: string) {
      if (!acceptedOwner(owner) || !demoCalendarFeedId.test(id)) return false;
      return (
        transact((feeds) => {
          if (feeds.get(id)?.owner !== owner) return false;
          return feeds.delete(id);
        }) ?? false
      );
    },
    async rotate(owner: string, id: string) {
      if (!acceptedOwner(owner) || !demoCalendarFeedId.test(id)) return null;
      const feed = transact((feeds) => feeds.get(id));
      if (feed?.owner !== owner) return null;
      const report = await observe(owner);
      if (report === null) return null;
      return transact((feeds) => {
        // Compare stored generations, even when reloaded on another connection.
        if (feeds.get(id)?.digest !== feed.digest) return null;
        const sources = intersects(feed, report);
        if (
          sources.length === 0 ||
          sources.some(({ status }) => status !== "available")
        )
          return null;
        const secret = randomBytes(32).toString("base64url");
        const digest = hash(secret);
        if (byDigest(feeds, digest) !== undefined) return null;
        const replacement = { ...feed, digest };
        feeds.set(id, replacement);
        return { ...metadata(replacement), secret };
      });
    },
    async render(secret: string) {
      if (typeof secret !== "string" || !tokenShape.test(secret)) return null;
      const digest = hash(secret);
      const feed = transact((feeds) => byDigest(feeds, digest));
      if (feed == null) return null;
      const report = await observe(feed.owner);
      // Revocation or replacement while the rights read is pending must fail closed.
      const at = transact((feeds, now) =>
        feeds.get(feed.id)?.digest === digest ? now : null,
      );
      if (report === null || at === null) return null;

      const sources = intersects(feed, report);
      // Do not turn an outage or zero surviving grants into an empty calendar
      // that a client could treat as deleting its previously synced events.
      if (
        sources.length === 0 ||
        sources.some(({ status }) => status !== "available")
      )
        return null;
      const visible = new Set(sources.map(({ id }) => id));
      const from = report.asOf;
      const endDay = new Date(
        Date.parse(from) + (feed.selection.horizonDays - 1) * dayMs,
      ).toISOString();
      if (endDay.startsWith("+")) return null;
      const scoped = {
        asOf: from,
        sources,
        events: report.events.flatMap((event) => {
          const copies = event.copies.filter(({ source }) =>
            visible.has(source),
          );
          return copies.length === 0 ? [] : [{ ...event, copies }];
        }),
      };
      const selection = filterDemoCalendar(scoped, {
        ...feed.selection,
        from,
        to: endDay.slice(0, 10),
      });
      return serializeDemoCalendarIcs(
        selection,
        new Date(at).toISOString(),
        labels,
        { allowEmpty: true },
      );
    },
  };
}
