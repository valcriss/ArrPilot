import { createHash, randomBytes } from "node:crypto";
import {
  demoCalendarKinds,
  demoSourceIdPattern,
  filterDemoCalendar,
  readDemoCalendar,
  serializeDemoCalendarIcs,
  type DemoCalendar,
  type DemoCalendarKind,
} from "@arrpilot/core";
import { z } from "zod/v4";

const dayMs = 86_400_000;
const maxDemoClock = Date.UTC(9999, 0, 1);
const capacity = 40;
const ownerCapacity = 5;
const tokenShape = /^[A-Za-z0-9_-]{43}$/u;
const idShape = /^[a-f0-9]{32}$/u;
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
type Selection = z.infer<typeof demoCalendarFeedSelectionSchema>;
type Feed = {
  id: string;
  owner: string;
  digest: string;
  allowedSources: ReadonlySet<string>;
  selection: Selection;
  expiresAt: number;
};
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
function metadata({ id, selection, expiresAt }: Feed) {
  return { id, selection: { ...selection }, expiresAt };
}
function intersects(feed: Feed, report: DemoCalendar) {
  return report.sources.filter(({ id }) => feed.allowedSources.has(id));
}

/** In-memory demo only. A trusted caller supplies the verified owner for
 * issue/list/revoke; readCalendar rechecks account state and actual read grants
 * on every call. No transport, logs, network, or external calendar is wired. */
export function createDemoPrivateCalendarFeeds({
  readCalendar,
  clock = Date.now,
}: {
  readCalendar: Reader;
  clock?: () => number;
}) {
  const identities = new Map<string, Feed>();
  const credentials = new Map<string, Feed>();
  let highWater = 0;
  function drop(feed: Feed) {
    identities.delete(feed.id);
    credentials.delete(feed.digest);
  }
  function now() {
    const raw = clock();
    if (!Number.isSafeInteger(raw) || raw < 0 || raw > maxDemoClock)
      return null;
    highWater = Math.max(highWater, raw);
    for (const feed of identities.values())
      if (feed.expiresAt <= highWater) drop(feed);
    return highWater;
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
      if (!acceptedOwner(owner) || now() === null) return null;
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
      const at = now();
      if (
        at === null ||
        at + selection.lifetimeDays * dayMs > maxDemoClock ||
        identities.size >= capacity ||
        [...identities.values()].filter((feed) => feed.owner === owner)
          .length >= ownerCapacity
      )
        return null;
      const secret = randomBytes(32).toString("base64url");
      const digest = hash(secret);
      const id = randomBytes(16).toString("hex");
      if (credentials.has(digest) || identities.has(id)) return null;
      const feed = {
        id,
        owner,
        digest,
        selection,
        expiresAt: at + selection.lifetimeDays * dayMs,
        allowedSources: new Set(scoped.map(({ id }) => id)),
      };
      identities.set(id, feed);
      credentials.set(digest, feed);
      return { ...metadata(feed), secret };
    },
    async list(owner: string) {
      if (!acceptedOwner(owner) || now() === null) return [];
      const report = await observe(owner);
      if (report === null || now() === null) return [];
      return [...identities.values()]
        .filter(
          (feed) => feed.owner === owner && intersects(feed, report).length > 0,
        )
        .map(metadata);
    },
    revoke(owner: string, id: string) {
      if (!acceptedOwner(owner) || !idShape.test(id) || now() === null)
        return false;
      const feed = identities.get(id);
      if (feed?.owner !== owner) return false;
      drop(feed);
      return true;
    },
    async rotate(owner: string, id: string) {
      if (!acceptedOwner(owner) || !idShape.test(id) || now() === null)
        return null;
      const feed = identities.get(id);
      if (feed?.owner !== owner) return null;
      const report = await observe(owner);
      if (report === null || now() === null || identities.get(id) !== feed)
        return null;
      const sources = intersects(feed, report);
      if (
        sources.length === 0 ||
        sources.some(({ status }) => status !== "available")
      )
        return null;

      const secret = randomBytes(32).toString("base64url");
      const digest = hash(secret);
      if (credentials.has(digest)) return null;
      // Swap synchronously after revalidating the old generation. An in-flight
      // render or another concurrent rotation still holds the old object.
      const replacement = { ...feed, digest };
      credentials.delete(feed.digest);
      credentials.set(digest, replacement);
      identities.set(id, replacement);
      return { ...metadata(replacement), secret };
    },
    async render(secret: string) {
      if (
        typeof secret !== "string" ||
        !tokenShape.test(secret) ||
        now() === null
      )
        return null;
      const digest = hash(secret);
      const feed = credentials.get(digest);
      if (feed === undefined) return null;
      const report = await observe(feed.owner);
      const at = now();
      // Recheck identity after awaiting: removal or expiry while resolving
      // account rights must not authorize this in-flight read.
      if (report === null || at === null || credentials.get(digest) !== feed)
        return null;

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
