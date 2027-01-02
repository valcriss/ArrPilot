import { z } from "zod";
import type { NativeMonitoringOperation } from "@arrpilot/database";
import {
  movieMonitoringInspectQuery,
  movieMonitoringPrepareQuery,
  movieMonitoringConfirmQuery,
  movieMonitoringReceiptQuery,
  movieMonitoringUndoQuery,
} from "./active-movie-monitoring-execution.js";
import {
  episodeMonitoringInspectQuery,
  episodeMonitoringPrepareQuery,
  episodeMonitoringConfirmQuery,
  episodeMonitoringReceiptQuery,
  episodeMonitoringUndoQuery,
} from "./active-episode-monitoring-execution.js";
import {
  movieMonitoringInspectionOutput,
  movieMonitoringReviewOutput,
  movieMonitoringExecutionOutput,
  movieMonitoringReceiptOutput,
  movieMonitoringUndoReviewOutput,
  matchesMovieMonitoringReview,
} from "./movie-monitoring-web-contract.js";
import {
  episodeMonitoringInspectionOutput,
  episodeMonitoringReviewOutput,
  episodeMonitoringExecutionOutput,
  episodeMonitoringReceiptOutput,
  episodeMonitoringUndoReviewOutput,
  matchesEpisodeMonitoringReview,
} from "./episode-monitoring-web-contract.js";

export type ProductionMonitoringAction =
  | "inspect"
  | "prepare"
  | "execute"
  | "receipt"
  | "reconcile"
  | "prepareUndo"
  | "executeUndo";
const movieConfirm = movieMonitoringConfirmQuery.extend({
  confirmedByUser: z.literal(true),
});
const episodeConfirm = episodeMonitoringConfirmQuery.extend({
  confirmedByUser: z.literal(true),
});
const episodeSingleton = episodeMonitoringPrepareQuery.safeExtend({
  positions: episodeMonitoringPrepareQuery.shape.positions.length(1),
});
const scopes = ["library:read", "monitoring:write"] as const;
export const productionMonitoringScopes = scopes;
export const productionMonitoringTools = Object.freeze([
  {
    name: "inspect_movie_monitoring",
    operation: "movie-monitoring",
    action: "inspect",
    input: movieMonitoringInspectQuery,
    output: movieMonitoringInspectionOutput,
  },
  {
    name: "review_movie_monitoring",
    operation: "movie-monitoring",
    action: "prepare",
    input: movieMonitoringPrepareQuery,
    output: movieMonitoringReviewOutput,
  },
  {
    name: "set_movie_monitoring",
    operation: "movie-monitoring",
    action: "execute",
    input: movieConfirm,
    output: movieMonitoringExecutionOutput,
  },
  {
    name: "get_movie_monitoring_receipt",
    operation: "movie-monitoring",
    action: "receipt",
    input: movieMonitoringReceiptQuery,
    output: movieMonitoringReceiptOutput,
  },
  {
    name: "reconcile_movie_monitoring_receipt",
    operation: "movie-monitoring",
    action: "reconcile",
    input: movieMonitoringReceiptQuery,
    output: movieMonitoringReceiptOutput,
  },
  {
    name: "prepare_movie_monitoring_undo",
    operation: "movie-monitoring",
    action: "prepareUndo",
    input: movieMonitoringUndoQuery,
    output: movieMonitoringUndoReviewOutput,
  },
  {
    name: "undo_movie_monitoring",
    operation: "movie-monitoring",
    action: "executeUndo",
    input: movieConfirm,
    output: movieMonitoringExecutionOutput,
  },
  {
    name: "inspect_series_episode_monitoring",
    operation: "episode-monitoring",
    action: "inspect",
    input: episodeMonitoringInspectQuery,
    output: episodeMonitoringInspectionOutput,
  },
  {
    name: "review_episode_monitoring",
    operation: "episode-monitoring",
    action: "prepare",
    input: episodeSingleton,
    output: episodeMonitoringReviewOutput,
  },
  {
    name: "set_episode_monitoring",
    operation: "episode-monitoring",
    action: "execute",
    input: episodeConfirm,
    output: episodeMonitoringExecutionOutput,
  },
  {
    name: "get_episode_monitoring_receipt",
    operation: "episode-monitoring",
    action: "receipt",
    input: episodeMonitoringReceiptQuery,
    output: episodeMonitoringReceiptOutput,
  },
  {
    name: "reconcile_episode_monitoring_receipt",
    operation: "episode-monitoring",
    action: "reconcile",
    input: episodeMonitoringReceiptQuery,
    output: episodeMonitoringReceiptOutput,
  },
  {
    name: "prepare_episode_monitoring_undo",
    operation: "episode-monitoring",
    action: "prepareUndo",
    input: episodeMonitoringUndoQuery,
    output: episodeMonitoringUndoReviewOutput,
  },
  {
    name: "undo_episode_monitoring",
    operation: "episode-monitoring",
    action: "executeUndo",
    input: episodeConfirm,
    output: episodeMonitoringExecutionOutput,
  },
] as const);
export type ProductionMonitoringTool =
  (typeof productionMonitoringTools)[number];
