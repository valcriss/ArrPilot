import type { ObservedHealthState } from "./observed-health.js";

export type Period = "hour" | "day";
export type Summary = {
  healthState: ObservedHealthState;
  healthObservedAtMs: number;
  downloadState:
    "observed" | "partial" | "unavailable" | "maintenance" | "unknown";
  downloadObservedAtMs: number | null;
  openIncidents: number;
  coverage: null | {
    healthRatio: number;
    availableRatio: number | null;
    downloadSlots: number;
    queueCompleteSlots: number;
    historyCompleteSlots: number;
    incidentEpisodes: number;
  };
};
export type ScheduledDiagnostic = Summary & {
  period: Period;
  slotStartMs: number;
  capturedAtMs: number;
};
export type ScheduledDiagnostics = {
  hour: ScheduledDiagnostic[];
  day: ScheduledDiagnostic[];
  basis: "captured-utc-slots-no-backfill";
};
