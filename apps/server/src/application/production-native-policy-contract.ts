import { z } from "zod";
import type { NativePolicyOperation } from "@arrpilot/database";
import {
  seriesMonitoringPolicyInspectQuery,
  seriesMonitoringPolicyPrepareQuery,
  seriesMonitoringPolicyConfirmQuery,
  seriesMonitoringPolicyReceiptQuery,
  seriesMonitoringPolicyUndoQuery,
} from "./sonarr-policy-queries.js";
import {
  seriesMonitoringPolicyInspectionOutput,
  seriesMonitoringPolicyReviewOutput,
  seriesMonitoringPolicyExecutionOutput,
  seriesMonitoringPolicyReceiptOutput,
  seriesMonitoringPolicyUndoReviewOutput,
  matchesSeriesMonitoringPolicyReview,
} from "./series-monitoring-policy-web-contract.js";
import {
  seasonMonitoringPolicyInspectQuery,
  seasonMonitoringPolicyPrepareQuery,
  seasonMonitoringPolicyConfirmQuery,
  seasonMonitoringPolicyReceiptQuery,
  seasonMonitoringPolicyUndoQuery,
} from "./sonarr-policy-queries.js";
import {
  seasonMonitoringPolicyInspectionOutput,
  seasonMonitoringPolicyReviewOutput,
  seasonMonitoringPolicyExecutionOutput,
  seasonMonitoringPolicyReceiptOutput,
  seasonMonitoringPolicyUndoReviewOutput,
  matchesSeasonMonitoringPolicyReview,
} from "./season-monitoring-policy-web-contract.js";

export type ProductionPolicyAction =
  | "inspect"
  | "prepare"
  | "execute"
  | "receipt"
  | "reconcile"
  | "prepareUndo"
  | "executeUndo";
export const productionPolicyScopes = (op: NativePolicyOperation) =>
  op === "series-policy"
    ? (["library:read", "series:policy"] as const)
    : (["library:read", "season:policy"] as const);
