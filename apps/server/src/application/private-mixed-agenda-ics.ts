import { createHash } from "node:crypto";
import type { privateMixedAgendaExportEntries } from "./private-mixed-agenda.js";

type Entries = Readonly<
  NonNullable<ReturnType<typeof privateMixedAgendaExportEntries>>
>;
const utf8 = new TextEncoder();
const releaseLabels = {
  theatricalOn: "Cinema",
  digitalOn: "Digital",
  physicalOn: "Disc",
} as const;

function fold(line: string) {
  let octets = 0;
  let output = "";
  for (const point of line) {
    const size = utf8.encode(point).length;
    if (octets + size > 75) {
      output += "\r\n ";
      octets = 1;
    }
    output += point;
    octets += size;
  }
  return output;
}

function text(value: string) {
  return value
    .replaceAll("\\", "\\\\")
    .replace(/\r\n|\r|\n/gu, "\\n")
    .replace(/[,;]/gu, "\\$&")
    .replace(/[\p{Cc}]/gu, "");
}

function utcStamp(value: string) {
  return value.slice(0, 19).replace(/[-:]/gu, "") + "Z";
}

/** One-time private export; no feed, URL, token or upstream identity in the file. */
export function serializePrivateMixedAgendaIcs(
  entries: Entries,
  sources: Readonly<{ sonarr: string; radarr: string }>,
  generatedAt: Date,
) {
  const stamp = utcStamp(generatedAt.toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ArrPilot//Private agenda//EN",
    "CALSCALE:GREGORIAN",
  ];
  for (const { event, identity } of entries) {
    const isEpisode = event.kind === "episode";
    const source = isEpisode ? sources.sonarr : sources.radarr;
    const uid =
      createHash("sha256")
        .update(
          JSON.stringify([
            "arrpilot-private-agenda-v1",
            source,
            event.kind,
            identity,
          ]),
        )
        .digest("hex") + "@arrpilot.invalid";
    const summary = isEpisode
      ? [
          event.seriesTitle,
          "S" + event.seasonNumber + "E" + event.episodeNumber,
          event.episodeTitle,
        ]
          .filter(Boolean)
          .join(" · ")
      : event.title + " · " + releaseLabels[event.releaseKind];
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + uid,
      "DTSTAMP:" + stamp,
      isEpisode
        ? "DTSTART:" + utcStamp(event.airDateUtc)
        : "DTSTART;VALUE=DATE:" + event.day.replaceAll("-", ""),
      "SUMMARY:" + text(summary),
      "CLASS:PRIVATE",
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
