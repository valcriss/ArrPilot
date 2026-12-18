import { expect, test } from "vitest";
import {
  privateSonarrCalendarPath,
  privateSonarrCalendarWindow,
  projectPrivateSonarrCalendar,
} from "./private-sonarr-calendar.js";

const days = { from: "2026-03-29", to: "2026-03-29" };
test("accepts only a valid bounded UTC period with explicit inclusion flags", () => {
  const endpoint = privateSonarrCalendarPath(days);
  expect(endpoint).not.toBeNull();
  const url = new URL(endpoint!, "https://example.test");
  expect(url.pathname).toBe("/api/v3/calendar");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    start: "2026-03-29T00:00:00.000Z",
    end: "2026-03-29T23:59:59.999Z",
    includeSeries: "true",
    unmonitored: "false",
  });
  expect(
    privateSonarrCalendarPath({ ...days, includeUnmonitored: true }),
  ).toContain("unmonitored=true");
  for (const invalid of [
    { ...days, to: "2026-02-28" },
    { ...days, to: "2026-04-29" },
    { ...days, from: "2026-02-30" },
    { ...days, from: "2026-03-29&x=1" },
    { ...days, url: "https://example.test/" },
  ])
    expect(privateSonarrCalendarPath(invalid)).toBeNull();
});
const episode = {
  seriesId: 7,
  seasonNumber: 1,
  episodeNumber: 1,
  title: "L’épisode",
  airDateUtc: "2026-03-29T03:00:00+02:00",
  monitored: true,
  hasFile: false,
  series: {
    id: 7,
    title: "Série fictive",
    monitored: true,
    path: "/not-shared",
  },
  overview: "not-shared",
};

test("uses UTC boundaries, preserves observation flags, and strips IDs and metadata", () => {
  const window = privateSonarrCalendarWindow.parse(days);
  const raw = [
    episode,
    {
      ...episode,
      episodeNumber: 2,
      airDateUtc: "2026-03-29T00:59:59.999+01:00",
    },
    {
      ...episode,
      episodeNumber: 3,
      airDateUtc: "2026-03-29T23:59:59.999Z",
      hasFile: undefined,
      title: undefined,
    },
    { ...episode, episodeNumber: 4, airDateUtc: "2026-03-30T00:00:00Z" },
    {
      ...episode,
      episodeNumber: 5,
      series: { ...episode.series, monitored: false },
    },
  ];
  expect(projectPrivateSonarrCalendar(raw, window)).toEqual([
    {
      seriesTitle: "Série fictive",
      seasonNumber: 1,
      episodeNumber: 1,
      episodeTitle: "L’épisode",
      airDateUtc: "2026-03-29T01:00:00.000Z",
      monitored: true,
      hasFile: false,
    },
    {
      seriesTitle: "Série fictive",
      seasonNumber: 1,
      episodeNumber: 3,
      episodeTitle: null,
      airDateUtc: "2026-03-29T23:59:59.999Z",
      monitored: true,
      hasFile: null,
    },
  ]);
  expect(
    projectPrivateSonarrCalendar(raw, {
      ...window,
      includeUnmonitored: true,
    })?.[1],
  ).toMatchObject({ episodeNumber: 5, monitored: false });
});

test("distinguishes no events from malformed, oversized or ambiguous observations", () => {
  const window = privateSonarrCalendarWindow.parse(days);
  expect(projectPrivateSonarrCalendar([], window)).toEqual([]);
  expect(projectPrivateSonarrCalendar([episode, episode], window)).toBeNull();
  expect(
    projectPrivateSonarrCalendar([{ ...episode, seriesId: 8 }], window),
  ).toBeNull();
  expect(
    projectPrivateSonarrCalendar(
      [{ ...episode, airDateUtc: "2026-03-29" }],
      window,
    ),
  ).toBeNull();
  expect(
    projectPrivateSonarrCalendar(
      Array.from({ length: 513 }, (_, i) => ({ ...episode, episodeNumber: i })),
      window,
    ),
  ).toBeNull();
});
