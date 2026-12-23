/** One serialized bounded review per interval; no catch-up burst, and no
 * further work after stop. Call close before releasing the SQLite lease. */
export function startSchedulerLoop(
  cycle: (signal: AbortSignal) => Promise<unknown>,
  intervalMs = 30000,
) {
  if (
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1000 ||
    intervalMs > 60000
  )
    throw Error("SCHEDULER_INTERVAL");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined,
    pending: Promise<void> | undefined;
  let lastStartedAtMs: number | null = null,
    lastFinishedAtMs: number | null = null,
    lastDurationMs: number | null = null,
    nextDueAtMs: number | null = null,
    lastOutcome: "callback-returned" | "callback-threw" | null = null;
  const schedule = () => {
    if (controller.signal.aborted) return;
    nextDueAtMs = Date.now() + intervalMs;
    timer = setTimeout(() => {
      timer = undefined;
      nextDueAtMs = null;
      if (controller.signal.aborted) return;
      const began = performance.now();
      lastStartedAtMs = Date.now();
      pending = Promise.resolve()
        .then(() => cycle(controller.signal))
        .then(
          () => {
            lastOutcome = "callback-returned";
          },
          () => {
            lastOutcome = "callback-threw";
          },
        )
        .finally(() => {
          lastFinishedAtMs = Date.now();
          lastDurationMs = Math.max(0, Math.round(performance.now() - began));
          pending = undefined;
          schedule();
        });
    }, intervalMs);
    timer.unref();
  };
  schedule();
  return {
    available: () => !controller.signal.aborted,
    snapshot: () => ({
      installed: !controller.signal.aborted,
      running: pending !== undefined,
      lastStartedAtMs,
      lastFinishedAtMs,
      lastDurationMs,
      lastOutcome,
      nextDueAtMs,
    }),
    async close() {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      nextDueAtMs = null;
      await pending;
    },
  };
}
