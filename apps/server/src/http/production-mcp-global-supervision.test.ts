import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com";
const resource = new URL("/mcp", origin);
const exactScopes = ["library:read", "supervision:read", "supervision:global"];
const snapshot = {
  observedAtMs: 1800000000000,
  database: {
    journalMode: "wal" as const,
    allocatedBytes: 8192,
    reusableBytes: 0,
    schemaMigrations: 10,
  },
  sources: {
    enabled: 2,
    drafts: 0,
    operational: 0,
    degraded: 0,
    unavailable: 0,
    maintenance: 0,
    unknown: 2,
  },
  scheduler: { enabledRules: 0, suspendedRules: 0, claimedRuns: 0 },
  activeAlerts: 0,
  unresolvedCommands: 0,
  notifications: { count: 0, unread: 0, items: [], truncated: false },
  process: {
    uptimeSeconds: 3,
    rssBytes: 8192,
    heapUsedBytes: 1024,
    heapTotalBytes: 2048,
    nodeVersion: "24.1.0",
  },
  runtime: {
    scheduler: null,
    collector: null,
    mcpAvailable: true,
    backupStatus: "unknown" as const,
  },
};

test("ordinary production supervision grants never expose the installation-wide tools or resource", async () => {
  let scopes = ["library:read", "supervision:read"];
  const readSystemHealth = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readSystemHealth"]
      >
    >()
    .mockResolvedValue(snapshot);
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "sdk",
        resource,
        scopes,
        extra: { accountId: "owner", consentId: "grant" },
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
    readSystemHealth,
  });
  const call = async (method: string, params?: unknown) => {
    const res = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture-token",
        },
      }),
    );
    expect(res.status).toBe(200);
    const raw = await res.text(),
      line = raw.split("\n").find((x) => x.startsWith("data: "));
    return JSON.parse(line ? line.slice(6) : raw);
  };
  try {
    for (const invalid of [
      ["library:read"],
      ["library:read", "supervision:read"],
      ["library:read", "supervision:global"],
      [...exactScopes, "preferences:read"],
      ["library:read", "supervision:global", "supervision:global"],
    ]) {
      scopes = invalid;
      expect(
        (await call("tools/list")).result.tools.map(
          (x: { name: string }) => x.name,
        ),
      ).not.toContain("get_system_health");
      expect(
        (await call("resources/list")).result.resources.map(
          (x: { uri: string }) => x.uri,
        ),
      ).not.toContain("arrpilot://system/health");
      expect(
        await call("tools/call", { name: "get_system_health", arguments: {} }),
      ).not.toHaveProperty("result.structuredContent");
      expect(
        await call("resources/read", { uri: "arrpilot://system/health" }),
      ).not.toHaveProperty("result.contents");
    }
    expect(readSystemHealth).not.toHaveBeenCalled();
    scopes = exactScopes;
    expect(
      (await call("tools/list")).result.tools.map(
        (x: { name: string }) => x.name,
      ),
    ).toEqual(
      expect.arrayContaining([
        "get_system_health",
        "get_arrpilot_health",
        "get_supervision_report",
        "get_backup_status",
        "get_supervision_notifications",
      ]),
    );
    expect(
      await call("tools/call", { name: "get_system_health", arguments: {} }),
    ).toMatchObject({ result: { structuredContent: snapshot } });
    expect(
      await call("tools/call", { name: "get_backup_status", arguments: {} }),
    ).toMatchObject({
      result: { structuredContent: { enabled: false, state: "unknown" } },
    });
    expect(
      await call("tools/call", {
        name: "get_supervision_notifications",
        arguments: {},
      }),
    ).toMatchObject({ result: { structuredContent: snapshot.notifications } });
    expect(
      (await call("resources/read", { uri: "arrpilot://system/health" })).result
        .contents[0].text,
    ).toBe(JSON.stringify(snapshot));
    readSystemHealth.mockResolvedValue(null);
    expect(
      await call("tools/call", { name: "get_system_health", arguments: {} }),
    ).not.toHaveProperty("result.structuredContent");
    expect(
      await call("resources/read", { uri: "arrpilot://system/health" }),
    ).not.toHaveProperty("result.contents");
  } finally {
    await endpoint.close();
  }
});
