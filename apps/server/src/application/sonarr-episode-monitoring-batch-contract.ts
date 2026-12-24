import { createHash } from "node:crypto";
import { z } from "zod";
import { episodeMonitoringPrepareQuery } from "./active-episode-monitoring-execution.js";

export const maxEpisodeMonitoringBatchSize = 100;
const uuid = z.uuidv4(),
  digest = z.string().regex(/^[0-9a-f]{64}$/u);
export const episodeMonitoringBatchInput = z
  .strictObject({
    items: z
      .array(episodeMonitoringPrepareQuery)
      .min(2)
      .max(maxEpisodeMonitoringBatchSize),
  })
  .refine(
    ({ items }) =>
      new Set(items.map((e) => e.source + ":" + e.tvdbId)).size ===
        items.length &&
      new Set(items.map((e) => e.source + ":" + e.seriesId)).size ===
        items.length,
  )
  .refine(
    ({ items }) =>
      items.reduce((n, e) => n + e.positions.length, 0) <=
      maxEpisodeMonitoringBatchSize,
  )
  .refine((v) => JSON.stringify(v).length <= 20000);
export type EpisodeMonitoringBatchInput = z.infer<
  typeof episodeMonitoringBatchInput
>;
type Item = EpisodeMonitoringBatchInput["items"][number];
const exactIdentity = (e: Item) => [
  e.source,
  e.seriesId,
  e.tvdbId,
  e.operation,
  e.includeSpecials,
  e.positions.map((p) => [p.seasonNumber, p.episodeNumber]),
];
export function episodeMonitoringBatchDigest(raw: unknown) {
  const q = episodeMonitoringBatchInput.safeParse(raw);
  return q.success
    ? createHash("sha256")
        .update(
          JSON.stringify([
            "arrpilot-episode-monitoring-batch-v1",
            q.data.items.map(exactIdentity),
          ]),
        )
        .digest("hex")
    : null;
}
export function episodeMonitoringBatchChildId(
  rawRef: unknown,
  rawPlan: unknown,
  index: number,
) {
  const ref = uuid.safeParse(rawRef),
    plan = episodeMonitoringBatchInput.safeParse(rawPlan);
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
        "arrpilot-episode-monitoring-batch-child-v1",
        ref.data,
        episodeMonitoringBatchDigest(plan.data),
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
const itemIdentity = episodeMonitoringPrepareQuery.shape;
export const episodeMonitoringBatchResult = z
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
      .max(maxEpisodeMonitoringBatchSize),
    transfer: z.literal("not-verified"),
  })
  .refine((v) => {
    const plan = episodeMonitoringBatchInput.safeParse({
      items: v.entries.map(
        ({
          source,
          seriesId,
          tvdbId,
          operation,
          includeSpecials,
          positions,
        }) => ({
          source,
          seriesId,
          tvdbId,
          operation,
          includeSpecials,
          positions,
        }),
      ),
    });
    const stop = v.entries.findIndex((e) =>
      ["reported", "outcome-unknown", "not-attempted"].includes(e.outcome),
    );
    return (
      plan.success &&
      new Set(v.entries.map((e) => e.operationId)).size === v.entries.length &&
      new Set(v.entries.map((e) => e.source + ":" + e.tvdbId)).size ===
        v.entries.length &&
      new Set(v.entries.map((e) => e.source + ":" + e.seriesId)).size ===
        v.entries.length &&
      (stop < 0 ||
        v.entries.slice(stop + 1).every((e) => e.outcome === "not-attempted"))
    );
  });
export function matchesEpisodeMonitoringBatchResult(
  raw: unknown,
  rawPlan: unknown,
  rawRef: unknown,
) {
  const r = episodeMonitoringBatchResult.safeParse(raw),
    p = episodeMonitoringBatchInput.safeParse(rawPlan),
    ref = uuid.safeParse(rawRef);
  return (
    r.success &&
    p.success &&
    ref.success &&
    r.data.batchRef === ref.data &&
    r.data.planDigest === episodeMonitoringBatchDigest(p.data) &&
    r.data.entries.length === p.data.items.length &&
    r.data.entries.every(
      (e, i) =>
        JSON.stringify(exactIdentity(e)) ===
          JSON.stringify(exactIdentity(p.data.items[i]!)) &&
        e.operationId === episodeMonitoringBatchChildId(ref.data, p.data, i),
    )
  );
}
