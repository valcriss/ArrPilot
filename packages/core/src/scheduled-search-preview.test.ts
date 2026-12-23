import { describe, expect, it } from "vitest";
import {
  previewScheduledSearch,
  validSearchRule,
  scheduledSearchLimits,
  type SearchRule,
  type SearchRuleObservation,
  type SearchRuleReview,
} from "./scheduled-search-preview.js";

const day = scheduledSearchLimits.cooldownMs;
const now = 1234567890000;
const rev = "a".repeat(64);
const targets = Array.from({ length: 12 }, (_, i) => ({
  key: "movie-" + (i + 1),
  profileRevision: rev,
  priority: i,
}));
const rule: SearchRule = {
  ruleId: "rule-1",
  creatorId: "user-1",
  sourceId: "source-1",
  activationId: "epoch-1",
  writeEpoch: "grant-1",
  version: 1,
  mode: "missing",
  status: "scheduled",
  nextRunMs: now,
  intervalMs: day,
  perRun: 10,
  perDay: 50,
  cooldownMs: day,
  targets,
};
const observations: SearchRuleObservation[] = targets.map((t) => ({
  key: t.key,
  profileRevision: rev,
  observedAtMs: now,
  monitored: true,
  eligibility: "missing",
  queue: "clear",
  command: "clear",
  excluded: false,
  lastAttemptMs: null,
}));
const review: SearchRuleReview = {
  nowMs: now,
  ruleId: rule.ruleId,
  version: 1,
  sourceId: rule.sourceId,
  activationId: rule.activationId,
  writeEpoch: rule.writeEpoch,
  creatorId: rule.creatorId,
  schedulerConsent: true,
  creatorCanWrite: true,
  sourceAvailable: true,
  maintenance: false,
  commandHold: false,
  attemptsInLast24h: 0,
  runningOnInstance: 0,
  observations,
};
describe("scheduled search eligibility preview", () => {
  it("only identifies exact ordered candidates within run and daily limits", () => {
    const result = previewScheduledSearch(rule, review);
    expect(result.execution).toBe("not-attempted");
    expect(result.items.map((x) => x.key)).toEqual(
      [...targets].reverse().map((x) => x.key),
    );
    expect(
      result.items.filter((x) => x.reason === "eligible-at-review"),
    ).toHaveLength(10);
    expect(result.items.filter((x) => x.reason === "run-quota")).toHaveLength(
      2,
    );
    expect(
      previewScheduledSearch(rule, {
        ...review,
        attemptsInLast24h: 49,
      }).items.filter((x) => x.reason === "eligible-at-review"),
    ).toHaveLength(1);
    expect(
      previewScheduledSearch(rule, { ...review, attemptsInLast24h: 50 }).reason,
    ).toBe("daily-quota");
  });
  it.each([
    [{ status: "draft" }, "not-scheduled"],
    [{ status: "suspended" }, "not-scheduled"],
    [{ status: "cancelled" }, "not-scheduled"],
    [{ status: "completed" }, "not-scheduled"],
    [{ nextRunMs: now + 1 }, "not-due"],
    [{ perRun: 11 }, "rule-invalid"],
    [{ perDay: 51 }, "rule-invalid"],
    [{ cooldownMs: day - 1 }, "rule-invalid"],
    [{ targets: [] }, "rule-invalid"],
    [{ targets: [targets[0]!, targets[0]!] }, "rule-invalid"],
  ] as const)("fails closed for rule %j", (patch, reason) => {
    expect(previewScheduledSearch({ ...rule, ...patch }, review)).toEqual({
      state: "blocked",
      reason,
      execution: "not-attempted",
      items: [],
    });
  });
  it.each([
    [{ version: 2 }, "binding-changed"],
    [{ creatorId: "someone-else" }, "binding-changed"],
    [{ sourceId: "source-2" }, "binding-changed"],
    [{ activationId: "new-activation" }, "binding-changed"],
    [{ writeEpoch: "new-grant" }, "binding-changed"],
    [{ schedulerConsent: false }, "consent-unavailable"],
    [{ creatorCanWrite: false }, "write-access-revoked"],
    [{ sourceAvailable: false }, "source-unavailable"],
    [{ maintenance: true }, "maintenance"],
    [{ commandHold: true }, "command-hold"],
    [{ attemptsInLast24h: -1 }, "quota-unverified"],
    [{ runningOnInstance: 1 }, "instance-busy"],
  ] as const)("blocks stale or unsafe review %j", (patch, reason) => {
    expect(previewScheduledSearch(rule, { ...review, ...patch }).reason).toBe(
      reason,
    );
  });
  it.each([
    [{ observedAtMs: now + 1 }, "unknown"],
    [{ observedAtMs: now - 300001 }, "unknown"],
    [{ profileRevision: "b".repeat(64) }, "profile-changed"],
    [{ monitored: false }, "not-monitored"],
    [{ eligibility: "achieved" }, "target-achieved"],
    [{ eligibility: "upgrade" }, "ineligible"],
    [{ eligibility: "unknown" }, "unknown"],
    [{ excluded: true }, "excluded"],
    [{ queue: "active" }, "queue-active"],
    [{ queue: "unknown" }, "unknown"],
    [{ command: "unresolved" }, "command-unresolved"],
    [{ command: "unknown" }, "unknown"],
    [{ lastAttemptMs: now - day + 1 }, "cooldown"],
    [{ lastAttemptMs: now + 1 }, "unknown"],
    [{ lastAttemptMs: now - day }, "eligible-at-review"],
  ] as const)(
    "considers fresh independent per-target evidence %j",
    (patch, reason) => {
      const target = targets[0]!;
      expect(
        previewScheduledSearch(
          { ...rule, targets: [target] },
          { ...review, observations: [{ ...observations[0]!, ...patch }] },
        ).items,
      ).toEqual([{ key: target.key, reason }]);
    },
  );
  it("never substitutes another target or accepts duplicate evidence", () => {
    const [target] = targets;
    const one = { ...rule, targets: [target!] };
    expect(
      previewScheduledSearch(one, { ...review, observations: [] }).items[0]
        ?.reason,
    ).toBe("unknown");
    expect(
      previewScheduledSearch(one, {
        ...review,
        observations: [observations[1]!],
      }).reason,
    ).toBe("evidence-conflict");
    expect(
      previewScheduledSearch(one, {
        ...review,
        observations: [observations[0]!, observations[0]!],
      }).reason,
    ).toBe("evidence-conflict");
  });
  it("supports upgrades only when native evidence reports upgrade eligibility", () => {
    const upgrade: SearchRule = {
      ...rule,
      mode: "upgrade",
      targets: [targets[0]!],
    };
    expect(validSearchRule(upgrade)).toBe(true);
    expect(
      previewScheduledSearch(upgrade, {
        ...review,
        observations: [observations[0]!],
      }).items[0]?.reason,
    ).toBe("ineligible");
    expect(
      previewScheduledSearch(upgrade, {
        ...review,
        observations: [{ ...observations[0]!, eligibility: "upgrade" }],
      }).items[0]?.reason,
    ).toBe("eligible-at-review");
  });
});
