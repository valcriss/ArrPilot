import { z } from "zod";
import { maxPrivateCatalogueRows } from "./private-arr-catalogue-limits.js";
import {
  privateMovieReleaseKinds,
  type PrivateMovieReleaseDates,
} from "./private-movie-release-dates.js";
import {
  maxPrivateSonarrCalendarRows,
  privateSonarrCalendarIdentity,
  privateSonarrCalendarCanonicalSeries,
  privateSonarrCalendarWindow,
  type PrivateSonarrCalendarRow,
} from "./private-sonarr-calendar.js";

const pageSize = 20;
const maxPage = Math.ceil(
  (maxPrivateSonarrCalendarRows + maxPrivateCatalogueRows * 3) / pageSize,
);

const mixedAgendaBase = z.strictObject({
  window: privateSonarrCalendarWindow,
  fileState: z.literal(["reported", "none", "unknown"]).optional(),
  eventKind: z
    .enum(["episode", "movie-release", ...privateMovieReleaseKinds])
    .optional(),
  page: z.int().min(1).max(maxPage).default(1),
  monitoring: z.enum(["monitored", "unmonitored", "unknown"]).optional(),
  includeStatistics: z.literal(true).optional(),
});
const validMonitoring = (q: z.infer<typeof mixedAgendaBase>) =>
  q.monitoring === undefined ||
  q.monitoring === "monitored" ||
  q.window.includeUnmonitored;
export const privateMixedAgendaInput = mixedAgendaBase.refine(validMonitoring);
type Input = z.infer<typeof privateMixedAgendaInput>;

const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const privateMixedAgendaRequest = mixedAgendaBase
  .extend({
    sonarrSource: sourceId,
    radarrSource: sourceId,
  })
  .refine((q) => q.sonarrSource !== q.radarrSource && validMonitoring(q));

const day = z.string().regex(/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u);
const sourceState = z.enum(["observed", "unavailable"]);
const count = z
  .int()
  .min(0)
  .max(maxPrivateSonarrCalendarRows + maxPrivateCatalogueRows * 3);
export const privateMixedAgendaStatistics = z.strictObject({
  basis: z.literal("filtered-source-declared-events"),
  coverage: z.enum(["observed", "partial", "unavailable"]),
  sourceEvents: z.strictObject({
    sonarr: count.nullable(),
    radarr: count.nullable(),
  }),
  kinds: z.strictObject({
    episode: count,
    theatricalOn: count,
    digitalOn: count,
    physicalOn: count,
  }),
  monitoring: z.strictObject({
    monitored: count,
    unmonitored: count,
    unknown: count,
  }),
  fileState: z.strictObject({ reported: count, none: count, unknown: count }),
  days: z.array(z.strictObject({ day, count: count.min(1) })).max(31),
});

export const privateMixedAgendaOutput = z.strictObject({
  state: z.enum(["observed", "partial", "unavailable"]),
  sources: z.strictObject({ sonarr: sourceState, radarr: sourceState }),
  page: z.int().min(1).max(maxPage),
  totalMatches: z
    .int()
    .min(0)
    .max(maxPrivateSonarrCalendarRows + maxPrivateCatalogueRows * 3),
  nextPage: z.int().min(1).max(maxPage).nullable(),
  rows: z
    .array(
      z.discriminatedUnion("kind", [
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
          title: z.string(),
          year: z.int(),
          monitored: z.boolean(),
          hasFile: z.boolean(),
          releaseKind: z.enum(privateMovieReleaseKinds),
        }),
      ]),
    )
    .max(pageSize),
  statistics: privateMixedAgendaStatistics.optional(),
});

type Observation<Row> =
  { state: "observed"; rows: readonly Row[] } | { state: "unavailable" };

type Movie = {
  id?: number;
  canonicalId?: number;
  title: string;
  year: number;
  monitored: boolean;
  hasFile: boolean;
  releaseDates?: PrivateMovieReleaseDates;
};

