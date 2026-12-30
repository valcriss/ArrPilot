/** Explicit production admission for the tested read-only Arr connection
 * lifecycle and catalogue. All unlisted actions (including upstream writes,
 * command reconciliation, notification delivery and grants) remain refused.
 * Activation/disable only change the local connection state and require the
 * existing live session proof inside the database transaction. */
const actions = new Set([
  "list",
  "test",
  "activate",
  "disable",
  "read",
  "library-statistics",
  "library-recently-added",
  "library-search",
  "library-media-versions",
  "library-overview",
  "source-diagnostics",
  "source-diagnostics-group",
  "diagnostic-report",
  "source-incidents",
  "download-observations",
  "library-growth",
  "health-history",
  "calendar-overview",
  "calendar-export",
  "season-calendar",
  "system-mcp-statistics",
  "notification-overview",
]);
// Metadata reads only. Release search and preparation are intentionally not
// included until their production-specific external request budgets qualify.
const reviews = new Set([
  "wanted",
  "quality",
  "queue",
  "history",
  "download-diagnostics",
  "media-evidence",
  "media-diagnostics",
  "radarr-collections",
  "monitoring-summary",
  "radarr-page",
]);
export function admitsProductionSourceAction(input: unknown, review: boolean) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const value = input as Record<string, unknown>;
  return review
    ? value.action === "review" &&
        typeof value.review === "string" &&
        reviews.has(value.review)
    : typeof value.action === "string" && actions.has(value.action);
}

/** Both root and validated query source selectors remain inside the explicit
 * approval; not merely the single-draft paths. Source-free reads are confined
 * to the actor's existing permissions and filtered list. */
export function productionSourceSelectorsAdmitted(
  input: unknown,
  approved: (id: string) => boolean,
) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const root = input as Record<string, unknown>;
  const allowed = (value: unknown) =>
    typeof value === "string" && approved(value);
  function selectors(value: Record<string, unknown>) {
    return (
      (!Object.hasOwn(value, "draftId") || allowed(value.draftId)) &&
      (!Object.hasOwn(value, "source") || allowed(value.source)) &&
      (!Object.hasOwn(value, "sources") ||
        (Array.isArray(value.sources) &&
          value.sources.length <= 16 &&
          value.sources.every(allowed)))
    );
  }
  if (!selectors(root)) return false;
  if (!Object.hasOwn(root, "query")) return true;
  return (
    !!root.query &&
    typeof root.query === "object" &&
    !Array.isArray(root.query) &&
    selectors(root.query as Record<string, unknown>)
  );
}
