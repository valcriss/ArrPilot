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
  const schedule = () => {
    if (controller.signal.aborted) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (controller.signal.aborted) return;
      pending = Promise.resolve()
        .then(() => cycle(controller.signal))
        .then(
          () => undefined,
          () => undefined,
        )
        .finally(() => {
          pending = undefined;
          schedule();
        });
    }, intervalMs);
    timer.unref();
  };
  schedule();
  return {
    available: () => !controller.signal.aborted,
    async close() {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      await pending;
    },
  };
}