type EpisodeEvent = PrivateSonarrCalendarRow & {
  kind: "episode";
  day: string;
};
type MovieEvent = {
  kind: "movie-release";
  day: string;
  title: string;
  year: number;
  monitored: boolean;
  hasFile: boolean;
  releaseKind: (typeof privateMovieReleaseKinds)[number];
};

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Pure projection for one explicitly approved source of each kind.
 * Sessions and source permissions must be checked by the reader, not here.
 * Dates from Radarr are calendar days, not instants or evidence of a file. */
function collectPrivateMixedAgenda(
  input: Input,
  sonarr: Observation<PrivateSonarrCalendarRow>,
  radarr: Observation<Movie>,
) {
  const { from, to, includeUnmonitored } = input.window;
  const within = (day: string) => day >= from && day <= to;
  const matchesFile = (hasFile: boolean | null) =>
    input.fileState === undefined ||
    input.fileState ===
      (hasFile === null ? "unknown" : hasFile ? "reported" : "none");
  const matchesMonitoring = (value: boolean | null) =>
    input.monitoring === undefined ||
    input.monitoring ===
      (value === null ? "unknown" : value ? "monitored" : "unmonitored");
  const sonarrOk =
    sonarr.state === "observed" &&
    sonarr.rows.length <= maxPrivateSonarrCalendarRows;
  const radarrOk =
    radarr.state === "observed" &&
    radarr.rows.length <= maxPrivateCatalogueRows;
  const events: (EpisodeEvent | MovieEvent)[] = [];
  const identities = new WeakMap<EpisodeEvent | MovieEvent, string>();
  const canonical = new WeakMap<EpisodeEvent | MovieEvent, string>();

  if (
    sonarrOk &&
    (input.eventKind === undefined || input.eventKind === "episode")
  ) {
    for (const row of sonarr.rows) {
      const day = row.airDateUtc.slice(0, 10);
      if (
        !within(day) ||
        !matchesFile(row.hasFile) ||
        !matchesMonitoring(row.monitored) ||
        (!includeUnmonitored && row.monitored !== true)
      )
        continue;
      const {
        seriesTitle,
        seasonNumber,
        episodeNumber,
        episodeTitle,
        airDateUtc,
        monitored,
        hasFile,
      } = row;
      const event: EpisodeEvent = {
        kind: "episode",
        day,
        seriesTitle,
        seasonNumber,
        episodeNumber,
        episodeTitle,
        airDateUtc,
        monitored,
        hasFile,
      };
      const identity = privateSonarrCalendarIdentity(row);
      if (identity !== undefined) identities.set(event, identity);
      const series = privateSonarrCalendarCanonicalSeries(row);
      if (series !== undefined)
        canonical.set(
          event,
          `series:${series}:${seasonNumber}:${episodeNumber}`,
        );
      events.push(event);
    }
  }
  if (radarrOk && input.eventKind !== "episode") {
    for (const row of radarr.rows) {
      if (
        !matchesFile(row.hasFile) ||
        !matchesMonitoring(row.monitored) ||
        (!includeUnmonitored && !row.monitored)
      )
        continue;
      for (const releaseKind of privateMovieReleaseKinds) {
        if (
          input.eventKind !== undefined &&
          input.eventKind !== "movie-release" &&
          input.eventKind !== releaseKind
        )
          continue;
        const day = row.releaseDates?.[releaseKind];
        if (day === undefined || !within(day)) continue;
        const event: MovieEvent = {
          kind: "movie-release",
          day,
          title: row.title,
          year: row.year,
          monitored: row.monitored,
          hasFile: row.hasFile,
          releaseKind,
        };
        if (row.id !== undefined)
          identities.set(event, row.id + ":" + releaseKind);
        if (
          typeof row.canonicalId === "number" &&
          Number.isSafeInteger(row.canonicalId) &&
          row.canonicalId > 0 &&
          row.canonicalId <= 2147483647
        )
          canonical.set(event, `film:${row.canonicalId}:${releaseKind}`);
        events.push(event);
      }
    }
  }

  events.sort((a, b) => {
    const order = compare(a.day, b.day) || compare(a.kind, b.kind);
    if (order) return order;
    if (a.kind === "episode" && b.kind === "episode")
      return (
        compare(a.airDateUtc, b.airDateUtc) ||
        compare(a.seriesTitle, b.seriesTitle) ||
        a.seasonNumber - b.seasonNumber ||
        a.episodeNumber - b.episodeNumber
      );
    if (a.kind === "movie-release" && b.kind === "movie-release")
      return (
        compare(a.title, b.title) ||
        a.year - b.year ||
        privateMovieReleaseKinds.indexOf(a.releaseKind) -
          privateMovieReleaseKinds.indexOf(b.releaseKind)
      );
    return 0;
  });
  return { sonarrOk, radarrOk, events, identities, canonical };
}

