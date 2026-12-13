import { demoCandidateId, demoSourceIdPattern } from "@arrpilot/core";
import { z } from "zod";

// One complete day in the synthetic history, not a claim about a real server.
export const demoHistoryWindow = {
  from: "2026-12-13T00:00:00.000Z",
  before: "2026-12-14T00:00:00.000Z",
} as const;
export const demoHistoryPath = "/demo/episode-history?page=1&pageSize=25";
const id = z.int().positive();
const exact = z.strictObject({
  source: z.string().regex(demoSourceIdPattern),
  tvdbId: id,
  seriesId: id,
  nativeEpisodeId: id,
  candidateId: z.string().regex(demoCandidateId),
});
type ExactResult = z.infer<typeof exact>;
const event = exact.extend({
  id,
  at: z.iso.datetime({ precision: 3 }),
  event: z.enum(["requested", "imported", "failed"]),
});
const page = z.strictObject({
  page: z.literal(1),
  pageSize: z.literal(25),
  totalRecords: z.int().min(0).max(25),
  source: exact.shape.source,
  from: z.literal(demoHistoryWindow.from),
  before: z.literal(demoHistoryWindow.before),
  records: z.array(event).max(25),
});
export type DemoEpisodeHistoryState =
  "no-match" | "requested" | "imported" | "failed";

/** Read only one complete page for this source and period. An unlinked or
 * unknown row makes the page unusable. Never derive file presence from it. */
export function projectDemoEpisodeHistory(
  target: ExactResult,
  raw: unknown,
): DemoEpisodeHistoryState | null {
  const validatedTarget = exact.safeParse(target);
  const validated = page.safeParse(raw);
  if (!validatedTarget.success || !validated.success) return null;
  const { source, records, totalRecords, from, before } = validated.data;
  if (source !== target.source || records.length !== totalRecords) return null;
  const ids = new Set<number>();
  const matches = new Set<z.infer<typeof event>["event"]>();
  for (const row of records) {
    if (
      row.source !== source ||
      ids.has(row.id) ||
      row.at < from ||
      row.at >= before
    )
      return null;
    ids.add(row.id);
    if (
      row.tvdbId === target.tvdbId &&
      row.seriesId === target.seriesId &&
      row.nativeEpisodeId === target.nativeEpisodeId &&
      row.candidateId === target.candidateId
    )
      matches.add(row.event);
  }
  // With no attempt-level pairing, a failure cannot cancel separate evidence
  // of a request or import. Report the strongest matching evidence observed.
  if (matches.has("imported")) return "imported";
  if (matches.has("requested")) return "requested";
  return matches.has("failed") ? "failed" : "no-match";
}
