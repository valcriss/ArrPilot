/** MIS-007 / QUA-007: a deterministic, consultative preview. None of the
 * results confers permission to reserve or dispatch a command. An eventual
 * scheduler must recheck the complete evidence under its own durable consent. */
export const scheduledSearchLimits = Object.freeze({
  perRun: 10,
  perDay: 50,
  cooldownMs: 86_400_000,
  perInstance: 1,
  maxEvidenceAgeMs: 5 * 60_000,
});

export type SearchRuleMode = "missing" | "upgrade";
export type SearchRuleTarget = Readonly<{
  key: string;
  profileRevision: string;
  priority: number;
}>;
export type SearchRule = Readonly<{
  ruleId: string;
  creatorId: string;
  sourceId: string;
  activationId: string;
  writeEpoch: string;
  version: number;
  mode: SearchRuleMode;
  status: "draft" | "scheduled" | "suspended" | "cancelled" | "completed";
  nextRunMs: number;
  intervalMs: number;
  perRun: number;
  perDay: number;
  cooldownMs: number;
  targets: readonly SearchRuleTarget[];
}>;
export type SearchRuleObservation = Readonly<{
  key: string;
  profileRevision: string;
  observedAtMs: number;
  monitored: boolean;
  eligibility: "missing" | "upgrade" | "achieved" | "ineligible" | "unknown";
  queue: "clear" | "active" | "unknown";
  command: "clear" | "unresolved" | "unknown";
  excluded: boolean;
  lastAttemptMs: number | null;
}>;
export type SearchRuleReview = Readonly<{
  nowMs: number;
  ruleId: string;
  version: number;
  sourceId: string;
  activationId: string;
  writeEpoch: string;
  creatorId: string;
  // This is a separate scheduled-search consent; a Web/MCP grant is not enough.
  schedulerConsent: boolean;
  creatorCanWrite: boolean;
  sourceAvailable: boolean;
  maintenance: boolean;
  commandHold: boolean;
  attemptsInLast24h: number;
  runningOnInstance: number;
  observations: readonly SearchRuleObservation[];
}>;
type BlockReason =
  | "not-scheduled"
  | "not-due"
  | "rule-invalid"
  | "binding-changed"
  | "consent-unavailable"
  | "write-access-revoked"
  | "source-unavailable"
  | "maintenance"
  | "command-hold"
  | "quota-unverified"
  | "instance-busy"
  | "daily-quota"
  | "evidence-conflict";
type ItemReason =
  | "eligible-at-review"
  | "target-achieved"
  | "profile-changed"
  | "unknown"
  | "not-monitored"
  | "ineligible"
  | "excluded"
  | "queue-active"
  | "command-unresolved"
  | "cooldown"
  | "run-quota";
export type SearchRulePreview = Readonly<{
  state: "blocked" | "reviewed";
  reason: BlockReason | null;
  execution: "not-attempted";
  items: readonly Readonly<{ key: string; reason: ItemReason }>[];
}>;

const time = (n: number) =>
  Number.isSafeInteger(n) && n > 0 && n <= 8_640_000_000_000_000;
const bounded = (n: number, min: number, max: number) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const opaque = (s: string) =>
  typeof s === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(s);
const revision = (s: string) =>
  typeof s === "string" && /^[a-f0-9]{64}$/u.test(s);

export function validSearchRule(rule: SearchRule): boolean {
  return (
    [
      rule.ruleId,
      rule.creatorId,
      rule.sourceId,
      rule.activationId,
      rule.writeEpoch,
    ].every(opaque) &&
    bounded(rule.version, 1, Number.MAX_SAFE_INTEGER) &&
    ["missing", "upgrade"].includes(rule.mode) &&
    ["draft", "scheduled", "suspended", "cancelled", "completed"].includes(
      rule.status,
    ) &&
    time(rule.nextRunMs) &&
    bounded(
      rule.intervalMs,
      scheduledSearchLimits.cooldownMs,
      365 * scheduledSearchLimits.cooldownMs,
    ) &&
    bounded(rule.perRun, 1, scheduledSearchLimits.perRun) &&
    bounded(rule.perDay, rule.perRun, scheduledSearchLimits.perDay) &&
    bounded(
      rule.cooldownMs,
      scheduledSearchLimits.cooldownMs,
      365 * scheduledSearchLimits.cooldownMs,
    ) &&
    rule.targets.length >= 1 &&
    rule.targets.length <= 25 &&
    new Set(rule.targets.map((t) => t.key)).size === rule.targets.length &&
    rule.targets.every(
      (t) =>
        opaque(t.key) &&
        revision(t.profileRevision) &&
        bounded(t.priority, 0, 100),
    )
  );
}

