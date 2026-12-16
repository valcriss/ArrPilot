import type { AuthInfo } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";
import {
  createPrivateMcpMonitoringReview,
  createPrivateMcpMonitoringList,
  privateMonitoringListInput,
  privateMonitoringReviewOutput,
  type PrivateMonitoringListReader,
  privateMcpMonitoringReviewInput,
  type PrivateMonitoringReviewReader,
} from "./private-monitoring-review.js";

test("binds a fictional rule to the exact approved source and rechecks consent before returning", async () => {
  const auth: AuthInfo = {
    token: "fixture-token",
    clientId: "fixture-client",
    scopes: ["library:read"],
    resource: new URL("http://127.0.0.1:30801/mcp"),
    extra: { accountId: "fixture-owner", consentId: "fixture-grant" },
  };
  let sources = ["sonarr-fixture"];
  let invalidateDuringRead = false;
  const condition = {
    state: "recorded",
    mode: "profile-cutoff",
    positions: [
      { season: 0, episode: 2 },
      { season: 1, episode: 7 },
    ],
  } as const;

  const bind = createLocalMcpOAuthReadBinding({
    revalidate: async () => auth,
    readConsent: async () => ({
      id: "fixture-grant",
      accountId: "fixture-owner",
      clientId: "fixture-client",
      sources,
    }),
  });
  const reader = vi.fn<PrivateMonitoringReviewReader>(async () => {
    if (invalidateDuringRead) sources = [];
    return {
      state: "suspended",
      reason: "restored",
      dueAt: "2026-12-14T20:00:00Z",
      suspensionObservedAt: null,
      initialMonitored: false,
      desiredMonitored: true,
      source: "disabled",
      access: "read-only-recorded",
      externalState: "not-checked",
      condition: { ...condition, positions: [...condition.positions] },
    };
  });
  const review = createPrivateMcpMonitoringReview(bind, reader);
  const input = { source: "sonarr-fixture", ruleId: "exact-fixture" };
  expect(
    privateMcpMonitoringReviewInput.safeParse({ ...input, ruleId: "fixture\n" })
      .success,
  ).toBe(false);
  expect(await review(auth, { ...input, source: "radarr-fixture" })).toEqual({
    state: "not-visible",
  });
  expect(reader).not.toHaveBeenCalled();
  const exact = await review(auth, input);
  expect(exact).toMatchObject({
    state: "suspended",
    externalState: "not-checked",
    condition,
  });
  expect(privateMonitoringReviewOutput.safeParse(exact).success).toBe(true);
  for (const positions of [
    [],
    [
      { season: 1, episode: 7 },
      { season: 1, episode: 7 },
    ],
    [{ season: 1, episode: 0 }],
  ])
    expect(
      privateMonitoringReviewOutput.safeParse({
        ...exact,
        condition: { ...condition, positions },
      }).success,
    ).toBe(false);
  expect(reader).toHaveBeenLastCalledWith(
    "fixture-owner",
    "exact-fixture",
    "sonarr-fixture",
  );
  invalidateDuringRead = true;
  expect(await review(auth, input)).toEqual({ state: "not-visible" });
  expect(await review(auth, input)).toEqual({ state: "not-visible" });
  expect(reader).toHaveBeenCalledTimes(2);
});

test("discards a suspension page when the live consent disappears during its read", async () => {
  const auth: AuthInfo = {
    token: "fixture-token",
    clientId: "fixture-client",
    scopes: ["library:read"],
    resource: new URL("http://127.0.0.1:30801/mcp"),
    extra: { accountId: "fixture-owner", consentId: "fixture-grant" },
  };
  let sources = ["sonarr-fixture"];
  const bind = createLocalMcpOAuthReadBinding({
    revalidate: async () => auth,
    readConsent: async () => ({
      id: "fixture-grant",
      accountId: "fixture-owner",
      clientId: "fixture-client",
      sources,
    }),
  });
  const reader = vi.fn<PrivateMonitoringListReader>(async () => {
    sources = [];
    return { state: "listed", next: null, rules: [] };
  });
  const list = createPrivateMcpMonitoringList(bind, reader);
  const input = {
    source: "sonarr-fixture",
    after: { dueMs: 2000, ruleId: "fixture" },
  };
  expect(
    privateMonitoringListInput.safeParse({
      ...input,
      after: { ...input.after, dueMs: 0 },
    }).success,
  ).toBe(false);
  expect(await list(auth, { ...input, source: "radarr-fixture" })).toEqual({
    state: "not-visible",
  });
  expect(reader).not.toHaveBeenCalled();
  expect(await list(auth, input)).toEqual({ state: "not-visible" });
  expect(reader).toHaveBeenCalledWith(
    "fixture-owner",
    input.source,
    input.after,
  );
  sources = [input.source];
  reader.mockRejectedValueOnce(new Error("offline"));
  expect(await list(auth, input)).toEqual({ state: "unavailable" });
});
