import { expect, test } from "vitest";
import {
  matchesPrivateSeasonCalendar,
  privateSeasonCalendarQuery,
  privateWebSeasonCalendarQuery,
  privateSeasonCalendarOutput,
  projectPrivateSeasonCalendar,
} from "./private-season-calendar.js";
import {
  projectPrivateSonarrEpisodes,
  privateSonarrDeclaredFinale,
} from "./private-sonarr-episodes.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const episodeRef = "eps_" + "a".repeat(43);
const now = Date.parse("2027-01-03T10:00:00Z");
function raw(
  seasonNumber: number,
  episodeNumber: number,
  more: Record<string, unknown> = {},
) {
  return {
    id: seasonNumber * 100 + episodeNumber + 1,
    seriesId: 21,
    seasonNumber,
    episodeNumber,
    title: "Test",
    monitored: true,
    hasFile: true,
    ...more,
  };
}
function project(rows: unknown[], query: Record<string, unknown>) {
  const parsed = privateSeasonCalendarQuery.parse({
    source,
    episodeRef,
    ...query,
  });
  const episodes = projectPrivateSonarrEpisodes(21, rows)!;
  const result = projectPrivateSeasonCalendar(episodes, parsed, now);
  expect(privateSeasonCalendarOutput.safeParse(result).success).toBe(true);
  expect(matchesPrivateSeasonCalendar(result, parsed)).toBe(true);
  if (result.state !== "observed")
    throw new Error("expected observed projection");
  return result;
}

test("schedule preserves exact UTC, date-only and unknown dates; source finale metadata never leaks into legacy output", () => {
  const rows = [
    raw(0, 1, { airDate: "2027-01-03" }),
    raw(1, 1, {
      airDateUtc: "2027-01-03T12:00:00+02:00",
      finaleType: "midseason",
    }),
    raw(1, 2, { airDate: "2027-01-02", monitored: false }),
    raw(1, 3, { finaleType: "season" }),
    raw(1, 4, { finaleType: "unexpected" }),
  ];
  const episodes = projectPrivateSonarrEpisodes(21, rows)!;
  expect(episodes[1]).not.toHaveProperty("finaleType");
  expect(privateSonarrDeclaredFinale(episodes[1]!)).toBe("midseason");
  expect(privateSonarrDeclaredFinale(episodes[4]!)).toBeNull();
  const result = project(rows, { mode: "schedule", season: 1 });
  expect(result.totalMatches).toBe(4);
  expect(result.rows).toMatchObject([
    {
      episodeNumber: 1,
      airDateUtc: "2027-01-03T10:00:00.000Z",
      premiere: "series-episode-one",
      timing: "upcoming-declared-time",
      declaredFinale: "midseason",
    },
    {
      episodeNumber: 2,
      airDateUtc: null,
      airDate: "2027-01-02",
      timing: "past-declared-day",
      episodeMonitored: false,
    },
    {
      episodeNumber: 3,
      airDateUtc: null,
      airDate: null,
      timing: "unknown",
      declaredFinale: "season",
    },
    { episodeNumber: 4, declaredFinale: null },
  ]);
  expect(project(rows, { mode: "schedule", season: 0 }).rows).toMatchObject([
    { premiere: null, timing: "today-declared-day" },
  ]);
});

test("upcoming seasons keep unmonitored and unknown candidates distinct, never infer from a later episode", () => {
  const rows = [
    raw(1, 1, { airDateUtc: "2027-01-03T09:00:00Z" }),
    raw(2, 1, { airDate: "2027-01-03", monitored: false }),
    raw(3, 1, { airDate: "2027-01-04", monitored: null }),
    raw(4, 1),
    raw(5, 2, { airDate: "2027-01-04" }),
    raw(0, 1, { airDate: "2027-01-04" }),
  ];
  const window = { from: "2027-01-03", to: "2027-01-04" };
  const onlyMonitored = project(rows, { mode: "upcoming", window });
  expect(onlyMonitored).toMatchObject({
    totalMatches: 0,
    counts: { candidates: 4, excluded: 2, unknown: 2 },
  });
  const all = project(rows, {
    mode: "upcoming",
    window: { ...window, includeUnmonitored: true },
  });
  expect(all.rows).toMatchObject([
    {
      seasonNumber: 2,
      episodeMonitored: false,
      timing: "today-declared-day",
      premiere: "season-episode-one",
    },
    { seasonNumber: 3, episodeMonitored: null },
  ]);
  expect(all.counts).toEqual({ candidates: 4, excluded: 1, unknown: 1 });
});

test("finales come only from explicit source declarations, including midseason and unknown dates", () => {
  const rows = [
    raw(1, 1, { finaleType: "midseason", airDate: "2027-01-04" }),
    raw(1, 2, { finaleType: "season" }),
    raw(2, 1, { finaleType: "series", airDate: "2027-01-03" }),
    raw(3, 1, { airDate: "2027-01-04" }),
    raw(0, 2, { finaleType: "season" }),
  ];
  const all = project(rows, { mode: "finales" });
  expect(all.rows).toMatchObject([
    { declaredFinale: "series" },
    { declaredFinale: "midseason" },
    { declaredFinale: "season", timing: "unknown" },
  ]);
  expect(all.counts).toEqual({ candidates: 4, unknown: 1, excluded: 0 });
  const window = project(rows, {
    mode: "finales",
    window: { from: "2027-01-03", to: "2027-01-04", includeUnmonitored: true },
  });
  expect(window.totalMatches).toBe(2);
  expect(window.counts.unknown).toBe(2);
  expect(
    project(rows, { mode: "finales", season: 0, includeSpecials: true })
      .totalMatches,
  ).toBe(1);
});

