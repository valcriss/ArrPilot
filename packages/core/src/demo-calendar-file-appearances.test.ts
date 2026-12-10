import { expect, test } from "vitest";
import {
  annotateDemoCalendarChanges,
  filterDemoCalendar,
  readDemoCalendar,
  type DemoCalendar,
} from "./demo-calendar.js";

const sources = [
  { id: "radarr-west", kind: "radarr", status: "available" },
  { id: "sonarr-east", kind: "sonarr", status: "available" },
] satisfies DemoCalendar["sources"];
function observation(hasFile: boolean): DemoCalendar {
  const film = {
    source: "radarr-west",
    mediaId: 71,
    hasFile,
    title: "L’Écho",
    monitored: true,
    announcedOn: null,
    broadcastAt: null,
  };
  return {
    asOf: "2026-12-09",
    sources,
    events: [
      {
        id: "film:theatrical",
        kind: "theatrical",
        date: "2026-11-02",
        season: null,
        episode: null,
        copies: [film],
      },
      {
        id: "film:digital",
        kind: "digital",
        date: "2026-12-11",
        season: null,
        episode: null,
        copies: [film],
      },
      {
        id: "show:broadcast",
        kind: "broadcast",
        date: null,
        season: 1,
        episode: 4,
        copies: [
          {
            ...film,
            source: "sonarr-east",
            title: "L’Archive",
            monitored: false,
            nativeEpisodeId: 301,
          },
        ],
      },
    ],
  };
}

test("compares file state once per exact source copy independently from release dates", () => {
  const before = observation(false);
  const after = observation(true);
  const result = annotateDemoCalendarChanges(before, after);
  expect(result.newFiles).toEqual([
    {
      source: "radarr-west",
      kind: "film",
      mediaId: 71,
      title: "L’Écho",
      season: null,
      episode: null,
      nativeEpisodeId: null,
    },
    {
      source: "sonarr-east",
      kind: "episode",
      mediaId: 71,
      title: "L’Archive",
      season: 1,
      episode: 4,
      nativeEpisodeId: 301,
    },
  ]);
  expect(readDemoCalendar(result)).toEqual(result);
  expect(filterDemoCalendar(result, { kind: "digital" }).newFiles).toEqual(
    result.newFiles?.slice(0, 1),
  );
  expect(
    filterDemoCalendar(result, { includeUnmonitored: true, from: "2026-12-01" })
      .newFiles,
  ).toEqual(result.newFiles?.slice(0, 1));
  expect(
    filterDemoCalendar(result, { source: "sonarr-east" }).newFiles,
  ).toBeUndefined();
  expect(
    filterDemoCalendar(result, {
      source: "sonarr-east",
      includeUnmonitored: true,
    }).newFiles,
  ).toEqual(result.newFiles?.slice(1));
  expect(annotateDemoCalendarChanges(after, result).newFiles).toBeUndefined();
  expect(annotateDemoCalendarChanges(before, before).newFiles).toBeUndefined();
  expect(
    result.events
      .flatMap(({ copies }) => copies)
      .every((copy) => copy.previousSchedule === undefined),
  ).toBe(true);
});

test("does not infer an appearance across a gap, changed identity or conflicting reads", () => {
  const before = observation(false);
  const after = observation(true);
  const filmGone = { ...before, events: before.events.slice(2) };
  const failed = {
    ...before,
    sources: before.sources.map((row) => ({
      ...row,
      status: "unavailable" as const,
    })),
    events: [],
  };
  const mismatch: DemoCalendar = {
    ...after,
    events: after.events.map((row) => ({
      ...row,
      episode: row.kind === "broadcast" ? 5 : row.episode,
      copies: row.copies.map((copy) =>
        row.kind === "digital" ? { ...copy, hasFile: false } : copy,
      ),
    })),
  };
  expect(annotateDemoCalendarChanges(failed, after).newFiles).toBeUndefined();
  expect(annotateDemoCalendarChanges(before, failed).newFiles).toBeUndefined();
  expect(annotateDemoCalendarChanges(filmGone, after).newFiles).toMatchObject([
    { kind: "episode" },
  ]);
  expect(
    annotateDemoCalendarChanges(before, mismatch).newFiles,
  ).toBeUndefined();
  const rebound: DemoCalendar = {
    ...after,
    events: after.events.map((row) =>
      row.kind === "broadcast"
        ? {
            ...row,
            copies: row.copies.map((copy) => ({
              ...copy,
              nativeEpisodeId: 302,
            })),
          }
        : row,
    ),
  };
  expect(annotateDemoCalendarChanges(before, rebound).newFiles).toMatchObject([
    { kind: "film" },
  ]);
  expect(
    annotateDemoCalendarChanges({ ...before, sources: [] }, after).newFiles,
  ).toBeUndefined();
  const actual = annotateDemoCalendarChanges(before, after).newFiles![0]!;
  for (const invalid of [
    [{ ...actual, title: "wrong title" }],
    [{ ...actual, mediaId: 72 }],
    [{ ...actual, season: 1 }],
    [{ ...actual, source: "radarr-other" }],
    [actual, actual],
  ])
    expect(readDemoCalendar({ ...after, newFiles: invalid })).toBeNull();
  expect(readDemoCalendar({ ...before, newFiles: [actual] })).toBeNull();
});
