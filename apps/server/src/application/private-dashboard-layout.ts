import {
  dashboardWidgetKeys,
  normalizeDashboardWidgets,
  defaultDashboardWidgets,
  type acquireStartupDatabase,
} from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { z } from "zod";
const widget = z.strictObject({
  key: z.literal(dashboardWidgetKeys),
  visible: z.boolean(),
});
export const dashboardWidgets = z
  .array(widget)
  .length(dashboardWidgetKeys.length)
  .refine((v) => normalizeDashboardWidgets(v) !== null);
export const dashboardLayout = z
  .strictObject({
    widgets: dashboardWidgets,
    version: z.int().min(0).max(2147483647),
    updatedAtMs: z.int().positive().nullable(),
  })
  .refine((v) =>
    v.version === 0
      ? v.updatedAtMs === null &&
        JSON.stringify(v.widgets) === JSON.stringify(defaultDashboardWidgets())
      : v.updatedAtMs !== null,
  );
export const dashboardLayoutInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("dashboard-layout-read") }),
  z.strictObject({
    action: z.literal("dashboard-layout-save"),
    expectedVersion: z.int().min(0).max(2147483646),
    widgets: dashboardWidgets,
  }),
  z.strictObject({
    action: z.literal("dashboard-layout-reset"),
    expectedVersion: z.int().min(0).max(2147483646),
  }),
]);
export const dashboardLayoutOutput = z.union([
  z.strictObject({
    state: z.literal(["visible", "saved"]),
    layout: dashboardLayout,
  }),
  z.strictObject({
    state: z.literal(["invalid", "not-visible", "unavailable", "conflict"]),
  }),
]);
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runDashboardLayout"
>;
const unavailable = { state: "unavailable" } as const;
export function createPrivateDashboardLayout(store: Store) {
  return async (
    actor: string,
    sessionToken: string,
    input: unknown,
    permission: { signal: AbortSignal; stillSignedIn: () => Promise<boolean> },
  ) => {
    const q = dashboardLayoutInput.safeParse(input);
    if (
      !q.success ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return unavailable;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return unavailable;
    try {
      const action = q.data.action;
      const result = dashboardLayoutOutput.safeParse(
        await store.runDashboardLayout(
          actor,
          action === "dashboard-layout-read"
            ? "read"
            : action === "dashboard-layout-save"
              ? "save"
              : "reset",
          action === "dashboard-layout-read"
            ? {}
            : action === "dashboard-layout-save"
              ? {
                  expectedVersion: q.data.expectedVersion,
                  widgets: q.data.widgets,
                }
              : { expectedVersion: q.data.expectedVersion },
          digest,
        ),
      );
      if (
        !result.success ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return unavailable;
      const r = result.data;
      if (action === "dashboard-layout-read")
        return r.state === "visible" ? r : unavailable;
      if (r.state === "conflict" || r.state === "invalid") return r;
      if (
        r.state !== "saved" ||
        r.layout.version !== q.data.expectedVersion + 1 ||
        JSON.stringify(r.layout.widgets) !==
          JSON.stringify(
            action === "dashboard-layout-save"
              ? q.data.widgets
              : defaultDashboardWidgets(),
          )
      )
        return unavailable;
      return r;
    } finally {
      digest.fill(0);
    }
  };
}
