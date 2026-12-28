import type {
  NotificationInbox,
  NotificationDigest,
} from "./local-notification-types.js";
import type {
  ServiceVersionEvidence,
  ServiceVersionSummary,
} from "./arr-service-version-types.js";
import type {
  HealthSample,
  ObservedHealthState,
  aggregateObservedHealth,
} from "./observed-health.js";
export type HealthAlertCode =
  | "source-incident"
  | "native-health-warning"
  | "native-health-error"
  | "storage-warning"
  | "storage-critical"
  | "latency-warning";
export type HealthAlertEvidence = Readonly<{
  nativeHealth: "normal" | "warning" | "critical" | "unknown";
  storage: "normal" | "warning" | "critical" | "unknown";
  latency: "normal" | "warning" | "unknown";
}>;
export type HealthObservationInput = HealthSample &
  Readonly<{
    alertEvidence?: HealthAlertEvidence;
    versionEvidence?: ServiceVersionEvidence;
  }>;
export type HealthAlertSummary = Readonly<{
  id: string;
  code: HealthAlertCode;
  severity: "warning" | "critical";
  openedAtMs: number;
  lastSeenMs: number;
  stale: boolean;
}>;
export type HealthCollectorBinding = Readonly<{
  sourceId: string;
  activationId: string;
  actorId: string;
  kind: "sonarr" | "radarr";
  version: string;
}>;
export type HealthRecordResult = "recorded" | "duplicate" | "denied";
export type HealthIncident = Readonly<{
  id: string;
  suspectedAtMs: number;
  openedAtMs: number;
  closedAtMs: number | null;
  reason: "unavailable" | "auth-rejected" | "incompatible";
  resolution: "observed-recovery" | "activation-ended" | "restored" | null;
}>;
export type HealthHistoryDays = 1 | 7 | 30 | 365;
export type HealthTrend = Readonly<{
  page: number;
  total: number;
  nextPage: number | null;
  granularity: "hour" | "day";
  buckets: readonly Readonly<
    Pick<
      NonNullable<ReturnType<typeof aggregateObservedHealth>>,
      | "fromMs"
      | "toMs"
      | "duration"
      | "coverageRatio"
      | "availableRatio"
      | "observedChecks"
      | "errorRatio"
      | "latency"
    > & { quantilePrecisionMs: 0 | 100 }
  >[];
}>;
export type HealthIncidentTotals = Readonly<{
  count: number;
  open: number;
  observedRecoveries: number;
  interrupted: number;
  elapsedMs: number;
  meanElapsedMs: number | null;
  maxElapsedMs: number | null;
  lastOpenedAtMs: number | null;
  observedUnavailableMs: number;
}>;
export type HealthHistory = Readonly<{
  source: string;
  observedAtMs: number;
  days: HealthHistoryDays;
  windowBasis?: "utc-calendar-days";
  quantilePrecisionMs?: 100;
  statistics: NonNullable<ReturnType<typeof aggregateObservedHealth>>;
  incidents: readonly HealthIncident[];
  incidentsTruncated: boolean;
  trend?: HealthTrend;
  incidentTotals?: HealthIncidentTotals;
  alerts?: readonly HealthAlertSummary[];
  versions?: ServiceVersionSummary;
  notifications?: NotificationInbox;
  calendarChanges?: NotificationInbox;
  dailyDigest?: NotificationDigest;
  weeklyDigest?: NotificationDigest;
  latest:
    | (HealthSample & Readonly<{ stale: boolean; state: ObservedHealthState }>)
    | null;
}>;
