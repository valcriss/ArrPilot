import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
const origin = "https://arrpilot.example.com",
  resource = new URL("/mcp", origin);
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const goalId = "11111111-2222-4333-8444-555555555555";
const selection = {
  criterion: "declared-file",
  dueOn: null,
  targets: [{ source, target: { kind: "film", movieId: 8, tmdbId: 401 } }],
  confirmedByUser: true,
};
test("dedicated production goal mutation tools require the exact scope and strict singleton input; no other writes are exposed", async () => {
  let scopes = ["library:read", "preferences:read", "quality:read"];
  const reads = {
    previewGroup: async () => null,
    list: async () => null,
    read: async () => null,
    schedule: async () => null,
    noticePreference: async () => null,
    notices: async () => null,
    notificationOverview: async () => null,
  };
  const create = vi.fn(async () => ({
    state: "created" as const,
    goalId,
    version: 1 as const,
  }));
  const refresh = vi.fn(async () => null);
  const manage = vi.fn(async () => null);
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
    libraryQualityGoalReads: reads,
    productionGoalWrites: { create, refresh, manage },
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
      "create_quality_goal",
      "evaluate_quality_goal",
      "manage_quality_goal",
    ];
    for (const invalid of [
      ["library:read", "preferences:read", "quality:read"],
      ["library:read", "preferences:read", "quality:read", "preferences:write"],
      ["library:read", "quality:read", "quality:goals:write"],
      [
        "library:read",
        "preferences:read",
        "quality:read",
        "quality:goals:write",
        "preferences:write",
      ],
    ]) {
      scopes = invalid;
      const listed = JSON.stringify(await call("tools/list"));
      for (const name of names)
        expect(listed).not.toContain(`"name":"${name}"`);
    }
    scopes = [
      "library:read",
      "preferences:read",
      "quality:read",
      "quality:goals:write",
    ];
    const listed = JSON.stringify(await call("tools/list"));
    for (const name of names) expect(listed).toContain(`"name":"${name}"`);
    for (const name of [
      "configure_quality_goal_schedule",
      "set_quality_goal_notification_preference",
      "mark_quality_goal_notification_read",
      "write_local_arr_personal_preference",
      "update_personal_list",
      "set_watch_status",
    ])
      expect(listed).not.toContain(`"name":"${name}"`);
    for (const invalid of [
      { ...selection, confirmedByUser: false },
      {
        ...selection,
        targets: [
          selection.targets[0],
          { source, target: { kind: "film", movieId: 9, tmdbId: 402 } },
        ],
      },
      {
        ...selection,
        targets: [
          {
            source,
            target: {
              kind: "episode",
              seriesId: 8,
              episodeId: 1,
              seasonNumber: 1,
              episodeNumber: 1,
            },
          },
        ],
      },
      { ...selection, group: { kind: "radarr-instance", source } },
    ]) {
      const denied = await call("tools/call", {
        name: names[0],
        arguments: invalid,
      });
      expect(
        denied.error !== undefined || denied.result?.isError === true,
      ).toBe(true);
    }
    expect(create).not.toHaveBeenCalled();
    const saved = await call("tools/call", {
      name: names[0],
      arguments: selection,
    });
    expect(saved.result?.structuredContent).toEqual({
      state: "created",
      goalId,
      version: 1,
    });
    expect(create).toHaveBeenCalledTimes(1);
    scopes = ["library:read", "preferences:read", "quality:read"];
    const denied = await call("tools/call", {
      name: names[0],
      arguments: selection,
    });
    expect(denied.error !== undefined || denied.result?.isError === true).toBe(
      true,
    );
    expect(create).toHaveBeenCalledTimes(1);
  } finally {
    await endpoint.close();
  }
});
