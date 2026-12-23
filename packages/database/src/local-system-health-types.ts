import type { DeliveryStatistics } from "./local-notification-delivery-types.js";
import type { NotificationEvent } from "./local-notification-types.js";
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
  notificationDelivery?: DeliveryStatistics;
  notifications?: {
    count: number;
    unread: number;
    items: readonly NotificationEvent[];
    truncated: boolean;
  };
}>;

export type LocalMetricsAggregate = Readonly<{
  system: LocalDatabaseHealth;
  mcpCallbacksToday: number;
  mcpErrorsToday: number;
  mcpMeanLatencyMsToday: number | null;
}>;
