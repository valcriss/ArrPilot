import { expect, test } from "vitest";
import {
  admitsProductionSourceAction,
  productionSourceSelectorsAdmitted,
} from "./production-source-action-policy.js";
test("explicit production allowlist admits pinned connection lifecycle and bounded catalogue queries only", () => {
  for (const action of [
    "list",
    "test",
    "activate",
    "disable",
    "read",
    "library-search",
    "library-overview",
    "calendar-overview",
    "source-diagnostics",
  ]) {
    expect(admitsProductionSourceAction({ action }, false)).toBe(true);
    expect(admitsProductionSourceAction({ action }, true)).toBe(false);
  }
  for (const action of [
    "targeted-search-execute",
    "movie-addition-batch-confirm",
    "series-addition-batch-confirm",
    "release-grab-execute",
    "command-reconcile",
    "notification-delivery-test",
    "calendar-subscription-issue",
    "watch-save",
    "quality-goal-create",
    "review",
    "unknown",
  ])
    expect(admitsProductionSourceAction({ action }, false)).toBe(false);
  for (const review of [
    "wanted",
    "quality",
    "queue",
    "history",
    "media-evidence",
    "radarr-page",
  ])
    expect(
      admitsProductionSourceAction({ action: "review", review }, true),
    ).toBe(true);
  for (const review of [
    "releases",
    "radarr-lookup",
    "sonarr-lookup",
    "radarr-prepare-addition",
    "sonarr-prepare-addition",
    "unknown",
    null,
  ])
    expect(
      admitsProductionSourceAction({ action: "review", review }, true),
    ).toBe(false);
  for (const input of [null, [], "list", {}, { action: 5 }])
    expect(admitsProductionSourceAction(input, false)).toBe(false);
});

test("root and query selectors cannot bypass approved source pins", () => {
  const approved = (id: string) => id === "one" || id === "two";
  for (const input of [
    { action: "list" },
    { action: "read", draftId: "one" },
    { action: "library-overview", sources: ["one", "two"] },
    { action: "library-search", query: { sources: ["one"] } },
    { draftId: "two", query: { source: "two" } },
  ])
    expect(productionSourceSelectorsAdmitted(input, approved)).toBe(true);
  for (const input of [
    null,
    [],
    "one",
    { draftId: "foreign" },
    { draftId: 1 },
    { sources: ["one", "foreign"] },
    { sources: "one" },
    { sources: Array(17).fill("one") },
    { query: null },
    { query: [] },
    { query: 1 },
    { query: { sources: ["foreign"] } },
    { query: { source: "foreign" } },
    { draftId: "one", query: { source: undefined } },
  ])
    expect(productionSourceSelectorsAdmitted(input, approved)).toBe(false);
});
