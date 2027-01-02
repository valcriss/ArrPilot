import { z } from "zod";
import {
  releaseReview,
  exactCommandReceipt,
  matchesProductionCommandTarget,
} from "./production-native-command-contract.js";
import {
  releaseGroupPrepareInput,
  releaseGroupExecuteInput,
  releaseGroupCancelInput,
  releaseGroupSelection,
  releaseGroupChildId,
} from "./production-release-group-plan.js";
import {
  privateReleasePageOutput,
  privateReleaseReviewRow,
  matchesPrivateReleasePage,
} from "./private-arr-release-search.js";
import { privateCommandReceipt } from "./private-command-journal.js";
import { privateCommandStatusOutput } from "./private-command-status.js";
const source = releaseGroupPrepareInput.shape.source;
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const coordinates = { groupRef: z.uuidv4(), planDigest: digest };
export const releaseGroupReceiptInput = z
  .strictObject({
    source,
    ...coordinates,
    position: z.int().min(1).max(10),
    size: z.int().min(2).max(10),
    selection: releaseGroupSelection,
    operationId: z.uuidv4(),
  })
  .refine(
    (q) =>
      q.position <= q.size &&
      releaseGroupChildId(q.groupRef, q.source, q.position, q.selection) ===
        q.operationId,
  );
const plan = z.strictObject({
  ...coordinates,
  expiresAt: z.iso.datetime(),
  items: releaseGroupPrepareInput.shape.items,
  childIds: z.array(z.uuidv4()).min(2).max(10),
});
const prepared = z
  .strictObject({
    state: z.literal("prepared"),
    source,
    plan,
    previews: z
      .array(
        z.strictObject({
          selection: releaseGroupSelection,
          candidate: privateReleaseReviewRow,
        }),
      )
      .min(2)
      .max(10),
  })
  .refine(
    (q) =>
      q.plan.items.length === q.previews.length &&
      q.plan.childIds.length === q.previews.length &&
      q.previews.every(
        (p, i) =>
          JSON.stringify(p.selection) === JSON.stringify(q.plan.items[i]) &&
          p.candidate.rank === p.selection.rank &&
          p.candidate.scope !== "pack" &&
          p.candidate.decision === "approved" &&
          p.candidate.rejectionCount === 0 &&
          releaseGroupChildId(q.plan.groupRef, q.source, i + 1, p.selection) ===
            q.plan.childIds[i],
      ),
  );
const execution = z
  .strictObject({
    state: z.enum(["complete", "stopped"]),
    source,
    ...coordinates,
    children: z
      .array(
        z.strictObject({
          operationId: z.uuidv4(),
          selection: releaseGroupSelection,
          status: z.enum([
            "accepted",
            "rejected",
            "not-qualified",
            "not-submitted",
            "cancelled-before-dispatch",
            "needs-reconciliation",
            "not-attempted",
          ]),
          transfer: z.literal("not-checked"),
          file: z.literal("not-checked"),
        }),
      )
      .min(2)
      .max(10),
  })
  .refine(
    (q) =>
      q.children.every(
        (c, i) =>
          releaseGroupChildId(q.groupRef, q.source, i + 1, c.selection) ===
          c.operationId,
      ) &&
      (q.state === "complete"
        ? q.children.every((c) => c.status === "accepted")
        : q.children.some((c) => c.status !== "accepted")) &&
      q.children.every(
        (c, i) =>
          i === 0 ||
          q.children[i - 1]!.status === "accepted" ||
          c.status === "not-attempted",
      ),
  );