function agendaCoverage(sonarrOk: boolean, radarrOk: boolean) {
  return sonarrOk && radarrOk
    ? ("observed" as const)
    : sonarrOk || radarrOk
      ? ("partial" as const)
      : ("unavailable" as const);
}
/** Count observed event rows before paging: releases of different kinds are
 * distinct events for one film. Missing source coverage is null, not zero. */
function agendaStatistics(
  events: (EpisodeEvent | MovieEvent)[],
  sonarrOk: boolean,
  radarrOk: boolean,
): z.infer<typeof privateMixedAgendaStatistics> {
  const kinds = { episode: 0, theatricalOn: 0, digitalOn: 0, physicalOn: 0 },
    monitoring = { monitored: 0, unmonitored: 0, unknown: 0 },
    fileState = { reported: 0, none: 0, unknown: 0 },
    days = new Map<string, number>();
  for (const event of events) {
    kinds[event.kind === "episode" ? "episode" : event.releaseKind]++;
    monitoring[
      event.monitored === null
        ? "unknown"
        : event.monitored
          ? "monitored"
          : "unmonitored"
    ]++;
    fileState[
      event.hasFile === null ? "unknown" : event.hasFile ? "reported" : "none"
    ]++;
    days.set(event.day, (days.get(event.day) ?? 0) + 1);
  }
  return {
    basis: "filtered-source-declared-events",
    coverage: agendaCoverage(sonarrOk, radarrOk),
    sourceEvents: {
      sonarr: sonarrOk ? kinds.episode : null,
      radarr: radarrOk
        ? kinds.theatricalOn + kinds.digitalOn + kinds.physicalOn
        : null,
    },
    kinds,
    monitoring,
    fileState,
    days: [...days].map(([day, count]) => ({ day, count })),
  };
}
export function projectPrivateMixedAgenda(
  input: Input,
  sonarr: Observation<PrivateSonarrCalendarRow>,
  radarr: Observation<Movie>,
) {
  const { sonarrOk, radarrOk, events } = collectPrivateMixedAgenda(
    input,
    sonarr,
    radarr,
  );
  const end = input.page * pageSize;
  return {
    state: agendaCoverage(sonarrOk, radarrOk),
    sources: {
      sonarr: sonarrOk ? ("observed" as const) : ("unavailable" as const),
      radarr: radarrOk ? ("observed" as const) : ("unavailable" as const),
    },
    page: input.page,
    totalMatches: events.length,
    nextPage: end < events.length ? input.page + 1 : null,
    rows: events.slice(end - pageSize, end),
    ...(input.includeStatistics
      ? { statistics: agendaStatistics(events, sonarrOk, radarrOk) }
      : {}),
  };
}

/** Validate exact paging and selected filters at Web/MCP boundaries; no
 * fictitious complete response for unavailable sources. */