const seriesConfirm = seriesMonitoringPolicyConfirmQuery.extend({
  confirmedByUser: z.literal(true),
});
const seasonConfirm = seasonMonitoringPolicyConfirmQuery.extend({
  confirmedByUser: z.literal(true),
});
export const productionPolicyTools = Object.freeze([
  {
    name: "inspect_series_monitoring_policy",
    operation: "series-policy",
    action: "inspect",
    input: seriesMonitoringPolicyInspectQuery,
    output: seriesMonitoringPolicyInspectionOutput,
  },
  {
    name: "review_series_monitoring_policy",
    operation: "series-policy",
    action: "prepare",
    input: seriesMonitoringPolicyPrepareQuery,
    output: seriesMonitoringPolicyReviewOutput,
  },
  {
    name: "set_series_monitoring_policy",
    operation: "series-policy",
    action: "execute",
    input: seriesConfirm,
    output: seriesMonitoringPolicyExecutionOutput,
  },
  {
    name: "get_series_monitoring_policy_receipt",
    operation: "series-policy",
    action: "receipt",
    input: seriesMonitoringPolicyReceiptQuery,
    output: seriesMonitoringPolicyReceiptOutput,
  },
  {
    name: "reconcile_series_monitoring_policy_receipt",
    operation: "series-policy",
    action: "reconcile",
    input: seriesMonitoringPolicyReceiptQuery,
    output: seriesMonitoringPolicyReceiptOutput,
  },
  {
    name: "prepare_series_monitoring_policy_undo",
    operation: "series-policy",
    action: "prepareUndo",
    input: seriesMonitoringPolicyUndoQuery,
    output: seriesMonitoringPolicyUndoReviewOutput,
  },
  {
    name: "undo_series_monitoring_policy",
    operation: "series-policy",
    action: "executeUndo",
    input: seriesConfirm,
    output: seriesMonitoringPolicyExecutionOutput,
  },
  {
    name: "inspect_season_monitoring_policy",
    operation: "season-policy",
    action: "inspect",
    input: seasonMonitoringPolicyInspectQuery,
    output: seasonMonitoringPolicyInspectionOutput,
  },
  {
    name: "review_season_monitoring_policy",
    operation: "season-policy",
    action: "prepare",
    input: seasonMonitoringPolicyPrepareQuery,
    output: seasonMonitoringPolicyReviewOutput,
  },
  {
    name: "set_season_monitoring_policy",
    operation: "season-policy",
    action: "execute",
    input: seasonConfirm,
    output: seasonMonitoringPolicyExecutionOutput,
  },
  {
    name: "get_season_monitoring_policy_receipt",
    operation: "season-policy",
    action: "receipt",
    input: seasonMonitoringPolicyReceiptQuery,
    output: seasonMonitoringPolicyReceiptOutput,
  },
  {
    name: "reconcile_season_monitoring_policy_receipt",
    operation: "season-policy",
    action: "reconcile",
    input: seasonMonitoringPolicyReceiptQuery,
    output: seasonMonitoringPolicyReceiptOutput,
  },
  {
    name: "prepare_season_monitoring_policy_undo",
    operation: "season-policy",
    action: "prepareUndo",
    input: seasonMonitoringPolicyUndoQuery,
    output: seasonMonitoringPolicyUndoReviewOutput,
  },
  {
    name: "undo_season_monitoring_policy",
    operation: "season-policy",
    action: "executeUndo",
    input: seasonConfirm,
    output: seasonMonitoringPolicyExecutionOutput,
  },
] as const);
export type ProductionPolicyTool = (typeof productionPolicyTools)[number];
export function productionPolicyInput(
  operation: NativePolicyOperation,
  action: ProductionPolicyAction,
  input: unknown,
) {
  const q = productionPolicyTools
    .find((d) => d.operation === operation && d.action === action)
    ?.input.safeParse(input);
  return q?.success ? q.data : null;
}
export function productionPolicyMutates(action: ProductionPolicyAction) {
  return (
    action === "execute" || action === "executeUndo" || action === "reconcile"
  );
}
export function productionPolicyOutputMatches(
  def: ProductionPolicyTool,
  requested: unknown,
  result: unknown,
) {
  const q = def.input.safeParse(requested),
    r = def.output.safeParse(result);
  if (!q.success || !r.success) return false;
  const input = q.data,
    data = r.data;
  if (data.state === "not-submitted") return true;
  if (def.action === "execute" || def.action === "executeUndo") {
    if (!("proof" in input)) return false;
    if (data.state === "needs-reconciliation") return true;
    return (
      data.state === "journal-result" &&
      (!("receipt" in data.result) ||
        (data.result.receipt.source === input.source &&
          data.result.receipt.channel === "mcp" &&
          data.result.receipt.operationId === input.proof))
    );
  }
  if (def.action === "receipt" || def.action === "reconcile") {
    return (
      "operationId" in input &&
      "receipt" in data &&
      data.receipt.source === input.source &&
      data.receipt.channel === "mcp" &&
      data.receipt.operationId === input.operationId &&
      (def.action !== "reconcile" || data.receipt.state === "change-observed")
    );
  }
  if (!("source" in data) || data.source !== input.source) return false;
  if (def.action === "prepareUndo")
    return (
      "operationId" in input &&
      "undoOf" in data &&
      data.undoOf === input.operationId
    );
  if (
    !("seriesId" in input) ||
    !("seriesId" in data) ||
    !("tvdbId" in input) ||
    !("tvdbId" in data) ||
    input.seriesId !== data.seriesId ||
    input.tvdbId !== data.tvdbId
  )
    return false;
  if (def.operation === "series-policy") {
    if (def.action === "prepare") {
      const review = seriesMonitoringPolicyReviewOutput.safeParse(data),
        expected = seriesMonitoringPolicyPrepareQuery.safeParse(input);
      return (
        review.success &&
        expected.success &&
        review.data.state !== "not-submitted" &&
        matchesSeriesMonitoringPolicyReview(review.data, expected.data)
      );
    }
    return data.state === "series-policy-inspection";
  }
  if (def.action === "prepare") {
    const review = seasonMonitoringPolicyReviewOutput.safeParse(data),
      expected = seasonMonitoringPolicyPrepareQuery.safeParse(input);
    return (
      review.success &&
      expected.success &&
      review.data.state !== "not-submitted" &&
      matchesSeasonMonitoringPolicyReview(review.data, expected.data)
    );
  }
  return (
    data.state === "season-policy-inspection" &&
    "seasonNumber" in input &&
    data.seasonNumber === input.seasonNumber
  );
}
export function productionPolicyDescription(def: ProductionPolicyTool) {
  const subject =
    def.operation === "series-policy"
      ? "global monitored flag OR future-season monitorNewItems all/none for one exact Sonarr series"
      : "one exact Sonarr season monitoring flag, including season zero only when explicitly selected";
  switch (def.action) {
    case "inspect":
      return (
        "Inspect " +
        subject +
        ". No writes or search; exact source and independent policy consent required."
      );
    case "prepare":
      return (
        "Review " +
        subject +
        ". Show before/after, including possible future automatic acquisition, and obtain explicit confirmation; no episode or unrelated flags changed."
      );
    case "execute":
      return "Only after explicit confirmation of the exact review, submit unchanged proof and confirmedByUser=true. One exact Sonarr series-editor PUT or seasonpass POST, according to the reviewed policy; no explicit search, file move or unrelated changes. Never retry ambiguous outcomes.";
    case "receipt":
      return "Read the exact receipt bound to this OAuth grant; reported does not mean independently observed.";
    case "reconcile":
      return "Independently observe the exact current Sonarr identity and update the local receipt only on a verified match. No native write or retry; after revocation use the Web audit receipt.";
    case "prepareUndo":
      return "Prepare an inverse of the exact observed receipt owned by this grant. Present review and obtain explicit confirmation; no download cancellation or file changes.";
    case "executeUndo":
      return "Only after explicit confirmation submit the one-use inverse proof and confirmedByUser=true; never retry uncertain outcomes.";
  }
}
