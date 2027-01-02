import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
test("mode tools require their own qualifier, a singleton monitoring runtime and exact confirmation", async () => {
  let scopes = ["library:read", "monitoring:write"];
  const run = vi.fn(async () => ({ state: "not-submitted" as const }));
  const singleton = vi.fn(async () => ({ state: "not-submitted" as const }));
  const options = {
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge" as const,
    productionScopeGating: true as const,
    productionEpisodeMode: run,
    verifier: {
      verifyAccessToken: async (token: string) => ({
        token,
        clientId: "fixture",
        resource,
        scopes,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
      }),
    },
    readPage: async () => null,
  };
  expect(() => createLocalMcpPrivateCatalogueEndpoint(options)).toThrow();
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    ...options,
    productionNativeMonitoring: singleton,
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
    expect((await metadata.json()).scopes_supported).toContain(
      "monitoring:mode",
    );
    const names = async () => JSON.stringify(await call("tools/list"));
    expect(await names()).not.toContain('"name":"set_episode_monitoring_mode"');
    scopes = [...scopes, "monitoring:mode"];
    for (const name of [
      "review_episode_monitoring_mode",
      "set_episode_monitoring_mode",
      "cancel_episode_monitoring_mode_review",
      "get_episode_monitoring_mode_receipt",
      "reconcile_episode_monitoring_mode_receipt",
    ])
      expect(await names()).toContain('"name":"' + name + '"');
    expect(await names()).not.toContain(
      '"name":"set_episode_monitoring_batch"',
    );
    expect(await names()).not.toContain(
      '"name":"set_series_monitoring_policy"',
    );
    const tool = (name: string, args: unknown) =>
      call("tools/call", { name, arguments: args });
    const identity = {
      source,
      seriesId: 12,
      tvdbId: 34,
      reviewId: proof,
      planDigest: "a".repeat(64),
    };
    for (const wrong of [
      identity,
      { ...identity, confirmedByUser: false },
      { ...identity, confirmedByUser: true, seriesId: undefined },
      { ...identity, confirmedByUser: true, targets: [1] },
    ])
      await tool("set_episode_monitoring_mode", wrong);
    expect(run).not.toHaveBeenCalled();
    await tool("set_episode_monitoring_mode", {
      ...identity,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "execute",
      { ...identity, confirmedByUser: true },
      expect.any(AbortSignal),
    );
    await tool("get_episode_monitoring_mode_receipt", { ...identity, step: 2 });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "receipt",
      { ...identity, step: 2 },
      expect.any(AbortSignal),
    );
    expect(singleton).not.toHaveBeenCalled();
  } finally {
    await endpoint.close();
  }
});
