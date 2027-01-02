import { z } from "zod";
import {
  movieMonitoringBatchInput,
  movieMonitoringBatchConfirmInput,
  movieMonitoringBatchReceiptInput,
} from "./radarr-movie-monitoring-batch-contract.js";
import { episodeMonitoringBatchInput } from "./sonarr-episode-monitoring-batch-contract.js";
import { movieAdditionBatchInput } from "./radarr-movie-addition-batch-contract.js";
import { seriesAdditionBatchInput } from "./sonarr-series-addition-batch-contract.js";
import {
  movieMonitoringBatchReviewOutput,
  movieMonitoringBatchExecutionOutput,
  movieMonitoringBatchReceiptOutput,
  matchesMovieMonitoringBatchReview,
  matchesMovieMonitoringBatchReceipts,
} from "./active-movie-monitoring-batch.js";
import {
  episodeMonitoringBatchConfirmInput,
  episodeMonitoringBatchReceiptInput,
  episodeMonitoringBatchReviewOutput,
  episodeMonitoringBatchExecutionOutput,
  episodeMonitoringBatchReceiptOutput,
  matchesEpisodeMonitoringBatchReview,
  matchesEpisodeMonitoringBatchReceipts,
} from "./active-episode-monitoring-batch.js";
import {
  movieAdditionBatchConfirmInput,
  movieAdditionBatchReceiptInput,
  movieAdditionBatchReviewOutput,
  movieAdditionBatchExecutionOutput,
  movieAdditionBatchReceiptOutput,
  matchesMovieAdditionBatchReview,
  matchesMovieAdditionBatchReceipts,
} from "./active-movie-addition-batch.js";
import {
  seriesAdditionBatchConfirmInput,
  seriesAdditionBatchReceiptInput,
  seriesAdditionBatchReviewOutput,
  seriesAdditionBatchExecutionOutput,
  seriesAdditionBatchReceiptOutput,
  matchesSeriesAdditionBatchReview,
  matchesSeriesAdditionBatchReceipts,
} from "./active-series-addition-batch.js";

export type ProductionGroupOperation =
  | "movie-monitoring"
  | "episode-monitoring"
  | "movie-addition"
  | "series-addition";
export type ProductionGroupAction =
  "prepare" | "execute" | "receipt" | "cancel";
