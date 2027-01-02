import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const plan = {
  items: [
    { source, tmdbId: 1, nativeMovieId: 1, monitored: true },
    { source, tmdbId: 2, nativeMovieId: 2, monitored: false },
  ],
};
const proof = {
  batchRef: "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  planDigest: "a".repeat(64),
};
test("production group scopes are separate; exact review, confirmation, refusal, bounded group and custom-role gate", async () => {
  let scopes = ["library:read", "monitoring:write"],
    customRole = false;
  const singleton = vi.fn(async () => ({ state: "not-submitted" }));
  const run = vi.fn(async () => ({ state: "not-submitted" }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    productionNativeMonitoring: singleton,
    productionNativeAddition: singleton,
    productionNativeGroup: { monitoring: true, addition: true, run },
    verifier: {
      verifyAccessToken: async (token) => ({
        token,
        clientId: "fixture",
        resource,
        scopes,
        expiresAt: Math.floor(Date.now() / 1000) + 60,
        extra: customRole ? { customRole: "fixture" } : {},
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
            .find((x) => x.startsWith("data: "))!
            .slice(6)
        : body,
    );
  };
  const tool = (name: string, args: unknown) =>
    call("tools/call", { name, arguments: args });
  try {
    expect(
      (
        await (
          await endpoint.fetch(
            new Request(origin + "/.well-known/oauth-protected-resource/mcp"),
          )
        ).json()
      ).scopes_supported,
    ).toEqual(
      expect.arrayContaining(["monitoring:bulk", "media:bulk", "series:bulk"]),
    );
    expect(JSON.stringify(await call("tools/list"))).not.toContain(
      "review_movie_monitoring_group",
    );
    scopes = [...scopes, "monitoring:bulk"];
    const list = JSON.stringify(await call("tools/list"));
    expect(list).toContain("review_movie_monitoring_group");
    expect(list).toContain("execute_episode_monitoring_group");
    expect(list).not.toContain("review_movie_addition_group");
    await tool("execute_movie_monitoring_group", proof);
    await tool("execute_movie_monitoring_group", {
      ...proof,
      confirmedByUser: false,
    });
    expect(run).not.toHaveBeenCalled();
    await tool("review_movie_monitoring_group", {
      items: Array.from({ length: 21 }, (_, i) => ({
        source,
        tmdbId: i + 1,
        nativeMovieId: i + 1,
        monitored: true,
      })),
    });
    expect(run).not.toHaveBeenCalled();
    const episode = {
      source,
      seriesId: 1,
      tvdbId: 1,
      operation: "add-only",
      includeSpecials: false,
      positions: [
        { seasonNumber: 1, episodeNumber: 1 },
        { seasonNumber: 1, episodeNumber: 2 },
      ],
    };
    await tool("review_episode_monitoring_group", {
      items: [episode, { ...episode, seriesId: 2, tvdbId: 2 }],
    });
    expect(run).not.toHaveBeenCalled();
    await tool("review_movie_monitoring_group", plan);
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "movie-monitoring",
      "prepare",
      plan,
      expect.any(AbortSignal),
    );
    await tool("execute_movie_monitoring_group", {
      ...proof,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "movie-monitoring",
      "execute",
      { ...proof, confirmedByUser: true },
      expect.any(AbortSignal),
    );
    scopes = ["library:read", "media:search", "media:add", "media:bulk"];
    const add = JSON.stringify(await call("tools/list"));
    expect(add).toContain("review_movie_addition_group");
    expect(add).not.toContain("review_series_addition_group");
    expect(add).not.toContain("review_movie_monitoring_group");
    customRole = true;
    expect(JSON.stringify(await call("tools/list"))).not.toContain(
      "review_movie_addition_group",
    );
    expect(singleton).not.toHaveBeenCalled();
  } finally {
    await endpoint.close();
  }
});
