import { z } from "zod";
import {
  collectPrivateAgendaSourceEvents,
  privateMixedAgendaInput,
  privateMixedAgendaOutput,
  type GroupedCalendarSourceObservation,
} from "./private-mixed-agenda.js";
import { privateSonarrCalendarWindow } from "./private-sonarr-calendar.js";
import { privateMovieReleaseKinds } from "./private-movie-release-dates.js";
import { maxPrivateCatalogueRows } from "./private-arr-catalogue-limits.js";

const pageSize = 20;
const maxCopies = 4 * maxPrivateCatalogueRows * 3;
const maxPage = Math.ceil(maxCopies / pageSize);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const kind = z.enum(["sonarr", "radarr"]);
const selection = z.strictObject({ source, kind });
const day = z.string().regex(/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u);
const count = z.int().min(0).max(maxCopies);
const event = privateMixedAgendaOutput.shape.rows.element;
type Event = z.infer<typeof event>;
export const privateGroupedCalendarInput = z
  .strictObject({
    sources: z.array(selection).min(1).max(4),
    window: privateSonarrCalendarWindow,
    fileState: z.enum(["reported", "none", "unknown"]).optional(),
    eventKind: z
      .enum(["episode", "movie-release", ...privateMovieReleaseKinds])
      .optional(),
    monitoring: z.enum(["monitored", "unmonitored", "unknown"]).optional(),
    page: z.int().min(1).max(maxPage).default(1),
  })
  .refine(
    (q) =>
      new Set(q.sources.map((s) => s.source)).size === q.sources.length &&
      (q.monitoring === undefined ||
        q.monitoring === "monitored" ||
        q.window.includeUnmonitored),
  );
// Validate the same allowed filter combinations independently of group page and source list.
/** Local OAuth enrollment still admits at most two pinned consent sources.
 * The Web session supports four. Do not silently widen existing grants. */
export const privateGroupedCalendarMcpInput =
  privateGroupedCalendarInput.safeExtend({
    sources: z.array(selection).min(1).max(2),
  });
