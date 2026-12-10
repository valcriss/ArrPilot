import {
  detectDemoCalendarFiles,
  shownDemoCalendarFiles,
  type DemoCalendarFileAppearance,
} from "./demo-calendar-file-appearances.js";
import { isDemoBroadcastInstant } from "./demo-calendar-time.js";
import { maxDemoEpisodesPerSource } from "./demo-missing-episodes.js";
import { isDay, type DemoFilmReleaseEvidence } from "./demo-missing-films.js";
import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoLibraryResult,
} from "./demo-library.js";
import {
  isDemoFinaleType,
  demoSeasonFileStates,
  projectDemoSeasonFiles,
  type DemoCalendarMilestone,
  type DemoFinaleType,
  type DemoSeasonFileState,
} from "./demo-season-milestones.js";
import { indexDemoWorks, type DemoWorkCopy } from "./demo-library-identity.js";

export const demoCalendarPath = "/api/v1/demo/library/calendar";
export const demoCalendarKinds = [
  "broadcast",
  "theatrical",
  "digital",
  "physical",
  "release-unknown",
] as const;
export const demoCalendarSourceStates = [
  "available",
  "partial",
  "unavailable",
] as const;
export const maxDemoCalendarEvents =
  maxDemoSources * Math.max(maxDemoEpisodesPerSource, 20 * 3);
export type DemoCalendarKind = (typeof demoCalendarKinds)[number];
export type DemoCalendarSource = {
  id: string;
  kind: "sonarr" | "radarr";
  status: (typeof demoCalendarSourceStates)[number];
};
export const demoScheduleDateOrigins = ["reported", "utc-day"] as const;
export type DemoCalendarPreviousSchedule = {
  date: string;
  dateOrigin: (typeof demoScheduleDateOrigins)[number];
  broadcastAt: string | null;
};
export type DemoCalendarCopy = {
  source: string;
  mediaId: number;
  title: string;
  monitored: boolean;
  hasFile: boolean;
  announcedOn: string | null;
  broadcastAt: string | null;
  previousSchedule?: DemoCalendarPreviousSchedule;
  nativeEpisodeId?: number;
  seasonPremiere?: true;
  finaleType?: DemoFinaleType;
  seasonFiles?: DemoSeasonFileState;
};
export type DemoCalendarEvent = {
  id: string;
  kind: DemoCalendarKind;
  date: string | null;
  season: number | null;
  episode: number | null;
  copies: DemoCalendarCopy[];
};
export type DemoCalendar = {
  asOf: string;
  sources: DemoCalendarSource[];
  events: DemoCalendarEvent[];
  newFiles?: DemoCalendarFileAppearance[];
  comparisonSources?: string[];
};
export type DemoCalendarFilter = {
  source?: string | undefined;
  seriesId?: number | undefined;
  kind?: DemoCalendarKind | undefined;
  milestone?: DemoCalendarMilestone | undefined;
  from?: string | undefined;
  to?: string | undefined;
  includeUnmonitored?: boolean | undefined;
};

const releaseFields = [
  ["theatrical", "theatricalOn"],
  ["digital", "digitalOn"],
  ["physical", "physicalOn"],
] as const satisfies readonly [
  DemoCalendarKind,
  keyof DemoFilmReleaseEvidence,
][];

