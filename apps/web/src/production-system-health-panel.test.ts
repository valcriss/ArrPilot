import { expect, test } from "vitest";
import { readProductionSystemHealthPanel } from "./production-system-health-panel";
function fixture() {
  return {
    observedAtMs: 1800000000000,
    database: {
      journalMode: "wal",
      allocatedBytes: 8192,
      reusableBytes: 4096,
      schemaMigrations: 10,
    },
    process: { uptimeSeconds: 30, rssBytes: 1048576, nodeVersion: "24.24.0" },
    sources: {
      enabled: 4,
      drafts: 1,
      operational: 1,
      degraded: 1,
      unavailable: 0,
      maintenance: 1,
      unknown: 1,
    },
    activeAlerts: 1,
    unresolvedCommands: 2,
    runtime: {
      scheduler: null,
      collector: { installed: true, running: false },
      mcpAvailable: false,
      backupStatus: "unknown",
    },
  };
}
test("reads only display-safe aggregate data and keeps unobserved values unknown", () => {
  const snapshot = fixture();
  const report = readProductionSystemHealthPanel({
    ...snapshot,
    notifications: {
      items: [{ id: "fixture-private-id", message: "do not render" }],
    },
    process: { ...snapshot.process, privatePath: "/private/path" },
  });
  expect(report).toEqual({
    observedAtMs: snapshot.observedAtMs,
    uptimeSeconds: 30,
    rssBytes: 1048576,
    allocatedBytes: 8192,
    reusableBytes: 4096,
    databaseWal: true,
    sourcesEnabled: 4,
    sourcesDrafts: 1,
    sources: {
      operational: 1,
      degraded: 1,
      unavailable: 0,
      maintenance: 1,
      unknown: 1,
    },
    activeAlerts: 1,
    unresolvedCommands: 2,
    scheduler: "not-installed",
    collector: "idle",
    mcpAvailable: false,
    backup: "unknown",
  });
  expect(JSON.stringify(report)).not.toMatch(
    /fixture-private-id|privatePath|do not render|nodeVersion/,
  );
  const known = readProductionSystemHealthPanel({
    ...snapshot,
    runtime: {
      scheduler: { installed: true, running: true },
      collector: { installed: false, running: false },
      mcpAvailable: true,
      backupStatus: "verified",
      backup: {
        enabled: true,
        state: "verified",
        archiveEvidence: "verified",
        lastSuccessAtMs: 1800000000000,
        attemptsToday: 1,
        overdue: false,
      },
    },
  });
  expect(known).toMatchObject({
    scheduler: "running",
    collector: "not-installed",
    mcpAvailable: true,
    backup: "verified",
    backupEvidence: {
      archive: "verified",
      lastSuccessAtMs: 1800000000000,
      attemptsToday: 1,
      overdue: false,
    },
  });
});
test.each([
  null,
  [],
  { ...fixture(), observedAtMs: 0 },
  { ...fixture(), observedAtMs: 8_640_000_000_000_001 },
  { ...fixture(), sources: { ...fixture().sources, enabled: 5 } },
  { ...fixture(), sources: { ...fixture().sources, unknown: -1 } },
  { ...fixture(), database: { ...fixture().database, reusableBytes: 8193 } },
  { ...fixture(), database: { ...fixture().database, journalMode: "fixture" } },
  { ...fixture(), process: { ...fixture().process, uptimeSeconds: "30" } },
  { ...fixture(), runtime: { ...fixture().runtime, backupStatus: "secret" } },
  { ...fixture(), runtime: { ...fixture().runtime, mcpAvailable: 1 } },
  {
    ...fixture(),
    runtime: {
      ...fixture().runtime,
      scheduler: { installed: false, running: true },
    },
  },
  { ...fixture(), activeAlerts: Number.NaN },
])("rejects malformed or contradictory health evidence", (value) => {
  expect(() => readProductionSystemHealthPanel(value)).toThrow();
});

test("historical success remains separate from current changed archive evidence", () => {
  const snapshot = fixture();
  const report = readProductionSystemHealthPanel({
    ...snapshot,
    runtime: {
      ...snapshot.runtime,
      backupStatus: "missing-or-changed",
      backup: {
        enabled: true,
        state: "missing-or-changed",
        archiveEvidence: "missing-or-changed",
        lastSuccessAtMs: 1799999999999,
        attemptsToday: 3,
        overdue: true,
        privatePath: "/never",
      },
    },
  });
  expect(report).toMatchObject({
    backup: "missing-or-changed",
    backupEvidence: {
      archive: "missing-or-changed",
      lastSuccessAtMs: 1799999999999,
      attemptsToday: 3,
      overdue: true,
    },
  });
  expect(JSON.stringify(report)).not.toContain("/never");
});
test.each([
  { backupStatus: "verified" },
  {
    backupStatus: "verified",
    backup: {
      enabled: true,
      state: "verified",
      archiveEvidence: "unknown",
      lastSuccessAtMs: 1800000000000,
      attemptsToday: 1,
      overdue: false,
    },
  },
  {
    backupStatus: "failed",
    backup: {
      enabled: true,
      state: "verified",
      archiveEvidence: "verified",
      lastSuccessAtMs: 1800000000000,
      attemptsToday: 1,
      overdue: false,
    },
  },
  {
    backupStatus: "pending",
    backup: {
      enabled: true,
      state: "pending",
      archiveEvidence: "unknown",
      lastSuccessAtMs: null,
      attemptsToday: 4,
      overdue: false,
    },
  },
])("rejects contradictory or unbounded backup evidence", (runtime) => {
  expect(() =>
    readProductionSystemHealthPanel({
      ...fixture(),
      runtime: { ...fixture().runtime, ...runtime },
    }),
  ).toThrow();
});
