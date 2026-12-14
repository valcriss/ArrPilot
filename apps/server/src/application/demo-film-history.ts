import { demoCandidateId, demoSourceIdPattern } from "@arrpilot/core";
import { z } from "zod";
import { demoHistoryWindow } from "./demo-episode-history.js";
import type { DemoFilmTarget } from "./demo-release-pages.js";

export const demoFilmHistoryPath = "/demo/film-history?page=1&pageSize=25";
const source = z.string().regex(demoSourceIdPattern);
const id = z.int().positive();
const record = z.strictObject({
  id,
  source,
  filmId: id,
  tmdbId: id,
  candidateId: z.string().regex(demoCandidateId),
  at: z.iso.datetime({ precision: 3 }),
  event: z.enum(["requested", "imported", "failed"]),
});
const page = z.strictObject({
  source,
  from: z.literal(demoHistoryWindow.from),
  before: z.literal(demoHistoryWindow.before),
  page: z.literal(1),
  pageSize: z.literal(25),
  totalRecords: z.int().min(0).max(25),
  records: z.array(record).max(25),
});

/** Bounded synthetic evidence. Neither a request nor an import establishes file presence. */
export function projectDemoFilmHistory(target: DemoFilmTarget, raw: unknown) {
  const validated = page.safeParse(raw);
  if (!validated.success) return null;
  const { source, records, totalRecords, from, before } = validated.data;
  if (source !== target.source || records.length !== totalRecords) return null;
  const ids = new Set<number>();
  const matches = new Set<z.infer<typeof record>["event"]>();
  for (const row of records) {
    if (
      row.source !== source ||
      ids.has(row.id) ||
      row.at < from ||
      row.at >= before
    )
      return null;
    ids.add(row.id);
    // A native ID claiming conflicting TMDb identity is not evidence for a different film.
    if (row.filmId === target.filmId) {
      if (row.tmdbId !== target.tmdbId) return null;
      if (row.candidateId === target.candidateId) matches.add(row.event);
    }
  }
  if (matches.has("imported")) return "imported";
  if (matches.has("requested")) return "requested";
  return matches.has("failed") ? "failed" : "clear";
}
