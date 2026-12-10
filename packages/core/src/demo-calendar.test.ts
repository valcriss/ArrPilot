import { expect, test } from "vitest";
import {
  annotateDemoCalendarChanges,
  filterDemoCalendar,
  isDemoCalendarRange,
  listDemoCalendarSeries,
  projectDemoCalendar,
  readDemoCalendar,
  type DemoCalendar,
} from "./demo-calendar.js";
import { summarizeDemoCalendar } from "./demo-calendar-statistics.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoLibraryResult } from "./demo-library.js";

const film = {
  id: 21,
  title: "L’Écho",
  monitored: true,
  year: 2020,
  hasFile: true,
};
const series = { id: 21, title: "Latitude", monitored: true, year: 2020 };
const library: DemoLibraryResult = {
  sources: [
    {
      id: "radarr-east",
      kind: "radarr",
      status: "available",
      library: { movies: [film] },
    },
    {
      id: "radarr-main",
      kind: "radarr",
      status: "available",
      library: { movies: [film] },
    },
    {
      id: "sonarr-east",
      kind: "sonarr",
      status: "available",
      library: { series: [series] },
    },
    {
      id: "sonarr-main",
      kind: "sonarr",
      status: "available",
      library: { series: [series] },
    },
    { id: "sonarr-offline", kind: "sonarr", status: "unavailable" },
  ],
};
const eastDate = { theatricalOn: "2026-03-29", digitalOn: "2026-03-29" };
const mainDate = { theatricalOn: "2026-03-29", digitalOn: "2026-03-30" };
const observation: DemoWorkCopy[] = [
  {
    kind: "radarr",
    source: "radarr-east",
    media: film,
    canonicalId: 55,
    releaseEvidence: eastDate,
  },
  {
    kind: "radarr",
    source: "radarr-main",
    media: { ...film, monitored: false, hasFile: false },
    canonicalId: 55,
    releaseEvidence: mainDate,
  },
  {
    kind: "sonarr",
    source: "sonarr-east",
    media: series,
    canonicalId: 55,
    episodeEvidence: [
      {
        nativeId: 1,
        season: 1,
        episode: 1,
        airedOn: "2026-03-29",
        monitored: true,
        hasFile: true,
      },
      { nativeId: 2, season: 1, episode: 2, monitored: false, hasFile: false },
    ],
  },
  { kind: "sonarr", source: "sonarr-main", media: series, canonicalId: 55 },
  {
    kind: "radarr",
    source: "hidden",
    media: { ...film, title: "Not visible" },
    canonicalId: 55,
  },
  {
    kind: "sonarr",
    source: "sonarr-offline",
    media: { ...series, title: "Not visible" },
  },
];

test("combines only an exact work, date and event type; keeps per-source evidence", () => {
  const result = projectDemoCalendar(library, observation, "2026-03-29");
  expect(readDemoCalendar(result)).toEqual(result);
  expect(result.events).toHaveLength(5);
  expect(result.events.find(({ kind }) => kind === "theatrical")).toMatchObject(
    {
      date: "2026-03-29",
      copies: [
        { source: "radarr-east", monitored: true, hasFile: true },
        { source: "radarr-main", monitored: false, hasFile: false },
      ],
    },
  );
  const digital = result.events.filter(({ kind }) => kind === "digital");
  expect(digital.map(({ date }) => date)).toEqual(["2026-03-29", "2026-03-30"]);
  expect(digital.every(({ copies }) => copies.length === 1)).toBe(true);
  expect(result.events.at(-1)).toMatchObject({
    date: null,
    kind: "broadcast",
    episode: 2,
  });
  expect(result.sources).toContainEqual({
    id: "sonarr-main",
    kind: "sonarr",
    status: "partial",
  });
  expect(result.sources).toContainEqual({
    id: "sonarr-offline",
    kind: "sonarr",
    status: "unavailable",
  });
  expect(JSON.stringify(result)).not.toContain("Not visible");
  expect(
    projectDemoCalendar(library, [...observation].reverse(), "2026-03-29"),
  ).toEqual(result);
});

