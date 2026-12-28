export const dashboardGlobalWidgets = [
  "library-overview",
  "source-diagnostics-group",
  "mcp-statistics",
] as const;
export const dashboardSourceWidgets = [
  "source-health",
  "downloads",
  "library-statistics",
  "library-growth",
  "taste",
  "lists",
  "watch",
  "diagnostics",
  "reports",
  "incidents",
] as const;
export const dashboardWidgetKeys = [
  ...dashboardGlobalWidgets,
  ...dashboardSourceWidgets,
] as const;
export type DashboardWidgetKey = (typeof dashboardWidgetKeys)[number];
export type DashboardWidget = { key: DashboardWidgetKey; visible: boolean };
export type DashboardLayout = {
  widgets: DashboardWidget[];
  version: number;
  updatedAtMs: number | null;
};
export type DashboardLayoutAction = "read" | "save" | "reset";
export type DashboardLayoutResult =
  | { state: "visible" | "saved"; layout: DashboardLayout }
  | { state: "invalid" | "not-visible" | "unavailable" | "conflict" };
export function defaultDashboardWidgets(): DashboardWidget[] {
  return dashboardWidgetKeys.map((key) => ({ key, visible: true }));
}
/** The order of known widgets is explicit; global and per-source groups cannot
 * cross, so every saved order has a consistent meaning at every screen size. */
export function normalizeDashboardWidgets(
  raw: unknown,
): DashboardWidget[] | null {
  if (!Array.isArray(raw) || raw.length !== dashboardWidgetKeys.length)
    return null;
  const seen = new Set<string>(),
    widgets: DashboardWidget[] = [];
  for (const [i, row] of raw.entries()) {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row) ||
      Object.keys(row).length !== 2 ||
      !Object.hasOwn(row, "key") ||
      !Object.hasOwn(row, "visible") ||
      typeof row.key !== "string" ||
      !dashboardWidgetKeys.includes(row.key as DashboardWidgetKey) ||
      typeof row.visible !== "boolean" ||
      seen.has(row.key) ||
      i < dashboardGlobalWidgets.length !==
        dashboardGlobalWidgets.includes(
          row.key as (typeof dashboardGlobalWidgets)[number],
        )
    )
      return null;
    seen.add(row.key);
    widgets.push({ key: row.key as DashboardWidgetKey, visible: row.visible });
  }
  return widgets;
}
