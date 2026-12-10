import { expect, test } from "vitest";
import { filterDemoCalendar, type DemoCalendar } from "./demo-calendar.js";
import { summarizeDemoCalendar } from "./demo-calendar-statistics.js";

const east = {
  id: "sonarr-east",
  kind: "sonarr",
  status: "available",
} as const;
const main = { id: "sonarr-main", kind: "sonarr", status: "partial" } as const;
const offline = {
  id: "sonarr-offline",
  kind: "sonarr",
  status: "unavailable",
} as const;
const copy = {
  source: east.id,
  mediaId: 21,
  monitored: true,
  hasFile: false,
  title: "L’Écho",
  broadcastAt: null,
  announcedOn: null,
};
const upcoming = {
  id: "upcoming",
  kind: "broadcast",
  date: "2026-12-10",
  season: 1,
  episode: 2,
  copies: [
    {
      ...copy,
      previousSchedule: {
        date: "2026-12-11",
        dateOrigin: "reported",
        broadcastAt: null,
      },
    },
    { ...copy, source: main.id, monitored: false },
  ],
} satisfies DemoCalendar["events"][number];
const undated = {
  ...upcoming,
  id: "undated",
  date: null,
  copies: [copy],
  episode: 3,
};
const today = { ...undated, id: "today", date: "2026-12-09", episode: 1 };
const report: DemoCalendar = {
  asOf: "2026-12-09",
  sources: [east, main, offline],
  events: [upcoming, undated, today],
};

test("counts grouped events and copies separately and reports only observed counts for partial coverage", () => {
  const full = summarizeDemoCalendar(
    filterDemoCalendar(report, { includeUnmonitored: true }),
  );
  expect(full.coverage).toBe("partial");
  expect(full.totals).toEqual({
    events: 3,
    copies: 4,
    upcomingEvents: 1,
    unknownDateEvents: 1,
    changedEvents: 1,
    changedCopies: 1,
  });
  expect(full.sources).toMatchObject([
    {
      id: east.id,
      counts: {
        copies: 3,
        upcomingCopies: 1,
        unknownDateCopies: 1,
        changedCopies: 1,
      },
    },
    {
      id: main.id,
      counts: {
        copies: 1,
        upcomingCopies: 1,
        unknownDateCopies: 0,
        changedCopies: 0,
      },
    },
    { id: offline.id, counts: null },
  ]);
  const todayOnly = summarizeDemoCalendar(
    filterDemoCalendar(report, {
      source: east.id,
      from: report.asOf,
      to: report.asOf,
    }),
  );
  expect(todayOnly).toMatchObject({
    coverage: "complete",
    totals: {
      events: 1,
      copies: 1,
      upcomingEvents: 0,
      unknownDateEvents: 0,
      changedEvents: 0,
    },
  });
  expect(summarizeDemoCalendar(filterDemoCalendar(report)).totals?.copies).toBe(
    3,
  );
  const twoChanged = summarizeDemoCalendar({
    ...report,
    events: [
      {
        ...upcoming,
        copies: [
          upcoming.copies[0]!,
          { ...upcoming.copies[0]!, source: main.id },
        ],
      },
    ],
  });
  expect(twoChanged.totals).toMatchObject({
    events: 1,
    copies: 2,
    changedEvents: 1,
    changedCopies: 2,
  });
});

test("distinguishes known empty, unavailable and no authorized sources", () => {
  expect(
    summarizeDemoCalendar(
      filterDemoCalendar(report, { source: east.id, from: "2027-01-01" }),
    ),
  ).toMatchObject({
    coverage: "complete",
    totals: { events: 0, copies: 0 },
  });
  expect(
    summarizeDemoCalendar(filterDemoCalendar(report, { source: offline.id })),
  ).toEqual({
    asOf: report.asOf,
    coverage: "unavailable",
    totals: null,
    sources: [{ ...offline, counts: null }],
  });
  expect(
    summarizeDemoCalendar(filterDemoCalendar(report, { source: "hidden" })),
  ).toEqual({
    asOf: report.asOf,
    coverage: "no-sources",
    totals: null,
    sources: [],
  });
  expect(
    summarizeDemoCalendar(filterDemoCalendar(report, { source: main.id })),
  ).toMatchObject({
    coverage: "partial",
    totals: { events: 0, copies: 0 },
  });
});