test("scopes copies, preserves uncertainty and filters inclusive calendar days", () => {
  const report = projectDemoCalendar(library, observation, "2026-03-29");
  expect(filterDemoCalendar(report).events).toHaveLength(3);
  const sameDay = filterDemoCalendar(report, {
    from: "2026-03-29",
    to: "2026-03-29",
    includeUnmonitored: true,
  });
  expect(sameDay.events).toHaveLength(3);
  const hidden = filterDemoCalendar(report, { source: "hidden" });
  expect(hidden).toEqual({ asOf: "2026-03-29", sources: [], events: [] });
  const main = filterDemoCalendar(report, {
    source: "radarr-main",
    kind: "theatrical",
    includeUnmonitored: true,
  });
  expect(main.events[0]?.copies.map(({ source }) => source)).toEqual([
    "radarr-main",
  ]);
  expect(
    filterDemoCalendar(report, { kind: "broadcast" }).sources.every(
      ({ kind }) => kind === "sonarr",
    ),
  ).toBe(true);
  expect(isDemoCalendarRange("2026-03-29", "2026-03-29")).toBe(true);
  expect(isDemoCalendarRange("2026-02-29")).toBe(false);
  expect(isDemoCalendarRange("2026-03-30", "2026-03-29")).toBe(false);
});

test("does not collapse an ambiguous local identity or emit an unproven date", () => {
  const ambiguous = projectDemoCalendar(
    library,
    [
      ...observation,
      {
        kind: "radarr",
        source: "radarr-east",
        media: { ...film, id: 22 },
        canonicalId: 55,
        releaseEvidence: eastDate,
      },
      {
        kind: "radarr",
        source: "radarr-east",
        media: { ...film, id: 23 },
        releaseEvidence: { theatricalOn: "2026-02-30" },
      },
    ],
    "2026-03-29",
  );
  expect(
    ambiguous.events.filter(({ kind }) => kind === "theatrical"),
  ).toHaveLength(3);
  expect(
    ambiguous.events.find(({ kind }) => kind === "release-unknown"),
  ).toMatchObject({ date: null });
});

test("rejects malformed, crossed and unavailable source references in the Web response", () => {
  const result = projectDemoCalendar(library, observation, "2026-03-29");
  const row = result.events[0]!;
  const copy = row.copies[0]!;
  expect(readDemoCalendar({ ...result, asOf: "2026-02-30" })).toBeNull();
  expect(readDemoCalendar({ ...result, events: [row, row] })).toBeNull();
  expect(
    readDemoCalendar({ ...result, events: [{ ...row, copies: [copy, copy] }] }),
  ).toBeNull();
  for (const source of ["hidden", "sonarr-offline", "radarr-east"]) {
    const broadcast = result.events.find(({ kind }) => kind === "broadcast")!;
    expect(
      readDemoCalendar({
        ...result,
        events: [{ ...broadcast, copies: [{ ...copy, source }] }],
      }),
    ).toBeNull();
  }
});

test("keeps divergent broadcast times per authorized copy without changing the announced day", () => {
  const copies: DemoWorkCopy[] = [
    {
      kind: "sonarr",
      source: "sonarr-east",
      media: series,
      canonicalId: 55,
      episodeEvidence: [
        {
          nativeId: 1,
          season: 1,
          episode: 1,
          monitored: true,
          hasFile: true,
          announcedOn: "2026-11-29",
          broadcastAt: "2026-11-30T00:15:00.000Z",
        },
        {
          nativeId: 2,
          season: 1,
          episode: 2,
          monitored: true,
          hasFile: false,
          broadcastAt: "2026-11-30T23:59:59.000Z",
        },
      ],
    },
    {
      kind: "sonarr",
      source: "sonarr-main",
      media: series,
      canonicalId: 55,
      episodeEvidence: [
        {
          nativeId: 1,
          season: 1,
          episode: 1,
          monitored: true,
          hasFile: false,
          announcedOn: "2026-11-29",
          broadcastAt: "2026-11-30T00:20:00.000Z",
        },
      ],
    },
  ];
  const result = projectDemoCalendar(library, copies, "2026-11-30");
  expect(readDemoCalendar(result)).toEqual(result);
  expect(result.events).toMatchObject([
    {
      date: "2026-11-29",
      episode: 1,
      copies: [
        {
          source: "sonarr-east",
          announcedOn: "2026-11-29",
          broadcastAt: "2026-11-30T00:15:00.000Z",
        },
        {
          source: "sonarr-main",
          announcedOn: "2026-11-29",
          broadcastAt: "2026-11-30T00:20:00.000Z",
        },
      ],
    },
    {
      date: "2026-11-30",
      episode: 2,
      copies: [
        {
          source: "sonarr-east",
          announcedOn: null,
          broadcastAt: "2026-11-30T23:59:59.000Z",
        },
      ],
    },
  ]);
  const from = filterDemoCalendar(result, {
    source: "sonarr-east",
    from: "2026-11-30",
  });
  expect(from.events.map(({ episode }) => episode)).toEqual([2]);
  const tampered = structuredClone(result);
  tampered.events[1]!.copies[0]!.broadcastAt = "2026-12-01T00:00:00.000Z";
  expect(readDemoCalendar(tampered)).toBeNull();
});

