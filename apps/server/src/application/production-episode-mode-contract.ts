import { z } from "zod";
import {
  episodeModeReviewQuery,
  productionEpisodeModeConfirmQuery,
  productionEpisodeModeCancelQuery,
  productionEpisodeModeReceiptQuery,
} from "./sonarr-episode-mode-queries.js";
import {
  episodeModeReviewOutput,
  episodeModeExecutionOutput,
  episodeModeCancelOutput,
  matchesEpisodeModeReview,
  matchesEpisodeModeExecution,
} from "./episode-mode-web-contract.js";
import { episodeMonitoringReceipt } from "./episode-monitoring-web-contract.js";
import { sonarrModeChildId } from "./sonarr-episode-mode-execution.js";
export const productionEpisodeModeScopes = [
  "library:read",
  "monitoring:write",
  "monitoring:mode",
] as const;
export type ProductionEpisodeModeAction =
  "prepare" | "execute" | "cancel" | "receipt" | "reconcile";
const receiptOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  productionEpisodeModeReceiptQuery
    .extend({
      state: z.literal("episode-mode-receipt"),
      channel: z.literal("mcp"),
      receipt: episodeMonitoringReceipt,
    })
    .refine(
      (r) =>
        r.receipt.source === r.source &&
        r.receipt.seriesId === r.seriesId &&
        r.receipt.tvdbId === r.tvdbId &&
        r.receipt.operationId ===
          sonarrModeChildId(r.reviewId, r.planDigest, r.step - 1),
    ),
]);
export const productionEpisodeModeTools = Object.freeze([
  {
    name: "review_episode_monitoring_mode",
    action: "prepare",
    input: episodeModeReviewQuery,
    output: episodeModeReviewOutput,
  },
  {
    name: "set_episode_monitoring_mode",
    action: "execute",
    input: productionEpisodeModeConfirmQuery,
    output: episodeModeExecutionOutput,
  },
  {
    name: "cancel_episode_monitoring_mode_review",
    action: "cancel",
    input: productionEpisodeModeCancelQuery,
    output: episodeModeCancelOutput,
  },
  {
    name: "get_episode_monitoring_mode_receipt",
    action: "receipt",
    input: productionEpisodeModeReceiptQuery,
    output: receiptOutput,
  },
  {
    name: "reconcile_episode_monitoring_mode_receipt",
    action: "reconcile",
    input: productionEpisodeModeReceiptQuery,
    output: receiptOutput,
  },
] as const);
export type ProductionEpisodeModeTool =
  (typeof productionEpisodeModeTools)[number];
export function productionEpisodeModeInput(
  action: ProductionEpisodeModeAction,
  input: unknown,
) {
  const q = productionEpisodeModeTools
    .find((d) => d.action === action)
    ?.input.safeParse(input);
  return q?.success ? q.data : null;
}
export function productionEpisodeModeResultMatches(
  def: ProductionEpisodeModeTool,
  raw: unknown,
  output: unknown,
) {
  const q = def.input.safeParse(raw),
    r = def.output.safeParse(output);
  if (!q.success || !r.success) return false;
  const input = q.data,
    data = r.data;
  if (data.state === "not-submitted") return true;
  if (data.source !== input.source) return false;
  if (def.action === "prepare") {
    const review = episodeModeReviewOutput.safeParse(data),
      expected = episodeModeReviewQuery.safeParse(input);
    return (
      review.success &&
      expected.success &&
      matchesEpisodeModeReview(review.data, expected.data)
    );
  }
  if (def.action === "execute") {
    const result = episodeModeExecutionOutput.safeParse(data),
      expected = productionEpisodeModeConfirmQuery.safeParse(input);
    return (
      result.success &&
      expected.success &&
      matchesEpisodeModeExecution(result.data, expected.data) &&
      (result.data.state !== "mode-execution" ||
        (result.data.seriesId === expected.data.seriesId &&
          result.data.tvdbId === expected.data.tvdbId))
    );
  }
  if (def.action === "cancel")
    return (
      data.state === "review-cancelled" &&
      "reviewId" in input &&
      data.reviewId === input.reviewId
    );
  return (
    data.state === "episode-mode-receipt" &&
    "reviewId" in input &&
    "planDigest" in input &&
    "step" in input &&
    input.reviewId === data.reviewId &&
    input.planDigest === data.planDigest &&
    input.step === data.step &&
    input.seriesId === data.seriesId &&
    input.tvdbId === data.tvdbId &&
    (def.action !== "reconcile" || data.receipt.state === "change-observed")
  );
}
export function productionEpisodeModeDescription(
  action: ProductionEpisodeModeAction,
) {
  switch (action) {
    case "prepare":
      return "Review an exact Sonarr series episode monitoring mode and additive or replacement strategy. Show exact before/after positions, at most 100 changed episodes in up to two independently admitted commands, no global/season/future flag, explicit search or file effects. Requires explicit monitoring:mode consent.";
    case "execute":
      return "ONLY after explicit user confirmation of the reviewed non-atomic plan, send its unchanged source, series and TVDB identity, reviewId and planDigest with confirmedByUser=true. At most two exact native commands; stop on ambiguity, never replay a child or the whole plan.";
    case "cancel":
      return "Discard the exact unconsumed mode review. Does not cancel a dispatched native command or download.";
    case "receipt":
      return "Read one exact step of the original mode plan and grant, no native call. Missing or unavailable receipt never proves absence of a command; do not retry an uncertain outcome.";
    case "reconcile":
      return "Observe the exact native episode state with GET only and update the same grant's step receipt only on an independent verified match. No replay or new native command.";
  }
}
