import { isDay } from "@arrpilot/core";

// These are calendar dates. Accept an ISO day or an explicit UTC timestamp
// without converting it through the server’s local timezone.
export function readReportedCalendarDay(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (isDay(value)) return value;
  const utc =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,7})?(?:Z|\+00:00)$/u.exec(
      value,
    );
  const day = utc?.[1];
  return isDay(day) ? day : undefined;
}
