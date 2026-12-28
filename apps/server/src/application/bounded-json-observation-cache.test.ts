import { expect, test, vi } from "vitest";
import { createBoundedJsonObservationCache } from "./bounded-json-observation-cache.js";
const one = "a".repeat(64),
  two = "b".repeat(64),
  three = "c".repeat(64);
function fixture() {
  let time = 0;
  const cache = createBoundedJsonObservationCache<{ number: number } | null>({
    maxEntries: 2,
    maxBytes: 64,
    maxEntryBytes: 32,
    maxPending: 2,
    ttlMs: 100,
    clock: () => time,
    wallClock: () => time,
  });
  const cacheable = (value: { number: number } | null) => value !== null;
  const loader = vi.fn(async () => ({ number: 1 }));
  return {
    cache,
    cacheable,
    loader,
    setTime: (t: number) => {
      time = t;
    },
  };
}
test("absolute TTL, true LRU, detached JSON, opaque keys and monotonic rollback", async () => {
  const f = fixture();
  const first = await f.cache.read(one, f.loader, f.cacheable);
  expect(first).toMatchObject({
    reuse: "fresh",
    value: { number: 1 },
    observedAt: "1970-01-01T00:00:00.000Z",
  });
  if (first?.value) first.value.number = 99;
  f.setTime(30);
  await f.cache.read(two, f.loader, f.cacheable);
  f.setTime(50);
  expect(await f.cache.read(one, f.loader, f.cacheable)).toMatchObject({
    reuse: "cached",
    value: { number: 1 },
    observedAt: first?.observedAt,
  });
  expect(f.loader).toHaveBeenCalledTimes(2);
  await f.cache.read(three, f.loader, f.cacheable); // evicts the least recently read: two
  expect(await f.cache.read(two, f.loader, f.cacheable)).toMatchObject({
    reuse: "fresh",
  });
  expect(f.cache.stats().entries).toBe(2);
  f.setTime(100);
  expect(await f.cache.read(one, f.loader, f.cacheable)).toMatchObject({
    reuse: "fresh",
  });
  f.setTime(99); // rollback cannot extend a prior TTL
  expect(f.cache.stats().entries).toBeLessThanOrEqual(2);
  await expect(
    f.cache.read("raw-account", f.loader, f.cacheable),
  ).rejects.toThrow();
});
test("TTL does not extend on hit and a rollback cannot resurrect an expired entry", async () => {
  const f = fixture();
  await f.cache.read(one, f.loader, f.cacheable);
  f.setTime(99);
  expect(await f.cache.read(one, f.loader, f.cacheable)).toMatchObject({
    reuse: "cached",
  });
  f.setTime(100);
  expect(f.cache.stats().entries).toBe(0);
  f.setTime(1);
  expect(f.cache.stats().entries).toBe(0);
  expect(await f.cache.read(one, f.loader, f.cacheable)).toMatchObject({
    reuse: "fresh",
  });
  expect(f.loader).toHaveBeenCalledTimes(2);
});

test("byte bounds and entries too large, unavailable and rejected loaders never cached", async () => {
  expect(() =>
    createBoundedJsonObservationCache({
      maxEntries: 1,
      maxBytes: 1,
      maxEntryBytes: 2,
      maxPending: 1,
      ttlMs: 1,
    }),
  ).toThrow();
  const c = createBoundedJsonObservationCache<unknown>({
    maxEntries: 5,
    maxBytes: 24,
    maxEntryBytes: 16,
    maxPending: 1,
    ttlMs: 100,
  });
  const load = vi.fn(async () => ({ text: "x".repeat(99) }));
  expect(await c.read(one, load, () => true)).toMatchObject({ reuse: "fresh" });
  expect(await c.read(one, load, () => true)).toMatchObject({ reuse: "fresh" });
  expect(c.stats()).toMatchObject({ entries: 0, bytes: 0 });
  await c.read(
    one,
    async () => ({ a: "12345" }),
    () => true,
  );
  await c.read(
    two,
    async () => ({ a: "67890" }),
    () => true,
  );
  expect(c.stats().bytes).toBeLessThanOrEqual(24);
  expect(c.stats().entries).toBe(1);
  const failure = vi.fn(async () => null);
  await c.read(three, failure, () => false);
  await c.read(three, failure, () => false);
  expect(failure).toHaveBeenCalledTimes(2);
  expect(
    await c.read(
      three,
      async () => {
        throw Error("unavailable");
      },
      () => true,
    ),
  ).toBeNull();
});
test("coalesces exact pending key but never repopulates after invalidation or exceeds pending budget", async () => {
  const f = fixture();
  let resolve!: (v: { number: number }) => void;
  const load = vi.fn(
    () =>
      new Promise<{ number: number }>((r) => {
        resolve = r;
      }),
  );
  const first = f.cache.read(one, load, f.cacheable),
    joined = f.cache.read(one, load, f.cacheable);
  expect(load).toHaveBeenCalledTimes(1);
  resolve({ number: 2 });
  const [a, b] = await Promise.all([first, joined]);
  expect(a).toMatchObject({ reuse: "fresh", value: { number: 2 } });
  expect(b).toMatchObject({ reuse: "coalesced", value: { number: 2 } });
  if (a?.value) a.value.number = 9;
  expect(b?.value).toEqual({ number: 2 });
  let r1!: (v: { number: number }) => void,
    r2!: (v: { number: number }) => void;
  const stale = f.cache.read(
    two,
    () =>
      new Promise((r) => {
        r1 = r;
      }),
    f.cacheable,
  );
  const staleJoin = f.cache.read(two, load, f.cacheable);
  const other = f.cache.read(
    three,
    () =>
      new Promise((r) => {
        r2 = r;
      }),
    f.cacheable,
  );
  const original = f.cache.epoch();
  f.cache.invalidate();
  expect(f.cache.epoch()).not.toBe(original);
  expect(await f.cache.read(one, f.loader, f.cacheable)).toBeNull(); // old generation still counts inflight
  r1({ number: 3 });
  r2({ number: 4 });
  expect(await stale).toBeNull();
  expect(await staleJoin).toBeNull();
  expect(await other).toBeNull();
  expect(f.cache.stats()).toMatchObject({ entries: 0, bytes: 0, inFlight: 0 });
  expect(await f.cache.read(two, f.loader, f.cacheable)).toMatchObject({
    reuse: "fresh",
  });
});
