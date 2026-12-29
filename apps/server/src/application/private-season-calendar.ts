import { z } from "zod";
import { privateEpisodeRef } from "./local-mcp-private-episode-page.js";
import {
  maxPrivateSonarrEpisodes,
  privateSonarrDeclaredFinale,
  type projectPrivateSonarrEpisodes,
} from "./private-sonarr-episodes.js";
import { privateSonarrCalendarWindow } from "./private-sonarr-calendar.js";

const pageSize = 20;
const maxPage = Math.ceil(maxPrivateSonarrEpisodes / pageSize);
const count = z.int().min(0).max(maxPrivateSonarrEpisodes);
const season = z.int().min(0).max(2147483647);
const base = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  episodeRef: privateEpisodeRef,
  page: z.int().min(1).max(maxPage).default(1),
});
export const privateSeasonScheduleInput = base.extend({ season });
export const privateUpcomingSeasonsInput = base.extend({
  window: privateSonarrCalendarWindow,
});
export const privateSeasonFinalesInput = base.extend({
  includeSpecials: z.boolean().default(false),
  season: season.optional(),
  window: privateSonarrCalendarWindow.optional(),
});
export const privateCompletedSeasonsInput = base.extend({});
export const privateSeasonCalendarQuery = z
  .discriminatedUnion("mode", [
    privateSeasonScheduleInput.extend({ mode: z.literal("schedule") }),
    privateUpcomingSeasonsInput.extend({ mode: z.literal("upcoming") }),
    privateSeasonFinalesInput.extend({ mode: z.literal("finales") }),
    privateCompletedSeasonsInput.extend({ mode: z.literal("completed") }),
  ])
  .refine((q) => q.mode !== "finales" || q.season !== 0 || q.includeSpecials);
/** Active Web uses an independently signed catalogue selection, not an MCP reference. */
export const privateWebSeasonCalendarQuery = z
  .discriminatedUnion("mode", [
    privateSeasonScheduleInput
      .omit({ episodeRef: true })
      .extend({ mode: z.literal("schedule") }),
    privateUpcomingSeasonsInput
      .omit({ episodeRef: true })
      .extend({ mode: z.literal("upcoming") }),
    privateSeasonFinalesInput
      .omit({ episodeRef: true })
      .extend({ mode: z.literal("finales") }),
    privateCompletedSeasonsInput
      .omit({ episodeRef: true })
      .extend({ mode: z.literal("completed") }),
  ])
  .refine((q) => q.mode !== "finales" || q.season !== 0 || q.includeSpecials);
type Query = z.infer<typeof privateWebSeasonCalendarQuery>;
type Episodes = NonNullable<ReturnType<typeof projectPrivateSonarrEpisodes>>;
type Episode = Episodes[number];
const finale = z.enum(["season", "series", "midseason"]).nullable();
const episodeEvent = z.strictObject({
  kind: z.literal("episode"),
  seasonNumber: season,
  episodeNumber: season,
  title: z.string().max(160).nullable(),
  airDateUtc: z.iso.datetime().nullable(),
  airDate: z.iso.date().nullable(),
  timing: z.enum([
    "past-declared-time",
    "upcoming-declared-time",
    "past-declared-day",
    "today-declared-day",
    "upcoming-declared-day",
    "unknown",
  ]),
  episodeMonitored: z.boolean().nullable(),
  fileReported: z.boolean().nullable(),
  premiere: z.enum(["series-episode-one", "season-episode-one"]).nullable(),
  declaredFinale: finale,
});
const completedSeason = z.strictObject({
  kind: z.literal("season"),
  seasonNumber: season.min(1),
  declaredEpisodes: count.min(1),
  finaleEpisodeNumber: season.min(1),
  declaredFinale: z.enum(["season", "series"]),
  finaleAirDateUtc: z.iso.datetime().nullable(),
  finaleAirDate: z.iso.date().nullable(),
  evidence: z.literal(
    "all-contiguous-declared-episodes-report-file-with-declared-finale",
  ),
});
export const privateSeasonCalendarOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("unavailable") }),
  z.strictObject({
    state: z.literal("observed"),
    mode: z.enum(["schedule", "upcoming", "finales", "completed"]),
    source: base.shape.source,
    observedAt: z.iso.datetime(),
    basis: z.literal("one-source-series-episode-declarations"),
    page: z.int().min(1).max(maxPage),
    totalMatches: count,
    nextPage: z.int().min(1).max(maxPage).nullable(),
    counts: z.strictObject({
      candidates: count,
      excluded: count,
      unknown: count,
    }),
    rows: z
      .array(z.discriminatedUnion("kind", [episodeEvent, completedSeason]))
      .max(pageSize),
  }),
]);
type Event = z.infer<typeof episodeEvent>;
type Completed = z.infer<typeof completedSeason>;
type Row = Event | Completed;
type Window = NonNullable<z.infer<typeof privateSeasonFinalesInput>["window"]>;

