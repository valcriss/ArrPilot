import { z } from "zod";

export const demoReadLimitedReasons = [
  "account-limit",
  "source-limit",
  "service-limit",
] as const;
export type DemoReadInterruption =
  | { status: "limited"; reason: (typeof demoReadLimitedReasons)[number] }
  | { status: "timed-out" }
  | { status: "cancelled" };
export type DemoAdmitted<T> = T | DemoReadInterruption;
export const demoReadInterruptionSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("limited"),
    reason: z.enum(demoReadLimitedReasons),
  }),
  z.strictObject({ status: z.literal("timed-out") }),
  z.strictObject({ status: z.literal("cancelled") }),
]);
type Unavailable = { status: "unavailable" };
const unavailable: Unavailable = { status: "unavailable" };
export type DemoReadContext = {
  signal: AbortSignal;
  stillSignedIn?: () => Promise<boolean>;
};

const timeoutMs = 90_000;
const maxAccount = 2;
const maxSource = 3;
const maxService = 8;

/** Shared by the opted-in, read-only Web and MCP fixture routes. A cancelled
 * operation releases its slot only when the underlying reader has stopped. */
export function createDemoReadAdmission({ deadlineMs = timeoutMs } = {}) {
  const accountCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  let total = 0;
  function change(map: Map<string, number>, key: string, delta: number) {
    const next = (map.get(key) ?? 0) + delta;
    if (next === 0) map.delete(key);
    else map.set(key, next);
  }

  return async function read<T>(
    owner: string,
    source: string,
    outerSignal: AbortSignal,
    authorize: () => Promise<boolean>,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T | DemoReadInterruption | Unavailable> {
    const cancelled = { status: "cancelled" } as const;
    if (outerSignal.aborted) return cancelled;
    const allowed = () =>
      Promise.resolve()
        .then(authorize)
        .catch(() => false);
    if (!(await allowed())) return unavailable;
    if (outerSignal.aborted) return cancelled;
    if ((accountCounts.get(owner) ?? 0) >= maxAccount)
      return { status: "limited", reason: "account-limit" };
    if ((sourceCounts.get(source) ?? 0) >= maxSource)
      return { status: "limited", reason: "source-limit" };
    if (total >= maxService)
      return { status: "limited", reason: "service-limit" };
    change(accountCounts, owner, 1);
    change(sourceCounts, source, 1);
    total++;
    const controller = new AbortController();
    let interrupt: (status: DemoReadInterruption) => void = () => {};
    const interrupted = new Promise<DemoReadInterruption>((resolve) => {
      interrupt = resolve;
    });
    const abort = (result: DemoReadInterruption) => {
      if (controller.signal.aborted) return;
      interrupt(result);
      controller.abort();
    };
    const cancel = () => abort(cancelled);
    outerSignal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => abort({ status: "timed-out" }), deadlineMs);
    timer.unref();
    const completed = Promise.resolve()
      .then(async () => {
        if (controller.signal.aborted) return cancelled;
        const result = await work(controller.signal);
        if (controller.signal.aborted) return cancelled;
        if (!(await allowed())) return unavailable;
        return controller.signal.aborted ? cancelled : result;
      })
      .catch(() => unavailable)
      .finally(() => {
        change(accountCounts, owner, -1);
        change(sourceCounts, source, -1);
        total--;
      });
    try {
      const result = await Promise.race([interrupted, completed]);
      if (controller.signal.aborted && !(await allowed())) return unavailable;
      return result;
    } finally {
      clearTimeout(timer);
      outerSignal.removeEventListener("abort", cancel);
    }
  };
}
