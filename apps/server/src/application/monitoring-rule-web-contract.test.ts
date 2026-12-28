import { expect, test } from "vitest";
import {
  monitoringRuleCommand,
  monitoringRuleOutput,
  monitoringRuleWebInput,
  matchesMonitoringRuleOutput,
} from "./monitoring-rule-web-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  other = "arr-66666666-7777-4888-8999-aaaaaaaaaaaa",
  ruleId = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  proof = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const target = {
  kind: "radarr-movie" as const,
  nativeMovieId: 81,
  tmdbId: 420,
};
const finalPolicy = { kind: "duration" as const, durationMs: 60000 },
  startAtMs = 12345678;
const query = {
  source,
  target,
  startAtMs,
  desiredMonitored: true,
  finalPolicy,
};
const command = monitoringRuleCommand.parse({ action: "prepare", query });
const preview = monitoringRuleOutput.parse({
  state: "monitoring-rule-preview",
  proof,
  ruleId,
  target,
  source,
  startAtMs,
  before: false,
  after: true,
  finalPolicy,
  expiresInMs: 120000,
  explicitConfirmationRequired: true,
  searchRequested: false,
  startOperationId: ruleId,
  restoreOperationId: proof,
});
const summary = monitoringRuleOutput.parse({
  state: "rule-recorded",
  ruleId,
  source,
  target,
  channel: "web",
  status: "scheduled",
  reason: "confirmed",
  initialMonitored: false,
  desiredMonitored: true,
  startAtMs,
  finalPolicy,
  nextCheckMs: startAtMs,
  approvedAtMs: 1000,
  updatedAtMs: 1000,
  runs: [],
  runsTruncated: false,
});
const read = monitoringRuleCommand.parse({
  action: "read",
  query: { source, targetKind: "radarr-movie", ruleId },
});
const listQuery = {
  source,
  targetKind: "radarr-movie",
  limit: 1,
  before: null,
};
const list = monitoringRuleCommand.parse({ action: "list", query: listQuery });
test("strict inputs bind source, operation, explicit confirmation and target scope", () => {
  expect(
    monitoringRuleWebInput.safeParse({
      action: "monitoring-rule",
      draftId: source,
      command,
    }).success,
  ).toBe(true);
  expect(
    monitoringRuleWebInput.safeParse({
      action: "monitoring-rule",
      draftId: other,
      command,
    }).success,
  ).toBe(false);
  expect(
    monitoringRuleCommand.safeParse({
      action: "confirm",
      query: {
        source,
        targetKind: "radarr-movie",
        ruleId,
        proof,
        confirmedByUser: false,
      },
    }).success,
  ).toBe(false);
  expect(
    monitoringRuleCommand.safeParse({
      action: "confirm",
      query: { source, targetKind: "radarr-movie", ruleId, proof },
    }).success,
  ).toBe(false);
  expect(
    monitoringRuleCommand.safeParse({
      action: "cancel",
      query: {
        source,
        targetKind: "radarr-movie",
        ruleId,
        confirmedByUser: true,
      },
    }).success,
  ).toBe(true);
  expect(
    monitoringRuleCommand.safeParse({
      action: "pause",
      query: { source, targetKind: "radarr-movie", ruleId },
    }).success,
  ).toBe(false);
  expect(
    monitoringRuleCommand.safeParse({
      action: "list",
      query: { ...listQuery, limit: 51 },
    }).success,
  ).toBe(false);
});
test("preview must match every reviewed field, and cannot be returned for another operation", () => {
  expect(matchesMonitoringRuleOutput(preview, command)).toBe(true);
  expect(matchesMonitoringRuleOutput(preview, read)).toBe(false);
  if (preview.state !== "monitoring-rule-preview") throw Error("fixture");
  for (const changes of [
    { source: other },
    { target: { ...target, tmdbId: 421 } },
    { startAtMs: 1 },
    { after: false },
    { before: true },
    { finalPolicy: { kind: "none" as const } },
  ])
    expect(
      matchesMonitoringRuleOutput({ ...preview, ...changes }, command),
    ).toBe(false);
  expect(
    monitoringRuleOutput.safeParse({ ...preview, searchRequested: true })
      .success,
  ).toBe(false);
});
test("rule record must preserve owner-facing identity and target type; list is source-bound and bounded", () => {
  if (summary.state !== "rule-recorded") throw Error("fixture");
  expect(matchesMonitoringRuleOutput(summary, read)).toBe(true);
  expect(matchesMonitoringRuleOutput(summary, command)).toBe(false);
  expect(matchesMonitoringRuleOutput({ ...summary, source: other }, read)).toBe(
    false,
  );
  expect(matchesMonitoringRuleOutput({ ...summary, ruleId: proof }, read)).toBe(
    false,
  );
  expect(
    matchesMonitoringRuleOutput(
      {
        ...summary,
        target: { kind: "sonarr-series", seriesId: 81, tvdbId: 420 },
      },
      read,
    ),
  ).toBe(false);
  const l = monitoringRuleOutput.parse({
    state: "rule-list",
    source,
    targetKind: "radarr-movie",
    entries: [summary],
    next: null,
    automationAvailable: true,
  });
  if (l.state !== "rule-list") throw Error("fixture");
  expect(matchesMonitoringRuleOutput(l, list)).toBe(true);
  expect(matchesMonitoringRuleOutput(l, read)).toBe(false);
  expect(matchesMonitoringRuleOutput({ ...l, source: other }, list)).toBe(
    false,
  );
  expect(
    matchesMonitoringRuleOutput({ ...l, targetKind: "sonarr-series" }, list),
  ).toBe(false);
  expect(
    matchesMonitoringRuleOutput({ ...l, entries: [summary, summary] }, list),
  ).toBe(false);
  expect(
    matchesMonitoringRuleOutput(
      { ...l, entries: [{ ...summary, source: other }] },
      list,
    ),
  ).toBe(false);
  expect(
    matchesMonitoringRuleOutput(
      {
        ...l,
        entries: [
          {
            ...summary,
            target: { kind: "sonarr-series", seriesId: 81, tvdbId: 420 },
          },
        ],
      },
      list,
    ),
  ).toBe(false);
  expect(matchesMonitoringRuleOutput({ state: "stale-review" }, read)).toBe(
    true,
  );
});
