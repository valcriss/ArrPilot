import { expect, test, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { createLocalMetricsReader } from "./local-metrics.js";
const system = {
  observedAtMs: 1800000000000,
  database: {
    journalMode: "wal" as const,
    allocatedBytes: 8192,
    reusableBytes: 4096,
    schemaMigrations: 10,
  },
  sources: {
    enabled: 1,
    drafts: 0,
    operational: 0,
    degraded: 0,
    unavailable: 0,
    maintenance: 0,
    unknown: 1,
  },
  scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
  activeAlerts: 0,
  unresolvedCommands: 0,
};
test("local metrics provide fixed aggregate labels and omit unknown durations", async () => {
  const snapshot = {
    system,
    mcpCallbacksToday: 0,
    mcpErrorsToday: 0,
    mcpMeanLatencyMsToday: null,
  };
  const read = vi
    .fn<
      Parameters<
        typeof createLocalMetricsReader
      >[0]["readLocalMetricsAggregate"]
    >()
    .mockResolvedValue(snapshot);
  const service = createLocalMetricsReader(
    { readLocalMetricsAggregate: read },
    { scheduler: () => undefined, collector: () => undefined },
  );
  const result = await service();
  expect(result).toContain('arrpilot_sources{state="unknown"} 1');
  expect(result).toContain("arrpilot_database_allocated_bytes 8192");
  expect(result).toContain('arrpilot_loop_installed{loop="scheduler"} 0');
  expect(result).not.toContain("arrpilot_mcp_callback_mean_seconds_today");
  expect(result).not.toContain("arrpilot_loop_last_finished_timestamp_seconds");
  expect(
    result?.split("\n").filter((l) => l.startsWith("# TYPE arrpilot_sources ")),
  ).toHaveLength(1);
  read.mockResolvedValueOnce({
    ...snapshot,
    mcpCallbacksToday: 2,
    mcpErrorsToday: 1,
    mcpMeanLatencyMsToday: 250,
  });
  expect(await service()).toContain(
    "arrpilot_mcp_callback_mean_seconds_today 0.25",
  );
  read.mockResolvedValueOnce(null);
  expect(await service()).toBeNull();
});

test("backup metrics report historical verification separately from changed archive evidence", async () => {
  const read = vi
    .fn<
      Parameters<
        typeof createLocalMetricsReader
      >[0]["readLocalMetricsAggregate"]
    >()
    .mockResolvedValue({
      system,
      mcpCallbacksToday: 0,
      mcpErrorsToday: 0,
      mcpMeanLatencyMsToday: null,
    });
  const service = createLocalMetricsReader(
    { readLocalMetricsAggregate: read },
    {
      scheduler: () => undefined,
      collector: () => undefined,
      backup: () => ({
        enabled: true,
        state: "missing-or-changed",
        archiveEvidence: "missing-or-changed",
        lastSuccessAtMs: 1800000000000,
        lastAttemptAtMs: 1800000000000,
        attemptsToday: 1,
        overdue: true,
      }),
    },
  );
  const result = await service();
  expect(result).toContain("arrpilot_backup_enabled 1");
  expect(result).toContain("arrpilot_backup_archive_verified 0");
  expect(result).toContain("arrpilot_backup_overdue 1");
  expect(result).toContain(
    "arrpilot_backup_last_success_timestamp_seconds 1800000000",
  );
});

test("Grafana example uses only emitted fixed metric names with no credentials or external data source", async () => {
  const text = await readFile(
    new URL(
      "../../../../docs/observability/arrpilot-grafana.json",
      import.meta.url,
    ),
    "utf8",
  );
  const dashboard = JSON.parse(text) as {
    panels: Array<{
      id: number;
      datasource: { uid: string };
      targets: Array<{ expr: string }>;
    }>;
  };
  const read = vi
    .fn<
      Parameters<
        typeof createLocalMetricsReader
      >[0]["readLocalMetricsAggregate"]
    >()
    .mockResolvedValue({
      system,
      mcpCallbacksToday: 1,
      mcpErrorsToday: 0,
      mcpMeanLatencyMsToday: 100,
    });
  const result = await createLocalMetricsReader(
    { readLocalMetricsAggregate: read },
    {
      scheduler: () => undefined,
      collector: () => undefined,
      backup: () => ({
        enabled: true,
        state: "verified",
        archiveEvidence: "verified",
        lastSuccessAtMs: 1800000000000,
        lastAttemptAtMs: 1800000000000,
        attemptsToday: 1,
        overdue: false,
      }),
    },
  )();
  const names = new Set(
    result
      ?.split("\n")
      .filter((l) => l.startsWith("# TYPE "))
      .map((l) => l.split(" ")[2]),
  );
  expect(dashboard.panels).toHaveLength(12);
  expect(new Set(dashboard.panels.map((p) => p.id)).size).toBe(12);
  for (const panel of dashboard.panels) {
    expect(panel.datasource.uid).toBe("$" + "{DS_PROMETHEUS}");
    for (const target of panel.targets)
      expect(names.has(target.expr)).toBe(true);
  }
  expect(text).not.toMatch(/https?:\/\/|mtr1_|Bearer |apiKey|actorId|sourceId/);
});
