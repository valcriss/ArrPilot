import { afterEach, expect, it, vi } from "vitest";
import { systemClock } from "./index.js";

afterEach(() => vi.useRealTimers());

it("returns the current instant and does not share the returned Date", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-29T00:55:00Z"));

  const first = systemClock.now();
  first.setFullYear(2000);
  expect(systemClock.now().toISOString()).toBe("2026-03-29T00:55:00.000Z");

  vi.advanceTimersByTime(600_000);
  expect(systemClock.now().toISOString()).toBe("2026-03-29T01:05:00.000Z");
});
