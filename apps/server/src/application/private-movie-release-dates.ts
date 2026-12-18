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
