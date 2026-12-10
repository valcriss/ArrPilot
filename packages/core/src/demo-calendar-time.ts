import { isDay } from "./demo-missing-films.js";

export const demoCalendarTimeZones = [
  "Europe/Paris",
  "UTC",
  "America/Los_Angeles",
] as const;
export type DemoCalendarTimeZone = (typeof demoCalendarTimeZones)[number];

const timestamp =
  /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,7}))?(?:Z|\+00:00)$/u;

/** Only an explicit UTC timestamp is evidence of an hour. ISO dates and
 * naive local times are not promoted to midnight or assigned a timezone. */
export function normalizeDemoBroadcastInstant(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = timestamp.exec(value);
  if (!match || match[0] !== value || !isDay(match[1])) return null;
  const [, day, time, fraction = ""] = match;
  const millis = fraction.slice(0, 3).padEnd(3, "0");
  return `${day}T${time}.${millis}Z`;
}

export function isDemoBroadcastInstant(value: unknown): value is string {
  return (
    typeof value === "string" && normalizeDemoBroadcastInstant(value) === value
  );
}

export function demoBroadcastFormatter(
  locale: "fr-FR" | "en-GB",
  timeZone: DemoCalendarTimeZone,
): Intl.DateTimeFormat {
  // The numeric offset also disambiguates the repeated hour at the end of DST.
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
    hourCycle: "h23",
  });
}
