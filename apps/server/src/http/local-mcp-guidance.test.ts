import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import { privateMcpInstructions } from "./local-mcp-guidance.js";

test("static MCP guidance and prompts are authenticated, bounded, and do not read sources", async () => {
  const resourceOrigin = "http://127.0.0.1:30801";
  const resource = new URL("/mcp", resourceOrigin);
  const readPage = vi.fn(async () => null);
  let live = true;
  let scopes = ["library:read"];
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin,
    issuer: "http://127.0.0.1:30802",
    verifier: {
      async verifyAccessToken(token) {
        if (!live || token !== "approved-client") {
          throw new OAuthError(
            OAuthErrorCode.InvalidToken,
            "Invalid access token",
          );
        }
        return {
          token,
          clientId: "local-reader",
          resource,
          scopes,
          expiresAt: Math.floor(Date.now() / 1000) + 60,
        };
      },
    },
    readPage,
  });
  const post = (method: string, params?: unknown, token = "approved-client") =>
    endpoint.fetch(
      new Request(resource, {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
          Authorization: token ? "Bearer " + token : "",
        },
      }),
    );
  async function result(method: string, params?: unknown) {
    const response = await post(method, params);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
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
    expect(
      await result("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      }),
    ).toMatchObject({
      result: {
        instructions: privateMcpInstructions,
        capabilities: {
          resources: expect.any(Object),
          prompts: expect.any(Object),
        },
      },
    });
    expect(await result("resources/list")).toMatchObject({
      result: {
        resources: [{ uri: "arrpilot://help", mimeType: "text/plain" }],
      },
    });
    expect(await result("resources/templates/list")).toMatchObject({
      result: { resourceTemplates: [] },
    });
    const read = await result("resources/read", { uri: "arrpilot://help" });
    expect(read).toMatchObject({
      result: {
        contents: [
          {
            uri: "arrpilot://help",
            mimeType: "text/plain",
            text: expect.stringContaining(privateMcpInstructions),
          },
        ],
      },
    });
    expect(JSON.stringify(read)).not.toContain("approved-client");
    expect(
      await result("resources/read", { uri: "arrpilot://library/summary" }),
    ).toHaveProperty("error");
    const promptList = await result("prompts/list");
    expect(promptList).toMatchObject({
      result: {
        prompts: [
          { name: "weekly_media_summary" },
          { name: "upcoming_releases" },
          { name: "review_download_queue" },
          { name: "find_something_to_watch" },
          { name: "diagnose_missing_episode" },
          { name: "check_system_health" },
          { name: "complete_my_collections" },
          { name: "storage_review" },
          { name: "discover_new_series" },
          { name: "library_quality_review" },
        ],
      },
    });
    for (const name of [
      "weekly_media_summary",
      "upcoming_releases",
      "review_download_queue",
      "find_something_to_watch",
      "diagnose_missing_episode",
      "check_system_health",
      "complete_my_collections",
      "storage_review",
      "discover_new_series",
      "library_quality_review",
    ]) {
      expect(await result("prompts/get", { name })).toMatchObject({
        result: {
          messages: [
            {
              role: "user",
              content: {
                type: "text",
                text: expect.stringContaining("do not write"),
              },
            },
          ],
        },
      });
    }
    expect(
      await result("prompts/get", {
        name: "review_download_queue",
        arguments: { source: "foreign" },
      }),
    ).toHaveProperty("error");
    expect((await post("resources/list", undefined, "")).status).toBe(401);
    scopes = ["preferences:read"];
    expect((await post("prompts/list")).status).toBe(403);
    scopes = ["library:read"];
    live = false;
    expect(
      (await post("resources/read", { uri: "arrpilot://help" })).status,
    ).toBe(401);
    expect(
      (await post("prompts/get", { name: "weekly_media_summary" })).status,
    ).toBe(401);
    expect(readPage).not.toHaveBeenCalled();
  } finally {
    await endpoint.close();
  }
});
