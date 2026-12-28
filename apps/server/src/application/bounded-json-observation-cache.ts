import { Buffer } from "node:buffer";

type Entry = Readonly<{
  json: string;
  bytes: number;
  observedAt: string;
  expiresAt: number;
}>;
export type ObservationRead<T> = Readonly<{
  value: T;
  observedAt: string;
  reuse: "fresh" | "cached" | "coalesced";
}>;

/** Bounded memory-only TTL/LRU for projected JSON observations. It grants no
 * rights: callers must authorize before access and revalidate before return.
 * Keys must be opaque scoped digests. Expiration is absolute, not sliding.
 * In-flight entries have a separate fixed limit, even across invalidations. */
export function createBoundedJsonObservationCache<T>({
  maxEntries,
  maxBytes,
  maxEntryBytes,
  maxPending,
  ttlMs,
  clock = () => performance.now(),
  wallClock = Date.now,
}: Readonly<{
  maxEntries: number;
  maxBytes: number;
  maxEntryBytes: number;
  maxPending: number;
  ttlMs: number;
  clock?: () => number;
  wallClock?: () => number;
}>) {
  if (
    ![maxEntries, maxBytes, maxEntryBytes, maxPending, ttlMs].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    maxEntryBytes > maxBytes
  )
    throw new RangeError("Invalid observation cache bounds");
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<ObservationRead<T> | null>>();
  let bytes = 0,
    inFlight = 0,
    epoch = Symbol(),
    highWater = 0;
  const now = () => {
    const value = clock();
    if (!Number.isFinite(value) || value < 0)
      throw new RangeError("Invalid observation cache clock");
    highWater = Math.max(highWater, value);
    return highWater;
  };
  function remove(key: string) {
    const old = entries.get(key);
    if (old) {
      bytes -= old.bytes;
      entries.delete(key);
    }
  }
  function sweep(time: number) {
    for (const [key, entry] of entries)
      if (entry.expiresAt <= time) remove(key);
  }
  function save(key: string, value: T, observedAt: string, time: number) {
    const json = JSON.stringify(value);
    if (json === undefined) return;
    const size = Buffer.byteLength(json);
    if (size > maxEntryBytes) return;
    remove(key);
    while (entries.size >= maxEntries || bytes + size > maxBytes) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) return;
      remove(oldest);
    }
    entries.set(key, {
      json,
      bytes: size,
      observedAt,
      expiresAt: time + ttlMs,
    });
    bytes += size;
  }
  return {
    invalidate() {
      epoch = Symbol();
      entries.clear();
      bytes = 0;
      // In-flight reads may finish for their original caller, but cannot
      // populate this generation or be joined by a new caller.
      pending.clear();
    },
    epoch: () => epoch,
    async read(
      key: string,
      load: () => Promise<T>,
      cacheable: (value: T) => boolean,
    ): Promise<ObservationRead<T> | null> {
      if (!/^[a-f0-9]{64}$/u.test(key))
        throw new Error("Opaque observation key required");
      const generation = epoch;
      const time = now();
      sweep(time);
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit); // LRU, no TTL extension
        return {
          value: JSON.parse(hit.json) as T,
          observedAt: hit.observedAt,
          reuse: "cached",
        };
      }
      const joined = pending.get(key);
      if (joined) {
        const result = await joined;
        return result && generation === epoch
          ? {
              value: structuredClone(result.value),
              observedAt: result.observedAt,
              reuse: "coalesced",
            }
          : null;
      }
      if (inFlight >= maxPending) return null;
      inFlight++;
      const running = (async (): Promise<ObservationRead<T> | null> => {
        try {
          const value = await load();
          if (generation !== epoch) return null;
          const observedAt = new Date(wallClock()).toISOString();
          const complete = now();
          if (cacheable(value)) save(key, value, observedAt, complete);
          return { value: structuredClone(value), observedAt, reuse: "fresh" };
        } catch {
          return null;
        }
      })();
      pending.set(key, running);
      try {
        const value = await running;
        return generation === epoch ? value : null;
      } finally {
        if (pending.get(key) === running) pending.delete(key);
        inFlight--;
      }
    },
    stats() {
      sweep(now());
      return { entries: entries.size, bytes, inFlight };
    },
  };
}
