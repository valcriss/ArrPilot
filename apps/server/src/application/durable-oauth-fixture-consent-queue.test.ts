import { expect, test, vi } from "vitest";
import { createBoundedFixtureConsentQueue } from "./durable-oauth-fixture-consent-queue.js";

test("bounded fixture queue serializes client checks and never retries a refused or failed operation", async () => {
  const queue = createBoundedFixtureConsentQueue(2);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = vi.fn(async () => {
    await wait;
    return "first";
  });
  const second = vi.fn(async () => {
    throw new Error("lease failure");
  });
  const overflow = vi.fn(() => "overflow");
  const a = queue.run(null, first);
  const b = queue.run(null, second);
  expect(await queue.run(null, overflow)).toBeNull();
  expect(first).toHaveBeenCalledOnce();
  expect(second).not.toHaveBeenCalled();
  release();
  expect(await a).toBe("first");
  expect(await b).toBeNull();
  expect(second).toHaveBeenCalledOnce();
  expect(overflow).not.toHaveBeenCalled();
  expect(await queue.run(null, () => "next")).toBe("next");
});

test("close refuses both queued and in-flight results and invalid capacities", async () => {
  for (const limit of [0, 33, 1.5, NaN])
    expect(() => createBoundedFixtureConsentQueue(limit)).toThrow();
  const queue = createBoundedFixtureConsentQueue();
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const running = queue.run(false, async () => {
    await wait;
    return true;
  });
  await Promise.resolve();
  const notCalled = vi.fn(() => true);
  const waiting = queue.run(false, notCalled);
  const closed = queue.close();
  let drained = false;
  void closed.then(() => {
    drained = true;
  });
  await Promise.resolve();
  expect(drained).toBe(false);
  release();
  await closed;
  expect(drained).toBe(true);
  expect(await running).toBe(false);
  expect(await waiting).toBe(false);
  expect(await queue.run(false, notCalled)).toBe(false);
  expect(notCalled).not.toHaveBeenCalled();
});
