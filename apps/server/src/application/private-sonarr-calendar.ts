import { isDay } from "@arrpilot/core";
import { z } from "zod";

export const maxPrivateSonarrCalendarBytes = 512 * 1024;
export const maxPrivateSonarrCalendarRows = 512;
export const maxPrivateSonarrCalendarDays = 31;

const day = z
  .string()
  .regex(/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u)
  .refine(isDay);
const dayMs = 86_400_000;
export const privateSonarrCalendarWindow = z
  .strictObject({
    from: day,
    to: day,
    includeUnmonitored: z.boolean().default(false),
  })
  .refine(
    ({ from, to }) =>
      from <= to &&
      Date.parse(to) - Date.parse(from) < maxPrivateSonarrCalendarDays * dayMs,
    "Expected an ordered, inclusive UTC period of at most 31 days.",
  );

type Window = z.infer<typeof privateSonarrCalendarWindow>;

// Accept only checked day fields, never an address, calendar URL or query.
export function privateSonarrCalendarPath(
  input: unknown,
): `/api/v3/calendar?${string}` | null {
  const parsed = privateSonarrCalendarWindow.safeParse(input);
  if (!parsed.success) return null;
  const { from, to, includeUnmonitored } = parsed.data;
  const query = new URLSearchParams({
    start: from + "T00:00:00.000Z",
    end: to + "T23:59:59.999Z",
    includeSeries: "true",
    unmonitored: String(includeUnmonitored),
  });
  return `/api/v3/calendar?${query.toString()}`;
}

const nativeId = z.int().positive().max(2147483647);
const ordinal = z.int().min(0).max(2147483647);
const title = z.string().trim().min(1).max(160);
const knownFlag = z.boolean().optional().catch(undefined);
const nativeCalendarRow = z.object({
  seriesId: nativeId,
  seasonNumber: ordinal,
  episodeNumber: ordinal,
  title: title.optional().catch(undefined),
  airDateUtc: z.iso.datetime({ offset: true }),
  monitored: knownFlag,
  hasFile: knownFlag,
  series: z.object({
    id: nativeId,
    title,
    monitored: knownFlag,
    tvdbId: nativeId.optional().catch(undefined),
  }),
});
const nativeCalendar = z
  .array(nativeCalendarRow)
  .max(maxPrivateSonarrCalendarRows);

export type PrivateSonarrCalendarRow = {
  seriesTitle: string;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string | null;
  airDateUtc: string;
  monitored: boolean | null;
  hasFile: boolean | null;
};

// Keep the identity needed for a private export out of Web and MCP rows.
const nativeIdentities = new WeakMap<PrivateSonarrCalendarRow, string>();
const canonicalSeriesIdentities = new WeakMap<
  PrivateSonarrCalendarRow,
  number
>();
/** Explicit source-supplied TVDB identity only; no title guessing or raw ID in public rows. */
export function privateSonarrCalendarCanonicalSeries(
  row: PrivateSonarrCalendarRow,
) {
  return canonicalSeriesIdentities.get(row);
}

export function privateSonarrCalendarIdentity(row: PrivateSonarrCalendarRow) {
  return nativeIdentities.get(row);
}

/** A source observation, not an import or a confirmation of broadcast.
 * An invalid row or ambiguous local episode identity invalidates the response. */
export function projectPrivateSonarrCalendar(
  raw: unknown,
  window: Window,
): PrivateSonarrCalendarRow[] | null {
  const parsed = nativeCalendar.safeParse(raw);
  if (!parsed.success) return null;
  const start = Date.parse(window.from);
  const end = Date.parse(window.to) + dayMs;
  const used = new Set<string>();
  const result: PrivateSonarrCalendarRow[] = [];
  for (const row of parsed.data) {
    const ms = Date.parse(row.airDateUtc);
    if (row.seriesId !== row.series.id || !Number.isFinite(ms)) return null;
    const key = row.seriesId + ":" + row.seasonNumber + ":" + row.episodeNumber;
    if (used.has(key)) return null;
    used.add(key);
    const monitored =
      row.monitored === false || row.series.monitored === false
        ? false
        : row.monitored === true && row.series.monitored === true
          ? true
          : null;
    if (
      ms < start ||
      ms >= end ||
      (!window.includeUnmonitored && monitored !== true)
    )
      continue;
    const projected: PrivateSonarrCalendarRow = {
      seriesTitle: row.series.title,
      seasonNumber: row.seasonNumber,
      episodeNumber: row.episodeNumber,
      episodeTitle: row.title ?? null,
      airDateUtc: new Date(ms).toISOString(),
      monitored,
      hasFile: row.hasFile ?? null,
    };
    nativeIdentities.set(projected, key);
    if (row.series.tvdbId !== undefined)
      canonicalSeriesIdentities.set(projected, row.series.tvdbId);
    result.push(projected);
  }
  return result.sort(
    (a, b) =>
      a.airDateUtc.localeCompare(b.airDateUtc, "en") ||
      a.seriesTitle.localeCompare(b.seriesTitle, "en") ||
      a.seasonNumber - b.seasonNumber ||
      a.episodeNumber - b.episodeNumber,
  );
}
