import { isDay } from "@arrpilot/core";
import { z } from "zod";
import { readReportedCalendarDay } from "./reported-calendar-day.js";

const day = z.string().length(10).refine(isDay);
export const privateMovieReleaseDates = z
  .strictObject({
    theatricalOn: day.optional(),
    digitalOn: day.optional(),
    physicalOn: day.optional(),
  })
  .refine((value) =>
    [value.theatricalOn, value.digitalOn, value.physicalOn].some(
      (part) => part !== undefined,
    ),
  );

export type PrivateMovieReleaseDates = z.infer<typeof privateMovieReleaseDates>;

export const privateMovieReleaseKinds = [
  "theatricalOn",
  "digitalOn",
  "physicalOn",
] as const;
export const maxPrivateReleaseWindowDays = 366;
export const privateMovieReleaseWindow = z
  .strictObject({
    from: day,
    to: day,
    kind: z.enum(privateMovieReleaseKinds).optional(),
  })
  .refine(
    ({ from, to }) =>
      from <= to &&
      Date.parse(to) - Date.parse(from) <
        maxPrivateReleaseWindowDays * 86400000,
    { message: "Expected an ordered inclusive period of at most 366 days." },
  );

export function movieDatesInWindow(
  dates: PrivateMovieReleaseDates | undefined,
  window: z.infer<typeof privateMovieReleaseWindow>,
): { dates: PrivateMovieReleaseDates; first: string } | undefined {
  const matched: PrivateMovieReleaseDates = {};
  let first: string | undefined;
  for (const kind of privateMovieReleaseKinds) {
    const day = dates?.[kind];
    if (
      day === undefined ||
      day < window.from ||
      day > window.to ||
      (window.kind !== undefined && window.kind !== kind)
    )
      continue;
    matched[kind] = day;
    if (first === undefined || day < first) first = day;
  }
  return first === undefined ? undefined : { dates: matched, first };
}

export function projectPrivateMovieReleaseDates(
  inCinemas: unknown,
  digitalRelease: unknown,
  physicalRelease: unknown,
): PrivateMovieReleaseDates | undefined {
  const theatricalOn = readReportedCalendarDay(inCinemas);
  const digitalOn = readReportedCalendarDay(digitalRelease);
  const physicalOn = readReportedCalendarDay(physicalRelease);
  if (!theatricalOn && !digitalOn && !physicalOn) return undefined;
  return {
    ...(theatricalOn === undefined ? {} : { theatricalOn }),
    ...(digitalOn === undefined ? {} : { digitalOn }),
    ...(physicalOn === undefined ? {} : { physicalOn }),
  };
}
