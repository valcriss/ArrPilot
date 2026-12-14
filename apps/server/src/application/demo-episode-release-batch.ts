import {
  demoEpisodeBatchKey,
  demoEpisodeReviewBlockReasons,
  maxDemoEpisodeReleaseBatch,
} from "@arrpilot/core";
import { z } from "zod";
import {
  demoEpisodeReleaseReviewRequest,
  type DemoEpisodeReleaseReviewRequest,
  type DemoEpisodeReleaseReviewResult,
} from "./demo-episode-release-pages.js";

export const demoEpisodeReleaseBatchRequest = z.strictObject({
  choices: z
    .array(demoEpisodeReleaseReviewRequest)
    .min(1)
    .max(maxDemoEpisodeReleaseBatch),
});
const index = z
  .int()
  .min(0)
  .max(maxDemoEpisodeReleaseBatch - 1);
const row = z.discriminatedUnion("status", [
  z.strictObject({
    index,
    status: z.enum(["duplicate", "expired", "unavailable"]),
  }),
  z.strictObject({
    index,
    status: z.literal("ready"),
    potentialReplacement: z.boolean(),
  }),
  z.strictObject({
    index,
    status: z.literal("blocked"),
    reason: z.enum(demoEpisodeReviewBlockReasons),
  }),
]);
export const demoEpisodeReleaseBatchResult = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({
    status: z.literal("batch"),
    mode: z.literal("fixture-only"),
    effect: z.literal("none"),
    allReady: z.boolean(),
    rows: z.array(row).min(1).max(maxDemoEpisodeReleaseBatch),
  }),
]);
export type DemoEpisodeReleaseBatchRequest = z.infer<
  typeof demoEpisodeReleaseBatchRequest
>;
export type DemoEpisodeReleaseBatchResult = z.infer<
  typeof demoEpisodeReleaseBatchResult
>;
type Observation = {
  result: DemoEpisodeReleaseReviewResult;
  referenceState: () => "current" | "expired" | "unavailable";
};

/** Run at most eight existing read checks in order. Never return the single
 * review's session, simulation reference, file metadata or candidate details. */
export async function reviewDemoEpisodeBatch(
  raw: unknown,
  inspect: (choice: DemoEpisodeReleaseReviewRequest) => Promise<Observation>,
  currentScope: () => Promise<ReadonlySet<string> | null>,
): Promise<DemoEpisodeReleaseBatchResult> {
  const request = demoEpisodeReleaseBatchRequest.safeParse(raw);
  if (!request.success) return { status: "unavailable" };
  const { choices } = request.data;
  const keys = choices.map(demoEpisodeBatchKey);
  const duplicates = new Set(
    keys.filter((key, index) => keys.indexOf(key) !== index),
  );
  const review = new Map<number, Observation>();
  for (const [index, choice] of choices.entries()) {
    if (duplicates.has(demoEpisodeBatchKey(choice))) continue;
    try {
      review.set(index, await inspect(choice));
    } catch {
      // A failure for one choice is not evidence that the others failed.
    }
  }
  const scope = await Promise.resolve()
    .then(currentScope)
    .catch(() => null);
  if (!scope) return { status: "unavailable" };
  const rows = choices.map((choice, index): z.infer<typeof row> => {
    if (!scope.has(choice.source)) return { index, status: "unavailable" };
    if (duplicates.has(demoEpisodeBatchKey(choice)))
      return { index, status: "duplicate" };
    const inspected = review.get(index);
    if (!inspected) return { index, status: "unavailable" };
    const { result, referenceState } = inspected;
    if (result.status !== "review" && result.status !== "blocked")
      return { index, status: result.status };
    const state = referenceState();
    if (state !== "current") return { index, status: state };
    return result.status === "blocked"
      ? { index, status: "blocked", reason: result.reason }
      : {
          index,
          status: "ready",
          potentialReplacement: result.potentialReplacement,
        };
  });
  return {
    status: "batch",
    mode: "fixture-only",
    effect: "none",
    allReady: rows.every(({ status }) => status === "ready"),
    rows,
  };
}
