import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { expect, test } from "vitest";
import { readDemoSeries } from "../application/demo-series.js";
import { createLocalMcpOAuthCatalogue } from "./local-mcp-oauth-catalogue.js";

test("the protected fixture initializes and only reads the shared catalogue while its grant is active", async () => {
  const resourceOrigin = "http://127.0.0.1:30801";
  const resource = new URL("/mcp", resourceOrigin);
  const version = "2025-11-25";
  let active = true;
  const catalogue = createLocalMcpOAuthCatalogue({
    resourceOrigin,
    issuer: "http://127.0.0.1:30802",
    verifier: {
      async verifyAccessToken(token) {
        if (token !== "fixture-grant" || !active)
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
  async function send(method: string, params?: unknown, auth = true) {
    return catalogue.fetch(
      new Request(resource, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": version,
          ...(auth ? { authorization: "Bearer fixture-grant" } : {}),
        },
      }),
    );
  }
  async function call(method: string, params?: unknown) {
    const response = await send(method, params);
    expect(response.status).toBe(200);
    if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
      const row = (await response.text())
        .split("\n")
        .find((line) => line.startsWith("data: "));
      if (!row) throw new Error("Missing MCP event data");
      return JSON.parse(row.slice(6)) as unknown;
    }
    return response.json();
  }
  try {
    expect((await send("tools/list", undefined, false)).status).toBe(401);
    expect(
      await call("initialize", {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: "fixture-test", version: "1.0.0" },
      }),
    ).toMatchObject({ result: { protocolVersion: version } });
    expect(await call("tools/list")).toMatchObject({
      result: { tools: [{ name: "list_library_series" }] },
    });
    const args = { name: "list_library_series", arguments: {} };
    expect(await call("tools/call", args)).toMatchObject({
      result: { structuredContent: readDemoSeries() },
    });
    expect(
      await call("tools/call", { ...args, name: "add_series" }),
    ).not.toHaveProperty("result.structuredContent");
    active = false;
    expect((await send("tools/call", args)).status).toBe(401);
  } finally {
    await catalogue.close();
  }
});
