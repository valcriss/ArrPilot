import { isDemoBroadcastInstant } from "./demo-calendar-time.js";
import type { DemoCalendar, DemoCalendarEvent } from "./demo-calendar.js";

const utf8 = new TextEncoder();
const exportNamespace = "5a45e374-2f7b-4ce8-9d8e-fc6383061498";

// RFC 5545 §3.1: fold before a UTF-8 code point rather than splitting it.
function fold(line: string): string {
  let octets = 0;
  let output = "";
  for (const point of line) {
    const size = utf8.encode(point).length;
    if (octets + size > 75) {
      output += "\r\n ";
      octets = 1; // The continuation space is part of the 75-octet budget.
    }
    output += point;
    octets += size;
  }
  return output;
}

// RFC 5545 §3.3.11 escaping. Strip unsupported control characters after
// representing line endings as TEXT. A title never becomes a property.
function textValue(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replace(/\r\n|\r|\n/gu, "\\n")
    .replace(/[,;]/gu, "\\$&")
    .replace(/[\p{Cc}]/gu, "");
}

function utcStamp(value: string): string {
  return value.slice(0, 19).replace(/[-:]/gu, "") + "Z";
}

function code(event: DemoCalendarEvent): string {
  if (event.season === null || event.episode === null) return "";
  return (
    "S" +
    String(event.season).padStart(2, "0") +
    "E" +
    String(event.episode).padStart(2, "0")
  );
}

function order(a: string, b: string): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

// Demo identities are stable per fixture source and native item. Export one
// event per copy so disagreeing sources never share an invented start time.
// The UUID namespace scopes these fixed synthetic fixtures across exports;
// it is neither an installation credential nor a URL.
export function serializeDemoCalendarIcs(
  report: DemoCalendar,
  generatedAt: string,
  labels: Readonly<Record<DemoCalendarEvent["kind"], string>>,
  { allowEmpty = false }: { allowEmpty?: boolean } = {},
): string | null {
  if (!isDemoBroadcastInstant(generatedAt)) return null;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ArrPilot//Demo agenda//EN",
    "CALSCALE:GREGORIAN",
  ];
  const entries = new Map<
    string,
    { start: string; summary: string; sortDay: string }
  >();
  const ambiguous = new Set<string>();
  for (const event of report.events) {
    if (event.date === null) continue;
    const episode = code(event);
    for (const copy of event.copies) {
      const uid =
        [
          exportNamespace,
          copy.source,
          copy.mediaId,
          event.kind,
          ...(episode === "" ? [] : [episode]),
        ].join(".") + "@arrpilot.invalid";
      const start =
        copy.broadcastAt === null
          ? "DTSTART;VALUE=DATE:" + event.date.replaceAll("-", "")
          : "DTSTART:" + utcStamp(copy.broadcastAt);
      const summary = [
        copy.title,
        ...(episode === "" ? [] : [episode]),
        labels[event.kind],
        copy.source,
      ].join(" · ");
      const previous = entries.get(uid);
      if (previous !== undefined) {
        // A contradictory repeat of the same native identity cannot be
        // assigned a second calendar identifier or a preferred time.
        if (previous.start !== start || previous.summary !== summary)
          ambiguous.add(uid);
      } else {
        entries.set(uid, { start, summary, sortDay: event.date });
      }
    }
  }

  const sorted = [...entries]
    .filter(([uid]) => !ambiguous.has(uid))
    .sort(([a, x], [b, y]) => order(x.sortDay, y.sortDay) || order(a, b));
  if (sorted.length === 0 && (!allowEmpty || entries.size > 0)) return null;
  const dtstamp = "DTSTAMP:" + utcStamp(generatedAt);
  for (const [uid, { start, summary }] of sorted) {
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + uid,
      dtstamp,
      start,
      "SUMMARY:" + textValue(summary),
      "CLASS:PRIVATE",
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
