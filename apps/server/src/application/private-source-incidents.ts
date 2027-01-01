import { z } from "zod";
import type {
  CustomSourceReadAuthorization,
  acquireStartupDatabase,
} from "@arrpilot/database";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readSourceIncidents"
>;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const time = z.int().positive().max(8640000000000000),
  count = z.int().nonnegative();
const code = z.enum([
  "source-incident",
  "native-health-warning",
  "native-health-error",
  "storage-warning",
  "storage-critical",
  "latency-warning",
  "download-queue-blocked",
  "download-queue-failed",
  "download-possible-stagnation",
]);
const severity = z.enum(["warning", "critical"]);
const status = z.enum([
  "open",
  "acknowledged",
  "resolved",
  "severity-changed",
  "interrupted",
  "condition-ended",
]);
export const privateSourceIncidentFilter = z.strictObject({
  code: code.optional(),
  severity: severity.optional(),
  status: status.optional(),
  scope: z.enum(["source", "transfer"]).optional(),
});
type Filter = z.infer<typeof privateSourceIncidentFilter>;
export function matchesIncidentFilter(
  actual: Filter | undefined,
  expected: Filter | undefined,
) {
  return (
    (actual === undefined) === (expected === undefined) &&
    actual?.code === expected?.code &&
    actual?.severity === expected?.severity &&
    actual?.status === expected?.status &&
    actual?.scope === expected?.scope
  );
}
export const privateSourceIncidentsInput = z.strictObject({
  source,
  filter: privateSourceIncidentFilter.optional(),
  days: z
    .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
    .default(30),
});
const incident = z.strictObject({
  id: z.uuidv4(),
  code,
  severity: z.enum(["warning", "critical"]),
  openedAtMs: time,
  lastSeenMs: time,
  acknowledgedAtMs: time.nullable(),
  lastObservedCount: z.int().min(1).max(25).optional(),
  scope: z.literal("transfer").optional(),
  closedAtMs: time.nullable(),
  resolution: z
    .enum([
      "condition-not-observed",
      "observed-recovery",
      "observed-severity-change",
      "activation-ended",
      "restored",
    ])
    .nullable(),
  status: z.enum([
    "open",
    "acknowledged",
    "resolved",
    "severity-changed",
    "interrupted",
    "condition-ended",
  ]),
  stale: z.boolean(),
});
const group = z.strictObject({
  code,
  episodes: count.min(1),
  open: count,
  acknowledgedOpen: count,
});
export const privateSourceIncidentsOutput = z
  .strictObject({
    source,
    filter: privateSourceIncidentFilter.optional(),
    days: privateSourceIncidentsInput.shape.days.unwrap(),
    observedAtMs: time,
    fromMs: time,
    total: count,
    truncated: z.boolean(),
    incidents: z.array(incident).max(100),
    groups: z.array(group).max(9),
    basis: z.literal("retained-alert-episodes-current-activation"),
  })
  .refine((v) => {
    const groups = new Map(v.groups.map((g) => [g.code, g]));
    const ids = new Set(v.incidents.map((i) => i.id));
    return (
      v.incidents.every(
        (i) =>
          (!v.filter?.code || v.filter.code === i.code) &&
          (!v.filter?.severity || v.filter.severity === i.severity) &&
          (!v.filter?.status || v.filter.status === i.status) &&
          (!v.filter?.scope || v.filter.scope === (i.scope ?? "source")),
      ) &&
      v.groups.every(
        (g) =>
          (!v.filter?.code || g.code === v.filter.code) &&
          (!v.filter?.severity ||
            (v.filter.severity === "critical") ===
              [
                "source-incident",
                "native-health-error",
                "storage-critical",
              ].includes(g.code)),
      ) &&
      v.fromMs === v.observedAtMs - v.days * 86400000 &&
      ids.size === v.incidents.length &&
      groups.size === v.groups.length &&
      v.groups.every(
        (g) => g.acknowledgedOpen <= g.open && g.open <= g.episodes,
      ) &&
      v.groups.reduce((n, g) => n + g.episodes, 0) === v.total &&
      v.incidents.length === Math.min(v.total, 100) &&
      v.truncated === v.total > v.incidents.length &&
      v.incidents.every(
        (i) =>
          (i.scope !== "transfer" ||
            (i.code.startsWith("download-") && i.lastObservedCount === 1)) &&
          (i.code.startsWith("download-")
            ? i.lastObservedCount !== undefined &&
              !["observed-recovery", "observed-severity-change"].includes(
                i.resolution ?? "",
              )
            : i.lastObservedCount === undefined &&
              i.resolution !== "condition-not-observed") &&
          i.openedAtMs <= i.lastSeenMs &&
          i.lastSeenMs <= v.observedAtMs &&
          (i.acknowledgedAtMs === null ||
            (i.acknowledgedAtMs >= i.openedAtMs &&
              i.acknowledgedAtMs <= v.observedAtMs)) &&
          (i.closedAtMs === null
            ? i.resolution === null
            : i.resolution !== null &&
              i.closedAtMs >= i.lastSeenMs &&
              i.closedAtMs >= v.fromMs &&
              i.closedAtMs <= v.observedAtMs) &&
          i.status ===
            (i.closedAtMs === null
              ? i.acknowledgedAtMs === null
                ? "open"
                : "acknowledged"
              : i.resolution === "condition-not-observed"
                ? "condition-ended"
                : i.resolution === "observed-recovery"
                  ? "resolved"
                  : i.resolution === "observed-severity-change"
                    ? "severity-changed"
                    : "interrupted") &&
          i.stale ===
            (i.closedAtMs === null && v.observedAtMs - i.lastSeenMs > 120000) &&
          i.severity ===
            ([
              "source-incident",
              "native-health-error",
              "storage-critical",
            ].includes(i.code)
              ? "critical"
              : "warning") &&
          groups.has(i.code),
      ) &&
      v.groups.every((g) => {
        const visible = v.incidents.filter((i) => i.code === g.code),
          open = visible.filter((i) => i.closedAtMs === null),
          ack = open.filter((i) => i.acknowledgedAtMs !== null);
        return (
          visible.length <= g.episodes &&
          open.length === g.open &&
          ack.length === g.acknowledgedOpen &&
          (v.truncated || visible.length === g.episodes)
        );
      })
    );
  });
export function createPrivateSourceIncidents(store: Store) {
  return async (
    actor: string,
    input: unknown,
    p: {
      signal: AbortSignal;
      stillSignedIn: () => Promise<boolean>;
      customRead?: CustomSourceReadAuthorization | undefined;
    },
  ) => {
    const q = privateSourceIncidentsInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const out = privateSourceIncidentsOutput.safeParse(
        await store.readSourceIncidents(
          actor,
          q.data.source,
          q.data.days,
          q.data.filter,
          ...(p.customRead ? ([p.customRead] as const) : []),
        ),
      );
      return out.success &&
        out.data.source === q.data.source &&
        out.data.days === q.data.days &&
        matchesIncidentFilter(out.data.filter, q.data.filter) &&
        !p.signal.aborted &&
        (await p.stillSignedIn()) &&
        !p.signal.aborted
        ? out.data
        : null;
    } catch {
      return null;
    }
  };
}