export function productionMonitoringInput(
  operation: NativeMonitoringOperation,
  action: ProductionMonitoringAction,
  input: unknown,
) {
  const def = productionMonitoringTools.find(
    (d) => d.operation === operation && d.action === action,
  );
  const query = def?.input.safeParse(input);
  return query?.success ? query.data : null;
}
export function productionMonitoringMutates(
  action: ProductionMonitoringAction,
) {
  return (
    action === "execute" || action === "executeUndo" || action === "reconcile"
  );
}
export function productionMonitoringOutputMatches(
  def: ProductionMonitoringTool,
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
    if (data.state !== "journal-result") return false;
    return (
      !("receipt" in data.result) ||
      (data.result.receipt.source === input.source &&
        data.result.receipt.operationId === input.proof &&
        (def.operation !== "episode-monitoring" ||
          ("targets" in data.result.receipt &&
            data.result.receipt.targets.length === 1 &&
            data.result.receipt.changedIds.length === 1)))
    );
  }
  if (def.action === "receipt" || def.action === "reconcile") {
    return (
      "operationId" in input &&
      "receipt" in data &&
      data.receipt.source === input.source &&
      data.receipt.operationId === input.operationId &&
      (def.action !== "reconcile" ||
        data.receipt.state === "change-observed") &&
      (def.operation !== "episode-monitoring" ||
        ("targets" in data.receipt && data.receipt.targets.length === 1))
    );
  }
  if (!("source" in data) || data.source !== input.source) return false;
  if (def.action === "prepareUndo") {
    return (
      "operationId" in input &&
      "undoOf" in data &&
      data.undoOf === input.operationId &&
      (def.operation !== "episode-monitoring" ||
        ("episodes" in data && data.episodes.length === 1))
    );
  }
  if (def.operation === "movie-monitoring") {
    const item = movieMonitoringInspectQuery.safeParse(
      "monitored" in input
        ? {
            source: input.source,
            tmdbId: "tmdbId" in input ? input.tmdbId : null,
            nativeMovieId:
              "nativeMovieId" in input ? input.nativeMovieId : null,
          }
        : input,
    );
    if (
      !item.success ||
      !("tmdbId" in data) ||
      !("nativeMovieId" in data) ||
      data.tmdbId !== item.data.tmdbId ||
      data.nativeMovieId !== item.data.nativeMovieId
    )
      return false;
    if (def.action === "prepare") {
      const review = movieMonitoringReviewOutput.safeParse(data),
        expected = movieMonitoringPrepareQuery.safeParse(input);
      return (
        review.success &&
        expected.success &&
        review.data.state !== "not-submitted" &&
        matchesMovieMonitoringReview(review.data, expected.data)
      );
    }
    return data.state === "movie-monitoring-inspection";
  }
  if (
    !("seriesId" in input) ||
    !("seriesId" in data) ||
    !("tvdbId" in input) ||
    !("tvdbId" in data) ||
    data.seriesId !== input.seriesId ||
    data.tvdbId !== input.tvdbId
  )
    return false;
  if (def.action === "prepare") {
    const review = episodeMonitoringReviewOutput.safeParse(data),
      expected = episodeSingleton.safeParse(input);
    return (
      review.success &&
      expected.success &&
      review.data.state !== "not-submitted" &&
      matchesEpisodeMonitoringReview(review.data, expected.data)
    );
  }
  return data.state === "episode-monitoring-inspection";
}
export function productionMonitoringDescription(
  tool: ProductionMonitoringTool,
) {
  const subject =
    tool.operation === "movie-monitoring"
      ? "one exact registered Radarr movie"
      : "one exact registered Sonarr episode";
  switch (tool.action) {
    case "inspect":
      return "Read the current configured monitoring and file flags of the exact registered item or series. No changes or search. Requires explicit monitoring:write consent on its HTTPS source.";
    case "prepare":
      return `Review a monitoring change for ${subject}. Present before/after, including possible future automatic acquisition, and obtain explicit confirmation before setting. No immediate search or download requested.`;
    case "execute":
      return `Only after explicit user confirmation, submit the unchanged one-use review proof with confirmedByUser=true for ${subject}. No search, file deletion, move or unrelated native changes. Never retry an ambiguous outcome; read the receipt.`;
    case "receipt":
      return "Read the exact owner and OAuth-grant-bound monitoring receipt by source and review proof. Reported is not independently observed; never replay.";
    case "reconcile":
      return "Observe the current exact native identity without reissuing a command. Update the local receipt only on a verified match. No native write or search; after revocation use the Web owner receipt.";
    case "prepareUndo":
      return `Prepare a separate exact inverse for ${subject}, only from the same grant and currently observed receipt. Explicit confirmation is required; no file changes or download cancellation.`;
    case "executeUndo":
      return "Only after explicit confirmation, submit the inverse review proof with confirmedByUser=true. No other changes or search. Ambiguous outcome requires receipt lookup, never automatic retry.";
  }
}