function timing(
  utc: string | null,
  day: string | null,
  now: number,
): Event["timing"] {
  const today = new Date(now).toISOString().slice(0, 10);
  return utc !== null
    ? Date.parse(utc) < now
      ? "past-declared-time"
      : "upcoming-declared-time"
    : day === null
      ? "unknown"
      : day < today
        ? "past-declared-day"
        : day === today
          ? "today-declared-day"
          : "upcoming-declared-day";
}
function premiere(
  seasonNumber: number,
  episodeNumber: number,
): Event["premiere"] {
  return seasonNumber > 0 && episodeNumber === 1
    ? seasonNumber === 1
      ? "series-episode-one"
      : "season-episode-one"
    : null;
}
function event(row: Episode, now: number): Event {
  const utc =
    row.airDateUtc === null ? null : new Date(row.airDateUtc).toISOString();
  return {
    kind: "episode",
    seasonNumber: row.seasonNumber,
    episodeNumber: row.episodeNumber,
    title: row.title,
    airDateUtc: utc,
    airDate: row.airDate,
    timing: timing(utc, row.airDate, now),
    episodeMonitored: row.monitored,
    fileReported: row.hasFile,
    premiere: premiere(row.seasonNumber, row.episodeNumber),
    declaredFinale: privateSonarrDeclaredFinale(row),
  };
}
function inWindow(row: Event, window: Window): boolean | null {
  const day = row.airDateUtc?.slice(0, 10) ?? row.airDate;
  if (day === null) return null;
  if (day < window.from || day > window.to) return false;
  if (window.includeUnmonitored) return true;
  return row.episodeMonitored;
}

type Unmatched = { kind: "excluded" | "unknown" };
function completion(episodes: Episode[]): Completed | Unmatched {
  const sorted = [...episodes].sort(
    (a, b) => a.episodeNumber - b.episodeNumber,
  );
  const last = sorted.at(-1)!;
  const type = privateSonarrDeclaredFinale(last);
  if (sorted.some((row) => row.hasFile === false)) return { kind: "excluded" };
  if (
    sorted.some(
      (row, i) => row.episodeNumber !== i + 1 || row.hasFile !== true,
    ) ||
    sorted.slice(0, -1).some((row) => {
      const earlier = privateSonarrDeclaredFinale(row);
      return earlier === "season" || earlier === "series";
    }) ||
    (type !== "season" && type !== "series")
  )
    return { kind: "unknown" };
  return {
    kind: "season",
    seasonNumber: last.seasonNumber,
    declaredEpisodes: sorted.length,
    finaleEpisodeNumber: last.episodeNumber,
    declaredFinale: type,
    finaleAirDateUtc:
      last.airDateUtc === null ? null : new Date(last.airDateUtc).toISOString(),
    finaleAirDate: last.airDate,
    evidence:
      "all-contiguous-declared-episodes-report-file-with-declared-finale",
  };
}

function compareRows(mode: Query["mode"], a: Row, b: Row) {
  if (
    (mode === "upcoming" || mode === "finales") &&
    a.kind === "episode" &&
    b.kind === "episode"
  ) {
    const left = a.airDateUtc ?? a.airDate ?? "\uffff";
    const right = b.airDateUtc ?? b.airDate ?? "\uffff";
    if (left !== right) return left < right ? -1 : 1;
  }
  return (
    a.seasonNumber - b.seasonNumber ||
    (a.kind === "episode" && b.kind === "episode"
      ? a.episodeNumber - b.episodeNumber
      : 0)
  );
}