const cancelled = z.strictObject({
  state: z.literal("cancelled"),
  source,
  ...coordinates,
});
const receipt = z.strictObject({
  state: z.literal("visible"),
  receipt: privateCommandReceipt,
});
export const productionReleaseGroupScopes = [
  "library:read",
  "releases:search",
  "release:grab",
  "release:bulk",
] as const;
export const productionReleaseGroupTools = Object.freeze([
  {
    name: "review_group_release_item",
    action: "review",
    input: releaseReview,
    output: privateReleasePageOutput,
    description:
      "Read only an exact compatible release for one group item. Prepare and confirm the candidate's selection to check duplicates; never downloads.",
  },
  {
    name: "prepare_release_grab_group",
    action: "prepare",
    input: releaseGroupPrepareInput,
    output: prepared,
    description:
      "Review 2–10 distinct exact compatible selections from this grant and source. Returns the ordered group plan and preview; no downloads.",
  },
  {
    name: "grab_release_group",
    action: "execute",
    input: releaseGroupExecuteInput,
    output: execution,
    description:
      "Only submit the exact ordered group after explicit user confirmation. Stops on any non-accepted or ambiguous result. Never replay, broaden the selection or automatically retry.",
  },
  {
    name: "cancel_release_grab_group",
    action: "cancel",
    input: releaseGroupCancelInput,
    output: cancelled,
    description: "Cancel a pending exact group plan locally. No native action.",
  },
  {
    name: "get_release_group_receipt",
    action: "receipt",
    input: releaseGroupReceiptInput,
    output: receipt,
    description:
      "Read only the exact persisted child receipt under its original group grant; no retry.",
  },
  {
    name: "observe_release_group_receipt",
    action: "observe",
    input: releaseGroupReceiptInput,
    output: privateCommandStatusOutput,
    description:
      "Observe queue and history for the original group child. No command, no retry or download.",
  },
] as const);
export type ProductionReleaseGroupAction =
  (typeof productionReleaseGroupTools)[number]["action"];
export const productionReleaseGroupMutates = (
  action: ProductionReleaseGroupAction,
) => action === "execute";
export function productionReleaseGroupInput(
  action: ProductionReleaseGroupAction,
  input: unknown,
) {
  const q = productionReleaseGroupTools
    .find((d) => d.action === action)
    ?.input.safeParse(input);
  return q?.success ? q.data : null;
}
export {
  prepared as releaseGroupPreparedOutput,
  execution as releaseGroupExecutionOutput,
};

/** Independently verify the returned result against the request coordinates.
 * Even a structurally valid but foreign/changed group result is not exposed. */
export function productionReleaseGroupResultMatches(
  action: ProductionReleaseGroupAction,
  raw: unknown,
  result: unknown,
) {
  if (action === "review") {
    const input = releaseReview.safeParse(raw),
      output = privateReleasePageOutput.safeParse(result);
    return (
      input.success &&
      output.success &&
      matchesPrivateReleasePage(output.data, input.data)
    );
  }
  if (action === "prepare") {
    const input = releaseGroupPrepareInput.safeParse(raw),
      output = prepared.safeParse(result);
    return (
      input.success &&
      output.success &&
      input.data.source === output.data.source &&
      JSON.stringify(input.data.items) ===
        JSON.stringify(output.data.plan.items)
    );
  }
  if (action === "execute") {
    const input = releaseGroupExecuteInput.safeParse(raw),
      output = execution.safeParse(result);
    return (
      input.success &&
      output.success &&
      input.data.source === output.data.source &&
      input.data.groupRef === output.data.groupRef &&
      input.data.planDigest === output.data.planDigest &&
      JSON.stringify(input.data.items) ===
        JSON.stringify(output.data.children.map((c) => c.selection))
    );
  }
  if (action === "cancel") {
    const input = releaseGroupCancelInput.safeParse(raw),
      output = cancelled.safeParse(result);
    return (
      input.success &&
      output.success &&
      input.data.source === output.data.source &&
      input.data.groupRef === output.data.groupRef &&
      input.data.planDigest === output.data.planDigest
    );
  }
  const input = releaseGroupReceiptInput.safeParse(raw);
  if (!input.success) return false;
  if (action === "receipt") {
    const output = receipt.safeParse(result);
    return (
      output.success &&
      !!exactCommandReceipt(
        output.data.receipt,
        "release-grab",
        input.data.source,
        input.data.operationId,
      ) &&
      matchesProductionCommandTarget(
        output.data.receipt.target,
        input.data.selection.target,
      )
    );
  }
  const output = privateCommandStatusOutput.safeParse(result);
  return (
    output.success &&
    output.data.source === input.data.source &&
    output.data.operationId === input.data.operationId &&
    output.data.state !== "observed"
  );
}
