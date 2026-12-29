import { z } from "zod";

// The host cannot select new sources from the view. Validate the exact pinned
// source pair and every visible declaration before presenting a page.
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const kind = z.enum(["sonarr", "radarr"]);
const selection = z.strictObject({ source, kind });
const day = z.iso.date().refine((v) => /^[1-9]/u.test(v));
const page = z.int().min(1).max(308);
const count = z.int().min(0).max(6144);
const release = z.enum(["theatricalOn", "digitalOn", "physicalOn"]);
const eventKind = z.enum(["episode", "movie-release", ...release.options]);
const fileState = z.enum(["reported", "none", "unknown"]);
const monitoring = z.enum(["monitored", "unmonitored", "unknown"]);
const input = z
  .strictObject({
    sources: z
      .array(selection)
      .min(1)
      .max(2)
      .refine((s) => new Set(s.map((v) => v.source)).size === s.length),
    window: z
      .strictObject({
        from: day,
        to: day,
        includeUnmonitored: z.boolean().default(false),
      })
      .refine(
        (w) =>
          w.from <= w.to &&
          Date.parse(w.to) - Date.parse(w.from) < 31 * 86400000,
      ),
    fileState: fileState.optional(),
    eventKind: eventKind.optional(),
    monitoring: monitoring.optional(),
    page: page.default(1),
  })
  .refine(
    (q) =>
      !q.monitoring ||
      q.monitoring === "monitored" ||
      q.window.includeUnmonitored,
  );
type Query = z.infer<typeof input>;
const event = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("episode"),
    day,
    seriesTitle: z.string().min(1).max(160),
    seasonNumber: z.int().nonnegative(),
    episodeNumber: z.int().nonnegative(),
    episodeTitle: z.string().min(1).max(160).nullable(),
    airDateUtc: z.iso.datetime(),
    monitored: z.boolean().nullable(),
    hasFile: z.boolean().nullable(),
  }),
  z.strictObject({
    kind: z.literal("movie-release"),
    day,
    title: z.string().max(512),
    year: z.int(),
    monitored: z.boolean(),
    hasFile: z.boolean(),
    releaseKind: release,
  }),
]);
type Event = z.infer<typeof event>;
const group = z.strictObject({
  identity: z.enum(["canonical", "source-only"]),
  kind: z.enum(["episode", "movie-release"]),
  day,
  dateConsistency: z.enum([
    "single-copy",
    "same-declared-date",
    "different-declared-dates",
  ]),
  copies: z.array(z.strictObject({ source, event })).min(1).max(2),
});
const result = z.strictObject({
  basis: z.literal("canonical-source-declared-events-only"),
  state: z.enum(["observed", "partial", "unavailable"]),
  sources: z
    .array(
      selection.extend({
        state: z.enum(["observed", "unavailable"]),
        events: count.nullable(),
      }),
    )
    .min(1)
    .max(2),
  page,
  totalMatches: count,
  totalCopies: count,
  sourceOnlyGroups: count,
  nextPage: page.nullable(),
  groups: z.array(group).max(20),
});
type Result = z.infer<typeof result>;
const timeOf = (e: Event) => (e.kind === "episode" ? e.airDateUtc : e.day);
function matchesEvent(e: Event, q: Query) {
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
function matches(o: Result, q: Query) {
  const observed = o.sources.filter((s) => s.state === "observed").length;
  if (
    o.sources.length !== q.sources.length ||
    o.sources.some(
      (s, i) =>
        s.source !== q.sources[i]!.source ||
        s.kind !== q.sources[i]!.kind ||
        (s.state === "unavailable") !== (s.events === null),
    ) ||
    o.state !==
      (observed === o.sources.length
        ? "observed"
        : observed === 0
          ? "unavailable"
          : "partial") ||
    o.page !== q.page ||
    o.totalCopies !== o.sources.reduce((n, s) => n + (s.events ?? 0), 0) ||
    o.totalMatches > o.totalCopies ||
    o.totalCopies > o.totalMatches * q.sources.length ||
    o.sourceOnlyGroups > o.totalMatches ||
    o.groups.length !==
      Math.max(0, Math.min(20, o.totalMatches - (o.page - 1) * 20)) ||
    o.nextPage !== (o.page * 20 < o.totalMatches ? o.page + 1 : null)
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
      g.day !== g.copies.map((c) => c.event.day).sort()[0] ||
      g.dateConsistency !==
        (g.copies.length === 1
          ? "single-copy"
          : new Set(g.copies.map((c) => timeOf(c.event))).size === 1
            ? "same-declared-date"
            : "different-declared-dates")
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
export type CalendarState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyCalendarState = (): CalendarState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectCalendar(
  state: CalendarState,
  raw: unknown,
): CalendarState {
  const q = input.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectCalendar(
  state: CalendarState,
  version = state.version,
): CalendarState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptCalendar(
  state: CalendarState,
  raw: unknown,
  version = state.version,
): CalendarState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectCalendar(state);
  const out = result.safeParse(raw.structuredContent);
  return out.success && matches(out.data, state.selection)
    ? { ...state, data: out.data, status: "ready" }
    : rejectCalendar(state);
}
export type CalendarAction =
  "previous" | "next" | "refresh" | "all" | "episode" | "movie-release";
export function nextCalendarSelection(
  state: CalendarState,
  action: CalendarAction,
): Query | null {
  const q = state.selection;
  if (!q || state.status === "loading" || state.status === "awaiting")
    return null;
  if (action === "refresh") return { ...q };
  if (state.status !== "ready" || !state.data) return null;
  if (action === "previous")
    return q.page > 1 ? { ...q, page: q.page - 1 } : null;
  if (action === "next")
    return state.data.nextPage === null
      ? null
      : { ...q, page: state.data.nextPage };
  const next = action === "all" ? undefined : action;
  return next === q.eventKind ? null : { ...q, eventKind: next, page: 1 };
}