function broadcast(
  date: string | null,
  instant: string | null,
  status: DemoCalendar["sources"][number]["status"] = "available",
): DemoCalendar {
  return {
    asOf: "2026-12-09",
    sources: [{ id: "sonarr-east", kind: "sonarr", status }],
    events: [
      {
        id: "copy:sonarr-east:21:broadcast:" + (date ?? "undated") + ":1:1",
        kind: "broadcast",
        date,
        season: 1,
        episode: 1,
        copies: [
          {
            source: "sonarr-east",
            mediaId: 21,
            title: "L’Écho",
            monitored: true,
            hasFile: false,
            announcedOn: date,
            broadcastAt: instant,
          },
        ],
      },
    ],
  };
}

test("calendar changes correlate the exact native copy, not its grouped event ID", () => {
  const prior = broadcast("2026-12-09", "2026-12-09T12:00:00.000Z");
  const clockOnly = broadcast("2026-12-09", "2026-12-09T13:00:00.000Z");
  const dayOnly = broadcast("2026-12-10", null);
  const empty = { ...prior, events: [] };
  for (const later of [clockOnly, dayOnly]) {
    const changed = annotateDemoCalendarChanges(prior, later);
    expect(changed.events[0]?.copies[0]?.previousSchedule).toEqual({
      date: "2026-12-09",
      dateOrigin: "reported",
      broadcastAt: "2026-12-09T12:00:00.000Z",
    });
    expect(readDemoCalendar(changed)).toEqual(changed);
    expect(
      filterDemoCalendar(changed, { source: "sonarr-main" }).events,
    ).toEqual([]);
    expect(annotateDemoCalendarChanges(later, changed)).toEqual(later);
    expect(annotateDemoCalendarChanges(empty, later)).toEqual(later);
    expect(annotateDemoCalendarChanges(prior, empty)).toEqual(empty);
  }
  expect(annotateDemoCalendarChanges(prior, clockOnly).events[0]?.date).toEqual(
    "2026-12-09",
  );
  for (const previous of [
    broadcast(null, null),
    broadcast("2026-12-09", null),
    broadcast("2026-12-09", "2026-12-09T12:00:00.000Z", "partial"),
    { ...prior, sources: [] },
    { ...prior, events: [...prior.events, ...prior.events] },
    {
      ...prior,
      events: prior.events.map((event) => ({ ...event, season: 2 })),
    },
  ]) {
    expect(annotateDemoCalendarChanges(previous, clockOnly)).toEqual(clockOnly);
  }
  const midnight = "2026-12-10T00:15:00.000Z";
  const announced = broadcast("2026-12-09", midnight);
  const fallback = broadcast("2026-12-10", midnight);
  fallback.events[0]!.copies[0]!.announcedOn = null;
  expect(annotateDemoCalendarChanges(announced, fallback)).toEqual(fallback);
  expect(annotateDemoCalendarChanges(fallback, announced)).toEqual(announced);
  const timedGone = broadcast("2026-12-09", null);
  expect(annotateDemoCalendarChanges(prior, timedGone)).toEqual(timedGone);
  const partial = broadcast("2026-12-10", null, "partial");
  expect(annotateDemoCalendarChanges(prior, partial)).toEqual(partial);
});

test("calendar parser rejects unchanged or unconfirmed schedule claims", () => {
  const later = broadcast("2026-12-09", "2026-12-09T13:00:00.000Z");
  for (const previousSchedule of [
    {
      dateOrigin: "reported",
      date: "2026-12-09",
      broadcastAt: "2026-12-09T13:00:00.000Z",
    },
    { dateOrigin: "reported", date: "2026-12-09", broadcastAt: null },
    { dateOrigin: "reported", date: "2026-02-31", broadcastAt: null },
    {
      dateOrigin: "reported",
      date: "2026-12-10",
      broadcastAt: "2026-12-10T12:05:00+01:00",
    },
  ]) {
    const claimed = {
      ...later,
      events: later.events.map((event) => ({
        ...event,
        copies: event.copies.map((copy) => ({ ...copy, previousSchedule })),
      })),
    };
    expect(readDemoCalendar(claimed)).toBeNull();
  }
});

