import type { DemoReadInterruption } from "./demo-read-admission.js";

type Result<T> = T | DemoReadInterruption | { status: "unavailable" };
const unavailable = { status: "unavailable" } as const;
const cancelled = { status: "cancelled" } as const;
const limited = { status: "limited", reason: "service-limit" } as const;
const maxPending = 16;
const maxListeners = 8;

/** Instance belongs to one fixture operation. No result is cached. The caller
 * supplies a validated identity within one account and an independent guard. */
export function createDemoSharedConsultation<T>(onJoin?: () => void) {
  type Flight = {
    controller: AbortController;
    result: Promise<Result<T>>;
    listeners: number;
  };
  const pending = new Map<string, Flight>();
  const retire = (key: string, flight: Flight) => {
    if (pending.get(key) === flight) pending.delete(key);
  };

  return async function consult(
    owner: string,
    exactRequest: string,
    signal: AbortSignal,
    authorize: () => Promise<boolean>,
    start: (signal: AbortSignal) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    const allowed = () =>
      Promise.resolve()
        .then(authorize)
        .catch(() => false);
    if (signal.aborted) return cancelled;
    if (!(await allowed())) return unavailable;
    if (signal.aborted) return cancelled;
    const key = JSON.stringify([owner, exactRequest]);
    let flight = pending.get(key);
    if (flight) {
      if (flight.listeners >= maxListeners) return limited;
      onJoin?.();
    } else {
      if (pending.size >= maxPending) return limited;
      const controller = new AbortController();
      const fresh: Flight = {
        controller,
        listeners: 0,
        result: Promise.resolve()
          .then(() =>
            controller.signal.aborted ? cancelled : start(controller.signal),
          )
          .catch(() => unavailable)
          .finally(() => retire(key, fresh)),
      };
      pending.set(key, fresh);
      flight = fresh;
    }
    flight.listeners++;
    let stop: () => void = () => {};
    const stopped = new Promise<typeof cancelled>((resolve) => {
      stop = () => resolve(cancelled);
    });
    signal.addEventListener("abort", stop, { once: true });
    try {
      const result = await Promise.race([
        stopped,
        flight.result.then(async (value) =>
          (await allowed()) ? value : unavailable,
        ),
      ]);
      return signal.aborted ? cancelled : result;
    } finally {
      signal.removeEventListener("abort", stop);
      if (--flight.listeners === 0 && pending.get(key) === flight) {
        retire(key, flight);
        flight.controller.abort();
      }
    }
  };
}