export function matchesPrivateMixedAgendaOutput(
  out: z.infer<typeof privateMixedAgendaOutput>,
  query: Input,
) {
  const sonarr = out.sources.sonarr === "observed",
    radarr = out.sources.radarr === "observed";
  if (
    out.state !== agendaCoverage(sonarr, radarr) ||
    out.page !== query.page ||
    out.rows.length !==
      Math.min(
        pageSize,
        Math.max(0, out.totalMatches - (out.page - 1) * pageSize),
      ) ||
    out.nextPage !==
      (out.page * pageSize < out.totalMatches ? out.page + 1 : null) ||
    (out.state === "unavailable" && out.totalMatches !== 0) ||
    (query.includeStatistics === true) !== (out.statistics !== undefined)
  )
    return false;
  const { window } = query;
  if (
    !out.rows.every(
      (row) =>
        row.day >= window.from &&
        row.day <= window.to &&
        (row.kind === "episode"
          ? sonarr && row.airDateUtc.slice(0, 10) === row.day
          : radarr) &&
        (window.includeUnmonitored || row.monitored === true) &&
        (!query.monitoring ||
          query.monitoring ===
            (row.monitored === null
              ? "unknown"
              : row.monitored
                ? "monitored"
                : "unmonitored")) &&
        (!query.fileState ||
          query.fileState ===
            (row.hasFile === null
              ? "unknown"
              : row.hasFile
                ? "reported"
                : "none")) &&
        (!query.eventKind ||
          query.eventKind === row.kind ||
          (row.kind === "movie-release" &&
            query.eventKind === row.releaseKind)),
    )
  )
    return false;
  const stats = out.statistics;
  if (!stats) return true;
  const sum = (values: Record<string, number>) =>
    Object.values(values).reduce((a, b) => a + b, 0);
  return (
    stats.coverage === out.state &&
    stats.sourceEvents.sonarr === (sonarr ? stats.kinds.episode : null) &&
    stats.sourceEvents.radarr ===
      (radarr
        ? stats.kinds.theatricalOn +
          stats.kinds.digitalOn +
          stats.kinds.physicalOn
        : null) &&
    (sonarr || stats.kinds.episode === 0) &&
    (radarr ||
      stats.kinds.theatricalOn +
        stats.kinds.digitalOn +
        stats.kinds.physicalOn ===
        0) &&
    [
      sum(stats.kinds),
      sum(stats.monitoring),
      sum(stats.fileState),
      stats.days.reduce((a, b) => a + b.count, 0),
    ].every((n) => n === out.totalMatches) &&
    stats.days.every(
      (d, i) =>
        d.day >= window.from &&
        d.day <= window.to &&
        (i === 0 || stats.days[i - 1]!.day < d.day),
    ) &&
    (query.monitoring === undefined ||
      stats.monitoring[query.monitoring] === out.totalMatches) &&
    (query.fileState === undefined ||
      stats.fileState[query.fileState] === out.totalMatches) &&
    (query.eventKind === undefined ||
      (query.eventKind === "movie-release"
        ? stats.kinds.theatricalOn +
          stats.kinds.digitalOn +
          stats.kinds.physicalOn
        : stats.kinds[query.eventKind]) === out.totalMatches)
  );
}
/** A full window with internal source-scoped identities, only when both reads succeeded. */
export function privateMixedAgendaExportEntries(
  input: Input,
  sonarr: Observation<PrivateSonarrCalendarRow>,
  radarr: Observation<Movie>,
) {
  const { sonarrOk, radarrOk, events, identities } = collectPrivateMixedAgenda(
    input,
    sonarr,
    radarr,
  );
  if (!sonarrOk || !radarrOk) return null;
  const entries = [];
  const used = new Set<string>();
  for (const event of events) {
    const identity = identities.get(event);
    if (identity === undefined || used.has(event.kind + ":" + identity))
      return null;
    used.add(event.kind + ":" + identity);
    entries.push({ event, identity });
  }
  return entries;
}

/** Internal one-source input for cross-instance grouping. Canonical keys never
 * leave the grouping projection. Existing pair and iCal contracts stay intact. */
export type GroupedCalendarSourceObservation =
  | { kind: "sonarr"; observation: Observation<PrivateSonarrCalendarRow> }
  | { kind: "radarr"; observation: Observation<Movie> };
export function collectPrivateAgendaSourceEvents(
  input: Input,
  source: GroupedCalendarSourceObservation,
) {
  const absent = { state: "unavailable" } as const;
  const out =
    source.kind === "sonarr"
      ? collectPrivateMixedAgenda(input, source.observation, absent)
      : collectPrivateMixedAgenda(input, absent, source.observation);
  const observed = source.kind === "sonarr" ? out.sonarrOk : out.radarrOk;
  return observed
    ? {
        state: "observed" as const,
        candidates: out.events.map((event) => ({
          event,
          canonical: out.canonical.get(event),
        })),
      }
    : absent;
}
