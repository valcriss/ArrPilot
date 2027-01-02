import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
test("production native additions are independently scoped, exact singletons, confirmed only and never expose groups or other writes", async () => {
  let scopes = ["library:read", "preferences:read"];
  const run = vi.fn(async () => ({ state: "not-submitted" as const }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    productionNativeAddition: run,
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

    expect((await metadata.json()).scopes_supported).toEqual(
      expect.arrayContaining(["media:add", "series:add"]),
    );
    expect(JSON.stringify(await call("tools/list"))).not.toContain(
      '"name":"add_movie"',
    );
    for (const [scope, name, excluded, op] of [
      ["media:add", "add_movie", "add_series", "movie-addition"],
      ["series:add", "add_series", "add_movie", "series-addition"],
    ] as const) {
      scopes = ["library:read", "media:search", scope];
      const catalogue = await call("tools/list");
      const list = JSON.stringify(catalogue);
      const reviews = catalogue.result.tools.filter(
        (tool: { name: string }) =>
          tool.name.startsWith("review_") && tool.name.endsWith("_addition"),
      );
      expect(reviews).toHaveLength(1);
      expect(reviews[0].annotations).toMatchObject({
        readOnlyHint: true,
        openWorldHint: true,
      });
      expect(list).toContain('"name":"' + name + '"');
      expect(list).not.toContain('"name":"' + excluded + '"');
      for (const absent of [
        "add_movies",
        "review_movie_addition_batch",
        "review_series_addition_batch",
        "set_movie_monitoring",
        "write_local_arr_personal_preference",
        "grab_local_arr_release",
      ])
        expect(list).not.toContain('"name":"' + absent + '"');
      run.mockClear();
      for (const args of [
        { source, proof },
        { source, proof, confirmedByUser: false },
        { source, proof, confirmedByUser: true, unexpected: "x" },
      ])
        await call("tools/call", { name, arguments: args });
      expect(run).not.toHaveBeenCalled();
      await call("tools/call", {
        name,
        arguments: { source, proof, confirmedByUser: true },
      });
      expect(run).toHaveBeenLastCalledWith(
        expect.anything(),
        op,
        "execute",
        { source, proof, confirmedByUser: true },
        expect.any(AbortSignal),
      );
    }
  } finally {
    await endpoint.close();
  }
});
