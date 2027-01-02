import { expect, test } from "vitest";
import {
  productionReleaseGroupInput,
  productionReleaseGroupResultMatches,
  productionReleaseGroupScopes,
  productionReleaseGroupTools,
} from "./production-release-group-contract.js";
import { releaseGroupChildId } from "./production-release-group-plan.js";
import {
  productionAdmittedScopes,
  parseAdmittedProductionScopes,
} from "./production-oauth-read-scope-policy.js";
const source = "arr-12345678-1234-1234-1234-123456789abc",
  groupRef = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  planDigest = "a".repeat(64);
const items = [1, 2].map((n) => ({
  target: { kind: "film" as const, movieId: n + 10, tmdbId: n + 100 },
  sessionId: "bbbbbbbb-bbbb-4ccc-8ddd-00000000000" + n,
  preparationRef: "cccccccc-bbbb-4ccc-8ddd-00000000000" + n,
  rank: 1,
}));
const request = { source, groupRef, planDigest, items, confirmedByUser: true };
test("group tools use independently enabled exact release scopes, not targeted writes", () => {
  expect(productionReleaseGroupScopes).toEqual([
    "library:read",
    "releases:search",
    "release:grab",
    "release:bulk",
  ]);
  expect(new Set(productionReleaseGroupTools.map((x) => x.name)).size).toBe(6);
  const scope = productionReleaseGroupScopes.join(" ");
  expect(
    parseAdmittedProductionScopes(scope, false, false, false, false, true),
  ).toBeNull();
  expect(
    parseAdmittedProductionScopes(
      scope,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toEqual(productionReleaseGroupScopes);
  expect(
    productionAdmittedScopes(
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).not.toContain("release:bulk");
  expect(
    productionAdmittedScopes(
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).not.toContain("downloads:bulk");
});
test("rejects raw native values, altered selection confirmation and foreign receipt", () => {
  expect(productionReleaseGroupInput("execute", request)).not.toBeNull();
  for (const wrong of [
    { ...request, confirmedByUser: false },
    { ...request, items: [items[0], items[0]] },
    { ...request, items: [{ ...items[0], guid: "hidden" }, items[1]] },
    {
      ...request,
      items: [
        items[0],
        {
          ...items[1],
          target: {
            kind: "episode",
            seriesId: 3,
            episodeId: 4,
            seasonNumber: 1,
            episodeNumber: 1,
          },
        },
      ],
    },
  ])
    expect(productionReleaseGroupInput("execute", wrong)).toBeNull();
  const receipt = {
    source,
    groupRef,
    planDigest,
    position: 1,
    size: 2,
    selection: items[0],
    operationId: releaseGroupChildId(groupRef, source, 1, items[0]),
  };
  expect(productionReleaseGroupInput("receipt", receipt)).not.toBeNull();
  expect(
    productionReleaseGroupInput("receipt", { ...receipt, position: 2 }),
  ).toBeNull();
  expect(
    productionReleaseGroupInput("receipt", {
      ...receipt,
      selection: { ...items[0], rank: 2 },
    }),
  ).toBeNull();
});
test("requires ordered exact results and forbids any later attempt after ambiguity", () => {
  const children = items.map((selection, i) => ({
    selection,
    operationId: releaseGroupChildId(groupRef, source, i + 1, selection),
    status: "accepted",
    transfer: "not-checked",
    file: "not-checked",
  }));
  const result = { state: "complete", source, groupRef, planDigest, children };
  expect(productionReleaseGroupResultMatches("execute", request, result)).toBe(
    true,
  );
  expect(
    productionReleaseGroupResultMatches("execute", request, {
      ...result,
      planDigest: "b".repeat(64),
    }),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches("execute", request, {
      ...result,
      children: [children[1], children[0]],
    }),
  ).toBe(false);
  const uncertain = { ...children[0], status: "needs-reconciliation" };
  expect(
    productionReleaseGroupResultMatches("execute", request, {
      ...result,
      state: "stopped",
      children: [uncertain, children[1]],
    }),
  ).toBe(false);
  expect(
    productionReleaseGroupResultMatches("execute", request, {
      ...result,
      state: "stopped",
      children: [uncertain, { ...children[1], status: "not-attempted" }],
    }),
  ).toBe(true);
});
