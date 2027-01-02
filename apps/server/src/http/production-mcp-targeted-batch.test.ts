import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
test("targeted batch requires separate scope, singleton runtime and explicit exact plan", async () => {
  let scopes = [
    "library:read",
    "quality:read",
    "downloads:read",
    "releases:search",
    "preferences:read",
    "downloads:write",
  ];
  const run = vi.fn(async () => ({ state: "not-submitted" as const }));
  const singleton = vi.fn(async () => ({ state: "not-submitted" as const }));
  const options = {
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge" as const,
    productionScopeGating: true as const,
    productionTargetedBatch: run,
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
    productionNativeCommands: {
      targeted: true,
      releaseGrab: false,
      run: singleton,
    },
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
      "downloads:bulk",
    );
    const names = async () => JSON.stringify(await call("tools/list"));
    expect(await names()).not.toContain(
      '"name":"launch_targeted_search_batch"',
    );
    scopes = [...scopes, "downloads:bulk"];
    for (const name of [
      "review_targeted_search_batch",
      "launch_targeted_search_batch",
      "get_targeted_search_batch_receipt",
      "reconcile_targeted_search_batch_receipt",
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
    const target = { kind: "film", movieId: 12, tmdbId: 34 },
      identity = {
        source,
        page: 1,
        targets: [target, { kind: "film", movieId: 13, tmdbId: 35 }],
        preparationRef: proof,
        planDigest: "a".repeat(64),
      };
    for (const wrong of [
      identity,
      { ...identity, confirmedByUser: false },
      { ...identity, confirmedByUser: true, targets: [target] },
      { ...identity, confirmedByUser: true, targets: [target, target] },
      {
        ...identity,
        confirmedByUser: true,
        targets: [
          target,
          {
            kind: "episode",
            episodeId: 1,
            seriesId: 2,
            seasonNumber: 1,
            episodeNumber: 1,
          },
        ],
      },
      { ...identity, confirmedByUser: true, planDigest: undefined },
    ])
      await tool("launch_targeted_search_batch", wrong);
    expect(run).not.toHaveBeenCalled();
    await tool("launch_targeted_search_batch", {
      ...identity,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "execute",
      { ...identity, confirmedByUser: true },
      expect.any(AbortSignal),
    );
    const receipt = {
      source,
      batchRef: proof,
      planDigest: identity.planDigest,
      position: 1,
      size: 2,
      target,
    };
    await tool("get_targeted_search_batch_receipt", receipt);
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "receipt",
      receipt,
      expect.any(AbortSignal),
    );
    expect(singleton).not.toHaveBeenCalled();
  } finally {
    await endpoint.close();
  }
});
