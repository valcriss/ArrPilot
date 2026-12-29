import { createHash } from "node:crypto";
import { z } from "zod";
import {
  seriesAdditionSelection,
  privateSonarrSeriesPreparationInput,
} from "./private-sonarr-series-preparation.js";

// Group addition is limited to the exact already-qualified unmonitored
// Sonarr singleton path. A group never implicitly sets monitoring, future
// seasons or search; other modes require independent native qualification.
export const maxSeriesAdditionBatchSize = 20;
const source = privateSonarrSeriesPreparationInput.shape.source;
const id = z.int().positive().max(2147483647);
const uuid = z.uuidv4();
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const item = z.strictObject({
  source,
  tvdbId: id,
  selection: seriesAdditionSelection.refine(
    (v) =>
      v.mode === "unmonitored" &&
      v.seasonSelection.kind === "none" &&
      !v.includeSpecials &&
      !v.futureSeasons,
  ),
});
export const seriesAdditionBatchInput = z
  .strictObject({
    items: z.array(item).min(2).max(maxSeriesAdditionBatchSize),
  })
  .refine(
    ({ items }) =>
      new Set(items.map((entry) => entry.source + ":" + entry.tvdbId)).size ===
      items.length,
  )
  .refine((value) => JSON.stringify(value).length <= 12000);
export type SeriesAdditionBatchInput = z.infer<typeof seriesAdditionBatchInput>;
type Item = z.infer<typeof item>;

function exactIdentity(entry: Item) {
  return [
    entry.source,
    entry.tvdbId,
    entry.selection.profileId,
    entry.selection.folderId,
    [...entry.selection.tagIds].sort((a, b) => a - b),
    entry.selection.seriesType,
    entry.selection.seasonFolder,
    entry.selection.mode,
    entry.selection.seasonSelection.kind,
    entry.selection.includeSpecials,
    entry.selection.futureSeasons,
  ];
}

/** Preserves user-selected order and every destination setting. Tags are a
 * set, so changing only their serialization order is not a new intention. */
export function seriesAdditionBatchDigest(raw: unknown) {
  const request = seriesAdditionBatchInput.safeParse(raw);
  if (!request.success) return null;
  return createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-sonarr-addition-batch-v1",
        request.data.items.map(exactIdentity),
      ]),
    )
    .digest("hex");
}

/** Derives one stable child operation ID from an exact confirmed batch. It
 * is not authorization, creates no receipt, and cannot dispatch anything. */
export function seriesAdditionBatchChildId(
  rawRef: unknown,
  rawPlan: unknown,
  index: number,
) {
  const ref = uuid.safeParse(rawRef),
    plan = seriesAdditionBatchInput.safeParse(rawPlan);
  if (
    !ref.success ||
    !plan.success ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= plan.data.items.length
  )
    return null;
  const entry = plan.data.items[index]!;
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-sonarr-addition-batch-child-v1",
        ref.data,
        seriesAdditionBatchDigest(plan.data),
        index,
        exactIdentity(entry),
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

const entry = z
  .strictObject({
    source,
    tvdbId: id,
    operationId: uuid,
    outcome: z.enum([
      "already-registered",
      "accepted",
      "registration-observed",
      "refused",
      "error-before-dispatch",
      "outcome-unknown",
      "not-attempted",
    ]),
    nativeSeriesId: id.nullable(),
    searchRequested: z.literal(false),
    download: z.literal("not-verified"),
  })
  .refine(
    (v) =>
      ["already-registered", "accepted", "registration-observed"].includes(
        v.outcome,
      ) ===
      (v.nativeSeriesId !== null),
  );
export const seriesAdditionBatchResult = z
  .strictObject({
    state: z.literal("batch-result"),
    batchRef: uuid,
    planDigest: digest,
    entries: z.array(entry).min(2).max(maxSeriesAdditionBatchSize),
    fileEvidence: z.literal("not-checked"),
    transfer: z.literal("not-verified"),
  })
  .refine((value) => {
    const stop = value.entries.findIndex(
      (row) =>
        row.outcome === "outcome-unknown" || row.outcome === "not-attempted",
    );
    return (
      new Set(value.entries.map((row) => row.source + ":" + row.tvdbId))
        .size === value.entries.length &&
      new Set(value.entries.map((row) => row.operationId)).size ===
        value.entries.length &&
      (stop < 0 ||
        value.entries
          .slice(stop + 1)
          .every((row) => row.outcome === "not-attempted"))
    );
  });

/** Validate the result against the complete ordered plan. A refusal or
 * known pre-dispatch failure is independent; unknown or skipped tail may
 * never be silently reported as completed. */
export function matchesSeriesAdditionBatchResult(
  rawResult: unknown,
  rawPlan: unknown,
  expectedRef: unknown,
) {
  const result = seriesAdditionBatchResult.safeParse(rawResult),
    plan = seriesAdditionBatchInput.safeParse(rawPlan),
    ref = uuid.safeParse(expectedRef);
  if (!result.success || !plan.success || !ref.success) return false;
  return (
    result.data.batchRef === ref.data &&
    result.data.planDigest === seriesAdditionBatchDigest(plan.data) &&
    result.data.entries.length === plan.data.items.length &&
    result.data.entries.every((row, i) => {
      const expected = plan.data.items[i]!;
      return (
        row.source === expected.source &&
        row.tvdbId === expected.tvdbId &&
        row.operationId === seriesAdditionBatchChildId(ref.data, plan.data, i)
      );
    })
  );
}