/** One bounded exact-series observation; no inference from final row alone. */
export function projectPrivateSeasonCalendar(
  episodes: Episodes,
  q: Query,
  now: number,
): z.infer<typeof privateSeasonCalendarOutput> {
  const rows: Row[] = [];
  let candidates = 0,
    excluded = 0,
    unknown = 0;
  if (q.mode === "completed") {
    const seasons = new Map<number, Episode[]>();
    for (const ep of episodes) {
      if (ep.seasonNumber === 0) continue;
      const group = seasons.get(ep.seasonNumber) ?? [];
      group.push(ep);
      seasons.set(ep.seasonNumber, group);
    }
    for (const [, group] of [...seasons].sort(([a], [b]) => a - b)) {
      candidates++;
      const result = completion(group);
      if (result.kind === "season") rows.push(result);
      else if (result.kind === "excluded") excluded++;
      else unknown++;
    }
  } else {
    for (const ep of episodes) {
      if (q.mode === "schedule" && ep.seasonNumber !== q.season) continue;
      if (
        q.mode === "upcoming" &&
        (ep.seasonNumber === 0 || ep.episodeNumber !== 1)
      )
        continue;
      if (
        q.mode === "finales" &&
        ((!q.includeSpecials && ep.seasonNumber === 0) ||
          (q.season !== undefined && ep.seasonNumber !== q.season))
      )
        continue;
      candidates++;
      const row = event(ep, now);
      if (q.mode === "finales" && row.declaredFinale === null) {
        unknown++;
        continue;
      }
      if (
        q.mode === "upcoming" ||
        (q.mode === "finales" && q.window !== undefined)
      ) {
        const window = q.window!;
        const match = inWindow(row, window);
        if (match === null) {
          unknown++;
          continue;
        }
        if (
          !match ||
          (q.mode === "upcoming" &&
            (row.timing === "past-declared-time" ||
              row.timing === "past-declared-day"))
        ) {
          excluded++;
          continue;
        }
      }
      rows.push(row);
    }
  }
  rows.sort((a, b) => compareRows(q.mode, a, b));
  const end = q.page * pageSize;
  return {
    state: "observed",
    mode: q.mode,
    source: q.source,
    observedAt: new Date(now).toISOString(),
    basis: "one-source-series-episode-declarations",
    page: q.page,
    totalMatches: rows.length,
    nextPage: end < rows.length ? q.page + 1 : null,
    counts: { candidates, excluded, unknown },
    rows: rows.slice(end - pageSize, end),
  };
}

export function matchesPrivateSeasonCalendar(
  out: z.infer<typeof privateSeasonCalendarOutput>,
  q: Query,
) {
  if (out.state === "unavailable") return true;
  if (
    out.mode !== q.mode ||
    out.source !== q.source ||
    out.page !== q.page ||
    out.counts.candidates !==
      out.totalMatches + out.counts.excluded + out.counts.unknown ||
    out.rows.length !==
      Math.min(
        pageSize,
        Math.max(0, out.totalMatches - (q.page - 1) * pageSize),
      ) ||
    out.nextPage !== (q.page * pageSize < out.totalMatches ? q.page + 1 : null)
  )
    return false;
  const identities = new Set<string>();
  return out.rows.every((row, i) => {
    const identity =
      row.kind === "season"
        ? "s:" + row.seasonNumber
        : "e:" + row.seasonNumber + ":" + row.episodeNumber;
    if (
      identities.has(identity) ||
      (i > 0 && compareRows(q.mode, out.rows[i - 1]!, row) > 0)
    )
      return false;
    identities.add(identity);
    if (q.mode === "completed")
      return (
        row.kind === "season" &&
        row.declaredEpisodes === row.finaleEpisodeNumber
      );
    if (
      row.kind !== "episode" ||
      row.timing !==
        timing(row.airDateUtc, row.airDate, Date.parse(out.observedAt)) ||
      row.premiere !== premiere(row.seasonNumber, row.episodeNumber)
    )
      return false;
    if (q.mode === "schedule") return row.seasonNumber === q.season;
    if (q.mode === "upcoming")
      return (
        row.seasonNumber > 0 &&
        row.episodeNumber === 1 &&
        row.premiere !== null &&
        inWindow(row, q.window) === true &&
        row.timing !== "past-declared-time" &&
        row.timing !== "past-declared-day"
      );
    return (
      (q.includeSpecials || row.seasonNumber > 0) &&
      (q.season === undefined || row.seasonNumber === q.season) &&
      row.declaredFinale !== null &&
      (q.window === undefined || inWindow(row, q.window) === true)
    );
  });
}