function order(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

// Input is the already-authorized local observation, not an unrestricted index.
export function projectDemoCalendar(
  library: DemoLibraryResult,
  evidence: readonly DemoWorkCopy[],
  asOf: string,
): DemoCalendar {
  const sources: DemoCalendarSource[] = library.sources.map(
    ({ id, kind, status }) => ({ id, kind, status }),
  );
  const bySource = new Map(sources.map((source) => [source.id, source]));
  const copies = evidence.filter(
    ({ source, kind }) =>
      bySource.get(source)?.status === "available" &&
      bySource.get(source)?.kind === kind,
  );
  const canonical = new Map<DemoWorkCopy, string>();
  for (const { identity, copies: group } of indexDemoWorks(copies).works) {
    // Do not collapse two conflicting native copies within a single source.
    if (new Set(group.map(({ source }) => source)).size !== group.length)
      continue;
    for (const copy of group) {
      canonical.set(copy, "work:" + identity.service + ":" + identity.id);
    }
  }

  const events = new Map<string, DemoCalendarEvent>();
  for (const copy of copies) {
    const { source, media } = copy;
    const localId = "copy:" + source + ":" + media.id;
    function append(
      kind: DemoCalendarKind,
      date: string | null,
      hasFile: boolean,
      monitored: boolean,
      season: number | null = null,
      episode: number | null = null,
      announcedOn: string | null = null,
      broadcastAt: string | null = null,
      milestones: Pick<
        DemoCalendarCopy,
        "seasonPremiere" | "finaleType" | "seasonFiles" | "nativeEpisodeId"
      > = {},
    ) {
      // Only a known date and an unambiguous work can match other instances.
      const identity =
        date === null ? localId : (canonical.get(copy) ?? localId);
      const id = [
        identity,
        kind,
        date ?? "undated",
        ...(season !== null ? [season, episode] : []),
      ].join(":");
      const row = {
        source,
        mediaId: media.id,
        title: media.title,
        monitored,
        hasFile,
        announcedOn,
        broadcastAt,
        ...milestones,
      };
      const prior = events.get(id);
      if (prior) prior.copies.push(row);
      else events.set(id, { id, kind, date, season, episode, copies: [row] });
    }
    if (copy.kind === "sonarr") {
      if (copy.episodeEvidence === undefined) {
        const observed = bySource.get(source);
        if (observed) observed.status = "partial";
        continue;
      }
      const states = projectDemoSeasonFiles(copy.episodeEvidence);
      for (const episode of copy.episodeEvidence) {
        const announcedOn = isDay(episode.announcedOn)
          ? episode.announcedOn
          : null;
        const broadcastAt = isDemoBroadcastInstant(episode.broadcastAt)
          ? episode.broadcastAt
          : null;
        const date =
          announcedOn ??
          (broadcastAt === null
            ? isDay(episode.airedOn)
              ? episode.airedOn
              : null
            : broadcastAt.slice(0, 10));
        const finaleType =
          episode.season > 0 && isDemoFinaleType(episode.finaleType)
            ? episode.finaleType
            : undefined;
        append(
          "broadcast",
          date,
          episode.hasFile,
          media.monitored && episode.monitored,
          episode.season,
          episode.episode,
          announcedOn,
          broadcastAt,
          {
            ...(integer(episode.nativeId, 1)
              ? { nativeEpisodeId: episode.nativeId }
              : {}),
            ...(episode.season > 0 && episode.episode === 1
              ? { seasonPremiere: true }
              : {}),
            ...(finaleType === undefined ? {} : { finaleType }),
            ...(finaleType === "season" || finaleType === "series"
              ? { seasonFiles: states.get(episode.season) ?? "unconfirmed" }
              : {}),
          },
        );
      }
    } else {
      let dated = false;
      for (const [kind, field] of releaseFields) {
        const date = copy.releaseEvidence?.[field];
        if (!isDay(date)) continue;
        dated = true;
        append(kind, date, copy.media.hasFile, media.monitored);
      }
      if (!dated)
        append("release-unknown", null, copy.media.hasFile, media.monitored);
    }
  }
  return {
    asOf,
    sources: sources.sort((a, b) => order(a.id, b.id)),
    events: [...events.values()]
      .map((event) => ({
        ...event,
        copies: event.copies.sort((a, b) => order(a.source, b.source)),
      }))
      .sort(
        (a, b) =>
          order(a.date ?? "\uffff", b.date ?? "\uffff") || order(a.id, b.id),
      ),
  };
}

function scheduleChanged(
  prior: DemoCalendarPreviousSchedule,
  current: DemoCalendarPreviousSchedule,
): boolean {
  return (
    (prior.dateOrigin === "reported" &&
      current.dateOrigin === "reported" &&
      prior.date !== current.date) ||
    (prior.broadcastAt !== null &&
      current.broadcastAt !== null &&
      prior.broadcastAt !== current.broadcastAt)
  );
}

function observedSchedule(
  date: string,
  announcedOn: string | null,
  broadcastAt: string | null,
): DemoCalendarPreviousSchedule {
  return {
    date,
    dateOrigin:
      announcedOn === null && broadcastAt !== null ? "utc-day" : "reported",
    broadcastAt,
  };
}

function nativeScheduleKey(event: DemoCalendarEvent, copy: DemoCalendarCopy) {
  return [
    copy.source,
    copy.mediaId,
    event.kind,
    event.season,
    event.episode,
  ].join(":");
}

function schedules(report: DemoCalendar) {
  const available = new Set(
    report.sources
      .filter(({ status }) => status === "available")
      .map(({ id }) => id),
  );
  const byCopy = new Map<string, DemoCalendarPreviousSchedule | null>();
  for (const event of report.events) {
    for (const copy of event.copies) {
      if (!available.has(copy.source)) continue;
      const key = nativeScheduleKey(event, copy);
      // Any ambiguity, even an extra undated row, invalidates the match.
      byCopy.set(
        key,
        byCopy.has(key) || event.date === null
          ? null
          : observedSchedule(event.date, copy.announcedOn, copy.broadcastAt),
      );
    }
  }
  return byCopy;
}

/** Compare two consecutive, already-scoped observations, never a last-known value. */
export function annotateDemoCalendarChanges(
  previous: DemoCalendar,
  current: DemoCalendar,
): DemoCalendar {
  const before = schedules(previous);
  const after = schedules(current);
  const newFiles = detectDemoCalendarFiles(previous, current);
  const updated: DemoCalendar = {
    ...current,
    events: current.events.map((event) => ({
      ...event,
      copies: event.copies.map((copy) => {
        const fresh = { ...copy };
        delete fresh.previousSchedule;
        const key = nativeScheduleKey(event, copy);
        const prior = before.get(key);
        const next = after.get(key);
        return prior && next && scheduleChanged(prior, next)
          ? { ...fresh, previousSchedule: prior }
          : fresh;
      }),
    })),
  };
  if (newFiles.length === 0) delete updated.newFiles;
  else updated.newFiles = newFiles;
  return updated;
}

export function isDemoCalendarRange(from?: string, to?: string): boolean {
  return (
    (from === undefined || isDay(from)) &&
    (to === undefined || isDay(to)) &&
    (from === undefined || to === undefined || from <= to)
  );
}

type CalendarSeries = {
  source: string;
  mediaId: number;
  title: string;
  monitored: boolean;
};

/** A native series number is meaningful only on its own Sonarr instance.
 * Reject conflicting labels for the same pair rather than choosing a row. */
export function listDemoCalendarSeries(report: DemoCalendar): CalendarSeries[] {
  const available = new Set(
    report.sources
      .filter(({ kind, status }) => kind === "sonarr" && status === "available")
      .map(({ id }) => id),
  );
  const options = new Map<string, CalendarSeries | null>();
  for (const event of report.events) {
    if (event.kind !== "broadcast") continue;
    for (const { source, mediaId, title, monitored } of event.copies) {
      if (!available.has(source)) continue;
      const key = source + ":" + mediaId;
      const existing = options.get(key);
      if (existing?.title === title) existing.monitored ||= monitored;
      else
        options.set(
          key,
          existing === undefined ? { source, mediaId, title, monitored } : null,
        );
    }
  }
  return [...options.values()]
    .flatMap((value) => (value === null ? [] : [value]))
    .sort(
      (a, b) =>
        order(a.title, b.title) ||
        order(a.source, b.source) ||
        a.mediaId - b.mediaId,
    );
}

export function filterDemoCalendar(
  report: DemoCalendar,
  {
    source,
    kind,
    seriesId,
    milestone,
    from,
    to,
    includeUnmonitored,
  }: DemoCalendarFilter = {},
): DemoCalendar {
  if (
    seriesId !== undefined &&
    (source === undefined ||
      !integer(seriesId, 1, 2_147_483_647) ||
      (kind !== undefined && kind !== "broadcast"))
  )
    return { asOf: report.asOf, sources: [], events: [] };
  const knownSeries =
    seriesId === undefined ||
    listDemoCalendarSeries(report).some(
      (option) => option.source === source && option.mediaId === seriesId,
    );
  const sources = report.sources.filter(
    (row) =>
      (source === undefined || row.id === source) &&
      (seriesId === undefined ||
        (row.kind === "sonarr" &&
          (knownSeries || row.status !== "available"))) &&
      (milestone === undefined || row.kind === "sonarr") &&
      (kind === undefined ||
        row.kind === (kind === "broadcast" ? "sonarr" : "radarr")),
  );
  const selection: DemoCalendar = {
    asOf: report.asOf,
    sources,
    events: report.events.flatMap((event) => {
      if (
        (kind !== undefined && event.kind !== kind) ||
        (seriesId !== undefined &&
          (!knownSeries || event.kind !== "broadcast")) ||
        (from !== undefined && (event.date === null || event.date < from)) ||
        (to !== undefined && (event.date === null || event.date > to))
      )
        return [];
      const copies = event.copies.filter(
        (copy) =>
          (source === undefined || copy.source === source) &&
          (seriesId === undefined || copy.mediaId === seriesId) &&
          (includeUnmonitored === true || copy.monitored) &&
          (milestone === undefined ||
            (milestone === "premiere"
              ? copy.seasonPremiere === true
              : copy.finaleType === milestone)),
      );
      return copies.length === 0 ? [] : [{ ...event, copies }];
    }),
  };
  const matching = shownDemoCalendarFiles(report.newFiles ?? [], selection);
  if (matching.length > 0) selection.newFiles = matching;
  const visible = new Set(
    sources.filter(({ status }) => status === "available").map(({ id }) => id),
  );
  const comparable = report.comparisonSources?.filter((id) => visible.has(id));
  if (comparable?.length) selection.comparisonSources = comparable;
  return selection;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
): value is T {
  return options.some((item) => item === value);
}

function integer(
  value: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function readDemoCalendar(value: unknown): DemoCalendar | null {
  if (
    !record(value) ||
    !isDay(value.asOf) ||
    !Array.isArray(value.sources) ||
    value.sources.length > maxDemoSources ||
    !Array.isArray(value.events) ||
    value.events.length > maxDemoCalendarEvents
  )
    return null;

  const sources = new Map<string, DemoCalendarSource>();
  for (const raw of value.sources as unknown[]) {
    if (!record(raw)) return null;
    const { id, kind, status } = raw;
    if (
      typeof id !== "string" ||
      !demoSourceIdPattern.test(id) ||
      sources.has(id) ||
      (kind !== "sonarr" && kind !== "radarr") ||
      !oneOf(status, demoCalendarSourceStates)
    )
      return null;
    sources.set(id, { id, kind, status });
  }
  const events: DemoCalendarEvent[] = [];
  const ids = new Set<string>();
  for (const raw of value.events as unknown[]) {
    if (!record(raw)) return null;
    const { id, kind, date, season, episode } = raw;
    if (
      typeof id !== "string" ||
      !/^[a-z0-9:-]{1,140}$/u.test(id) ||
      ids.has(id) ||
      !oneOf(kind, demoCalendarKinds) ||
      (date !== null && !isDay(date)) ||
      (kind === "release-unknown" && date !== null) ||
      (kind !== "broadcast" && kind !== "release-unknown" && date === null) ||
      (kind === "broadcast"
        ? !integer(season, 0, 9999) || !integer(episode, 1, 9999)
        : season !== null || episode !== null) ||
      !Array.isArray(raw.copies) ||
      raw.copies.length < 1 ||
      raw.copies.length > maxDemoSources
    )
      return null;
    const used = new Set<string>();
    const copies: DemoCalendarCopy[] = [];
    for (const row of raw.copies as unknown[]) {
      if (!record(row)) return null;
      const {
        source,
        mediaId,
        title,
        monitored,
        hasFile,
        announcedOn,
        broadcastAt,
        previousSchedule,
        nativeEpisodeId,
        seasonPremiere,
        finaleType,
        seasonFiles,
      } = row;
      if (
        typeof source !== "string" ||
        used.has(source) ||
        !integer(mediaId, 1) ||
        (nativeEpisodeId !== undefined &&
          (kind !== "broadcast" || !integer(nativeEpisodeId, 1))) ||
        typeof title !== "string" ||
        title.length < 1 ||
        title.length > 160 ||
        typeof monitored !== "boolean" ||
        typeof hasFile !== "boolean" ||
        (announcedOn !== null && !isDay(announcedOn)) ||
        (broadcastAt !== null && !isDemoBroadcastInstant(broadcastAt)) ||
        (kind !== "broadcast" &&
          (announcedOn !== null || broadcastAt !== null)) ||
        (announcedOn !== null && announcedOn !== date) ||
        (announcedOn === null &&
          broadcastAt !== null &&
          broadcastAt.slice(0, 10) !== date)
      )
        return null;
      const scope = sources.get(source);
      if (
        scope === undefined ||
        scope.status === "unavailable" ||
        scope.kind !== (kind === "broadcast" ? "sonarr" : "radarr")
      )
        return null;
      const regularEpisode =
        kind === "broadcast" && typeof season === "number" && season > 0;
      if (
        (seasonPremiere !== undefined &&
          (!regularEpisode || episode !== 1 || seasonPremiere !== true)) ||
        (finaleType !== undefined &&
          (!regularEpisode || !isDemoFinaleType(finaleType))) ||
        (finaleType === "season" || finaleType === "series"
          ? !oneOf(seasonFiles, demoSeasonFileStates)
          : seasonFiles !== undefined)
      )
        return null;
      let previous: DemoCalendarPreviousSchedule | undefined;
      if (previousSchedule !== undefined) {
        if (
          date === null ||
          scope.status !== "available" ||
          !record(previousSchedule) ||
          !isDay(previousSchedule.date) ||
          !oneOf(previousSchedule.dateOrigin, demoScheduleDateOrigins) ||
          (previousSchedule.dateOrigin === "utc-day" &&
            (!isDemoBroadcastInstant(previousSchedule.broadcastAt) ||
              previousSchedule.broadcastAt.slice(0, 10) !==
                previousSchedule.date)) ||
          (previousSchedule.broadcastAt !== null &&
            (kind !== "broadcast" ||
              !isDemoBroadcastInstant(previousSchedule.broadcastAt)))
        )
          return null;
        previous = {
          date: previousSchedule.date,
          dateOrigin: previousSchedule.dateOrigin,
          broadcastAt: previousSchedule.broadcastAt,
        };
        if (
          !scheduleChanged(
            previous,
            observedSchedule(date, announcedOn, broadcastAt),
          )
        )
          return null;
      }
      used.add(source);
      copies.push({
        source,
        mediaId,
        title,
        monitored,
        hasFile,
        announcedOn,
        broadcastAt,
        ...(previous === undefined ? {} : { previousSchedule: previous }),
        ...(integer(nativeEpisodeId, 1) ? { nativeEpisodeId } : {}),
        ...(seasonPremiere === true ? { seasonPremiere } : {}),
        ...(isDemoFinaleType(finaleType) ? { finaleType } : {}),
        ...(oneOf(seasonFiles, demoSeasonFileStates) ? { seasonFiles } : {}),
      });
    }
    ids.add(id);
    // Already checked the conditional coordinate shape above.
    events.push({
      id,
      kind,
      date,
      season: typeof season === "number" ? season : null,
      episode: typeof episode === "number" ? episode : null,
      copies,
    });
  }
  const result: DemoCalendar = {
    asOf: value.asOf,
    sources: [...sources.values()],
    events,
  };
  if (value.comparisonSources !== undefined) {
    if (
      !Array.isArray(value.comparisonSources) ||
      value.comparisonSources.length < 1 ||
      value.comparisonSources.length > maxDemoSources
    )
      return null;
    const ids = new Set<string>();
    for (const id of value.comparisonSources as unknown[]) {
      if (
        typeof id !== "string" ||
        ids.has(id) ||
        sources.get(id)?.status !== "available"
      )
        return null;
      ids.add(id);
    }
    result.comparisonSources = [...ids];
  }
  if (value.newFiles !== undefined) {
    if (
      !Array.isArray(value.newFiles) ||
      value.newFiles.length < 1 ||
      value.newFiles.length > maxDemoCalendarEvents
    )
      return null;
    const seen = new Set<string>();
    const rows: DemoCalendarFileAppearance[] = [];
    for (const raw of value.newFiles as unknown[]) {
      if (!record(raw)) return null;
      const { source, kind, mediaId, title, season, episode, nativeEpisodeId } =
        raw;
      if (
        typeof source !== "string" ||
        sources.get(source)?.status !== "available" ||
        (kind !== "episode" && kind !== "film") ||
        !integer(mediaId, 1) ||
        typeof title !== "string" ||
        title.length < 1 ||
        title.length > 160 ||
        (kind === "episode"
          ? !integer(season, 0, 9999) ||
            !integer(episode, 1, 9999) ||
            !integer(nativeEpisodeId, 1)
          : season !== null || episode !== null || nativeEpisodeId !== null)
      )
        return null;
      const id = [source, kind, mediaId, season, episode, nativeEpisodeId].join(
        ":",
      );
      if (seen.has(id)) return null;
      seen.add(id);
      rows.push({
        source,
        kind,
        mediaId,
        title,
        nativeEpisodeId:
          typeof nativeEpisodeId === "number" ? nativeEpisodeId : null,
        season: typeof season === "number" ? season : null,
        episode: typeof episode === "number" ? episode : null,
      });
    }
    const matching = shownDemoCalendarFiles(rows, result);
    if (matching.length !== rows.length) return null;
    result.newFiles = matching;
  }
  return result;
}
