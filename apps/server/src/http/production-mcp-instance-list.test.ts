import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import type { createProductionMcpInstanceList } from "../application/production-mcp-instance-list.js";

test("production discovery is authenticated, uses a strict redacted result, and never opens a catalogue", async () => {
  const origin = "http://127.0.0.1:30801",
    resource = new URL("/mcp", origin);
  const id = "arr-11111111-1111-4111-8111-111111111111";
  const readPage = vi.fn(async () => null);
  const listInstances = vi
    .fn<ReturnType<typeof createProductionMcpInstanceList>>()
    .mockResolvedValue({
      items: [
        {
          id,
          kind: "sonarr",
          name: "Fixture",
          version: "4.0.20.3014",
          permission: "read",
        },
      ],
    });
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: "http://127.0.0.1:30802",
    readPage,
    listInstances,
    verifier: {
      async verifyAccessToken(token) {
        if (token !== "approved")
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid access token",
          );
        return {
          token,
          clientId: "fixture",
          resource,
          scopes: ["library:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        };
      },
    },
  });
  const send = (method: string, params?: unknown, token = "approved") =>
    endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: "Bearer " + token,
        },
      }),
    );
  const call = async () => {
    const response = await send("tools/call", {
      name: "list_instances",
      arguments: {},
    });
    expect(response.status).toBe(200);
    return await response.text();
  };
  try {
    expect(await (await send("tools/list")).text()).toContain("list_instances");
    const result = await call();
    expect(result).toContain(id);
    expect(result).toContain("Fixture");
    expect(result).not.toContain("apiKey");
    listInstances
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(Error("secret-not-for-result"));
    expect(await call()).toContain("Source list unavailable");
    const refused = await call();
    expect(refused).toContain("Source list unavailable");
    expect(refused).not.toContain("secret-not-for-result");
    expect(
      (
        await send(
          "tools/call",
          { name: "list_instances", arguments: {} },
          "wrong",
        )
      ).status,
    ).toBe(401);
    expect(listInstances).toHaveBeenCalledTimes(3);
    expect(readPage).not.toHaveBeenCalled();
  } finally {
    await endpoint.close();
  }
});
