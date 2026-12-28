export type DownloadIncidentCode =
  | "download-queue-blocked"
  | "download-queue-failed"
  | "download-possible-stagnation";
import type { HealthAlertCode } from "./arr-health-types.js";
export type SourceIncident = Readonly<{
  id: string;
  code: HealthAlertCode | DownloadIncidentCode;
  severity: "warning" | "critical";
  openedAtMs: number;
  lastSeenMs: number;
  acknowledgedAtMs: number | null;
  lastObservedCount?: number;
  scope?: "transfer";
  closedAtMs: number | null;
  resolution:
    | "condition-not-observed"
    | "observed-recovery"
    | "observed-severity-change"
    | "activation-ended"
    | "restored"
    | null;
  status:
    | "open"
    | "acknowledged"
    | "resolved"
    | "severity-changed"
    | "interrupted"
    | "condition-ended";
  stale: boolean;
}>;
export type SourceIncidentFilter = Readonly<{
  code?: SourceIncident["code"] | undefined;
  severity?: SourceIncident["severity"] | undefined;
  status?: SourceIncident["status"] | undefined;
  scope?: "source" | "transfer" | undefined;
}>;
export type SourceIncidentReport = Readonly<{
  source: string;
  filter?: SourceIncidentFilter;
  observedAtMs: number;
  days: 1 | 7 | 30 | 365;
  fromMs: number;
  total: number;
  truncated: boolean;
  incidents: readonly SourceIncident[];
  groups: readonly Readonly<{
    code: HealthAlertCode | DownloadIncidentCode;
    episodes: number;
    open: number;
    acknowledgedOpen: number;
  }>[];
  basis: "retained-alert-episodes-current-activation";
}>;
