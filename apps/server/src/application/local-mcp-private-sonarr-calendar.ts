import { privateObservationEvidence } from "./private-observation-contract.js";
import { z } from "zod";
import {
  maxPrivateSonarrCalendarRows,
  privateSonarrCalendarWindow,
  type PrivateSonarrCalendarRow,
} from "./private-sonarr-calendar.js";

const pageSize = 20;
const maxPage = Math.ceil(maxPrivateSonarrCalendarRows / pageSize);

export const privateSonarrCalendarInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  window: privateSonarrCalendarWindow,
  page: z.int().min(1).max(maxPage).default(1),
});
export const privateSonarrCalendarMcpInput = privateSonarrCalendarInput.extend({
  reuseObservation: z.literal(true).optional(),
});
const calendarRow = z.strictObject({
  seriesTitle: z.string().min(1).max(160),
  seasonNumber: z.int().nonnegative(),
  episodeNumber: z.int().nonnegative(),
  episodeTitle: z.string().min(1).max(160).nullable(),
  airDateUtc: z.iso.datetime(),
  monitored: z.boolean().nullable(),
  hasFile: z.boolean().nullable(),
});

export const privateSonarrCalendarOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      observedAt: z.iso.datetime(),
      observation: privateObservationEvidence.optional(),
      page: z.int().min(1).max(maxPage),
      totalMatches: z.int().min(0).max(maxPrivateSonarrCalendarRows),
      nextPage: z.int().min(1).max(maxPage).nullable(),
      rows: z.array(calendarRow).max(pageSize),
    }),
  ])
  .refine(
    (value) =>
      value.state === "unavailable" ||
      value.observation === undefined ||
      value.observation.observedAt === value.observedAt,
  );

export function projectPrivateSonarrCalendarPage(
  rows: readonly PrivateSonarrCalendarRow[],
  page: number,
  observedAt: number,
): z.infer<typeof privateSonarrCalendarOutput> {
  const end = page * pageSize;
  return {
    state: "observed",
    observedAt: new Date(observedAt).toISOString(),
    page,
    totalMatches: rows.length,
    nextPage: end < rows.length ? page + 1 : null,
    rows: rows.slice(end - pageSize, end),
  };
}
