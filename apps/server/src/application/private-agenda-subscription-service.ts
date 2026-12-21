import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { AgendaSubscriptionHorizon } from "./private-agenda-subscription.js";

const dayMs = 86_400_000;
const maxTime = Date.UTC(9999, 0, 1);
const capacity = 40;
const ownerCapacity = 5;
const idPattern = /^[a-f0-9]{32}$/u;
const secretPattern = /^[A-Za-z0-9_-]{43}$/u;
const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const selection = z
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

type Selection = Readonly<z.infer<typeof selection>>;
type Record = Readonly<{
  id: string;
  owner: string;
  selection: Selection;
  expiresAt: number;
  digest: string;
  lifecycle: AbortController;
}>;

function digest(secret: string) {
  return createHash("sha256").update(secret, "ascii").digest("hex");
}

function metadata({ id, selection, expiresAt }: Record) {
  return { id, selection: { ...selection }, expiresAt };
}

/** Internal in-memory rehearsal; the trusted caller supplies verified owners.
 * No URL, HTTP handler, log, persistence or account permission is created. */
export function createPrivateAgendaSubscriptionService<Calendar>({
  ownerAllowed,
  readCalendar,
  clock = Date.now,
}: Readonly<{
  ownerAllowed: (owner: string, selection: Selection) => Promise<boolean>;
  readCalendar: (
    owner: string,
    selection: Selection,
    signal: AbortSignal,
    asOf: Date,
  ) => Promise<Calendar | null>;
  clock?: () => number;
}>) {
  const feeds = new Map<string, Record>();
  let highWater = 0;
  function checkedTime() {
    const now = clock();
    if (!Number.isSafeInteger(now) || now < 0 || now > maxTime) return null;
    highWater = Math.max(highWater, now);
    for (const [id, feed] of feeds) {
      if (feed.expiresAt <= highWater) {
        feeds.delete(id);
        feed.lifecycle.abort();
      }
    }
    return highWater;
  }
  async function allowed(owner: string, input: Selection) {
    try {
      return (await ownerAllowed(owner, { ...input })) === true;
    } catch {
      return false;
    }
  }
  function newSecret() {
    const secret = randomBytes(32).toString("base64url");
    const hash = digest(secret);
    return [...feeds.values()].some((feed) => feed.digest === hash)
      ? null
      : { secret, digest: hash };
  }
  function owns(owner: string, id: string) {
    if (typeof id !== "string" || !idPattern.test(id) || checkedTime() === null)
      return undefined;
    const feed = feeds.get(id);
    return feed?.owner === owner ? feed : undefined;
  }
  function current(feed: Record) {
    return checkedTime() !== null && feeds.get(feed.id) === feed;
  }
  return {
    async issue(owner: string, request: unknown) {
      if (typeof owner !== "string" || owner.length < 1 || owner.length > 128)
        return null;
      const parsed = selection.safeParse(request);
      if (
        !parsed.success ||
        checkedTime() === null ||
        !(await allowed(owner, parsed.data))
      )
        return null;
      const time = checkedTime();
      if (
        time === null ||
        time + parsed.data.lifetimeDays * dayMs > maxTime ||
        feeds.size >= capacity ||
        [...feeds.values()].filter((feed) => feed.owner === owner).length >=
          ownerCapacity
      )
        return null;
      const key = newSecret();
      const id = randomBytes(16).toString("hex");
      if (key === null || feeds.has(id)) return null;
      const feed = {
        id,
        owner,
        selection: parsed.data,
        expiresAt: time + parsed.data.lifetimeDays * dayMs,
        digest: key.digest,
        lifecycle: new AbortController(),
      };
      feeds.set(id, feed);
      return { ...metadata(feed), secret: key.secret };
    },
    async list(owner: string) {
      if (checkedTime() === null) return [];
      const own = [...feeds.values()].filter((feed) => feed.owner === owner);
      const visible: ReturnType<typeof metadata>[] = [];
      for (const feed of own) {
        if ((await allowed(owner, feed.selection)) && current(feed)) {
          visible.push(metadata(feed));
        }
      }
      return visible;
    },
    revoke(owner: string, id: string) {
      const feed = owns(owner, id);
      if (!feed) return false;
      feeds.delete(id);
      feed.lifecycle.abort();
      return true;
    },
    async rotate(owner: string, id: string) {
      const feed = owns(owner, id);
      if (!feed || !(await allowed(owner, feed.selection)) || !current(feed))
        return null;
      const key = newSecret();
      if (key === null) return null;
      const next = {
        ...feed,
        digest: key.digest,
        lifecycle: new AbortController(),
      };
      feeds.set(id, next);
      feed.lifecycle.abort();
      return { ...metadata(next), secret: key.secret };
    },
    async render(secret: string) {
      if (
        typeof secret !== "string" ||
        !secretPattern.test(secret) ||
        checkedTime() === null
      )
        return null;
      const hash = digest(secret);
      const feed = [...feeds.values()].find((item) => item.digest === hash);
      if (
        !feed ||
        !(await allowed(feed.owner, feed.selection)) ||
        !current(feed)
      )
        return null;
      try {
        const calendar = await readCalendar(
          feed.owner,
          { ...feed.selection },
          feed.lifecycle.signal,
          new Date(highWater),
        );
        if (
          calendar === null ||
          !current(feed) ||
          !(await allowed(feed.owner, feed.selection)) ||
          !current(feed)
        )
          return null;
        return calendar;
      } catch {
        return null;
      }
    },
  };
}
