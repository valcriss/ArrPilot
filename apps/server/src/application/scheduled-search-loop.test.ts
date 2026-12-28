import { expect, test, vi } from "vitest";
import { startSchedulerLoop } from "./scheduled-search-loop.js";
test("no catch-up or overlap, stop aborts and waits for current cycle before lease release", async () => {
  vi.useFakeTimers();
  let release: () => void = () => {};
  const cycle = vi.fn(
    async (signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        signal.throwIfAborted();
        release = resolve;
      }),
  );
  const runtime = startSchedulerLoop(cycle, 1000);
  try {
    expect(runtime.available()).toBe(true);
    expect(runtime.snapshot()).toMatchObject({
      installed: true,
      running: false,
      lastOutcome: null,
      nextDueAtMs: expect.any(Number),
    });
    expect(cycle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(cycle).toHaveBeenCalledTimes(1);
    expect(runtime.snapshot()).toMatchObject({
      running: true,
      nextDueAtMs: null,
    });
    await vi.advanceTimersByTimeAsync(10000);
    expect(cycle).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(runtime.snapshot()).toMatchObject({
      running: false,
      lastOutcome: "callback-returned",
      lastDurationMs: expect.any(Number),
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(cycle).toHaveBeenCalledTimes(2);
    let stopped = false;
    const close = runtime.close().then(() => {
      stopped = true;
    });
    expect(runtime.available()).toBe(false);
    expect(cycle.mock.calls[1]?.[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(stopped).toBe(false);
    release();
    await close;
    await vi.advanceTimersByTimeAsync(10000);
    expect(cycle).toHaveBeenCalledTimes(2);
  } finally {
    release();
    await runtime.close();
    vi.useRealTimers();
  }
});