test("milestones are matched by authorized copy, with no inference from the last episode", () => {
  const first = {
    nativeId: 1,
    season: 1,
    episode: 1,
    airedOn: "2026-03-26",
    monitored: true,
    hasFile: true,
  };
  const last = { ...first, nativeId: 2, episode: 2, airedOn: "2026-03-27" };
  const report = projectDemoCalendar(
    library,
    [
      {
        kind: "sonarr",
        source: "sonarr-main",
        media: series,
        canonicalId: 55,
        episodeEvidence: [
          first,
          { ...last, finaleType: "season", hasFile: false },
        ],
      },
      {
        kind: "sonarr",
        source: "sonarr-east",
        media: series,
        canonicalId: 55,
        episodeEvidence: [first, last, { ...first, nativeId: 3, season: 0 }],
      },
    ],
    "2026-03-29",
  );
  expect(readDemoCalendar(report)).toEqual(report);
  const premieres = filterDemoCalendar(report, { milestone: "premiere" });
  expect(premieres.events).toHaveLength(1);
  expect(premieres.events[0]?.copies.map(({ source }) => source)).toEqual([
    "sonarr-east",
    "sonarr-main",
  ]);
  const finales = filterDemoCalendar(report, { milestone: "season" });
  expect(finales.events).toHaveLength(1);
  expect(finales.events[0]?.copies).toMatchObject([
    {
      source: "sonarr-main",
      finaleType: "season",
      seasonFiles: "missing",
      hasFile: false,
    },
  ]);
  expect(
    filterDemoCalendar(report, { source: "sonarr-east", milestone: "season" })
      .events,
  ).toEqual([]);
  expect(
    filterDemoCalendar(report, { kind: "digital", milestone: "season" }).events,
  ).toEqual([]);

  const event = finales.events[0]!;
  for (const override of [
    { finaleType: undefined },
    { finaleType: "midseason" },
    { seasonPremiere: true },
    { seasonFiles: undefined },
  ]) {
    expect(
      readDemoCalendar({
        ...report,
        events: [{ ...event, copies: [{ ...event.copies[0], ...override }] }],
      }),
    ).toBeNull();
  }
});

test("an agenda series is selected by source and native number, never a film or another copy", () => {
  const snapshot = projectDemoCalendar(library, observation, "2026-03-29");
  expect(listDemoCalendarSeries(snapshot)).toContainEqual({
    source: "sonarr-east",
    mediaId: 21,
    title: "Latitude",
    monitored: true,
  });
  const result = filterDemoCalendar(snapshot, {
    source: "sonarr-east",
    seriesId: 21,
  });
  expect(result.events).toHaveLength(1);
  expect(result.events[0]?.copies.map(({ source }) => source)).toEqual([
    "sonarr-east",
  ]);
  expect(result.events[0]?.kind).toBe("broadcast");
  const emptyRange = filterDemoCalendar(snapshot, {
    source: "sonarr-east",
    seriesId: 21,
    from: "2026-03-30",
  });
  expect(summarizeDemoCalendar(emptyRange)).toMatchObject({
    coverage: "complete",
    totals: { events: 0 },
  });
  const unavailable = filterDemoCalendar(snapshot, {
    source: "sonarr-offline",
    seriesId: 21,
  });
  expect(summarizeDemoCalendar(unavailable)).toMatchObject({
    coverage: "unavailable",
    totals: null,
  });
  for (const selection of [
    { seriesId: 21 },
    { source: "sonarr-east", seriesId: 0 },
    { source: "sonarr-east", seriesId: 99 },
    { source: "radarr-east", seriesId: 21 },
    { source: "sonarr-east", seriesId: 21, kind: "digital" as const },
  ])
    expect(filterDemoCalendar(snapshot, selection)).toEqual({
      asOf: snapshot.asOf,
      sources: [],
      events: [],
    });
});

test("conflicting titles for one native series omit its option and refuse selection", () => {
  const snapshot = projectDemoCalendar(library, observation, "2026-03-29");
  const east = snapshot.events
    .flatMap(({ copies }) => copies)
    .find(({ source }) => source === "sonarr-east");
  if (east === undefined) throw new Error("Missing series fixture");
  snapshot.events.push({
    id: "conflict",
    kind: "broadcast",
    date: "2026-03-31",
    season: 1,
    episode: 3,
    copies: [{ ...east, title: "Autre titre" }],
  });
  expect(
    listDemoCalendarSeries(snapshot).some(
      ({ source }) => source === "sonarr-east",
    ),
  ).toBe(false);
  expect(
    filterDemoCalendar(snapshot, { source: "sonarr-east", seriesId: 21 }),
  ).toEqual({
    asOf: snapshot.asOf,
    sources: [],
    events: [],
  });
});
