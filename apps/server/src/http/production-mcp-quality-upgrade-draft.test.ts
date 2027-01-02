import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-abcdefab-1234-1234-1234-123456789abc",
  target = { kind: "film", movieId: 42, tmdbId: 123 };
const proof = "550e8400-e29b-41d4-a716-446655440000",
  ruleId = "550e8400-e29b-41d4-a716-446655440001",
  planDigest = "a".repeat(64);
test("exact upgrade draft consent exposes only preview/save/read/list, not native execution or activation", async () => {
  let scopes = ["library:read", "quality:read", "supervision:read"];
  const req = {
    source,
    target,
    priority: 50,
    intervalDays: 1,
    cooldownDays: 1,
  };
  const save = vi.fn(async () => ({
    state: "saved",
    ruleId,
    status: "draft",
    execution: "not-attempted",
  }));
  const prepare = vi.fn(async () => ({
    ...req,
    state: "preview",
    proof,
    planDigest,
    expiresInMs: 120000,
    effect: "save-disabled-draft-only",
    nextRunMs: 1000,
    profileId: 7,
    perRun: 1,
    perDay: 1,
    mode: "upgrade",
    execution: "not-attempted",
  }));
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer: origin,
    originMode: "trusted-https-edge",
    productionScopeGating: true,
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
    productionUpgradeDrafts: {
      prepare,
      save,
      list: async () => null,
      read: async () => null,
    },
  });
  async function call(method: string, params?: unknown) {
    const res = await endpoint.fetch(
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
    expect(res.status).toBe(200);
    const text = await res.text();
    return res.headers.get("content-type")?.startsWith("text/event-stream")
      ? JSON.parse(
          text
            .split("\n")
            .find((x) => x.startsWith("data: "))!
            .slice(6),
        )
      : JSON.parse(text);
  }
  try {
    const names = [
      "prepare_quality_upgrade_rule",
      "create_quality_upgrade_rule",
      "get_quality_upgrade_rule_drafts",
      "get_quality_upgrade_rule_draft",
    ];
    for (const invalid of [
      ["library:read", "quality:read", "supervision:read"],
      ["library:read", "quality:read", "supervision:read", "downloads:write"],
      [
        "library:read",
        "quality:read",
        "supervision:read",
        "quality:rules:write",
        "quality:goals:write",
      ],
    ]) {
      scopes = invalid;
      const tools = JSON.stringify(await call("tools/list"));
      for (const name of names) expect(tools).not.toContain(`"name":"${name}"`);
    }
    scopes = [
      "library:read",
      "quality:read",
      "supervision:read",
      "quality:rules:write",
    ];
    const tools = JSON.stringify(await call("tools/list"));
    for (const name of names) expect(tools).toContain(`"name":"${name}"`);
    for (const name of [
      "create_quality_goal",
      "launch_targeted_search",
      "grab_exact_release",
      "configure_quality_goal_schedule",
      "write_local_arr_personal_preference",
      "activate_quality_upgrade_rule",
    ])
      expect(tools).not.toContain(`"name":"${name}"`);
    const preview = await call("tools/call", {
      name: names[0],
      arguments: req,
    });
    expect(preview.result?.structuredContent).toMatchObject({
      state: "preview",
      effect: "save-disabled-draft-only",
      execution: "not-attempted",
    });
    const confirm = { source, proof, planDigest, confirmedByUser: true };
    for (const args of [
      { ...confirm, confirmedByUser: false },
      { ...confirm, activate: true },
    ]) {
      const denied = await call("tools/call", {
        name: names[1],
        arguments: args,
      });
      expect(
        denied.error !== undefined || denied.result?.isError === true,
      ).toBe(true);
    }
    expect(save).not.toHaveBeenCalled();
    const saved = await call("tools/call", {
      name: names[1],
      arguments: confirm,
    });
    expect(saved.result?.structuredContent).toEqual({
      state: "saved",
      ruleId,
      status: "draft",
      execution: "not-attempted",
    });
    expect(save).toHaveBeenCalledTimes(1);
  } finally {
    await endpoint.close();
  }
});
