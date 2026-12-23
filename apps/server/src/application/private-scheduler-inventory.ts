import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readSchedulerInventory"
>;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const time = z.int().positive().max(8_640_000_000_000_000);
const reason = z.enum([
  "approved",
  "cycle-finished",
  "maintenance",
  "source-unavailable",
  "authorization-changed",
  "profile-changed",
  "command-hold",
  "uncertain",
  "interrupted",
  "restored",
  "operator-cancelled",
  "target-achieved",
  "quota",
  "invalid-evidence",
]);
const run = z
  .strictObject({
    id: z.uuidv4(),
    state: z.enum([
      "claimed",
      "completed",
      "deferred",
      "suspended",
      "uncertain",
    ]),
    reason: z.enum([
      "admitted",
      "cycle-finished",
      "maintenance",
      "source-unavailable",
      "authorization-changed",
      "profile-changed",
      "command-hold",
      "uncertain",
      "interrupted",
      "restored",
      "operator-cancelled",
      "target-achieved",
      "quota",
      "invalid-evidence",
    ]),
    startedAtMs: time,
    finishedAtMs: time.nullable(),
    durationMs: z.int().nonnegative().nullable(),
  })
  .refine((r) =>
    r.state === "claimed"
      ? r.reason === "admitted" &&
        r.finishedAtMs === null &&
        r.durationMs === null
      : r.reason !== "admitted" &&
        r.finishedAtMs !== null &&
        r.durationMs === r.finishedAtMs - r.startedAtMs,
  );
const rule = z.strictObject({
  ruleId: z.uuidv4(),
  draftId: z.uuidv4(),
  sourceId: source,
  status: z.enum(["enabled", "suspended", "cancelled", "completed"]),
  reason,
  nextRunMs: time.nullable(),
  binding: z.enum(["current", "changed"]),
  latestRun: run.nullable(),
});
const window = z
  .strictObject({
    id: z.uuidv4(),
    sourceId: source,
    startsAtMs: time,
    durationMs: z.int().min(60000).max(86400000),
    repeatMs: z.union([
      z.literal(0),
      z.literal(86400000),
      z.literal(604800000),
    ]),
    endsAtMs: time,
    cancelledAtMs: time.nullable(),
    active: z.boolean(),
  })
  .refine((w) => w.endsAtMs >= w.startsAtMs + w.durationMs);
export const privateSchedulerInventoryInput = z.strictObject({ source });
const base = { source, observedAtMs: time };
export const privateSchedulerStatusOutput = z.strictObject({
  ...base,
  rules: z.array(rule).max(100),
  rulesTruncated: z.boolean(),
});
export const privateMaintenanceWindowsOutput = z.strictObject({
  ...base,
  windows: z.array(window).max(100),
  windowsTruncated: z.boolean(),
});
const combined = z.strictObject({
  ...privateSchedulerStatusOutput.shape,
  ...privateMaintenanceWindowsOutput.shape,
});
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
export function createPrivateSchedulerInventory(store: Store) {
  return async (actor: string, input: unknown, p: Permission) => {
    const query = privateSchedulerInventoryInput.safeParse(input);
    if (!query.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const result = combined.safeParse(
        await store.readSchedulerInventory(actor, query.data.source),
      );
      if (
        !result.success ||
        !matchesSchedulerStatus(result.data, query.data.source) ||
        !matchesMaintenanceWindows(result.data, query.data.source) ||
        p.signal.aborted ||
        !(await p.stillSignedIn()) ||
        p.signal.aborted
      )
        return null;
      return result.data;
    } catch {
      return null;
    }
  };
}
export function matchesSchedulerStatus(
  value: z.infer<typeof privateSchedulerStatusOutput>,
  expected: string,
) {
  return (
    value.source === expected &&
    value.rules.every(
      (r) =>
        r.sourceId === expected &&
        (!r.latestRun ||
          (r.latestRun.startedAtMs <= value.observedAtMs &&
            (r.latestRun.finishedAtMs === null ||
              r.latestRun.finishedAtMs <= value.observedAtMs))),
    ) &&
    new Set(value.rules.map((r) => r.ruleId)).size === value.rules.length
  );
}
export function matchesMaintenanceWindows(
  value: z.infer<typeof privateMaintenanceWindowsOutput>,
  expected: string,
) {
  return (
    value.source === expected &&
    value.windows.every((w) => {
      const elapsed = value.observedAtMs - w.startsAtMs;
      return (
        w.sourceId === expected &&
        w.active ===
          (w.cancelledAtMs === null &&
            elapsed >= 0 &&
            value.observedAtMs < w.endsAtMs &&
            (w.repeatMs === 0
              ? elapsed < w.durationMs
              : elapsed % w.repeatMs < w.durationMs))
      );
    }) &&
    new Set(value.windows.map((w) => w.id)).size === value.windows.length
  );
}