test("completion requires contiguous known episode positions, explicit last finale and every file declared", () => {
  const rows = [
    raw(0, 1, { finaleType: "season" }),
    raw(1, 1),
    raw(1, 2, { finaleType: "season" }),
    raw(2, 1),
    raw(2, 2),
    raw(3, 1),
    raw(3, 3, { finaleType: "series" }),
    raw(4, 1),
    raw(4, 2, { finaleType: "season", hasFile: false }),
    raw(5, 1, { finaleType: "season" }),
    raw(5, 2, { finaleType: "series" }),
    raw(6, 1, { finaleType: "midseason" }),
    raw(7, 1),
    raw(7, 2, { finaleType: "series", hasFile: null }),
  ];
  const result = project(rows, { mode: "completed" });
  expect(result.rows).toEqual([
    {
      kind: "season",
      seasonNumber: 1,
      declaredEpisodes: 2,
      finaleEpisodeNumber: 2,
      declaredFinale: "season",
      finaleAirDateUtc: null,
      finaleAirDate: null,
      evidence:
        "all-contiguous-declared-episodes-report-file-with-declared-finale",
    },
  ]);
  expect(result.counts).toEqual({ candidates: 7, excluded: 1, unknown: 5 });
  const q = privateSeasonCalendarQuery.parse({
    source,
    episodeRef,
    mode: "completed",
  });
  expect(
    matchesPrivateSeasonCalendar(
      { ...result, source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2" },
      q,
    ),
  ).toBe(false);
  expect(
    matchesPrivateSeasonCalendar(
      { ...result, counts: { candidates: 7, excluded: 2, unknown: 5 } },
      q,
    ),
  ).toBe(false);
  const completed = result.rows[0]!;
  if (completed.kind !== "season") throw new Error("expected season");
  expect(
    matchesPrivateSeasonCalendar(
      { ...result, rows: [{ ...completed, declaredEpisodes: 1 }] },
      q,
    ),
  ).toBe(false);
});

test("paging uses complete candidate counts without silent truncation", () => {
  const rows = Array.from({ length: 25 }, (_, i) => raw(1, i + 1));
  const result = project(rows, { mode: "schedule", season: 1, page: 2 });
  expect(result.rows.length).toBe(5);
  expect(result.totalMatches).toBe(25);
  expect(result.nextPage).toBeNull();
  expect(result.counts.candidates).toBe(25);
});

test("chronological rows keep unknown dates last and reject duplicate or falsified evidence", () => {
  const rows = [
    raw(1, 1, { finaleType: "season", airDate: "2027-01-05" }),
    raw(2, 1, { finaleType: "series", airDateUtc: "2027-01-04T12:00:00Z" }),
    raw(3, 1, { finaleType: "midseason" }),
  ];
  const result = project(rows, { mode: "finales" });
  expect(result.rows.map((row) => row.seasonNumber)).toEqual([2, 1, 3]);
  const query = privateSeasonCalendarQuery.parse({
    source,
    episodeRef,
    mode: "finales",
  });
  expect(
    matchesPrivateSeasonCalendar(
      { ...result, rows: [result.rows[1]!, result.rows[0]!, result.rows[2]!] },
      query,
    ),
  ).toBe(false);
  expect(
    matchesPrivateSeasonCalendar(
      { ...result, rows: [result.rows[0]!, result.rows[0]!, result.rows[2]!] },
      query,
    ),
  ).toBe(false);
  const event = result.rows[0]!;
  if (event.kind !== "episode") throw new Error("expected episode");
  expect(
    matchesPrivateSeasonCalendar(
      {
        ...result,
        rows: [
          { ...event, timing: "past-declared-time" },
          result.rows[1]!,
          result.rows[2]!,
        ],
      },
      query,
    ),
  ).toBe(false);
  expect(
    privateSeasonCalendarQuery.safeParse({
      source,
      episodeRef,
      mode: "finales",
      season: 0,
    }).success,
  ).toBe(false);
});

test("Web season queries use their own exact selection without an MCP reference and preserve the same projection", () => {
  const q = privateWebSeasonCalendarQuery.parse({
    source,
    mode: "schedule",
    season: 1,
  });
  const episodes = projectPrivateSonarrEpisodes(21, [
    raw(1, 1, { airDate: "2027-01-03", finaleType: "season" }),
  ])!;
  const result = projectPrivateSeasonCalendar(episodes, q, now);
  expect(matchesPrivateSeasonCalendar(result, q)).toBe(true);
  expect(result).toMatchObject({
    state: "observed",
    totalMatches: 1,
    rows: [{ declaredFinale: "season", airDate: "2027-01-03" }],
  });
  expect(
    privateWebSeasonCalendarQuery.safeParse({ ...q, episodeRef }).success,
  ).toBe(false);
  expect(
    privateWebSeasonCalendarQuery.safeParse({
      source,
      mode: "finales",
      season: 0,
    }).success,
  ).toBe(false);
  expect(
    privateWebSeasonCalendarQuery.safeParse({
      source,
      mode: "finales",
      season: 0,
      includeSpecials: true,
    }).success,
  ).toBe(true);
  expect(
    privateWebSeasonCalendarQuery.safeParse({ source, mode: "upcoming" })
      .success,
  ).toBe(false);
});