export function previewScheduledSearch(
  rule: SearchRule,
  review: SearchRuleReview,
): SearchRulePreview {
  const block = (reason: BlockReason): SearchRulePreview => ({
    state: "blocked",
    reason,
    execution: "not-attempted",
    items: [],
  });
  if (!validSearchRule(rule) || !time(review.nowMs))
    return block("rule-invalid");
  if (rule.status !== "scheduled") return block("not-scheduled");
  if (rule.nextRunMs > review.nowMs) return block("not-due");
  if (
    rule.ruleId !== review.ruleId ||
    rule.version !== review.version ||
    rule.sourceId !== review.sourceId ||
    rule.activationId !== review.activationId ||
    rule.writeEpoch !== review.writeEpoch ||
    rule.creatorId !== review.creatorId
  )
    return block("binding-changed");
  if (review.schedulerConsent !== true) return block("consent-unavailable");
  if (review.creatorCanWrite !== true) return block("write-access-revoked");
  if (review.sourceAvailable !== true) return block("source-unavailable");
  if (review.maintenance !== false) return block("maintenance");
  if (review.commandHold !== false) return block("command-hold");
  if (
    !bounded(review.attemptsInLast24h, 0, Number.MAX_SAFE_INTEGER) ||
    !bounded(review.runningOnInstance, 0, Number.MAX_SAFE_INTEGER)
  )
    return block("quota-unverified");
  if (review.runningOnInstance >= scheduledSearchLimits.perInstance)
    return block("instance-busy");
  const limit = Math.min(rule.perRun, rule.perDay - review.attemptsInLast24h);
  if (limit <= 0) return block("daily-quota");

  const observations = new Map(review.observations.map((o) => [o.key, o]));
  if (
    observations.size !== review.observations.length ||
    review.observations.some((o) => !rule.targets.some((t) => t.key === o.key))
  )
    return block("evidence-conflict");

  let eligible = 0;
  return {
    state: "reviewed",
    reason: null,
    execution: "not-attempted",
    items: [...rule.targets]
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
      )
      .map((target) => {
        const o = observations.get(target.key);
        let reason: ItemReason;
        if (
          !o ||
          !time(o.observedAtMs) ||
          o.observedAtMs > review.nowMs ||
          review.nowMs - o.observedAtMs >
            scheduledSearchLimits.maxEvidenceAgeMs ||
          (o.lastAttemptMs !== null &&
            (!time(o.lastAttemptMs) || o.lastAttemptMs > review.nowMs)) ||
          typeof o.excluded !== "boolean" ||
          typeof o.monitored !== "boolean"
        )
          reason = "unknown";
        else if (target.profileRevision !== o.profileRevision)
          reason = "profile-changed";
        else if (o.eligibility === "achieved") reason = "target-achieved";
        else if (!o.monitored) reason = "not-monitored";
        else if (o.excluded) reason = "excluded";
        else if (o.eligibility === "unknown") reason = "unknown";
        else if (o.eligibility !== rule.mode) reason = "ineligible";
        else if (o.queue === "active") reason = "queue-active";
        else if (o.command === "unresolved") reason = "command-unresolved";
        else if (o.queue !== "clear" || o.command !== "clear")
          reason = "unknown";
        else if (
          o.lastAttemptMs !== null &&
          review.nowMs - o.lastAttemptMs < rule.cooldownMs
        )
          reason = "cooldown";
        else if (eligible >= limit) reason = "run-quota";
        else {
          reason = "eligible-at-review";
          eligible++;
        }
        return { key: target.key, reason };
      }),
  };
}
