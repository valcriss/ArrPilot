import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
test("production policy tools use independent series and season scopes and require exact confirmation", async () => {
  let scopes = ["library:read", "preferences:read"];
  const run = vi.fn(async () => ({ state: "not-submitted" as const }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    productionNativePolicy: run,
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "fixture",
        resource,
        scopes,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
  });
  const call = async (method: string, params?: unknown) => {
    const response = await endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer fixture",
        },
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.text();
    return JSON.parse(
      response.headers.get("content-type")?.startsWith("text/event-stream")
        ? body
            .split("\n")
            .find((line) => line.startsWith("data: "))!
            .slice(6)
        : body,
    );
  };

  try {
    const metadata = await endpoint.fetch(
      new Request(origin + "/.well-known/oauth-protected-resource/mcp"),
    );
    const supported = (await metadata.json()).scopes_supported;
    expect(supported).toContain("series:policy");
    expect(supported).toContain("season:policy");
    expect(supported).not.toContain("monitoring:write");
    const names = async () => JSON.stringify(await call("tools/list"));
    expect(await names()).not.toContain(
      '"name":"set_series_monitoring_policy"',
    );
    expect(await names()).not.toContain(
      '"name":"set_season_monitoring_policy"',
    );
    scopes = ["library:read", "series:policy"];
    expect(await names()).toContain('"name":"set_series_monitoring_policy"');
    expect(await names()).not.toContain(
      '"name":"set_season_monitoring_policy"',
    );
    expect(await names()).not.toContain('"name":"set_episode_monitoring"');
    scopes = ["library:read", "season:policy"];
    expect(await names()).not.toContain(
      '"name":"set_series_monitoring_policy"',
    );
    expect(await names()).toContain('"name":"set_season_monitoring_policy"');
    scopes = ["library:read", "series:policy", "season:policy"];
    const tool = (name: string, args: unknown) =>
      call("tools/call", { name, arguments: args });
    for (const family of ["series", "season"]) {
      const name = "set_" + family + "_monitoring_policy";
      await tool(name, { source, proof });
      await tool(name, { source, proof, confirmedByUser: false });
      expect(run).not.toHaveBeenCalled();
    }
    await tool("review_series_monitoring_policy", {
      source,
      seriesId: 12,
      tvdbId: 34,
      change: { kind: "future-seasons", monitorNewItems: "missing" },
    });
    expect(run).not.toHaveBeenCalled();
    await tool("review_season_monitoring_policy", {
      source,
      seriesId: 12,
      tvdbId: 34,
      change: { seasonNumber: 0, monitored: true, includeSpecials: false },
    });
    expect(run).not.toHaveBeenCalled();
    const future = {
      source,
      seriesId: 12,
      tvdbId: 34,
      change: { kind: "future-seasons", monitorNewItems: "all" },
    };
    await tool("review_series_monitoring_policy", future);
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "series-policy",
      "prepare",
      future,
      expect.any(AbortSignal),
    );
    await tool("set_series_monitoring_policy", {
      source,
      proof,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "series-policy",
      "execute",
      { source, proof, confirmedByUser: true },
      expect.any(AbortSignal),
    );
    await tool("undo_season_monitoring_policy", {
      source,
      proof,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "season-policy",
      "executeUndo",
      { source, proof, confirmedByUser: true },
      expect.any(AbortSignal),
    );
    expect(await names()).not.toContain(
      '"name":"get_series_monitoring_policy_history"',
    );
  } finally {
    await endpoint.close();
  }
});
