import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
test("production monitoring tools are scoped singletons, explicit confirmation is mandatory for both media, no unrelated native or preference writes", async () => {
  let scopes = ["library:read", "preferences:read"];
  const run = vi.fn(async () => ({ state: "not-submitted" as const }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    productionNativeMonitoring: run,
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
    expect((await metadata.json()).scopes_supported).toContain(
      "monitoring:write",
    );
    expect(JSON.stringify(await call("tools/list"))).not.toContain(
      '"name":"set_movie_monitoring"',
    );
    scopes = [...scopes, "monitoring:write"];
    const list = JSON.stringify(await call("tools/list"));
    for (const name of [
      "set_movie_monitoring",
      "set_episode_monitoring",
      "undo_movie_monitoring",
      "undo_episode_monitoring",
    ])
      expect(list).toContain('"name":"' + name + '"');
    for (const name of [
      "set_movie_monitoring_batch",
      "set_episode_monitoring_batch",
      "set_episode_monitoring_mode",
      "set_series_monitoring_policy",
      "set_season_monitoring_policy",
      "write_local_arr_personal_preference",
      "get_movie_monitoring_history",
    ])
      expect(list).not.toContain('"name":"' + name + '"');
    const tool = (name: string, args: unknown) =>
      call("tools/call", { name, arguments: args });
    for (const name of [
      "set_movie_monitoring",
      "set_episode_monitoring",
      "undo_movie_monitoring",
      "undo_episode_monitoring",
    ]) {
      await tool(name, { source, proof });
      await tool(name, { source, proof, confirmedByUser: false });
      expect(run).not.toHaveBeenCalled();
    }
    const episode = {
      source,
      seriesId: 12,
      tvdbId: 34,
      operation: "add-only",
      includeSpecials: false,
      positions: [
        { seasonNumber: 1, episodeNumber: 1 },
        { seasonNumber: 1, episodeNumber: 2 },
      ],
    };
    await tool("review_episode_monitoring", episode);
    expect(run).not.toHaveBeenCalled();
    await tool("review_episode_monitoring", {
      ...episode,
      positions: episode.positions.slice(0, 1),
    });
    expect(run).toHaveBeenCalledWith(
      expect.anything(),
      "episode-monitoring",
      "prepare",
      expect.anything(),
      expect.any(AbortSignal),
    );
    await tool("set_movie_monitoring", {
      source,
      proof,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "movie-monitoring",
      "execute",
      { source, proof, confirmedByUser: true },
      expect.any(AbortSignal),
    );
    await tool("undo_episode_monitoring", {
      source,
      proof,
      confirmedByUser: true,
    });
    expect(run).toHaveBeenLastCalledWith(
      expect.anything(),
      "episode-monitoring",
      "executeUndo",
      { source, proof, confirmedByUser: true },
      expect.any(AbortSignal),
    );
  } finally {
    await endpoint.close();
  }
});
