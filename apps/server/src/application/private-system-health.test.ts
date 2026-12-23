import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import { createPrivateSystemHealth } from "./private-system-health.js";
const at = 1800000000000;
const snapshot = {
  observedAtMs: at,
  database: {
    journalMode: "wal" as const,
    allocatedBytes: 8192,
    reusableBytes: 4096,
    schemaMigrations: 10,
  },
  sources: {
    enabled: 1,
    drafts: 0,
    operational: 0,
    degraded: 0,
    unavailable: 0,
    maintenance: 0,
    unknown: 1,
  },
  scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
  activeAlerts: 0,
  unresolvedCommands: 0,
};
test("local system health requires exact MFA browser digest and fresh session, no paths or fabricated backup status", async () => {
  const { token, digest } = createWebSessionToken();
  const read = vi
    .fn<
      Parameters<typeof createPrivateSystemHealth>[0]["readLocalSystemHealth"]
    >()
    .mockResolvedValue(snapshot);
  const service = createPrivateSystemHealth(
    { readLocalSystemHealth: read },
    {
      scheduler: () => undefined,
      collector: () => undefined,
      mcpAvailable: () => false,
    },
  );
  const signal = new AbortController().signal,
    stillSignedIn = vi.fn(async () => true);
  expect(
    await service("admin", token, { signal, stillSignedIn }),
  ).toMatchObject({
    database: snapshot.database,
    sources: snapshot.sources,
    runtime: {
      scheduler: null,
      collector: null,
      mcpAvailable: false,
      backupStatus: "unknown",
    },
    process: {
      uptimeSeconds: expect.any(Number),
      rssBytes: expect.any(Number),
    },
  });
  // Digest is zeroized after use: compare at DB invocation, not the held buffer.
  expect(read.mock.calls[0]?.[0]).toBe("admin");
  expect(read.mock.calls[0]?.[1]).toHaveLength(digest.length);
  read.mockResolvedValueOnce({
    ...snapshot,
    sources: { ...snapshot.sources, unknown: 0 },
  });
  expect(await service("admin", token, { signal, stillSignedIn })).toBeNull();
  stillSignedIn.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await service("admin", token, { signal, stillSignedIn })).toBeNull();
  expect(
    await service("admin", "not-a-token", { signal, stillSignedIn }),
  ).toBeNull();
  digest.fill(0);
});

test("administrator proof reports backup failure separately from the last successful verification", async () => {
  const { token, digest } = createWebSessionToken();
  const read = vi
    .fn<
      Parameters<typeof createPrivateSystemHealth>[0]["readLocalSystemHealth"]
    >()
    .mockResolvedValue(snapshot);
  const backup = {
    enabled: true as const,
    state: "failed" as const,
    archiveEvidence: "verified" as const,
    lastSuccessAtMs: at - 172800001,
    lastAttemptAtMs: at,
    attemptsToday: 3,
    overdue: true,
  };
  const service = createPrivateSystemHealth(
    { readLocalSystemHealth: read },
    {
      scheduler: () => undefined,
      collector: () => undefined,
      mcpAvailable: () => false,
      backup: () => backup,
    },
  );
  const result = await service("admin", token, {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  });
  expect(result?.runtime).toMatchObject({ backupStatus: "failed", backup });
  expect(JSON.stringify(result)).not.toMatch(
    /\.sqlite|\.arrpilot|private path/,
  );
  digest.fill(0);
});
