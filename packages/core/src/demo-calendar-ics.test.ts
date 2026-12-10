import { expect, test } from "vitest";
import { serializeDemoCalendarIcs } from "./demo-calendar-ics.js";
import {
  filterDemoCalendar,
  type DemoCalendar,
  type DemoCalendarEvent,
} from "./demo-calendar.js";

const labels = {
  broadcast: "Diffusion",
  theatrical: "Cinéma",
  digital: "Numérique",
  physical: "Physique",
  "release-unknown": "Inconnue",
} as const;
const generatedAt = "2026-12-10T08:15:05.001Z";
const broadcast: DemoCalendarEvent = {
  id: "unused",
  kind: "broadcast",
  date: "2026-11-29",
  season: 1,
  episode: 2,
  copies: [
    {
      source: "sonarr-east",
      mediaId: 21,
      title: "L’Archive",
      monitored: true,
      hasFile: true,
      announcedOn: "2026-11-29",
      broadcastAt: "2026-11-30T00:15:00.123Z",
    },
    {
      source: "sonarr-main",
      mediaId: 32,
      title: "L’Archive",
      monitored: false,
      hasFile: false,
      announcedOn: "2026-11-29",
      broadcastAt: "2026-11-30T00:30:25.123Z",
    },
  ],
};
const film: DemoCalendarEvent = {
  id: "unused-film",
  kind: "digital",
  date: "2026-12-09",
  season: null,
  episode: null,
  copies: [
    {
      source: "radarr-main",
      mediaId: 71,
      title: "L’Écho",
      monitored: true,
      hasFile: false,
      announcedOn: null,
      broadcastAt: null,
    },
  ],
};
const report: DemoCalendar = {
  asOf: "2026-12-09",
  sources: [
    { id: "sonarr-east", kind: "sonarr", status: "available" },
    { id: "sonarr-main", kind: "sonarr", status: "available" },
    { id: "radarr-main", kind: "radarr", status: "available" },
  ],
  events: [broadcast, film, { ...broadcast, id: "undated", date: null }],
};

function unfold(text: string): string {
  return text.replaceAll("\r\n ", "");
}

function ids(text: string): string[] {
  return unfold(text)
    .split("\r\n")
    .filter((line) => line.startsWith("UID:"));
}

test("exports filtered copies as separate dated events and never fabricates an hour", () => {
  const full = serializeDemoCalendarIcs(report, generatedAt, labels)!;
  expect(full.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
  expect(full.endsWith("\r\nEND:VCALENDAR\r\n")).toBe(true);
  expect(full.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  expect(full).toContain("DTSTAMP:20261210T081505Z\r\n");
  expect(full).toContain("DTSTART:20261130T001500Z\r\n");
  expect(full).toContain("DTSTART:20261130T003025Z\r\n");
  expect(full).toContain("DTSTART;VALUE=DATE:20261209\r\n");
  expect(full).not.toMatch(
    /(?:DTEND|DURATION|ATTENDEE|METHOD|ORGANIZER|TRIGGER):/u,
  );
  expect(new Set(ids(full)).size).toBe(3);
  const scope = filterDemoCalendar(report, {
    source: "sonarr-east",
    from: "2026-11-29",
    to: "2026-11-29",
  });
  const selected = serializeDemoCalendarIcs(scope, generatedAt, labels)!;
  expect(selected.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(selected).toContain("DTSTART:20261130T001500Z\r\n");
  expect(selected).not.toContain("sonarr-main");
  expect(selected).not.toContain("radarr-main");
});

test("folds UTF-8 by octets, escapes calendar text and never emits a property from a title", () => {
  const title =
    "é🙂".repeat(32) + ", groupe; \u0000suite\\dossier:\r\nATTENDEE:untrusted";
  const sample = {
    ...report,
    events: [{ ...film, copies: [{ ...film.copies[0]!, title }] }],
  };
  const full = serializeDemoCalendarIcs(sample, generatedAt, labels)!;
  expect(full).toContain("\r\n ");
  expect(full.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/u);
  for (const physical of full.split("\r\n"))
    expect(new TextEncoder().encode(physical).length).toBeLessThanOrEqual(75);
  const line = unfold(full)
    .split("\r\n")
    .find((value) => value.startsWith("SUMMARY:"));
  expect(line).toContain("é🙂".repeat(32));
  expect(line).toContain(
    "\\, groupe\\; suite\\\\dossier:\\nATTENDEE:untrusted",
  );
  expect(
    unfold(full)
      .split("\r\n")
      .some((value) => value.startsWith("ATTENDEE:")),
  ).toBe(false);
  expect(full).not.toContain("\u0000");
});

test("keeps the UID when dates, title or precision change and skips ambiguous duplicate native evidence", () => {
  const dated = { ...report, events: [film] };
  const changed = {
    ...report,
    events: [
      {
        ...film,
        date: "2027-01-03",
        copies: [{ ...film.copies[0]!, title: "Titre corrigé" }],
      },
    ],
  };
  expect(ids(serializeDemoCalendarIcs(dated, generatedAt, labels)!)).toEqual(
    ids(serializeDemoCalendarIcs(changed, "2026-12-12T00:00:00.000Z", labels)!),
  );
  expect(
    serializeDemoCalendarIcs(
      { ...report, events: [film, film] },
      generatedAt,
      labels,
    )?.match(/BEGIN:VEVENT/g),
  ).toHaveLength(1);
  expect(
    serializeDemoCalendarIcs(
      { ...report, events: [film, ...changed.events] },
      generatedAt,
      labels,
    ),
  ).toBeNull();
  const retimed = {
    ...broadcast,
    copies: [{ ...broadcast.copies[0]!, broadcastAt: null }],
  };
  expect(
    ids(
      serializeDemoCalendarIcs(
        { ...report, events: [retimed] },
        generatedAt,
        labels,
      )!,
    ),
  ).toEqual(
    ids(
      serializeDemoCalendarIcs(
        {
          ...report,
          events: [{ ...broadcast, copies: broadcast.copies.slice(0, 1) }],
        },
        generatedAt,
        labels,
      )!,
    ),
  );
  expect(
    serializeDemoCalendarIcs({ ...report, events: [] }, generatedAt, labels),
  ).toBeNull();
  expect(serializeDemoCalendarIcs(report, "2026-12-09", labels)).toBeNull();
});