export type GroupedCalendarQuery = z.infer<typeof privateGroupedCalendarInput>;
const sourceInfo = selection.extend({
  state: z.enum(["observed", "unavailable"]),
  events: count.nullable(),
});
const copySchema = z.strictObject({ source, event });
const groupSchema = z.strictObject({
  identity: z.enum(["canonical", "source-only"]),
  kind: z.enum(["episode", "movie-release"]),
  day,
  dateConsistency: z.enum([
    "single-copy",
    "same-declared-date",
    "different-declared-dates",
  ]),
  copies: z.array(copySchema).min(1).max(4),
});
export const privateGroupedCalendarOutput = z.strictObject({
  basis: z.literal("canonical-source-declared-events-only"),
  state: z.enum(["observed", "partial", "unavailable"]),
  sources: z.array(sourceInfo).min(1).max(4),
  page: z.int().min(1).max(maxPage),
  totalMatches: count,
  totalCopies: count,
  sourceOnlyGroups: count,
  nextPage: z.int().min(1).max(maxPage).nullable(),
  groups: z.array(groupSchema).max(pageSize),
});
type Group = z.infer<typeof groupSchema>;
type Copy = z.infer<typeof copySchema>;
type SourceInfo = z.infer<typeof sourceInfo>;
export type SelectedGroupedCalendarObservation = {
  source: string;
} & GroupedCalendarSourceObservation;
function cmp(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function timeOf(e: Event) {
  return e.kind === "episode" ? e.airDateUtc : e.day;
}
function coverage(s: SourceInfo[]) {
  const observed = s.filter((x) => x.state === "observed").length;
  return observed === s.length
    ? ("observed" as const)
    : observed === 0
      ? ("unavailable" as const)
      : ("partial" as const);
}
function dateConsistency(copies: Copy[]) {
  return copies.length === 1
    ? ("single-copy" as const)
    : new Set(copies.map((c) => timeOf(c.event))).size === 1
      ? ("same-declared-date" as const)
      : ("different-declared-dates" as const);
}
function makeGroup(identity: Group["identity"], copies: Copy[]): Group {
  const ordered = [...copies].sort((a, b) => cmp(a.source, b.source));
  return {
    identity,
    kind: ordered[0]!.event.kind,
    day: ordered.map((c) => c.event.day).sort(cmp)[0]!,
    dateConsistency: dateConsistency(ordered),
    copies: ordered,
  };
}
/** Canonical TVDB series+season+episode / TMDB movie+release-kind only.
 * If a source has ambiguous copies for a canonical key, do not merge any
 * of that key's observations across sources. No title-based guesses. */
export function projectPrivateGroupedCalendar(
  q: GroupedCalendarQuery,
  sources: readonly SelectedGroupedCalendarObservation[],
  matchedKeys?: ReadonlyMap<string, ReadonlySet<string>>,
) {
  if (
    sources.length !== q.sources.length ||
    sources.some(
      (s, i) =>
        s.source !== q.sources[i]!.source || s.kind !== q.sources[i]!.kind,
    )
  )
    return null;
  const base = privateMixedAgendaInput.parse({
    window: q.window,
    fileState: q.fileState,
    eventKind: q.eventKind,
    monitoring: q.monitoring,
    page: 1,
  });
  const summary: SourceInfo[] = [];
  const candidates: { copy: Copy; key: string | undefined }[] = [];
  const counts = new Map<string, Map<string, number>>();
  for (const s of sources) {
    const value = collectPrivateAgendaSourceEvents(base, s);
    if (value.state === "unavailable") {
      summary.push({
        source: s.source,
        kind: s.kind,
        state: "unavailable",
        events: null,
      });
      continue;
    }
    const selected =
      matchedKeys === undefined
        ? value.candidates
        : value.candidates.filter(
            (e) =>
              e.canonical !== undefined &&
              matchedKeys.get(s.source)?.has(e.canonical) === true,
          );
    summary.push({
      source: s.source,
      kind: s.kind,
      state: "observed",
      events: selected.length,
    });
    for (const entry of selected) {
      candidates.push({
        copy: { source: s.source, event: entry.event },
        key: entry.canonical,
      });
      if (entry.canonical !== undefined) {
        const bySource =
          counts.get(entry.canonical) ?? new Map<string, number>();
        bySource.set(s.source, (bySource.get(s.source) ?? 0) + 1);
        counts.set(entry.canonical, bySource);
      }
    }
  }
  const groups: { key: string; group: Group }[] = [];
  const canonical = new Map<string, Copy[]>();
  let distinct = 0;
  for (const { copy, key } of candidates) {
    if (
      key === undefined ||
      [...counts.get(key)!.values()].some((n) => n > 1)
    ) {
      groups.push({
        key: `local:${distinct++}`,
        group: makeGroup("source-only", [copy]),
      });
    } else {
      const copies = canonical.get(key) ?? [];
      copies.push(copy);
      canonical.set(key, copies);
    }
  }
  const sourceOnlyGroups = groups.length;
  for (const [key, copies] of canonical)
    groups.push({ key, group: makeGroup("canonical", copies) });
  groups.sort(
    (a, b) =>
      cmp(a.group.day, b.group.day) ||
      cmp(a.group.kind, b.group.kind) ||
      cmp(a.key, b.key),
  );
  const end = q.page * pageSize;
  return {
    basis: "canonical-source-declared-events-only" as const,
    state: coverage(summary),
    sources: summary,
    page: q.page,
    totalMatches: groups.length,
    totalCopies: candidates.length,
    sourceOnlyGroups,
    nextPage: end < groups.length ? q.page + 1 : null,
    groups: groups.slice(end - pageSize, end).map((g) => g.group),
  };
}
type Output = z.infer<typeof privateGroupedCalendarOutput>;
function matchesEvent(e: Event, q: GroupedCalendarQuery) {
  return (
    e.day >= q.window.from &&
    e.day <= q.window.to &&
    (e.kind !== "episode" || e.airDateUtc.slice(0, 10) === e.day) &&
    (q.window.includeUnmonitored || e.monitored === true) &&
    (!q.monitoring ||
      q.monitoring ===
        (e.monitored === null
          ? "unknown"
          : e.monitored
            ? "monitored"
            : "unmonitored")) &&
    (!q.fileState ||
      q.fileState ===
        (e.hasFile === null ? "unknown" : e.hasFile ? "reported" : "none")) &&
    (!q.eventKind ||
      q.eventKind === e.kind ||
      (e.kind === "movie-release" && q.eventKind === e.releaseKind))
  );
}
function compatible(a: Event, b: Event) {
  return a.kind === "episode" && b.kind === "episode"
    ? a.seasonNumber === b.seasonNumber && a.episodeNumber === b.episodeNumber
    : a.kind === "movie-release" &&
        b.kind === "movie-release" &&
        a.releaseKind === b.releaseKind;
}
export function matchesPrivateGroupedCalendarOutput(
  o: Output,
  q: GroupedCalendarQuery,
) {
  if (
    o.sources.length !== q.sources.length ||
    o.sources.some(
      (s, i) =>
        s.source !== q.sources[i]!.source ||
        s.kind !== q.sources[i]!.kind ||
        (s.state === "unavailable") !== (s.events === null),
    ) ||
    o.state !== coverage(o.sources) ||
    o.page !== q.page ||
    o.totalCopies !== o.sources.reduce((n, s) => n + (s.events ?? 0), 0) ||
    o.totalMatches > o.totalCopies ||
    o.totalCopies > o.totalMatches * q.sources.length ||
    o.sourceOnlyGroups > o.totalMatches ||
    o.groups.length !==
      Math.min(
        pageSize,
        Math.max(0, o.totalMatches - (o.page - 1) * pageSize),
      ) ||
    o.nextPage !== (o.page * pageSize < o.totalMatches ? o.page + 1 : null)
  )
    return false;
  const counts = new Map<string, number>();
  let single = 0;
  for (const g of o.groups) {
    if (g.identity === "source-only") {
      single++;
      if (g.copies.length !== 1) return false;
    }
    if (
      new Set(g.copies.map((c) => c.source)).size !== g.copies.length ||
      g.dateConsistency !== dateConsistency(g.copies) ||
      g.day !== g.copies.map((c) => c.event.day).sort(cmp)[0]
    )
      return false;
    for (const c of g.copies) {
      const s = o.sources.find((s) => s.source === c.source);
      if (
        !s ||
        s.state !== "observed" ||
        s.kind !== (c.event.kind === "episode" ? "sonarr" : "radarr") ||
        c.event.kind !== g.kind ||
        !compatible(g.copies[0]!.event, c.event) ||
        !matchesEvent(c.event, q)
      )
        return false;
      counts.set(c.source, (counts.get(c.source) ?? 0) + 1);
    }
  }
  const entire = o.page === 1 && o.nextPage === null;
  return (
    single <= o.sourceOnlyGroups &&
    (!entire || single === o.sourceOnlyGroups) &&
    o.sources.every(
      (s) =>
        (counts.get(s.source) ?? 0) <= (s.events ?? 0) &&
        (!entire || (counts.get(s.source) ?? 0) === (s.events ?? 0)),
    )
  );
}
