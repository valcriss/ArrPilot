import { isDay } from "./demo-missing-films.js";

export const demoCalendarPeriods = [
  "today",
  "tomorrow",
  "week",
  "month",
] as const;
export type DemoCalendarPeriod = (typeof demoCalendarPeriods)[number];
export const maxDemoCalendarPeriodOffset = 120;

type Window = { from: string; to: string };

function dateOnly(date: Date): string | null {
  const value = date.toISOString().slice(0, 10);
  return isDay(value) ? value : null;
}

function advance(date: Date, days: number) {
  const moved = new Date(date.getTime());
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved;
}

/** Calculate a civil period, not a local clock timestamp. The scenario date
 * defines the origin and Monday starts the week in both UI languages. */
export function resolveDemoCalendarPeriod(
  asOf: string,
  period: DemoCalendarPeriod,
  offset = 0,
): Window | null {
  if (
    !isDay(asOf) ||
    !Number.isInteger(offset) ||
    Math.abs(offset) > maxDemoCalendarPeriodOffset
  )
    return null;
  const anchor = new Date(asOf + "T00:00:00Z");
  let start: Date;
  let end: Date;
  switch (period) {
    case "today":
    case "tomorrow":
      start = end = advance(anchor, offset + (period === "tomorrow" ? 1 : 0));
      break;
    case "week":
      start = advance(anchor, 7 * offset - ((anchor.getUTCDay() + 6) % 7));
      end = advance(start, 6);
      break;
    case "month":
      start = new Date(anchor.getTime());
      start.setUTCMonth(start.getUTCMonth() + offset, 1);
      end = new Date(start.getTime());
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      break;
  }
  const from = dateOnly(start);
  const to = dateOnly(end);
  return from === null || to === null ? null : { from, to };
}
