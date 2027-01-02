import { createHash } from "node:crypto";
import { z } from "zod";
import { movieMonitoringPrepareQuery } from "./monitoring-prepare-contract.js";

export const maxMovieMonitoringBatchSize = 100;
const source = movieMonitoringPrepareQuery.shape.source;
const id = z.int().positive().max(2147483647),
  uuid = z.uuidv4(),
  digest = z.string().regex(/^[0-9a-f]{64}$/u);
export const movieMonitoringBatchInput = z
  .strictObject({
    items: z
      .array(movieMonitoringPrepareQuery)
      .min(2)
      .max(maxMovieMonitoringBatchSize),
  })
  .refine(
    ({ items }) =>
      new Set(items.map((e) => e.source + ":" + e.tmdbId)).size ===
        items.length &&
      new Set(items.map((e) => e.source + ":" + e.nativeMovieId)).size ===
        items.length,
  )
  .refine((v) => JSON.stringify(v).length <= 20000);
export type MovieMonitoringBatchInput = z.infer<
  typeof movieMonitoringBatchInput
>;
export const movieMonitoringBatchConfirmInput = z.strictObject({
  batchRef: uuid,
  planDigest: digest,
});
export const movieMonitoringBatchReceiptInput = z.strictObject({
  batchRef: uuid,
  plan: movieMonitoringBatchInput,
});
type Item = MovieMonitoringBatchInput["items"][number];
const exactIdentity = (e: Item) => [
  e.source,
  e.nativeMovieId,
  e.tmdbId,
  e.monitored,
];
export function movieMonitoringBatchDigest(raw: unknown) {
  const q = movieMonitoringBatchInput.safeParse(raw);
  return q.success
    ? createHash("sha256")
        .update(
          JSON.stringify([
            "arrpilot-movie-monitoring-batch-v1",
            q.data.items.map(exactIdentity),
          ]),
        )
        .digest("hex")
    : null;
}
export function movieMonitoringBatchChildId(
  rawRef: unknown,
  rawPlan: unknown,
  index: number,
) {
  const ref = uuid.safeParse(rawRef),
    plan = movieMonitoringBatchInput.safeParse(rawPlan);
  if (
    !ref.success ||
    !plan.success ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= plan.data.items.length
  )
    return null;
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-movie-monitoring-batch-child-v1",
        ref.data,
        movieMonitoringBatchDigest(plan.data),
        index,
        exactIdentity(plan.data.items[index]!),
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
const itemIdentity = {
  source,
  tmdbId: id,
  nativeMovieId: id,
  monitored: z.boolean(),
};
export const movieMonitoringBatchResult = z
  .strictObject({
    state: z.literal("batch-result"),
    batchRef: uuid,
    planDigest: digest,
    entries: z
      .array(
        z.strictObject({
          ...itemIdentity,
          operationId: uuid,
          outcome: z.enum([
            "already-configured",
            "change-observed",
            "reported",
            "refused",
            "error-before-dispatch",
            "outcome-unknown",
            "not-attempted",
          ]),
          searchRequested: z.literal(false),
          download: z.literal("not-verified"),
        }),
      )
      .min(2)
      .max(maxMovieMonitoringBatchSize),
    transfer: z.literal("not-verified"),
  })
  .refine((v) => {
    const stop = v.entries.findIndex((e) =>
      ["reported", "outcome-unknown", "not-attempted"].includes(e.outcome),
    );
    return (
      new Set(v.entries.map((e) => e.operationId)).size === v.entries.length &&
      new Set(v.entries.map((e) => e.source + ":" + e.tmdbId)).size ===
        v.entries.length &&
      new Set(v.entries.map((e) => e.source + ":" + e.nativeMovieId)).size ===
        v.entries.length &&
      (stop < 0 ||
        v.entries.slice(stop + 1).every((e) => e.outcome === "not-attempted"))
    );
  });
export function matchesMovieMonitoringBatchResult(
  raw: unknown,
  rawPlan: unknown,
  rawRef: unknown,
) {
  const r = movieMonitoringBatchResult.safeParse(raw),
    p = movieMonitoringBatchInput.safeParse(rawPlan),
    ref = uuid.safeParse(rawRef);
  return (
    r.success &&
    p.success &&
    ref.success &&
    r.data.batchRef === ref.data &&
    r.data.planDigest === movieMonitoringBatchDigest(p.data) &&
    r.data.entries.length === p.data.items.length &&
    r.data.entries.every(
      (e, i) =>
        JSON.stringify(exactIdentity(e)) ===
          JSON.stringify(exactIdentity(p.data.items[i]!)) &&
        e.operationId === movieMonitoringBatchChildId(ref.data, p.data, i),
    )
  );
}
