import { expect, test } from "vitest";
import {
  projectDemoMonitoringHistory,
  projectDemoMonitoringUndo,
  readDemoMonitoringHistory,
  readDemoMonitoringUndo,
  type DemoMonitoringHistoryEvent,
} from "./demo-monitoring-history.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

const source = "sonarr-east";
const media = { id: 21, title: "Test", year: 2020, monitored: false };
const snapshot: DemoSeriesSnapshot = {
  library: {
    sources: [
      {
        id: source,
        kind: "sonarr",
        status: "available",
        library: { series: [media] },
      },
    ],
  },
  copies: [{ source, kind: "sonarr", media }],
};
const asOf = "2026-12-12T12:00:00.000Z";
const event: DemoMonitoringHistoryEvent = {
  id: "mh-test-entry",
  kind: "series",
  source,
  nativeId: media.id,
  title: media.title,
  year: media.year,
  actor: "operator",
  channel: "web",
  changedAt: "2026-11-12T12:00:00.001Z",
  before: true,
  after: false,
};
const request = { eventId: event.id };
const preview = {
  state: "preview",
  eventId: event.id,
  observedMonitored: false,
  simulatedMonitored: true,
};

test("current authorization filters history and refusals do not identify hidden events", () => {
  const hidden = {
    ...event,
    id: "mh-secret",
    source: "sonarr-hidden",
    title: "Hidden",
  };
  const future = {
    ...event,
    id: "mh-tomorrow",
    changedAt: "2026-12-13T12:00:00.000Z",
  };
  const journal = [hidden, future, event];
  expect(projectDemoMonitoringHistory(snapshot, journal, asOf)).toEqual({
    asOf,
    events: [event],
  });
  const denied = { ...snapshot, library: { sources: [] } };
  expect(projectDemoMonitoringHistory(denied, journal, asOf)).toEqual({
    asOf,
    events: [],
  });
  expect(projectDemoMonitoringUndo(denied, journal, asOf, request)).toEqual({
    state: "unavailable",
  });
  expect(
    projectDemoMonitoringUndo(snapshot, journal, asOf, { eventId: hidden.id }),
  ).toEqual({ state: "unavailable" });
  expect(
    projectDemoMonitoringUndo(snapshot, journal, asOf, {
      eventId: "mh-unknown",
    }),
  ).toEqual({ state: "unavailable" });
  expect(projectDemoMonitoringHistory(snapshot, journal, "today")).toBeNull();
  expect(
    projectDemoMonitoringHistory(snapshot, [event, event], asOf),
  ).toBeNull();
  expect(
    projectDemoMonitoringHistory(snapshot, Array(25).fill(event), asOf),
  ).toBeNull();
});

test("preview rechecks exact identity, changed flag, new events and the expiry boundary", () => {
  expect(projectDemoMonitoringUndo(snapshot, [event], asOf, request)).toEqual(
    preview,
  );
  expect(readDemoMonitoringUndo(preview, request)).toEqual(preview);
  expect(
    projectDemoMonitoringUndo(
      snapshot,
      [event],
      "2026-12-12T12:00:00.001Z",
      request,
    ),
  ).toEqual({ state: "expired" });
  const sameFlagNewer = {
    ...event,
    id: "mh-newer",
    changedAt: "2026-12-11T00:00:00.000Z",
  };
  expect(
    projectDemoMonitoringUndo(snapshot, [event, sameFlagNewer], asOf, request),
  ).toEqual({ state: "conflict" });
  const changed = { ...media, monitored: true };
  const updated: DemoSeriesSnapshot = {
    library: {
      sources: [
        {
          id: source,
          kind: "sonarr",
          status: "available",
          library: { series: [changed] },
        },
      ],
    },
    copies: [{ source, kind: "sonarr", media: changed }],
  };
  expect(projectDemoMonitoringUndo(updated, [event], asOf, request)).toEqual({
    state: "conflict",
  });
  const offline: DemoSeriesSnapshot = {
    library: {
      sources: [{ id: source, kind: "sonarr", status: "unavailable" }],
    },
    copies: [],
  };
  for (const observed of [offline, { ...snapshot, copies: [] }])
    expect(projectDemoMonitoringUndo(observed, [event], asOf, request)).toEqual(
      { state: "no-observation" },
    );
  expect(
    projectDemoMonitoringUndo(
      snapshot,
      [{ ...event, title: "Homonym" }],
      asOf,
      request,
    ),
  ).toEqual({ state: "no-observation" });
  expect(snapshot.copies[0]?.media.monitored).toBe(false);
});

test("validates bounded history, immutable dates, safe actor and exact undo receipt", () => {
  expect(readDemoMonitoringHistory({ asOf, events: [event] })).toEqual({
    asOf,
    events: [event],
  });
  for (const bad of [
    null,
    {},
    { asOf },
    { asOf: "2026-12-12", events: [] },
    { asOf, events: {} },
    { asOf, events: Array(25).fill(event) },
    { asOf, events: [event, event] },
  ])
    expect(readDemoMonitoringHistory(bad)).toBeNull();
  for (const invalid of [
    null,
    "info",
    { ...event, id: 8 },
    { ...event, id: "other" },
    { ...event, kind: "other" },
    { ...event, source: false },
    { ...event, source: "bad space" },
    { ...event, nativeId: "21" },
    { ...event, nativeId: 2.5 },
    { ...event, nativeId: 0 },
    { ...event, title: 7 },
    { ...event, title: "" },
    { ...event, title: "a".repeat(161) },
    { ...event, year: "2020" },
    { ...event, year: 2011.5 },
    { ...event, year: 1899 },
    { ...event, year: 2201 },
    { ...event, actor: "Me" },
    { ...event, channel: "remote" },
    { ...event, changedAt: asOf.replace(".000Z", "") },
    { ...event, changedAt: "2026-12-13T00:00:00.000Z" },
    { ...event, before: null },
    { ...event, after: null },
    { ...event, after: true },
  ])
    expect(readDemoMonitoringHistory({ asOf, events: [invalid] })).toBeNull();
  for (const state of ["unavailable", "no-observation", "expired", "conflict"])
    expect(readDemoMonitoringUndo({ state }, request)).toEqual({ state });
  for (const invalid of [
    undefined,
    null,
    {},
    { state: "unavailable", title: "leak" },
    { state: "preview" },
    { ...preview, eventId: "mh-other" },
    {
      state: "preview",
      observedMonitored: false,
      simulatedMonitored: true,
      other: 1,
    },
    { ...preview, observedMonitored: "false" },
    { state: "preview", eventId: event.id, simulatedMonitored: true, other: 1 },
    { ...preview, simulatedMonitored: false },
    { state: "preview", eventId: event.id, observedMonitored: false, other: 1 },
  ])
    expect(readDemoMonitoringUndo(invalid, request)).toBeNull();
});
