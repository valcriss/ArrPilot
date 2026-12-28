import type { HealthAlertCode } from "./arr-health-types.js";
export type SourceIncident = Readonly<{
  id: string;
  code: HealthAlertCode;
  severity: "warning" | "critical";
  openedAtMs: number;
  lastSeenMs: number;
  acknowledgedAtMs: number | null;
  closedAtMs: number | null;
  resolution:
    | "observed-recovery"
    | "observed-severity-change"
    | "activation-ended"
    | "restored"
    | null;
  status:
    "open" | "acknowledged" | "resolved" | "severity-changed" | "interrupted";
  stale: boolean;
}>;
export type SourceIncidentReport = Readonly<{
  source: string;
  observedAtMs: number;
  days: 1 | 7 | 30 | 365;
  fromMs: number;
  total: number;
  truncated: boolean;
  incidents: readonly SourceIncident[];
  groups: readonly Readonly<{
    code: HealthAlertCode;
    episodes: number;
    open: number;
    acknowledgedOpen: number;
  }>[];
  basis: "retained-alert-episodes-current-activation";
}>;
