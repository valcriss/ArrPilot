import {
  demoCandidateId,
  demoEpisodeFollowupMilestones,
  demoSourceIdPattern,
} from "@arrpilot/core";
import { z } from "zod";
import { demoQueuePageSize } from "./demo-arr-queue.js";
import {
  classifyDemoFollowupQueue,
  demoFollowupQueueState,
} from "./demo-followup-queue.js";
import { demoHistoryWindow } from "./demo-episode-history.js";

export const demoEpisodeFollowupFixturePath =
  "/demo/episode-followup?page=1&pageSize=24";

const id = z.int().positive();
const binding = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  tvdbId: id,
  seriesId: id,
  nativeEpisodeId: id,
  candidateId: z.string().regex(demoCandidateId),
  receiptId: z.uuidv4(),
});
export type DemoEpisodeFollowupBinding = z.infer<typeof binding>;
const milestone = z.enum(demoEpisodeFollowupMilestones);
const entry = z.strictObject({
  ...binding.shape,
  id,
  kind: milestone,
  at: z.iso.datetime({ precision: 3 }),
});
const timeline = z.strictObject({
  page: z.literal(1),
  pageSize: z.literal(24),
  totalRecords: z.int().min(0).max(24),
  from: z.literal(demoHistoryWindow.from),
  before: z.literal(demoHistoryWindow.before),
  records: z.array(entry).max(24),
});
const memberQueuePage = z.strictObject({
  page: z.literal(1),
  pageSize: z.literal(demoQueuePageSize),
  totalRecords: z.int().min(0).max(demoQueuePageSize),
  records: z.array(binding.extend({ id })).max(demoQueuePageSize),
});
const fileRecord = binding.extend({ fileId: id });
const file = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("not-checked") }),
  z.strictObject({
    status: z.literal("checked"),
    record: fileRecord.nullable(),
  }),
]);

export const demoEpisodeFollowupObservation = z.strictObject({
  timeline: z.enum(["observed", "unknown", "conflict"]),
  milestones: z.array(milestone).max(demoEpisodeFollowupMilestones.length),
  file: z.enum(["verified", "not-observed", "unknown"]),
  from: z.literal(demoHistoryWindow.from),
  before: z.literal(demoHistoryWindow.before),
});
type Observation = z.infer<typeof demoEpisodeFollowupObservation>;
export const unknownDemoEpisodeFollowup: Observation = {
  timeline: "unknown",
  milestones: [],
  file: "unknown",
  ...demoHistoryWindow,
};
export const demoEpisodeBatchMemberFollowupObservation =
  demoEpisodeFollowupObservation.extend({ queue: demoFollowupQueueState });
export const unknownDemoEpisodeBatchMemberFollowup = {
  ...unknownDemoEpisodeFollowup,
  queue: "unknown",
} as const;

const matches = (
  one: DemoEpisodeFollowupBinding,
  two: DemoEpisodeFollowupBinding,
) =>
  one.source === two.source &&
  one.tvdbId === two.tvdbId &&
  one.seriesId === two.seriesId &&
  one.nativeEpisodeId === two.nativeEpisodeId &&
  one.candidateId === two.candidateId &&
  one.receiptId === two.receiptId;

function projectTimeline(target: DemoEpisodeFollowupBinding, raw: unknown) {
  const page = timeline.safeParse(raw);
  if (!page.success || page.data.records.length !== page.data.totalRecords)
    return null;
  const { records, from, before } = page.data;
  const ids = new Set<number>();
  const completed = new Set<z.infer<typeof milestone>>();
  for (const row of records) {
    if (
      row.at < from ||
      row.at >= before ||
      row.source !== target.source ||
      ids.has(row.id)
    )
      return null;
    ids.add(row.id);
    if (matches(target, row)) completed.add(row.kind);
  }
  return completed;
}

/** Bounded observations, not a workflow: seeing a milestone cannot fill in
 * missing ones. File evidence is independent from the event page. */
export function projectDemoEpisodeFollowup(
  target: DemoEpisodeFollowupBinding,
  raw: unknown,
): Observation {
  if (
    !binding.safeParse(target).success ||
    typeof raw !== "object" ||
    raw === null ||
    !("source" in raw) ||
    raw.source !== target.source
  )
    return unknownDemoEpisodeFollowup;

  const signals = projectTimeline(
    target,
    "timeline" in raw ? raw.timeline : null,
  );
  const witness = file.safeParse("file" in raw ? raw.file : null);
  const fileState =
    !witness.success || witness.data.status !== "checked"
      ? "unknown"
      : witness.data.record === null
        ? "not-observed"
        : witness.data.record.source !== target.source
          ? "unknown"
          : matches(target, witness.data.record)
            ? "verified"
            : "not-observed";
  if (
    signals?.has("failed") &&
    (signals.has("imported") || fileState === "verified")
  )
    return { ...unknownDemoEpisodeFollowup, timeline: "conflict" };
  return {
    ...demoHistoryWindow,
    timeline: signals ? "observed" : "unknown",
    milestones: demoEpisodeFollowupMilestones.filter((kind) =>
      signals?.has(kind),
    ),
    file: fileState,
  };
}

/** A per-source synthetic queue page, projected for only one receipt member. */
export function projectDemoEpisodeBatchMemberFollowup(
  target: DemoEpisodeFollowupBinding,
  raw: unknown,
): z.infer<typeof demoEpisodeBatchMemberFollowupObservation> {
  const followup = projectDemoEpisodeFollowup(target, raw);
  if (
    followup === unknownDemoEpisodeFollowup ||
    !raw ||
    typeof raw !== "object"
  )
    return unknownDemoEpisodeBatchMemberFollowup;
  const page = memberQueuePage.safeParse("queue" in raw ? raw.queue : null);
  if (!page.success || page.data.records.length !== page.data.totalRecords)
    return { ...followup, queue: "unknown" };
  const queue = classifyDemoFollowupQueue(page.data.records, (row) => {
    const sameEpisode = row.nativeEpisodeId === target.nativeEpisodeId;
    if (
      row.source !== target.source ||
      (row.seriesId === target.seriesId) !== (row.tvdbId === target.tvdbId) ||
      (sameEpisode && row.seriesId !== target.seriesId) ||
      (sameEpisode &&
        row.receiptId === target.receiptId &&
        row.candidateId !== target.candidateId)
    )
      return "conflict";
    return matches(target, row) ? "exact" : "other";
  });
  return { ...followup, queue };
}
