/** One bounded, actor-scoped permit pool for the local private MCP listener.
 * Existing interactive operations retain their immediate admission policy;
 * the catalogue may wait in a small FIFO, subject to its request deadline.
 * No authorization is granted here: queued callers must revalidate their
 * exact live consent before any source read. */
export function createPrivateReadAdmission() {
  const maxActive = 2;
  const maxQueued = 8;
  const active = new Set<string>();
  type Waiter = Readonly<{
    actor: string;
    signal: AbortSignal;
    resolve: (granted: boolean) => void;
    abort: () => void;
  }>;
  const waiting: Waiter[] = [];
  const has = (actor: string) =>
    active.has(actor) || waiting.some((waiter) => waiter.actor === actor);
  function dispatch() {
    while (active.size < maxActive && waiting.length) {
      const waiter = waiting.shift()!;
      waiter.signal.removeEventListener("abort", waiter.abort);
      if (waiter.signal.aborted) {
        waiter.resolve(false);
        continue;
      }
      active.add(waiter.actor);
      waiter.resolve(true);
    }
  }
  return {
    get size() {
      return active.size;
    },
    has,
    add(actor: string) {
      // All immediate admission callers synchronously check size and has.
      // Fail closed on a programming mistake instead of exceeding the limit.
      if (active.size >= maxActive || has(actor))
        throw new Error("Private read admission exceeded");
      active.add(actor);
    },
    delete(actor: string) {
      if (active.delete(actor)) dispatch();
    },
    acquire(actor: string, signal: AbortSignal): Promise<boolean> {
      if (signal.aborted || has(actor)) return Promise.resolve(false);
      if (active.size < maxActive && waiting.length === 0) {
        active.add(actor);
        return Promise.resolve(true);
      }
      if (waiting.length >= maxQueued) return Promise.resolve(false);
      return new Promise((resolve) => {
        const abort = () => {
          const index = waiting.indexOf(waiter);
          if (index < 0) return;
          waiting.splice(index, 1);
          signal.removeEventListener("abort", abort);
          resolve(false);
          dispatch();
        };
        const waiter = { actor, signal, resolve, abort };
        waiting.push(waiter);
        signal.addEventListener("abort", abort, { once: true });
        // Defensive recheck; an aborted caller cannot take a later permit.
        if (signal.aborted) abort();
        else dispatch();
      });
    },
  };
}
