import { ruleCutoffTargetSummary } from "./monitoring-rule-cutoff.js";
import { z } from "zod";
import { monitoringRuleDraft } from "./monitoring-rule-contract.js";
import {
  monitoringRulePrepareQuery,
  monitoringRuleConfirmQuery,
  monitoringRuleDiscardQuery,
  monitoringRuleListQuery,
  monitoringRuleManageQuery,
  monitoringRuleReadQuery,
} from "./active-monitoring-rule-review.js";
const source = monitoringRuleDraft.shape.source,
  target = monitoringRuleDraft.shape.target,
  finalPolicy = monitoringRuleDraft.shape.finalPolicy,
  uuid = z.uuidv4(),
  time = z.int().positive();
const run = z.strictObject({
  phase: z.enum(["start", "restore"]),
  operationId: uuid.nullable(),
  state: z.enum([
    "claimed",
    "deferred",
    "suspended",
    "observed",
    "unknown",
    "refused",
  ]),
  reason: z.string().min(1).max(64),
  claimedAtMs: time,
  finishedAtMs: time.nullable(),
  origin: z.literal("scheduler"),
});
export const monitoringRuleSummary = z.strictObject({
  state: z.literal("rule-recorded"),
  ruleId: uuid,
  source,
  target,
  channel: z.enum(["web", "mcp"]),
  status: z.enum(["scheduled", "suspended", "cancelled", "completed"]),
  reason: z.string().min(1).max(64),
  initialMonitored: z.boolean(),
  desiredMonitored: z.boolean(),
  startAtMs: time,
  finalPolicy,
  nextCheckMs: time.nullable(),
  approvedAtMs: time,
  updatedAtMs: time,
  runs: z.array(run).max(20),
  runsTruncated: z.boolean(),
  supersedes: uuid.optional(),
  supersededBy: uuid.optional(),
});
export const monitoringRuleOutput = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.enum([
      "not-submitted",
      "stale-review",
      "already-configured",
      "not-verifiable",
      "discarded",
      "not-authorized",
      "conflict",
      "unavailable",
      "invalid",
    ]),
  }),
  z.strictObject({
    state: z.literal("monitoring-rule-preview"),
    proof: uuid,
    ruleId: uuid,
    target,
    source,
    startAtMs: time,
    before: z.boolean(),
    after: z.boolean(),
    finalPolicy,
    qualityTarget: ruleCutoffTargetSummary.optional(),
    replaces: z
      .strictObject({
        ruleId: uuid,
        updatedAtMs: time,
        status: z.enum(["scheduled", "suspended"]),
        startAtMs: time,
        desiredMonitored: z.boolean(),
        finalPolicy,
      })
      .optional(),
    expiresInMs: z.literal(120000),
    explicitConfirmationRequired: z.literal(true),
    searchRequested: z.literal(false),
    startOperationId: uuid,
    restoreOperationId: uuid.nullable(),
  }),
  monitoringRuleSummary,
  z.strictObject({
    state: z.literal("rule-list"),
    source,
    targetKind: z.enum(["radarr-movie", "sonarr-series"]),
    entries: z.array(monitoringRuleSummary).max(50),
    counts: z
      .strictObject({
        scheduled: z.int().nonnegative(),
        suspended: z.int().nonnegative(),
        completed: z.int().nonnegative(),
        cancelled: z.int().nonnegative(),
      })
      .optional(),
    next: z.strictObject({ approvedAtMs: time, ruleId: uuid }).nullable(),
    automationAvailable: z.boolean(),
    qualityCutoffAvailable: z.boolean().optional(),
  }),
]);
export const monitoringRuleCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("prepare"),
    query: monitoringRulePrepareQuery,
  }),
  z.strictObject({
    action: z.literal("confirm"),
    query: monitoringRuleConfirmQuery,
  }),
  z.strictObject({
    action: z.literal("discard"),
    query: monitoringRuleDiscardQuery,
  }),
  z.strictObject({ action: z.literal("list"), query: monitoringRuleListQuery }),
  z.strictObject({ action: z.literal("read"), query: monitoringRuleReadQuery }),
  z.strictObject({
    action: z.literal("pause"),
    query: monitoringRuleManageQuery,
  }),
  z.strictObject({
    action: z.literal("cancel"),
    query: monitoringRuleManageQuery,
  }),
]);
export const monitoringRuleWebInput = z
  .strictObject({
    action: z.literal("monitoring-rule"),
    draftId: source,
    command: monitoringRuleCommand,
  })
  .refine((v) => v.draftId === v.command.query.source);
export function matchesMonitoringRuleOutput(
  output: z.infer<typeof monitoringRuleOutput>,
  command: z.infer<typeof monitoringRuleCommand>,
) {
  if (output.state === "monitoring-rule-preview") {
    if (command.action !== "prepare") return false;
    const q = command.query;
    return (
      output.source === q.source &&
      JSON.stringify(output.target) === JSON.stringify(q.target) &&
      output.startAtMs === q.startAtMs &&
      output.after === q.desiredMonitored &&
      output.before !== output.after &&
      output.replaces?.ruleId === q.replacesRuleId &&
      JSON.stringify(output.finalPolicy) === JSON.stringify(q.finalPolicy) &&
      Boolean(output.qualityTarget) ===
        (q.finalPolicy.kind === "condition" &&
          q.finalPolicy.condition.kind.endsWith("-cutoff"))
    );
  }
  if (output.state === "rule-recorded") {
    if (
      !["confirm", "read", "pause", "cancel"].includes(command.action) ||
      !("ruleId" in command.query)
    )
      return false;
    return (
      output.source === command.query.source &&
      output.target.kind === command.query.targetKind &&
      output.ruleId === command.query.ruleId &&
      (command.action !== "confirm" ||
        output.supersedes === command.query.replacesRuleId)
    );
  }
  if (output.state === "rule-list") {
    if (command.action !== "list") return false;
    return (
      output.source === command.query.source &&
      output.targetKind === command.query.targetKind &&
      output.entries.length <= command.query.limit &&
      (!output.counts ||
        ["scheduled", "suspended", "completed", "cancelled"].every(
          (k) =>
            output.entries.filter((r) => r.status === k).length <=
            output.counts![k as keyof typeof output.counts],
        )) &&
      (!output.qualityCutoffAvailable || output.automationAvailable) &&
      output.entries.every(
        (r) =>
          r.source === output.source && r.target.kind === output.targetKind,
      )
    );
  }
  return true;
}
