import {
  demoCandidateId,
  demoEpisodeFollowupMilestones,
  demoSourceIdPattern,
} from "@arrpilot/core";
import { z } from "zod";
import {
  demoEpisodeFollowupObservation,
  unknownDemoEpisodeFollowup,
} from "./demo-episode-followup.js";
import { demoQueuePageSize } from "./demo-arr-queue.js";
import { demoFilmReceiptSchema } from "./demo-film-receipts.js";
import { demoHistoryWindow } from "./demo-episode-history.js";

const id = z.int().positive();
const binding = z.object({
  source: z.string().regex(demoSourceIdPattern),
  filmId: id,
  tmdbId: id,
  candidateId: z.string().regex(demoCandidateId),
  receiptId: z.uuidv4(),
});
export type DemoFilmFollowupBinding = z.infer<typeof binding>;
const milestone = z.enum(demoEpisodeFollowupMilestones);
const timeline = z.strictObject({
  page: z.literal(1),
  pageSize: z.literal(24),
  totalRecords: z.int().min(0).max(24),
  from: z.literal(demoHistoryWindow.from),
  before: z.literal(demoHistoryWindow.before),
  records: z
    .array(
      z.strictObject({
        ...binding.shape,
        id,
        kind: milestone,
        at: z.iso.datetime({ precision: 3 }),
      }),
    )
    .max(24),
});
const file = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("not-checked") }),
  z.strictObject({
    status: z.literal("checked"),
    record: z.strictObject({ ...binding.shape, fileId: id }).nullable(),
  }),
]);

const queuePage = z.strictObject({
  page: z.literal(1),
  pageSize: z.literal(demoQueuePageSize),
  totalRecords: z.int().min(0).max(demoQueuePageSize),
  records: z
    .array(z.strictObject({ ...binding.shape, id }))
    .max(demoQueuePageSize),
});

const filmQueueObservation = z.enum([
  "observed",
  "empty",
  "other-request",
  "unknown",
]);
const filmObservation = demoEpisodeFollowupObservation.extend({
  queue: filmQueueObservation,
});
const unknownFilmFollowup = {
  ...unknownDemoEpisodeFollowup,
  queue: "unknown",
} as const;

export const demoFilmFollowupResult = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({
    ...binding.shape,
    status: z.literal("followup"),
    mode: z.literal("fixture-only"),
    effect: z.literal("none"),
    requestId: z.uuidv4(),
    observation: filmObservation,
  }),
]);

export type DemoFilmFollowupResult = z.infer<typeof demoFilmFollowupResult>;

const matches = (a: DemoFilmFollowupBinding, b: DemoFilmFollowupBinding) =>
  a.source === b.source &&
  a.filmId === b.filmId &&
  a.tmdbId === b.tmdbId &&
  a.candidateId === b.candidateId &&
  a.receiptId === b.receiptId;

function projectQueue(
  target: DemoFilmFollowupBinding,
  raw: unknown,
): z.infer<typeof filmQueueObservation> {
  const page = queuePage.safeParse(raw);
  if (!page.success || page.data.records.length !== page.data.totalRecords)
    return "unknown";
  const { records } = page.data;
  if (records.length === 0) return "empty";
  const ids = new Set<number>();
  let exact = 0;
  for (const row of records) {
    const sameRequest = matches(target, row);
    if (
      row.source !== target.source ||
      ids.has(row.id) ||
      (row.filmId === target.filmId) !== (row.tmdbId === target.tmdbId) ||
      (row.receiptId === target.receiptId && !sameRequest)
    )
      return "unknown";
    ids.add(row.id);
    if (sameRequest) exact++;
  }
  if (exact > 1) return "unknown";
  return exact === 1 ? "observed" : "other-request";
}

function projectTimeline(target: DemoFilmFollowupBinding, raw: unknown) {
  const page = timeline.safeParse(raw);
  if (!page.success || page.data.records.length !== page.data.totalRecords)
    return null;
  const { records, from, before } = page.data;
  const ids = new Set<number>();
  const signals = new Set<z.infer<typeof milestone>>();
  for (const row of records) {
    if (
      row.source !== target.source ||
      row.at < from ||
      row.at >= before ||
      ids.has(row.id) ||
      (row.filmId === target.filmId && row.tmdbId !== target.tmdbId)
    )
      return null;
    ids.add(row.id);
    if (matches(target, row)) signals.add(row.kind);
  }
  return signals;
}

/** Bounded, synthetic evidence only. A receipt, queue entry, or import does
 * not establish file presence; only the independent exact witness can. */
export function projectDemoFilmFollowup(
  target: DemoFilmFollowupBinding,
  raw: unknown,
): z.infer<typeof filmObservation> {
  if (
    !binding.safeParse(target).success ||
    typeof raw !== "object" ||
    raw === null ||
    !("source" in raw) ||
    raw.source !== target.source
  )
    return unknownFilmFollowup;

  const queue = projectQueue(target, "queue" in raw ? raw.queue : null);

  const signals = projectTimeline(
    target,
    "timeline" in raw ? raw.timeline : null,
  );
  const witness = file.safeParse("file" in raw ? raw.file : null);
  let fileState: "unknown" | "verified" | "not-observed" = "unknown";
  if (witness.success && witness.data.status === "checked") {
    const record = witness.data.record;
    if (record === null) fileState = "not-observed";
    else if (
      record.source === target.source &&
      (record.filmId !== target.filmId || record.tmdbId === target.tmdbId)
    )
      fileState = matches(target, record) ? "verified" : "not-observed";
  }
  if (
    signals?.has("failed") &&
    (signals.has("imported") || fileState === "verified")
  )
    return { ...unknownFilmFollowup, timeline: "conflict", queue };
  return {
    ...demoHistoryWindow,
    timeline: signals ? "observed" : "unknown",
    milestones: demoEpisodeFollowupMilestones.filter((kind) =>
      signals?.has(kind),
    ),
    file: fileState,
    queue,
  };
}

type Receipt = z.infer<typeof demoFilmReceiptSchema>;
const unavailable = { status: "unavailable" } as const;

export async function readDemoFilmFollowup(
  readReceipt: () => Promise<Receipt>,
  observe: (exact: DemoFilmFollowupBinding) => Promise<unknown>,
): Promise<z.infer<typeof demoFilmFollowupResult>> {
  try {
    const receipt = await readReceipt();
    if (receipt.status !== "simulated") return unavailable;
    const target = binding.parse(receipt);
    const evidence = await observe(target);
    const confirmed = await readReceipt();
    if (
      confirmed.status !== "simulated" ||
      confirmed.requestId !== receipt.requestId ||
      !matches(confirmed, target)
    )
      return unavailable;
    return {
      ...receipt,
      status: "followup",
      observation: projectDemoFilmFollowup(target, evidence),
    };
  } catch {
    return unavailable;
  }
}
