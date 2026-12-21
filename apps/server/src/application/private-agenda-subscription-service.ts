import { createHash, randomBytes } from "node:crypto";
import {
  createMemoryPrivateAgendaSubscriptionStore,
  idPattern,
  isPrivateAgendaSubscriptionTime,
  privateAgendaSubscriptionCapacity as capacity,
  privateAgendaSubscriptionMaxTime as maxTime,
  privateAgendaSubscriptionSelection as selection,
  type PrivateAgendaSubscriptionRecord as Record,
  type PrivateAgendaSubscriptionSelection as Selection,
  type PrivateAgendaSubscriptionStore,
} from "./private-agenda-subscription-store.js";

const dayMs = 86_400_000;
const ownerCapacity = 5;
const secretPattern = /^[A-Za-z0-9_-]{43}$/u;

function digest(secret: string) {
  return createHash("sha256").update(secret, "ascii").digest("hex");
}

function metadata({ id, selection, expiresAt }: Record) {
  return { id, selection: { ...selection }, expiresAt };
}

/** Internal in-memory rehearsal; the trusted caller supplies verified owners.
 * Defaults to memory; no URL, HTTP handler, log or permission is created. */
export function createPrivateAgendaSubscriptionService<Calendar>({
  ownerAllowed,
  readCalendar,
  clock = Date.now,
  store = createMemoryPrivateAgendaSubscriptionStore(),
}: Readonly<{
  ownerAllowed: (owner: string, selection: Selection) => Promise<boolean>;
  readCalendar: (
    owner: string,
    selection: Selection,
    signal: AbortSignal,
    asOf: Date,
  ) => Promise<Calendar | null>;
  clock?: () => number;
  store?: PrivateAgendaSubscriptionStore;
}>) {
  const inFlight = new Map<string, Set<AbortController>>();
  function transact<T>(
    operation: (feeds: Map<string, Record>, at: number) => T,
  ): T | null {
    const raw = clock();
    try {
      return isPrivateAgendaSubscriptionTime(raw)
        ? store.transact(raw, operation)
        : null;
    } catch {
      return null;
    }
  }
  function abortLocal(feed: Record) {
    for (const controller of inFlight.get(feed.digest) ?? [])
      controller.abort();
  }
  async function allowed(owner: string, input: Selection) {
    try {
      return (await ownerAllowed(owner, { ...input })) === true;
    } catch {
      return false;
    }
  }
  function newSecret(feeds: ReadonlyMap<string, Record>) {
    const secret = randomBytes(32).toString("base64url");
    const hash = digest(secret);
    return [...feeds.values()].some((feed) => feed.digest === hash)
      ? null
      : { secret, digest: hash };
  }
  function owns(owner: string, id: string) {
    if (typeof id !== "string" || !idPattern.test(id)) return null;
    return transact((feeds) => {
      const feed = feeds.get(id);
      return feed?.owner === owner ? feed : null;
    });
  }
  function current(feed: Record) {
    return transact((feeds, time) =>
      feeds.get(feed.id)?.digest === feed.digest ? time : null,
    );
  }
  return {
    async issue(owner: string, request: unknown) {
      if (typeof owner !== "string" || owner.length < 1 || owner.length > 128)
        return null;
      const parsed = selection.safeParse(request);
      if (!parsed.success || !(await allowed(owner, parsed.data))) return null;
      return transact((feeds, time) => {
        if (
          time + parsed.data.lifetimeDays * dayMs > maxTime ||
          feeds.size >= capacity ||
          [...feeds.values()].filter((feed) => feed.owner === owner).length >=
            ownerCapacity
        )
          return null;
        const key = newSecret(feeds);
        const id = randomBytes(16).toString("hex");
        if (key === null || feeds.has(id)) return null;
        const feed = {
          id,
          owner,
          selection: parsed.data,
          expiresAt: time + parsed.data.lifetimeDays * dayMs,
          digest: key.digest,
        };
        feeds.set(id, feed);
        return { ...metadata(feed), secret: key.secret };
      });
    },
    async list(owner: string) {
      const own = transact((feeds) =>
        [...feeds.values()].filter((feed) => feed.owner === owner),
      );
      if (own === null) return [];
      const visible: Record[] = [];
      for (const feed of own)
        if (await allowed(owner, feed.selection)) visible.push(feed);
      return (
        transact((feeds) =>
          visible
            .filter((feed) => feeds.get(feed.id)?.digest === feed.digest)
            .map(metadata),
        ) ?? []
      );
    },
    revoke(owner: string, id: string) {
      if (typeof id !== "string" || !idPattern.test(id)) return false;
      const feed = transact((feeds) => {
        const candidate = feeds.get(id);
        if (!candidate || candidate.owner !== owner) return null;
        feeds.delete(id);
        return candidate;
      });
      if (feed === null) return false;
      abortLocal(feed);
      return true;
    },
    async rotate(owner: string, id: string) {
      const feed = owns(owner, id);
      if (feed === null || !(await allowed(owner, feed.selection))) return null;
      const replacement = transact((feeds) => {
        if (feeds.get(id)?.digest !== feed.digest) return null;
        const key = newSecret(feeds);
        if (key === null) return null;
        const next = { ...feed, digest: key.digest };
        feeds.set(id, next);
        return { ...metadata(next), secret: key.secret };
      });
      if (replacement !== null) abortLocal(feed);
      return replacement;
    },
    async render(secret: string) {
      if (typeof secret !== "string" || !secretPattern.test(secret))
        return null;
      const hash = digest(secret);
      const feed = transact(
        (feeds) =>
          [...feeds.values()].find((item) => item.digest === hash) ?? null,
      );
      if (feed === null || !(await allowed(feed.owner, feed.selection)))
        return null;
      const time = current(feed);
      if (time === null) return null;
      const controller = new AbortController();
      const active = inFlight.get(hash) ?? new Set<AbortController>();
      active.add(controller);
      inFlight.set(hash, active);
      try {
        const calendar = await readCalendar(
          feed.owner,
          { ...feed.selection },
          controller.signal,
          new Date(time),
        );
        if (
          calendar === null ||
          controller.signal.aborted ||
          current(feed) === null ||
          !(await allowed(feed.owner, feed.selection)) ||
          current(feed) === null
        )
          return null;
        return calendar;
      } catch {
        return null;
      } finally {
        active.delete(controller);
        if (active.size === 0) inFlight.delete(hash);
      }
    },
  };
}
