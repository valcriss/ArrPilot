export type LocalDatabaseHealth = Readonly<{
  observedAtMs: number;
  database: {
    journalMode: "wal" | "other";
    allocatedBytes: number;
    reusableBytes: number;
    schemaMigrations: number;
  };
  sources: {
    enabled: number;
    drafts: number;
    operational: number;
    degraded: number;
    unavailable: number;
    maintenance: number;
    unknown: number;
  };
  scheduler: {
    enabledRules: number;
    suspendedRules: number;
    claimedRuns: number;
  };
  activeAlerts: number;
  unresolvedCommands: number;
}>;

export type LocalMetricsAggregate = Readonly<{
  system: LocalDatabaseHealth;
  mcpCallbacksToday: number;
  mcpErrorsToday: number;
  mcpMeanLatencyMsToday: number | null;
}>;
