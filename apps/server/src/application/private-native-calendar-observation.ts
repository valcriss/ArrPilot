import { z } from "zod";
import { maxVerifiedArrReadBytes } from "../network/local-verified-arr-channel.js";
import type {
  CalendarNativeObservation,
  CalendarObservationWindow,
} from "@arrpilot/database";
import {
  privateSonarrCalendarWindow,
  privateSonarrCalendarPath,
} from "./private-sonarr-calendar.js";
import { readReportedCalendarDay } from "./reported-calendar-day.js";
const id = z.int().positive().max(2147483647),
  ordinal = z.int().min(0).max(2147483647);
const optionalId = ordinal.nullish().catch(undefined);
const flag = z.boolean().nullish().catch(undefined);
const optionalTitle = z.string().max(1024).nullish().catch(undefined);
const episode = z.object({
  id,
  seriesId: id,
  tvdbId: optionalId,
  seasonNumber: ordinal,
  episodeNumber: ordinal,
  title: optionalTitle,
  airDateUtc: z.iso.datetime({ offset: true }),
  hasFile: flag,
  episodeFileId: optionalId,
  finaleType: z
    .enum(["none", "midseason", "season", "series"])
    .nullish()
    .catch(undefined),
  series: z.object({ id, title: z.string().min(1).max(1024) }),
});
const movie = z.object({
  id,
  tmdbId: id,
  title: z.string().min(1).max(1024),
  inCinemas: z.unknown().optional(),
  digitalRelease: z.unknown().optional(),
  physicalRelease: z.unknown().optional(),
  hasFile: flag,
  movieFileId: optionalId,
});
const limit = 512;
// Never request a larger body than the verified TLS channel can admit.
export const maxNativeCalendarObservationBytes = maxVerifiedArrReadBytes;
/** Admit only calendar endpoints for the two pinned native types. No caller
 * URL or arbitrary query; explicit UTC dates, include unmonitored evidence. */
export function privateNativeCalendarObservationPath(
  kind: "Sonarr" | "Radarr",
  window: CalendarObservationWindow,
) {
  const valid = privateSonarrCalendarWindow.safeParse({
    from: window.from,
    to: window.to,
    includeUnmonitored: true,
  });
  if (!valid.success) return null;
  if (kind === "Sonarr") return privateSonarrCalendarPath(valid.data);
  const { from, to } = valid.data;
  return `/api/v3/calendar?${new URLSearchParams({ start: from + "T00:00:00.000Z", end: to + "T23:59:59.999Z", unmonitored: "true" }).toString()}` as const;
}
function label(value: string, fallback: string) {
  const safe = value
    .replace(/\p{C}/gu, " ")
    .trim()
    .replace(/\s+/gu, " ")
    .slice(0, 160)
    .trim();
  return safe || fallback;
}
function fileState(
  hasFile: boolean | null | undefined,
  fileId: number | null | undefined,
) {
  if (hasFile === true && typeof fileId === "number" && fileId > 0) return true;
  if (hasFile === false && fileId === 0) return false;
  return null;
}
function within(value: string | null, window: CalendarObservationWindow) {
  return (
    value !== null &&
    value.slice(0, 10) >= window.from &&
    value.slice(0, 10) <= window.to
  );
}
/** Native CalendarController resource: keep exact local IDs, declared dates
 * and coherent file flags only. Never infer broadcast/commercial availability
 * from a date, or a file from a release/TMDB/overview/size field. */
export function projectPrivateNativeCalendarObservation(
  kind: "Sonarr" | "Radarr",
  raw: unknown,
  window: CalendarObservationWindow,
): CalendarNativeObservation[] | null {
  if (!privateNativeCalendarObservationPath(kind, window)) return null;
  const out: CalendarNativeObservation[] = [];
  const seen = new Set<number>();
  if (kind === "Sonarr") {
    const rows = z.array(episode).max(limit).safeParse(raw);
    if (!rows.success) return null;
    const seriesOrdinals = new Set<string>();
    for (const r of rows.data) {
      const identity = [r.seriesId, r.seasonNumber, r.episodeNumber].join(":");
      if (
        seen.has(r.id) ||
        seriesOrdinals.has(identity) ||
        r.seriesId !== r.series.id
      )
        return null;
      seen.add(r.id);
      seriesOrdinals.add(identity);
      const n = Date.parse(r.airDateUtc);
      if (!Number.isFinite(n)) return null;
      const airAt = new Date(n).toISOString();
      if (!within(airAt, window)) continue;
      out.push({
        mediaKind: "episode",
        nativeId: r.id,
        externalId: r.tvdbId && r.tvdbId > 0 ? r.tvdbId : null,
        seriesId: r.seriesId,
        seasonNumber: r.seasonNumber,
        episodeNumber: r.episodeNumber,
        label: label(
          r.series.title + (r.title ? " — " + r.title : ""),
          "Episode " + r.id,
        ),
        airAt,
        cinemaDate: null,
        digitalDate: null,
        physicalDate: null,
        fileState: fileState(r.hasFile, r.episodeFileId),
        finaleType: r.finaleType ?? null,
      });
    }
  } else {
    const rows = z.array(movie).max(limit).safeParse(raw);
    if (!rows.success) return null;
    for (const r of rows.data) {
      if (seen.has(r.id)) return null;
      seen.add(r.id);
      const cinemaDate = readReportedCalendarDay(r.inCinemas) ?? null,
        digitalDate = readReportedCalendarDay(r.digitalRelease) ?? null,
        physicalDate = readReportedCalendarDay(r.physicalRelease) ?? null;
      if (
        ![cinemaDate, digitalDate, physicalDate].some((d) => within(d, window))
      )
        continue;
      out.push({
        mediaKind: "movie",
        nativeId: r.id,
        externalId: r.tmdbId,
        seriesId: null,
        seasonNumber: null,
        episodeNumber: null,
        label: label(r.title, "Movie " + r.id),
        airAt: null,
        cinemaDate,
        digitalDate,
        physicalDate,
        fileState: fileState(r.hasFile, r.movieFileId),
        finaleType: null,
      });
    }
  }
  return out;
}
