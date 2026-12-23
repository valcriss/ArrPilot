import type {
  HealthSample,
  ObservedHealthState,
  aggregateObservedHealth,
} from "./observed-health.js";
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
export type HealthHistory = Readonly<{
  source: string;
  observedAtMs: number;
  days: 1 | 7;
  statistics: NonNullable<ReturnType<typeof aggregateObservedHealth>>;
  incidents: readonly HealthIncident[];
  incidentsTruncated: boolean;
  latest:
    | (HealthSample & Readonly<{ stale: boolean; state: ObservedHealthState }>)
    | null;
}>;
