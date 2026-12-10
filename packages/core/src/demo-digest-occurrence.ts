import { readDemoDigestPreference } from "./demo-digest-preference.js";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const fixtureClockMin = Date.UTC(2000, 0, 1);
const fixtureClockMax = Date.UTC(2100, 0, 1);

function civilMinute(formatter: Intl.DateTimeFormat, at: number) {
  const values = new Map(
    formatter.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
  );
  return Date.UTC(
    values.get("year")!,
    values.get("month")! - 1,
    values.get("day")!,
    values.get("hour")!,
    values.get("minute")!,
  );
}

function earliestInstant(formatter: Intl.DateTimeFormat, civil: number) {
  // For the three fixture zones and modern dates, offsets either side of
  // a transition last well over six hours. Sampling both sides finds them
  // without scanning minute by minute or assuming a one-hour correction.
  const offsets = new Set<number>();
  for (let i = -36; i <= 36; i += 6) {
    const sample = civil + i * hour;
    offsets.add(civilMinute(formatter, sample) - sample);
  }
  let first = Infinity;
  for (const offset of offsets) {
    const instant = civil - offset;
    if (civilMinute(formatter, instant) === civil)
      first = Math.min(first, instant);
  }
  return first === Infinity ? null : first;
}

/** Pure display simulation: next strict occurrence, daily or on Monday at
 * the saved local hour. A skipped wall time has no candidate; a repeated
 * wall time uses only its first instant, even if the second is in the future. */
export function projectDemoDigestOccurrence(input: unknown, from: number) {
  const preference = readDemoDigestPreference(input);
  if (
    preference === null ||
    !Number.isSafeInteger(from) ||
    from < fixtureClockMin ||
    from >= fixtureClockMax
  )
    return null;
  const referenceAt = new Date(from).toISOString();
  if (preference.cadence === "off") return { referenceAt, nextAt: null };
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: preference.zone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const localMidnight = Math.floor(civilMinute(formatter, from) / day) * day;
  const [hours, minutes] = preference.time.split(":").map(Number) as [
    number,
    number,
  ];
  for (let offsetDays = 0; offsetDays <= 14; offsetDays++) {
    const date = localMidnight + offsetDays * day;
    if (preference.cadence === "weekly" && new Date(date).getUTCDay() !== 1)
      continue;
    const candidate = earliestInstant(
      formatter,
      date + hours * hour + minutes * minute,
    );
    if (candidate !== null && candidate > from)
      return { referenceAt, nextAt: new Date(candidate).toISOString() };
  }
  return { referenceAt, nextAt: null };
}
