import { expect, test } from "vitest";
import { projectDemoObservationInbox } from "./demo-observation-inbox.js";
import { readDemoCalendar, type DemoCalendar } from "./demo-calendar.js";

const east = {
  id: "sonarr-east",
  status: "available",
  kind: "sonarr",
} as const;
const down = {
  id: "radarr-west",
  status: "unavailable",
  kind: "radarr",
} as const;
const copy = {
  source: east.id,
  mediaId: 21,
  nativeEpisodeId: 102,
  title: "L’Archive",
  monitored: true,
  hasFile: true,
  announcedOn: "2026-12-13",
  broadcastAt: "2026-12-13T20:30:00.000Z",
  previousSchedule: {
    date: "2026-12-12",
    dateOrigin: "reported",
    broadcastAt: "2026-12-12T19:00:00.000Z",
  },
} satisfies DemoCalendar["events"][number]["copies"][number];
const row = {
  id: "example:broadcast",
  kind: "broadcast",
  date: "2026-12-13",
  season: 1,
  episode: 2,
  copies: [copy],
} satisfies DemoCalendar["events"][number];
const file = {
  source: east.id,
  kind: "episode",
  mediaId: 21,
  nativeEpisodeId: 102,
  title: "L’Archive",
  season: 1,
  episode: 2,
} as const;
const observed: DemoCalendar = {
  asOf: "2026-12-09",
  sources: [east, down],
  events: [row],
  comparisonSources: [east.id],
  newFiles: [file],
};

test("keeps schedule and file notices distinct and scoped under monitoring and type filters", () => {
  const view = projectDemoObservationInbox(observed);
  expect(readDemoCalendar(observed)).toEqual(observed);
  expect(view).toMatchObject({
    coverage: "partial",
    sources: [
      { id: east.id, compared: true },
      { id: down.id, compared: false },
    ],
    items: [
      { kind: "file-appeared", source: east.id },
      {
        kind: "schedule-changed",
        eventKind: "broadcast",
        source: east.id,
        before: { date: "2026-12-12", broadcastAt: "2026-12-12T19:00:00.000Z" },
        after: { date: "2026-12-13", broadcastAt: "2026-12-13T20:30:00.000Z" },
      },
    ],
  });
  const eastOnly = projectDemoObservationInbox(observed, {
    source: east.id,
    kind: "file-appeared",
  });
  expect(eastOnly.coverage).toBe("complete");
  expect(eastOnly.items).toEqual(view.items.slice(0, 1));
  expect(
    projectDemoObservationInbox(observed, { source: down.id }),
  ).toMatchObject({ coverage: "unavailable", items: [] });
  expect(projectDemoObservationInbox(observed, { source: "hidden" })).toEqual({
    coverage: "no-sources",
    sources: [],
    items: [],
  });
  const hidden = {
    ...observed,
    events: [{ ...row, copies: [{ ...copy, monitored: false }] }],
  };
  expect(projectDemoObservationInbox(hidden).items).toEqual([]);
  expect(
    projectDemoObservationInbox(hidden, { includeUnmonitored: true }).items,
  ).toEqual(view.items);
});

test("differentiates pending or unavailable from a known empty comparison and does not duplicate or choose contradictory notices", () => {
  expect(
    projectDemoObservationInbox({
      asOf: observed.asOf,
      sources: observed.sources,
      events: [],
    }),
  ).toMatchObject({ coverage: "pending", items: [] });
  expect(
    projectDemoObservationInbox({
      ...observed,
      events: [],
      sources: [east],
      newFiles: [],
    }),
  ).toMatchObject({ coverage: "complete", items: [] });
  expect(
    projectDemoObservationInbox({
      ...observed,
      events: [row, { ...row, id: "duplicate:broadcast" }],
    }).items,
  ).toHaveLength(2);
  expect(
    projectDemoObservationInbox({
      ...observed,
      events: [row, { ...row, date: "2026-12-14" }],
    }).items,
  ).toMatchObject([{ kind: "file-appeared" }]);
  for (const comparisonSources of [
    [down.id],
    [east.id, east.id],
    ["hidden"],
    [],
  ]) {
    expect(readDemoCalendar({ ...observed, comparisonSources })).toBeNull();
  }
});
