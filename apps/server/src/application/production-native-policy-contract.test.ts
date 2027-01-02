import { expect, test } from "vitest";
import {
  productionPolicyTools,
  productionPolicyOutputMatches,
  productionPolicyScopes,
  productionPolicyMutates,
  productionPolicyDescription,
  productionPolicyInput,
  type ProductionPolicyAction,
} from "./production-native-policy-contract.js";
import type { NativePolicyOperation } from "@arrpilot/database";

const source = "arr-11111111-1111-4111-8111-111111111111",
  foreign = "arr-22222222-2222-4222-8222-222222222222";
const proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  other = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const identity = { source, seriesId: 7, tvdbId: 42000 };
const common = {
  seriesMonitored: true,
  monitorNewItems: "none",
  configuredEpisodes: 1,
  effectiveEpisodes: 1,
  totalEpisodes: 2,
};
const seriesFlags = { ...common, configuredSeasons: 1 };
const seasonFlags = {
  ...common,
  seasonNumber: 1,
  seasonConfigured: true,
  seasonEffective: true,
};
const commonReview = {
  ...identity,
  proof,
  expiresInMs: 120000,
  searchRequested: false,
  fileMoveRequested: false,
  episodeFlagsChanged: false,
  authorization: "confirmation-required",
};
const tool = (op: NativePolicyOperation, action: ProductionPolicyAction) =>
  productionPolicyTools.find((d) => d.operation === op && d.action === action)!;
const exact = (
  op: NativePolicyOperation,
  action: ProductionPolicyAction,
  input: unknown,
  output: unknown,
) => productionPolicyOutputMatches(tool(op, action), input, output);
test("exact independent scopes and output identities for series and season", () => {
  expect(productionPolicyScopes("series-policy")).toEqual([
    "library:read",
    "series:policy",
  ]);
  expect(productionPolicyScopes("season-policy")).toEqual([
    "library:read",
    "season:policy",
  ]);
  for (const [operation, family] of [
    ["series-policy", "series"],
    ["season-policy", "season"],
  ] as const) {
    const season = family === "season";
    const flags = season ? seasonFlags : seriesFlags;
    const inspect = { ...identity, ...(season ? { seasonNumber: 1 } : {}) };
    const observed = {
      ...inspect,
      state: operation + "-inspection",
      flags,
      searchRequested: false,
    };
    expect(exact(operation, "inspect", inspect, observed)).toBe(true);
    expect(
      exact(operation, "inspect", inspect, { ...observed, seriesId: 8 }),
    ).toBe(false);
    expect(
      exact(operation, "inspect", inspect, { ...observed, tvdbId: 42 }),
    ).toBe(false);
    expect(
      exact(operation, "inspect", inspect, { ...observed, source: foreign }),
    ).toBe(false);
    if (season)
      expect(
        exact(operation, "inspect", inspect, { ...observed, seasonNumber: 2 }),
      ).toBe(false);
    const change = season
      ? { seasonNumber: 1, monitored: false, includeSpecials: false }
      : { kind: "series", monitored: false };
    const after = season
      ? { ...seasonFlags, seasonConfigured: false, seasonEffective: false }
      : { ...seriesFlags, seriesMonitored: false, effectiveEpisodes: 0 };
    const review = {
      ...commonReview,
      change,
      state: operation + "-review",
      before: flags,
      after,
      ...(season
        ? { seriesFlagChanged: false, futureSeasonPolicyChanged: false }
        : { seasonFlagsChanged: false }),
    };
    const input = { ...identity, change };
    expect(tool(operation, "prepare").output.safeParse(review).success).toBe(
      true,
    );
    expect(exact(operation, "prepare", input, review)).toBe(true);
    expect(
      exact(
        operation,
        "prepare",
        { ...input, change: { ...change, monitored: true } },
        review,
      ),
    ).toBe(false);
    const undo = {
      ...review,
      state: operation + "-undo-review",
      undoOf: other,
      downloadCancellation: false,
    };
    expect(
      exact(operation, "prepareUndo", { source, operationId: other }, undo),
    ).toBe(true);
    expect(
      exact(operation, "prepareUndo", { source, operationId: proof }, undo),
    ).toBe(false);
    const receipt = {
      ...identity,
      operationId: proof,
      channel: "mcp",
      beforeEnabled: true,
      enabled: false,
      ...(season ? { seasonNumber: 1 } : { policyKind: "series" }),
      state: "change-observed",
      reason: "change-observed",
      createdAtMs: 1,
      updatedAtMs: 2,
      searchRequested: false,
      download: "not-verified",
    };
    const execute = { source, proof, confirmedByUser: true };
    const output = {
      state: "journal-result",
      result: { state: "recorded", receipt },
    };
    expect(exact(operation, "execute", execute, output)).toBe(true);
    expect(exact(operation, "executeUndo", execute, output)).toBe(true);
    expect(
      exact(
        operation,
        "execute",
        { ...execute, confirmedByUser: false },
        output,
      ),
    ).toBe(false);
    expect(
      exact(operation, "execute", execute, { state: "needs-reconciliation" }),
    ).toBe(true);
    expect(
      exact(operation, "execute", execute, {
        state: "journal-result",
        result: { state: "conflict" },
      }),
    ).toBe(true);
    expect(
      exact(operation, "execute", { ...execute, proof: other }, output),
    ).toBe(false);
    expect(
      exact(operation, "execute", execute, {
        ...output,
        result: { ...output.result, receipt: { ...receipt, channel: "web" } },
      }),
    ).toBe(false);
    const receiptOutput = { state: operation + "-receipt", receipt };
    const query = { source, operationId: proof };
    expect(exact(operation, "receipt", query, receiptOutput)).toBe(true);
    expect(exact(operation, "reconcile", query, receiptOutput)).toBe(true);
    expect(
      exact(
        operation,
        "receipt",
        { source, operationId: other },
        receiptOutput,
      ),
    ).toBe(false);
    expect(
      exact(operation, "reconcile", query, {
        ...receiptOutput,
        receipt: { ...receipt, state: "reported", reason: "native-reported" },
      }),
    ).toBe(false);
    expect(
      exact(operation, "receipt", query, {
        ...receiptOutput,
        receipt: { ...receipt, channel: "web" },
      }),
    ).toBe(false);
    expect(exact(operation, "receipt", query, { state: "not-submitted" })).toBe(
      true,
    );
    expect(productionPolicyInput(operation, "execute", execute)).toEqual(
      execute,
    );
    expect(
      productionPolicyInput(operation, "execute", { source, proof }),
    ).toBeNull();
  }
  for (const d of productionPolicyTools) {
    expect(productionPolicyDescription(d)).not.toBe("");
    expect(productionPolicyMutates(d.action)).toBe(
      ["execute", "executeUndo", "reconcile"].includes(d.action),
    );
  }
});
