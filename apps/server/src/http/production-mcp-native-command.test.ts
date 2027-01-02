import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import { productionCommandScopes } from "../application/production-native-command-contract.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
test("separately enabled native command tools require exact scopes, singleton and explicit human confirmation", async () => {
  let scopes = ["library:read", "releases:search"];
  const run = vi.fn(async (): Promise<unknown> => ({ state: "not-submitted" }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    productionNativeCommands: { targeted: true, releaseGrab: true, run },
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
            .find((x) => x.startsWith("data: "))!
            .slice(6)
        : body,
    );
  };
  try {
    const metadata = await endpoint.fetch(
      new Request(origin + "/.well-known/oauth-protected-resource/mcp"),
    );
    expect((await metadata.json()).scopes_supported).toEqual(
      expect.arrayContaining(["downloads:write", "release:grab"]),
    );
    expect(JSON.stringify(await call("tools/list"))).not.toContain(
      '"name":"grab_exact_release"',
    );
    for (const operation of ["targeted-search", "release-grab"] as const) {
      scopes = [...productionCommandScopes(operation)];
      const list = JSON.stringify(await call("tools/list"));
      const name =
        operation === "targeted-search"
          ? "launch_targeted_search"
          : "grab_exact_release";
      expect(list).toContain('"name":"' + name + '"');
      expect(list).not.toContain(
        '"name":"' +
          (operation === "targeted-search"
            ? "grab_exact_release"
            : "launch_targeted_search") +
          '"',
      );
      expect(list).not.toContain('"name":"execute_targeted_search_batch"');
      const target = { kind: "film", movieId: 42, tmdbId: 12345 };
      const args = {
        source,
        target,
        preparationRef: proof,
        ...(operation === "targeted-search"
          ? { page: 1 }
          : { sessionId: proof }),
      };
      run.mockClear();
      for (const value of [
        args,
        { ...args, confirmedByUser: false },
        { ...args, confirmedByUser: true, targets: [target] },
        {
          ...args,
          confirmedByUser: true,
          target: { kind: "film", movieId: 42 },
        },
      ])
        await call("tools/call", { name, arguments: value });
      expect(run).not.toHaveBeenCalled();
      await call("tools/call", {
        name,
        arguments: { ...args, confirmedByUser: true },
      });
      expect(run).toHaveBeenLastCalledWith(
        expect.anything(),
        operation,
        "execute",
        { ...args, confirmedByUser: true },
        expect.any(AbortSignal),
      );
    }
    scopes = [...productionCommandScopes("targeted-search")];
    const target = {
      kind: "episode",
      episodeId: 13,
      seriesId: 12,
      seasonNumber: 1,
      episodeNumber: 2,
    };
    const at = "2027-01-02T00:00:00.000Z";
    const receipt = {
      operationId: proof,
      sourceId: source,
      operation: "targeted-search",
      channel: "mcp",
      target: {
        kind: "episode",
        seriesId: 12,
        episodeId: 13,
        seasonNumber: 1,
        episodeNumber: 2,
      },
      state: "accepted",
      reason: "adapter-accepted",
      createdAt: at,
      updatedAt: at,
      dispatchAdmittedAt: at,
      nativeCommandId: 14,
      transfer: "not-checked",
      file: "not-checked",
      events: [
        {
          sequence: 1,
          state: "accepted",
          reason: "adapter-accepted",
          origin: "adapter",
          observedAt: at,
        },
      ],
    };
    const launch = () =>
      call("tools/call", {
        name: "launch_targeted_search",
        arguments: {
          source,
          target,
          page: 1,
          preparationRef: proof,
          confirmedByUser: true,
        },
      });
    run.mockResolvedValueOnce({ state: "recorded", receipt });
    expect((await launch()).result.structuredContent).toEqual({
      state: "recorded",
      receipt,
    });
    for (const field of [
      "episodeId",
      "seriesId",
      "seasonNumber",
      "episodeNumber",
    ]) {
      run.mockResolvedValueOnce({
        state: "recorded",
        receipt: { ...receipt, target: { ...receipt.target, [field]: 99 } },
      });
      expect((await launch()).result.isError).toBe(true);
    }
  } finally {
    await endpoint.close();
  }
});
