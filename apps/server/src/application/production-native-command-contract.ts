import { z } from "zod";
import type { NativeCommandOperation } from "@arrpilot/database";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  privateWantedInput,
  privateWantedOutput,
} from "./private-arr-wanted.js";
import {
  privateReleaseSearchInput,
  privateReleasePageOutput,
} from "./private-arr-release-search.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import {
  privateCommandStatusInput,
  privateCommandStatusOutput,
} from "./private-command-status.js";
import { privateCommandReconciliationOutput } from "./private-command-reconciliation.js";
import { releaseGrabOutput } from "./active-release-grab-workflow.js";

export const productionCommandScopes = (operation: NativeCommandOperation) =>
  operation === "targeted-search"
    ? ([
        "library:read",
        "quality:read",
        "downloads:read",
        "releases:search",
        "preferences:read",
        "downloads:write",
      ] as const)
    : (["library:read", "releases:search", "release:grab"] as const);
const source = privateWantedInput.shape.source;
const exactTarget = isolatedReleaseTarget;
const targetedReview = z.strictObject({
  source,
  target: exactTarget,
  page: privateWantedInput.shape.page,
  preparationRef: z.uuidv4().optional(),
});
const targetedExecute = targetedReview.extend({
  preparationRef: z.uuidv4(),
  confirmedByUser: z.literal(true),
});
const releaseReview = z
  .strictObject({
    ...privateReleaseSearchInput.shape,
    target: exactTarget,
  })
  .refine((value) => privateReleaseSearchInput.safeParse(value).success);
const releaseExecute = z.strictObject({
  source,
  target: exactTarget,
  sessionId: z.uuidv4(),
  preparationRef: z.uuidv4(),
  confirmedByUser: z.literal(true),
});
const receipt = z.strictObject({
  state: z.literal("visible"),
  receipt: privateCommandReceipt,
});
const targetedResult = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("needs-reconciliation"),
    operationId: z.uuidv4(),
  }),
  z.strictObject({
    state: z.literal("recorded"),
    receipt: privateCommandReceipt,
  }),
]);
export const productionCommandTools = Object.freeze([
  {
    name: "review_targeted_search",
    operation: "targeted-search",
    action: "review",
    input: targetedReview,
    output: privateWantedOutput,
    description:
      "Review exactly one monitored missing film or episode with current queue, profile, personal exclusions and journal evidence. Call again with the returned preparationRef to revalidate the preview before launch. No native command.",
  },
  {
    name: "launch_targeted_search",
    operation: "targeted-search",
    action: "execute",
    input: targetedExecute,
    output: targetedResult,
    description:
      "Launch only the reviewed target after explicit user confirmation. May trigger a native download; never retry automatically. Acknowledgment does not prove a transfer or file.",
  },
  {
    name: "get_targeted_search_receipt",
    operation: "targeted-search",
    action: "receipt",
    input: privateCommandStatusInput,
    output: receipt,
    description: "Read the exact receipt created by this OAuth grant.",
  },
  {
    name: "reconcile_targeted_search_receipt",
    operation: "targeted-search",
    action: "reconcile",
    input: privateCommandStatusInput,
    output: privateCommandReconciliationOutput,
    description:
      "Observe only the original native command status and record verified terminal evidence locally. No native command or retry.",
  },
  {
    name: "review_exact_release_grab",
    operation: "release-grab",
    action: "review",
    input: releaseReview,
    output: privateReleasePageOutput,
    description:
      "Search or compare releases for one precise target; request prepareRank then confirmPreparationRef to review fresh duplicate evidence. No grab. Use only a compatible singleton rank from this grant's session.",
  },
  {
    name: "grab_exact_release",
    operation: "release-grab",
    action: "execute",
    input: releaseExecute,
    output: releaseGrabOutput,
    description:
      "Grab a previously reviewed compatible singleton release only after explicit user confirmation. Requires complete empty duplicate evidence and no existing file. Never retry automatically.",
  },
  {
    name: "get_release_grab_receipt",
    operation: "release-grab",
    action: "receipt",
    input: privateCommandStatusInput,
    output: receipt,
    description: "Read the exact receipt created by this OAuth grant.",
  },
  {
    name: "observe_release_grab_receipt",
    operation: "release-grab",
    action: "observe",
    input: privateCommandStatusInput,
    output: privateCommandStatusOutput,
    description:
      "Read only queue and history evidence for the original receipt. No new grab or automatic retry.",
  },
] as const);
export type ProductionCommandAction =
  (typeof productionCommandTools)[number]["action"];
export const productionCommandMutates = (action: ProductionCommandAction) =>
  action === "execute" || action === "reconcile";
export const productionCommandInput = (
  operation: NativeCommandOperation,
  action: ProductionCommandAction,
  input: unknown,
) => {
  const def = productionCommandTools.find(
    (x) => x.operation === operation && x.action === action,
  );
  const parsed = def?.input.safeParse(input);
  return parsed?.success ? parsed.data : null;
};
// Both schemas validate the exact complete identity, but their object key
// order differs for episodes. Compare canonical parsed coordinates, not wire
// serialization order; no field may be omitted or altered.
export function matchesProductionCommandTarget(
  actual: unknown,
  expected: unknown,
) {
  const a = exactTarget.safeParse(actual),
    b = exactTarget.safeParse(expected);
  if (!a.success || !b.success || a.data.kind !== b.data.kind) return false;
  if (a.data.kind === "film" && b.data.kind === "film")
    return a.data.movieId === b.data.movieId && a.data.tmdbId === b.data.tmdbId;
  if (a.data.kind === "episode" && b.data.kind === "episode")
    return (
      a.data.seriesId === b.data.seriesId &&
      a.data.episodeId === b.data.episodeId &&
      a.data.seasonNumber === b.data.seasonNumber &&
      a.data.episodeNumber === b.data.episodeNumber
    );
  return false;
}
export function exactCommandReceipt(
  raw: unknown,
  operation: NativeCommandOperation,
  source: string,
  operationId: string,
) {
  const checked = privateCommandReceipt.safeParse(raw);
  return checked.success &&
    checked.data.operation === operation &&
    checked.data.sourceId === source &&
    checked.data.operationId === operationId &&
    checked.data.channel === "mcp" &&
    !checked.data.batch
    ? checked.data
    : null;
}
export {
  targetedReview,
  targetedExecute,
  releaseReview,
  releaseExecute,
  targetedResult,
};
