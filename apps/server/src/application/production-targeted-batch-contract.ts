import { z } from "zod";
import {
  productionCommandScopes,
  matchesProductionCommandTarget,
} from "./production-native-command-contract.js";
import {
  privateWantedInput,
  privateWantedSelection,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import { privateCommandReconciliationOutput } from "./private-command-reconciliation.js";
import {
  targetedBatchChildId,
  targetedBatchOutput,
} from "./active-arr-targeted-batch-execution.js";
export const productionTargetedBatchScopes = [
  ...productionCommandScopes("targeted-search"),
  "downloads:bulk",
] as const;
const source = privateWantedInput.shape.source,
  digest = z.string().regex(/^[0-9a-f]{64}$/u);
const review = z.strictObject({
  source,
  page: privateWantedInput.shape.page,
  targets: privateWantedSelection.refine(
    (targets) =>
      targets.length >= 2 && targets.every((t) => t.kind === targets[0]!.kind),
  ),
  preparationRef: z.uuidv4().optional(),
});
const execute = review.extend({
  preparationRef: z.uuidv4(),
  planDigest: digest,
  confirmedByUser: z.literal(true),
});
const receipt = z
  .strictObject({
    source,
    batchRef: z.uuidv4(),
    planDigest: digest,
    position: z.int().min(1).max(25),
    size: z.int().min(2).max(25),
    target: isolatedReleaseTarget,
  })
  .refine((q) => q.position <= q.size);
const reviewOutput = z.strictObject({
  state: z.literal("batch-review"),
  page: privateWantedOutput,
  planDigest: digest.nullable(),
});
const batchResult = targetedBatchOutput.options[1].extend({
  planDigest: digest,
});
const executeOutput = z.discriminatedUnion("state", [
  targetedBatchOutput.options[0],
  batchResult,
]);
const receiptOutput = z.strictObject({
  state: z.literal("visible"),
  receipt: privateCommandReceipt,
});
export const productionTargetedBatchTools = Object.freeze([
  {
    name: "review_targeted_search_batch",
    action: "review",
    input: review,
    output: reviewOutput,
  },
  {
    name: "launch_targeted_search_batch",
    action: "execute",
    input: execute,
    output: executeOutput,
  },
  {
    name: "get_targeted_search_batch_receipt",
    action: "receipt",
    input: receipt,
    output: receiptOutput,
  },
  {
    name: "reconcile_targeted_search_batch_receipt",
    action: "reconcile",
    input: receipt,
    output: privateCommandReconciliationOutput,
  },
] as const);
export type ProductionTargetedBatchTool =
  (typeof productionTargetedBatchTools)[number];
export type ProductionTargetedBatchAction =
  ProductionTargetedBatchTool["action"];
export function productionTargetedBatchInput(
  action: ProductionTargetedBatchAction,
  input: unknown,
) {
  const q = productionTargetedBatchTools
    .find((d) => d.action === action)
    ?.input.safeParse(input);
  return q?.success ? q.data : null;
}
export function batchWantedInput(q: z.infer<typeof review>) {
  return {
    source: q.source,
    page: q.page,
    mode: "missing" as const,
    monitored: true,
    triage: true as const,
    selection: q.targets,
    targetedSearch: q.preparationRef
      ? { stage: "confirm" as const, preparationRef: q.preparationRef }
      : { stage: "prepare" as const },
  };
}
export function exactTargetedBatchReceipt(
  raw: unknown,
  q: z.infer<typeof receipt>,
) {
  const r = privateCommandReceipt.safeParse(raw);
  return r.success &&
    r.data.sourceId === q.source &&
    r.data.operationId ===
      targetedBatchChildId(q.batchRef, q.source, q.position - 1, q.target) &&
    r.data.operation === "targeted-search" &&
    r.data.channel === "mcp" &&
    r.data.sourceBinding === "current-activation" &&
    r.data.batch?.reference === q.batchRef &&
    r.data.batch.position === q.position &&
    r.data.batch.size === q.size &&
    matchesProductionCommandTarget(r.data.target, q.target)
    ? r.data
    : null;
}
export function productionTargetedBatchResultMatches(
  d: ProductionTargetedBatchTool,
  raw: unknown,
  output: unknown,
) {
  const q = d.input.safeParse(raw),
    r = d.output.safeParse(output);
  if (!q.success || !r.success) return false;
  const a = q.data,
    b = r.data;
  if (b.state === "not-submitted" || b.state === "not-reconciled") return true;
  if (d.action === "review" && b.state === "batch-review" && "targets" in a) {
    const wanted = batchWantedInput(a);
    return (
      matchesPrivateWantedPage(b.page, wanted) &&
      (b.planDigest !== null) ===
        (b.page.state === "observed" &&
          b.page.targetedSearchPlan?.state === "confirmed-preview") &&
      (b.page.state !== "observed" ||
        b.page.targetedSearchPlan?.state !== "confirmed-preview" ||
        b.page.targetedSearchPlan.preparationRef === a.preparationRef)
    );
  }
  if (
    d.action === "execute" &&
    b.state === "batch-result" &&
    "targets" in a &&
    "planDigest" in a
  ) {
    return (
      b.source === a.source &&
      b.batchRef === a.preparationRef &&
      b.planDigest === a.planDigest &&
      b.entries.length === a.targets.length &&
      b.entries.every(
        (e, i) =>
          e.operationId ===
            targetedBatchChildId(b.batchRef, b.source, i, a.targets[i]!) &&
          matchesProductionCommandTarget(e.target, a.targets[i]!) &&
          (e.outcome === "accepted") === (e.nativeCommandId !== undefined) &&
          (!["outcome-unknown", "not-attempted", "not-submitted"].includes(
            e.outcome,
          ) ||
            b.entries
              .slice(i + 1)
              .every((next) => next.outcome === "not-attempted")),
      ) &&
      new Set(
        b.entries
          .filter((e) => e.outcome === "accepted")
          .map((e) => e.nativeCommandId),
      ).size === b.entries.filter((e) => e.outcome === "accepted").length
    );
  }
  return (
    "batchRef" in a &&
    (b.state === "visible" || b.state === "reconciled") &&
    !!exactTargetedBatchReceipt(b.receipt, a) &&
    (b.state !== "reconciled" || !!b.receipt.reconciliation)
  );
}
export function productionTargetedBatchDescription(
  action: ProductionTargetedBatchAction,
) {
  switch (action) {
    case "review":
      return "Review 2–25 exact monitored missing targets from one source, in the requested order. Call again with the preparation reference to confirm the same preview and get the plan digest. No native command. Requires downloads:bulk consent.";
    case "execute":
      return "After explicit user confirmation, submit the unchanged confirmed selection, preparationRef and planDigest. Each child is separately admitted; stop on ambiguity. Never retry a batch or uncertain child. An accepted command does not prove a download or file.";
    case "receipt":
      return "Read one exact receipt from the original OAuth grant, using its batch reference, plan digest, ordered position, size and target. Missing receipt does not prove absence of a command.";
    case "reconcile":
      return "Check the exact original native command status with GET and record verified terminal evidence locally. No new native command or retry.";
  }
}
