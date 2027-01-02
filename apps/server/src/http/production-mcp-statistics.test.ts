import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin),
  now = 1800000000000,
  day = 86400000;
const counts = {
  calls: 1,
  errors: 0,
  latencyTotalMs: 4,
  latencyMinMs: 4,
  latencyMaxMs: 4,
  latencyMeanMs: 4,
};
const stats = {
  basis: "executed-tool-callbacks-only" as const,
  fromMs: Math.floor(now / day) * day,
  toMs: now,
  days: 1 as const,
  summary: counts,
  tools: [{ key: "list_instances", ...counts }],
  actors: [{ key: "actor-" + "a".repeat(64), ...counts }],
  clients: [{ key: "client-" + "b".repeat(64), ...counts }],
  truncated: { tools: false, actors: false, clients: false },
};
test("production MCP statistics only through exact separate grant", async () => {
  let scopes = ["library:read", "supervision:read"];
  const readMcpStatistics = vi
    .fn<
      NonNullable<
        Parameters<
          typeof createLocalMcpPrivateCatalogueEndpoint
        >[0]["readMcpStatistics"]
      >
    >()
    .mockResolvedValue(stats);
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
    readMcpStatistics,
  });
  const post = async (method: string, params?: unknown) => {
    const reply = await endpoint.fetch(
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
    const raw = await reply.text(),
      line = raw.split("\n").find((x) => x.startsWith("data: "));
    expect(reply.status).toBe(200);
    return JSON.parse(line ? line.slice(6) : raw);
  };
  try {
    for (const rejected of [
      ["library:read"],
      ["library:read", "supervision:read"],
      ["library:read", "supervision:read", "supervision:global"],
      ["library:read", "supervision:statistics"],
      [
        "library:read",
        "supervision:read",
        "supervision:statistics",
        "supervision:global",
      ],
    ]) {
      scopes = rejected;
      expect(
        (await post("tools/list")).result.tools.map(
          (x: { name: string }) => x.name,
        ),
      ).not.toContain("get_mcp_statistics");
      expect(
        await post("tools/call", {
          name: "get_mcp_statistics",
          arguments: { days: 1 },
        }),
      ).not.toHaveProperty("result.structuredContent");
    }
    expect(readMcpStatistics).not.toHaveBeenCalled();
    scopes = ["library:read", "supervision:read", "supervision:statistics"];
    expect(
      (await post("tools/list")).result.tools.map(
        (x: { name: string }) => x.name,
      ),
    ).toContain("get_mcp_statistics");
    expect(
      await post("tools/call", {
        name: "get_mcp_statistics",
        arguments: { days: 1 },
      }),
    ).toMatchObject({ result: { structuredContent: stats } });
    expect(
      await post("tools/call", {
        name: "get_mcp_statistics",
        arguments: { days: 7 },
      }),
    ).not.toHaveProperty("result.structuredContent");
    readMcpStatistics.mockResolvedValueOnce(null);
    expect(
      await post("tools/call", {
        name: "get_mcp_statistics",
        arguments: { days: 1 },
      }),
    ).not.toHaveProperty("result.structuredContent");
  } finally {
    await endpoint.close();
  }
});
