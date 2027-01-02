import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const preference = {
  priority: "high" as const,
  exclusion: "ignored" as const,
  untilMs: null,
  reason: "Fixture",
};
const writeInput = {
  source,
  target,
  expectedVersion: 0,
  preference,
  confirmedByUser: true,
};
test("production MCP advertises only the separately mounted owner-local write; rejects missing confirmation, ambiguous identity and missing scope before dispatch", async () => {
  let scopes = ["library:read", "preferences:read"];
  const write = vi.fn(async () => ({
    state: "saved" as const,
    source,
    target,
    preference: {
      ...preference,
      version: 1,
      updatedAtMs: 10,
      effectiveExclusion: "ignored" as const,
      expired: false,
    },
    effect: "personal-local-only" as const,
    canEdit: true,
  }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
    productionPreferenceWrite: true,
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
    readPersonalPreference: async () => null,
    writePersonalPreference: write,
  });
  async function call(method: string, params?: unknown) {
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
    return response.headers.get("content-type")?.startsWith("text/event-stream")
      ? JSON.parse(
          body
            .split("\n")
            .find((line) => line.startsWith("data: "))!
            .slice(6),
        )
      : JSON.parse(body);
  }
  try {
    const name = "write_local_arr_personal_preference";
    const metadata = await endpoint.fetch(
      new Request(origin + "/.well-known/oauth-protected-resource/mcp"),
    );
    expect((await metadata.json()).scopes_supported).toContain(
      "preferences:write",
    );
    expect(JSON.stringify(await call("tools/list"))).not.toContain(name);
    scopes = [...scopes, "preferences:write"];
    const tools = JSON.stringify(await call("tools/list"));
    expect(tools).toContain(name);
    expect(tools).toContain("confirmedByUser");
    for (const disallowed of [
      "update_personal_list",
      "set_watch_status",
      "update_media_preferences",
      "create_quality_goal",
      "execute_targeted_search",
    ])
      expect(tools).not.toContain('"name":"' + disallowed + '"');
    for (const input of [
      { ...writeInput, confirmedByUser: undefined },
      { ...writeInput, confirmedByUser: false },
      { ...writeInput, target: { kind: "film", movieId: 8 } },
      { ...writeInput, actor: "foreign" },
    ]) {
      const denied = await call("tools/call", { name, arguments: input });
      expect(
        denied.error !== undefined || denied.result?.isError === true,
      ).toBe(true);
    }
    expect(write).not.toHaveBeenCalled();
    const saved = await call("tools/call", { name, arguments: writeInput });
    expect(saved.result?.structuredContent).toMatchObject({
      state: "saved",
      source,
      target,
      preference: { version: 1 },
    });
    expect(write).toHaveBeenCalledTimes(1);
    scopes = ["library:read", "preferences:read"];
    const denied = await call("tools/call", { name, arguments: writeInput });
    expect(denied.error !== undefined || denied.result?.isError === true).toBe(
      true,
    );
    expect(write).toHaveBeenCalledTimes(1);
  } finally {
    await endpoint.close();
  }
});
