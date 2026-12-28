export const calendarNotificationCodes = [
  "calendar-date-changed",
  "episode-file-available",
  "movie-file-available",
  "digital-date-declared",
  "finale-declared",
] as const;
export type CalendarNotificationCode =
  (typeof calendarNotificationCodes)[number];
export type CalendarNotificationChannel = "internal" | "smtp" | "webhook";
export type CalendarDateKind = "air" | "cinema" | "digital" | "physical";
export type CalendarMediaKind = "episode" | "movie";
export type CalendarFinaleType = "none" | "midseason" | "season" | "series";
export type CalendarNativeObservation = Readonly<{
  mediaKind: CalendarMediaKind;
  nativeId: number;
  externalId: number | null;
  seriesId: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  label: string;
  airAt: string | null;
  cinemaDate: string | null;
  digitalDate: string | null;
  physicalDate: string | null;
  fileState: boolean | null;
  finaleType: CalendarFinaleType | null;
}>;
export type CalendarObservationWindow = Readonly<{
  kind: "near" | "far";
  slot: number;
  from: string;
  to: string;
}>;
export type CalendarNotificationDetail = Readonly<{
  mediaKind: CalendarMediaKind;
  nativeId: number;
  seriesId: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  label: string;
  dateKind: CalendarDateKind | null;
  previousDate: string | null;
  currentDate: string | null;
}>;
export type CalendarObservationStatus = "observed" | "partial" | "unavailable";
const day = 86400000;
export const calendarPollMs = 5 * 60000;
/** Bounded near window every 5 minutes plus a rotating 29-day far window;
 * all upcoming 365 days are covered in twelve successful hourly slots.
 * UTC day boundaries, never local time or a caller-provided arbitrary URL. */
export function calendarWindowsAt(
  now: number,
): readonly CalendarObservationWindow[] {
  if (!Number.isSafeInteger(now) || now < day * 8 || now > 253370000000000)
    return [];
  const slot = Math.floor(now / calendarPollMs),
    today = Math.floor(now / day);
  const label = (d: number) => new Date(d * day).toISOString().slice(0, 10);
  const first = today + 24 + (slot % 12) * 29;
  return [
    { kind: "near", slot, from: label(today - 7), to: label(today + 23) },
    {
      kind: "far",
      slot,
      from: label(first),
      to: label(Math.min(first + 28, today + 365)),
    },
  ];
}
