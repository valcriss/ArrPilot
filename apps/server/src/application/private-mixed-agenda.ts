import { z } from "zod";
import { maxPrivateCatalogueRows } from "./private-arr-catalogue-limits.js";
import {
  privateMovieReleaseKinds,
  type PrivateMovieReleaseDates,
} from "./private-movie-release-dates.js";
import {
  maxPrivateSonarrCalendarRows,
  privateSonarrCalendarIdentity,
  privateSonarrCalendarWindow,
  type PrivateSonarrCalendarRow,
} from "./private-sonarr-calendar.js";

const pageSize = 20;
const maxPage = Math.ceil(
  (maxPrivateSonarrCalendarRows + maxPrivateCatalogueRows * 3) / pageSize,
);

export const privateMixedAgendaInput = z.strictObject({
  window: privateSonarrCalendarWindow,
  fileState: z.literal(["reported", "none", "unknown"]).optional(),
  eventKind: z
    .enum(["episode", "movie-release", ...privateMovieReleaseKinds])
    .optional(),
  page: z.int().min(1).max(maxPage).default(1),
});
type Input = z.infer<typeof privateMixedAgendaInput>;

const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const privateMixedAgendaRequest = privateMixedAgendaInput
  .extend({
    sonarrSource: sourceId,
    radarrSource: sourceId,
  })
  .refine(({ sonarrSource, radarrSource }) => sonarrSource !== radarrSource);

const day = z.string().regex(/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u);
const sourceState = z.enum(["observed", "unavailable"]);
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
});

type Observation<Row> =
  { state: "observed"; rows: readonly Row[] } | { state: "unavailable" };

type Movie = {
  id?: number;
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
  const sonarrOk =
    sonarr.state === "observed" &&
    sonarr.rows.length <= maxPrivateSonarrCalendarRows;
  const radarrOk =
    radarr.state === "observed" &&
    radarr.rows.length <= maxPrivateCatalogueRows;
  const events: (EpisodeEvent | MovieEvent)[] = [];
  const identities = new WeakMap<EpisodeEvent | MovieEvent, string>();

  if (
    sonarrOk &&
    (input.eventKind === undefined || input.eventKind === "episode")
  ) {
    for (const row of sonarr.rows) {
      const day = row.airDateUtc.slice(0, 10);
      if (
        !within(day) ||
        !matchesFile(row.hasFile) ||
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
      events.push(event);
    }
  }
  if (radarrOk && input.eventKind !== "episode") {
    for (const row of radarr.rows) {
      if (!matchesFile(row.hasFile) || (!includeUnmonitored && !row.monitored))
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
  return { sonarrOk, radarrOk, events, identities };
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
    state:
      sonarrOk && radarrOk
        ? ("observed" as const)
        : sonarrOk || radarrOk
          ? ("partial" as const)
          : ("unavailable" as const),
    sources: {
      sonarr: sonarrOk ? ("observed" as const) : ("unavailable" as const),
      radarr: radarrOk ? ("observed" as const) : ("unavailable" as const),
    },
    page: input.page,
    totalMatches: events.length,
    nextPage: end < events.length ? input.page + 1 : null,
    rows: events.slice(end - pageSize, end),
  };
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
