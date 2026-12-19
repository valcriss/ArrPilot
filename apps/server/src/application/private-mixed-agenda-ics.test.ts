import { expect, test } from "vitest";
import { serializePrivateMixedAgendaIcs } from "./private-mixed-agenda-ics.js";
import {
  privateMixedAgendaExportEntries,
  privateMixedAgendaInput,
  projectPrivateMixedAgenda,
} from "./private-mixed-agenda.js";
import { projectPrivateSonarrCalendar } from "./private-sonarr-calendar.js";

const input = privateMixedAgendaInput.parse({
  window: { from: "2026-03-28", to: "2026-04-04" },
});
const sources = {
  sonarr: "sonarr-draft-fixture",
  radarr: "radarr-draft-fixture",
};
const generatedAt = new Date("2026-03-28T07:15:00Z");
function rows(day: string, title: string) {
  const values = projectPrivateSonarrCalendar(
    [
      {
        seriesId: 7,
        seasonNumber: 1,
        episodeNumber: 4,
        title: "L'épisode",
        airDateUtc: day,
        monitored: true,
        hasFile: false,
        series: { id: 7, title, monitored: true },
      },
    ],
    input.window,
  );
  if (!values) throw new Error("Missing observation");
  return values;
}

const release = {
  id: 41,
  title: "Film fictif",
  year: 2026,
  hasFile: false,
  monitored: true,
  releaseDates: { digitalOn: "2026-03-29", physicalOn: "2026-04-04" },
};
function observed<T>(value: T) {
  return { state: "observed", rows: value } as const;
}

test("exports an entire filtered window without leaking identities or inventing a Radarr time", () => {
  const series = observed(
    rows("2026-03-29T04:30:00+02:00", "É".repeat(75) + "\r\nATTENDEE:x,y;z"),
  );
  const movies = observed(
    Array.from({ length: 22 }, (_, i) => ({ ...release, id: release.id + i })),
  );
  const entries = privateMixedAgendaExportEntries(
    { ...input, page: 2, fileState: "none" },
    series,
    movies,
  );
  if (!entries) throw new Error("Missing export");
  expect(entries).toHaveLength(45);
  const bytes = serializePrivateMixedAgendaIcs(entries, sources, generatedAt);
  expect(bytes).toContain("DTSTART:20260329T023000Z");
  expect(bytes).toContain("DTSTART;VALUE=DATE:20260329");
  expect(bytes).toContain("DTSTAMP:20260328T071500Z");
  expect(bytes).not.toContain("\r\nATTENDEE:");
  expect(bytes).not.toContain(sources.sonarr);
  expect(bytes).not.toContain(sources.radarr);
  expect(bytes.replace(/\r\n /gu, "")).toContain("\\nATTENDEE:x\\,y\\;z");
  expect(
    bytes
      .split("\r\n")
      .every((line) => new TextEncoder().encode(line).length <= 75),
  ).toBe(true);
  expect(
    JSON.stringify(projectPrivateMixedAgenda(input, series, movies)),
  ).not.toContain('"identity"');
});

test("exports only the requested event kind and still refuses a partial source", () => {
  const series = observed(rows("2026-03-29T04:30:00+02:00", "Episode"));
  const movies = observed(
    Array.from({ length: 22 }, (_, i) => ({ ...release, id: release.id + i })),
  );
  const query = privateMixedAgendaInput.parse({
    ...input,
    eventKind: "digitalOn",
  });
  const entries = privateMixedAgendaExportEntries(query, series, movies);
  if (!entries) throw new Error("Missing export");
  expect(entries).toHaveLength(22);
  expect(
    entries.every(
      ({ event }) =>
        event.kind === "movie-release" && event.releaseKind === "digitalOn",
    ),
  ).toBe(true);
  expect(
    serializePrivateMixedAgendaIcs(entries, sources, generatedAt),
  ).not.toContain("DTSTART:");
  expect(
    privateMixedAgendaExportEntries(query, { state: "unavailable" }, movies),
  ).toBeNull();
});

test("keeps stable opaque UIDs on rescheduling and refuses partial or ambiguous source data", () => {
  function calendar(when: string, title: string) {
    const entries = privateMixedAgendaExportEntries(
      input,
      observed(rows(when, title)),
      observed([release]),
    );
    if (!entries) throw new Error("Missing export");
    return serializePrivateMixedAgendaIcs(entries, sources, generatedAt);
  }
  const uids = (ics: string) =>
    ics.replace(/\r\n /gu, "").match(/UID:[a-f0-9]{64}@arrpilot\.invalid/gu);
  const first = uids(calendar("2026-03-29T02:30:00Z", "Avant"));
  expect(new Set(first).size).toBe(3);
  expect(uids(calendar("2026-03-30T02:00:00Z", "Après"))?.sort()).toEqual(
    first?.sort(),
  );
  expect(
    privateMixedAgendaExportEntries(
      input,
      { state: "unavailable" },
      observed([release]),
    ),
  ).toBeNull();
  expect(
    privateMixedAgendaExportEntries(
      input,
      observed([]),
      observed([release, release]),
    ),
  ).toBeNull();
  const missingIdentity = {
    title: release.title,
    year: release.year,
    monitored: release.monitored,
    hasFile: release.hasFile,
    releaseDates: release.releaseDates,
  };
  expect(
    privateMixedAgendaExportEntries(
      input,
      observed([]),
      observed([missingIdentity]),
    ),
  ).toBeNull();
});