export const maxProductionNativeGroupSize = 20;
export function productionGroupScopes(
  operation: ProductionGroupOperation,
): readonly string[] {
  return operation === "movie-addition"
    ? ["library:read", "media:search", "media:add", "media:bulk"]
    : operation === "series-addition"
      ? ["library:read", "media:search", "series:add", "series:bulk"]
      : ["library:read", "monitoring:write", "monitoring:bulk"];
}
const movieMonitoringPlan = movieMonitoringBatchInput.refine(
  (v) => v.items.length <= maxProductionNativeGroupSize,
);
const episodeMonitoringPlan = episodeMonitoringBatchInput.refine(
  (v) =>
    v.items.length <= maxProductionNativeGroupSize &&
    v.items.every((e) => e.positions.length === 1),
);
const movieAdditionPlan = movieAdditionBatchInput.refine(
  (v) => v.items.length <= maxProductionNativeGroupSize,
);
const seriesAdditionPlan = seriesAdditionBatchInput.refine(
  (v) => v.items.length <= maxProductionNativeGroupSize,
);
const cancelOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({ state: z.literal("batch-cancelled"), batchRef: z.uuidv4() }),
]);
const confirm = z.strictObject({
  batchRef: z.uuidv4(),
  planDigest: z.string().regex(/^[0-9a-f]{64}$/u),
  confirmedByUser: z.literal(true),
});
const families = {
  "movie-monitoring": {
    name: "movie_monitoring_group",
    plan: movieMonitoringPlan,
    receipt: movieMonitoringBatchReceiptInput.extend({
      plan: movieMonitoringPlan,
    }),
    cancel: movieMonitoringBatchConfirmInput,
    reviewOutput: movieMonitoringBatchReviewOutput,
    executionOutput: movieMonitoringBatchExecutionOutput,
    receiptOutput: movieMonitoringBatchReceiptOutput,
    matchesReview: matchesMovieMonitoringBatchReview,
    matchesReceipts: matchesMovieMonitoringBatchReceipts,
  },
  "episode-monitoring": {
    name: "episode_monitoring_group",
    plan: episodeMonitoringPlan,
    receipt: episodeMonitoringBatchReceiptInput.extend({
      plan: episodeMonitoringPlan,
    }),
    cancel: episodeMonitoringBatchConfirmInput,
    reviewOutput: episodeMonitoringBatchReviewOutput,
    executionOutput: episodeMonitoringBatchExecutionOutput,
    receiptOutput: episodeMonitoringBatchReceiptOutput,
    matchesReview: matchesEpisodeMonitoringBatchReview,
    matchesReceipts: matchesEpisodeMonitoringBatchReceipts,
  },
  "movie-addition": {
    name: "movie_addition_group",
    plan: movieAdditionPlan,
    receipt: movieAdditionBatchReceiptInput.extend({ plan: movieAdditionPlan }),
    cancel: movieAdditionBatchConfirmInput,
    reviewOutput: movieAdditionBatchReviewOutput,
    executionOutput: movieAdditionBatchExecutionOutput,
    receiptOutput: movieAdditionBatchReceiptOutput,
    matchesReview: matchesMovieAdditionBatchReview,
    matchesReceipts: matchesMovieAdditionBatchReceipts,
  },
  "series-addition": {
    name: "series_addition_group",
    plan: seriesAdditionPlan,
    receipt: seriesAdditionBatchReceiptInput.extend({
      plan: seriesAdditionPlan,
    }),
    cancel: seriesAdditionBatchConfirmInput,
    reviewOutput: seriesAdditionBatchReviewOutput,
    executionOutput: seriesAdditionBatchExecutionOutput,
    receiptOutput: seriesAdditionBatchReceiptOutput,
    matchesReview: matchesSeriesAdditionBatchReview,
    matchesReceipts: matchesSeriesAdditionBatchReceipts,
  },
} as const;
export type ProductionGroupTool = Readonly<{
  name: string;
  operation: ProductionGroupOperation;
  action: ProductionGroupAction;
  input: z.ZodType;
  output: z.ZodType;
}>;
export const productionGroupTools: readonly ProductionGroupTool[] =
  Object.freeze(
    (Object.keys(families) as ProductionGroupOperation[]).flatMap(
      (operation) => {
        const f = families[operation];
        return [
          {
            name: "review_" + f.name,
            operation,
            action: "prepare",
            input: f.plan,
            output: f.reviewOutput,
          },
          {
            name: "execute_" + f.name,
            operation,
            action: "execute",
            input: confirm,
            output: f.executionOutput,
          },
          {
            name: "get_" + f.name + "_receipts",
            operation,
            action: "receipt",
            input: f.receipt,
            output: f.receiptOutput,
          },
          {
            name: "cancel_" + f.name,
            operation,
            action: "cancel",
            input: f.cancel,
            output: cancelOutput,
          },
        ] satisfies ProductionGroupTool[];
      },
    ),
  );
export function productionGroupInput(
  operation: ProductionGroupOperation,
  action: ProductionGroupAction,
  input: unknown,
) {
  const q = productionGroupTools
    .find((d) => d.operation === operation && d.action === action)
    ?.input.safeParse(input);
  return q?.success ? q.data : null;
}
export function productionGroupOutputMatches(
  def: ProductionGroupTool,
  input: unknown,
  result: unknown,
) {
  const q = def.input.safeParse(input),
    r = def.output.safeParse(result);
  if (!q.success || !r.success) return false;
  const parsed = z
    .looseObject({
      state: z.string(),
      batchRef: z.uuidv4().optional(),
      planDigest: z.string().optional(),
      entries: z.array(z.unknown()).optional(),
    })
    .safeParse(r.data);
  if (!parsed.success) return false;
  const v = parsed.data;
  if (v.state === "not-submitted") return true;
  if ((v.entries?.length ?? 0) > maxProductionNativeGroupSize) return false;
  const family = families[def.operation];
  if (def.action === "prepare") return family.matchesReview(r.data, q.data);
  if (def.action === "receipt") return family.matchesReceipts(r.data, q.data);
  const proof = z
    .looseObject({ batchRef: z.uuidv4(), planDigest: z.string() })
    .safeParse(q.data);
  return (
    proof.success &&
    v.batchRef === proof.data.batchRef &&
    (def.action === "cancel"
      ? v.state === "batch-cancelled"
      : v.planDigest === proof.data.planDigest)
  );
}
