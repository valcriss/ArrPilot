import type { ScheduledSearchDraft } from "./scheduled-search-draft.js";
export type RuleStatus = "enabled" | "suspended" | "cancelled" | "completed";
export type Reason =
  | "approved"
  | "cycle-finished"
  | "maintenance"
  | "source-unavailable"
  | "authorization-changed"
  | "profile-changed"
  | "command-hold"
  | "uncertain"
  | "interrupted"
  | "restored"
  | "operator-cancelled"
  | "target-achieved"
  | "quota"
  | "invalid-evidence";
export type RunOutcome = Exclude<
  Reason,
  | "approved"
  | "interrupted"
  | "restored"
  | "operator-cancelled"
  | "authorization-changed"
>;
export type ScheduledRuleApprovalPreview = Readonly<{
  draftId: string;
  configurationDigest: string;
  sourceId: string;
  nextRunMs: number;
  perRun: number;
  perDay: number;
  cooldownMs: number;
  effect: "separate-durable-scheduler-consent";
}>;
export type ScheduledRuleSummary = Readonly<{
  ruleId: string;
  draftId: string;
  sourceId: string;
  status: RuleStatus;
  reason: Reason;
  nextRunMs: number | null;
}>;
export type ScheduledRunClaim = Readonly<{
  state: "claimed";
  ruleId: string;
  runId: string;
  claimId: string;
  dueAtMs: number;
  draft: ScheduledSearchDraft;
}>;
export type SchedulerObservation = Readonly<{
  sourceId: string;
  activationId: string;
  observedAtMs: number;
  state: "ready" | "maintenance" | "unavailable";
}>;
export type SchedulerRunBinding = Readonly<{
  ruleId: string;
  runId: string;
  draft: ScheduledSearchDraft;
  startedAtMs: number;
}>;
export type WorkerAction = "reserve" | "claim" | "admit-dispatch" | "settle";
export type WorkerRequest = Readonly<{
  targetKey: string;
  commandClaimId?: string;
  outcome?: "accepted" | "rejected" | "outcome-unknown";
  nativeCommandId?: number;
}>;

export type ScheduledDueRule = Readonly<{
  ruleId: string;
  sourceId: string;
  activationId: string;
}>;
export type ScheduledClaimResult =
  ScheduledRunClaim | { state: "not-due" | "blocked" | "deferred" };

export type SchedulerHealthBinding = Readonly<{
  ruleId: string;
  sourceId: string;
  activationId: string;
  creatorId: string;
  writeEpoch: string;
  nativeVersion: string;
  maintenance: boolean;
}>;
export type SchedulerMaintenanceInput = Readonly<{
  sourceId: string;
  startsAtMs: number;
  durationMs: number;
  repeatMs: 0 | 86400000 | 604800000;
  endsAtMs: number;
}>;

export type SchedulerReceiptBinding = Readonly<{
  ruleId: string;
  runId: string;
  creatorId: string;
  activationId: string;
  writeEpoch: string;
  receipt: import("./startup-check.mjs").CommandReceipt;
}>;
export type SchedulerTerminalEvidence = Readonly<{
  ruleId: string;
  runId: string;
  operationId: string;
  nativeCommandId: number;
  receiptUpdatedAtMs: number;
  queuedAtMs: number;
  observedAtMs: number;
  terminalStatus: "completed" | "failed" | "aborted" | "cancelled";
}>;

export type SchedulerMaintenanceSummary = SchedulerMaintenanceInput &
  Readonly<{
    id: string;
    active: boolean;
    cancelledAtMs: number | null;
  }>;

export type SchedulerInventory = Readonly<{
  source: string;
  observedAtMs: number;
  rules: readonly (ScheduledRuleSummary &
    Readonly<{
      binding: "current" | "changed";
      latestRun: Readonly<{
        id: string;
        state: "claimed" | "completed" | "deferred" | "suspended" | "uncertain";
        reason: Exclude<Reason, "approved"> | "admitted";
        startedAtMs: number;
        finishedAtMs: number | null;
        durationMs: number | null;
      }> | null;
    }>)[];
  rulesTruncated: boolean;
  windows: readonly SchedulerMaintenanceSummary[];
  windowsTruncated: boolean;
}>;
