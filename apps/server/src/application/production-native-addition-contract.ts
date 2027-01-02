import { z } from "zod";
import type { NativeAdditionOperation } from "@arrpilot/database";
import {
  movieAdditionPrepareQuery,
  movieAdditionConfirmQuery,
  movieAdditionReceiptQuery,
  movieAdditionReviewOutput,
  movieAdditionExecutionOutput,
  movieAdditionReceiptOutput,
} from "./active-movie-addition-execution.js";
import {
  seriesAdditionPrepareQuery,
  seriesAdditionConfirmQuery,
  seriesAdditionReceiptQuery,
  seriesAdditionReviewOutput,
  seriesAdditionExecutionOutput,
  seriesAdditionReceiptOutput,
} from "./active-series-addition-execution.js";

export type ProductionAdditionAction =
  "prepare" | "execute" | "receipt" | "reconcile";
export const productionAdditionScopes = (op: NativeAdditionOperation) =>
  [
    "library:read",
    "media:search",
    op === "movie-addition" ? "media:add" : "series:add",
  ] as const;
export const productionAdditionMutates = (action: ProductionAdditionAction) =>
  action === "execute" || action === "reconcile";
const movieConfirm = movieAdditionConfirmQuery.extend({
  confirmedByUser: z.literal(true),
});
const seriesConfirm = seriesAdditionConfirmQuery.extend({
  confirmedByUser: z.literal(true),
});
const definitions = [
  {
    operation: "movie-addition",
    action: "prepare",
    name: "review_movie_addition",
    input: movieAdditionPrepareQuery,
    output: movieAdditionReviewOutput,
    description:
      "Review one exact selected TMDB film, profile, folder, tags, availability and mode. Radarr may consult external metadata. Present the full review and obtain explicit confirmation before add_movie. No native write.",
  },
  {
    operation: "movie-addition",
    action: "execute",
    name: "add_movie",
    input: movieConfirm,
    output: movieAdditionExecutionOutput,
    description:
      "ONLY after explicit user confirmation of the exact reviewed film and settings, submit the unchanged one-use proof. May trigger search or future downloads if selected. Never retry an uncertain outcome. Registration is not proof of transfer.",
  },
  {
    operation: "movie-addition",
    action: "receipt",
    name: "get_movie_addition_receipt",
    input: movieAdditionReceiptQuery,
    output: movieAdditionReceiptOutput,
    description:
      "Read the exact receipt belonging to this grant and source. No native write or retry.",
  },
  {
    operation: "movie-addition",
    action: "reconcile",
    name: "reconcile_movie_addition_receipt",
    input: movieAdditionReceiptQuery,
    output: movieAdditionReceiptOutput,
    description:
      "Read exact native registration to reconcile an unknown receipt. No new native submission, deletion or retry.",
  },
  {
    operation: "series-addition",
    action: "prepare",
    name: "review_series_addition",
    input: seriesAdditionPrepareQuery,
    output: seriesAdditionReviewOutput,
    description:
      "Review one exact selected TVDB series and explicit destination/settings; only unmonitored, no seasons/specials/future seasons or search. Sonarr may consult external metadata. Present complete review and obtain explicit confirmation.",
  },
  {
    operation: "series-addition",
    action: "execute",
    name: "add_series",
    input: seriesConfirm,
    output: seriesAdditionExecutionOutput,
    description:
      "ONLY after explicit confirmation of the exact review, submit unchanged one-use proof. Registers an unmonitored series, never searches or monitors seasons. No retry on uncertainty.",
  },
  {
    operation: "series-addition",
    action: "receipt",
    name: "get_series_addition_receipt",
    input: seriesAdditionReceiptQuery,
    output: seriesAdditionReceiptOutput,
    description:
      "Read the exact receipt belonging to this grant and source. No native write or retry.",
  },
  {
    operation: "series-addition",
    action: "reconcile",
    name: "reconcile_series_addition_receipt",
    input: seriesAdditionReceiptQuery,
    output: seriesAdditionReceiptOutput,
    description:
      "Read exact native registration to reconcile an unknown receipt. No new native submission, deletion or retry.",
  },
] as const;
export const productionAdditionTools = Object.freeze(definitions);
export function productionAdditionInput(
  operation: NativeAdditionOperation,
  action: ProductionAdditionAction,
  value: unknown,
) {
  const definition = definitions.find(
    (d) => d.operation === operation && d.action === action,
  );
  const parsed = definition?.input.safeParse(value);
  return parsed?.success ? parsed.data : null;
}
export function productionAdditionOutputMatches(
  def: (typeof definitions)[number],
  input: unknown,
  value: unknown,
) {
  const q = def.input.safeParse(input),
    r = def.output.safeParse(value);
  if (!q.success || !r.success) return false;
  const result = r.data;
  if (
    result.state === "not-submitted" ||
    result.state === "needs-reconciliation"
  )
    return true;
  if (
    result.state === "movie-addition-review" ||
    result.state === "series-addition-review"
  )
    return (
      def.action === "prepare" &&
      result.source === q.data.source &&
      (result.state === "movie-addition-review"
        ? "tmdbId" in q.data && result.tmdbId === q.data.tmdbId
        : "tvdbId" in q.data && result.tvdbId === q.data.tvdbId)
    );
  if (result.state === "journal-result") {
    if (def.action !== "execute") return false;
    return (
      !("receipt" in result.result) ||
      (result.result.receipt.source === q.data.source &&
        "proof" in q.data &&
        result.result.receipt.operationId === q.data.proof)
    );
  }
  return (
    (def.action === "receipt" || def.action === "reconcile") &&
    result.receipt.source === q.data.source &&
    "operationId" in q.data &&
    result.receipt.operationId === q.data.operationId
  );
}
