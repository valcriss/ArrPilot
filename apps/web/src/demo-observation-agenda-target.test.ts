import {
  demoInboxItemKey,
  projectDemoObservationInbox,
  type DemoCalendar,
} from "@arrpilot/core";
import { expect, test } from "vitest";
import { resolveDemoObservationAgendaTarget } from "./demo-observation-agenda-target";

const east = {
  source: "sonarr-east",
  mediaId: 21,
  nativeEpisodeId: 102,
  title: "L’Archive",
  monitored: true,
  hasFile: false,
  announcedOn: "2026-12-13",
  broadcastAt: "2026-12-13T20:30:00Z",
  previousSchedule: {
    date: "2026-12-12",
    dateOrigin: "reported",
    broadcastAt: null,
  },
} satisfies DemoCalendar["events"][number]["copies"][number];
const west = { ...east, source: "sonarr-west" };
const calendar: DemoCalendar = {
  asOf: "2026-12-10",
  sources: [
    { id: east.source, kind: "sonarr", status: "available" },
    { id: west.source, kind: "sonarr", status: "available" },
  ],
  comparisonSources: [east.source, west.source],
  events: [
    {
      id: "broadcast:two-copies",
      kind: "broadcast",
      date: east.announcedOn,
      season: 1,
      episode: 2,
      copies: [east, west],
    },
  ],
};
function view(calendar: DemoCalendar, generation = 1) {
  return {
    csrf: "",
    calendar,
    history: null,
    marks: new Map(
      projectDemoObservationInbox(calendar, {
        includeUnmonitored: true,
      }).items.map((item) => [
        demoInboxItemKey(item),
        { id: `${generation}/${item.source}`, read: false },
      ]),
    ),
  };
}
test("a fresh observation focuses on just its exact copy of a shared event", () => {
  const result = resolveDemoObservationAgendaTarget(
    view(calendar),
    "1/sonarr-east",
  );
  expect(result).toEqual({
    date: east.announcedOn,
    kind: "broadcast",
    season: 1,
    episode: 2,
    copy: east,
  });
  expect(JSON.stringify(result)).not.toContain(west.source);
});

test("rejects access loss, older identifiers and indistinguishable destinations rather than choosing a fallback", () => {
  const revoked: DemoCalendar = {
    ...calendar,
    sources: calendar.sources.slice(1),
    comparisonSources: [west.source],
    events: [{ ...calendar.events[0]!, copies: [west] }],
  };
  expect(
    resolveDemoObservationAgendaTarget(view(revoked), "1/sonarr-east"),
  ).toBeNull();
  expect(
    resolveDemoObservationAgendaTarget(view(calendar, 2), "1/sonarr-east"),
  ).toBeNull();
  const duplicate: DemoCalendar = {
    ...calendar,
    events: [
      ...calendar.events,
      { ...calendar.events[0]!, id: "broadcast:duplicate", copies: [east] },
    ],
  };
  expect(
    resolveDemoObservationAgendaTarget(view(duplicate), "1/sonarr-east"),
  ).toBeNull();
});
