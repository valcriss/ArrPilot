import type { acquireStartupDatabase } from "@arrpilot/database";
import type { startSchedulerLoop } from "./scheduled-search-loop.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readLocalMetricsAggregate"
>;
type Job = ReturnType<ReturnType<typeof startSchedulerLoop>["snapshot"]>;
/** Only fixed metric names and fixed state labels. No source/client/user ID,
 * title, path, URL, token or raw messages. A metric is omitted if unobserved. */
export function createLocalMetricsReader(
  store: Store,
  runtime: {
    scheduler: () => Job | undefined;
    collector: () => Job | undefined;
    backup?: () =>
      | Awaited<
          ReturnType<
            Extract<
              Awaited<ReturnType<typeof acquireStartupDatabase>>,
              { status: "verified" }
            >["runLiveDailyBackup"]
          >
        >
      | undefined;
  },
) {
  return async () => {
    const r = await store.readLocalMetricsAggregate();
    if (!r) return null;
    const s = r.system,
      mem = process.memoryUsage(),
      lines: string[] = [];
    const gauge = (
      name: string,
      value: number,
      help: string,
      label?: string,
    ) => {
      if (!Number.isFinite(value) || value < 0)
        throw Error("METRIC_VALUE_INVALID");
      if (!lines.some((l) => l.startsWith("# TYPE " + name + " ")))
        lines.push("# HELP " + name + " " + help, "# TYPE " + name + " gauge");
      lines.push(name + (label ?? "") + " " + String(value));
    };
    try {
      gauge(
        "arrpilot_process_uptime_seconds",
        process.uptime(),
        "Current ArrPilot process uptime in seconds.",
      );
      gauge(
        "arrpilot_process_rss_bytes",
        mem.rss,
        "Current process resident memory in bytes.",
      );
      gauge(
        "arrpilot_database_allocated_bytes",
        s.database.allocatedBytes,
        "Allocated SQLite database pages in bytes.",
      );
      gauge(
        "arrpilot_database_reusable_bytes",
        s.database.reusableBytes,
        "Reusable SQLite database pages in bytes.",
      );
      gauge(
        "arrpilot_database_wal_mode",
        s.database.journalMode === "wal" ? 1 : 0,
        "SQLite WAL mode observed on the current lease.",
      );
      for (const state of [
        "operational",
        "degraded",
        "unavailable",
        "maintenance",
        "unknown",
      ] as const)
        gauge(
          "arrpilot_sources",
          s.sources[state],
          "Active instance count by observed state.",
          '{state="' + state + '"}',
        );
      gauge(
        "arrpilot_health_alerts_open",
        s.activeAlerts,
        "Current active alert count.",
      );
      gauge(
        "arrpilot_scheduler_enabled_rules",
        s.scheduler.enabledRules,
        "Persisted enabled scheduler rules.",
      );
      gauge(
        "arrpilot_scheduler_claimed_runs",
        s.scheduler.claimedRuns,
        "Claimed scheduler executions.",
      );
      gauge(
        "arrpilot_unresolved_commands",
        s.unresolvedCommands,
        "Unresolved dispatching or unknown command receipts.",
      );
      gauge(
        "arrpilot_mcp_callbacks_today",
        r.mcpCallbacksToday,
        "Recorded executed MCP callbacks in the current UTC day.",
      );
      gauge(
        "arrpilot_mcp_callback_errors_today",
        r.mcpErrorsToday,
        "Recorded callback errors in the current UTC day; transport denials excluded.",
      );
      if (r.mcpMeanLatencyMsToday !== null)
        gauge(
          "arrpilot_mcp_callback_mean_seconds_today",
          r.mcpMeanLatencyMsToday / 1000,
          "Mean observed callback duration today.",
        );
      for (const [name, value] of [
        ["scheduler", runtime.scheduler()],
        ["collector", runtime.collector()],
      ] as const) {
        gauge(
          "arrpilot_loop_installed",
          value?.installed ? 1 : 0,
          "Whether the local runtime loop is installed.",
          '{loop="' + name + '"}',
        );
        gauge(
          "arrpilot_loop_running",
          value?.running ? 1 : 0,
          "Whether the local runtime callback is in progress.",
          '{loop="' + name + '"}',
        );
        if (
          value?.lastFinishedAtMs !== null &&
          value?.lastFinishedAtMs !== undefined
        )
          gauge(
            "arrpilot_loop_last_finished_timestamp_seconds",
            value.lastFinishedAtMs / 1000,
            "Time the last callback finished, not proof of native health.",
            '{loop="' + name + '"}',
          );
      }
      const backup = runtime.backup?.();
      if (backup) {
        gauge(
          "arrpilot_backup_enabled",
          1,
          "Whether the local sealed backup loop is enabled.",
        );
        gauge(
          "arrpilot_backup_archive_verified",
          backup.archiveEvidence === "verified" ? 1 : 0,
          "Whether the latest verified archive still matches its receipt.",
        );
        gauge(
          "arrpilot_backup_overdue",
          backup.overdue ? 1 : 0,
          "Whether the last verified backup is older than 48 hours.",
        );
        if (backup.lastSuccessAtMs !== null)
          gauge(
            "arrpilot_backup_last_success_timestamp_seconds",
            backup.lastSuccessAtMs / 1000,
            "Timestamp of the last verified local sealed backup.",
          );
      }
      return lines.join("\n") + "\n";
    } catch {
      return null;
    }
  };
}
