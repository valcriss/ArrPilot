import { expect, test } from "vitest";
import type { DemoSeasonCompleteness } from "./demo-missing-episodes.js";
import { filterDemoSeasons } from "./demo-season-query.js";

function sample(
  source: string,
  id: number,
  season: number,
  present: number,
  aired: number,
): DemoSeasonCompleteness {
  return {
    source,
    series: { id, title: "Test", year: 2026, monitored: true },
    season,
    present,
    aired,
    monitoredPresent: 0,
    monitoredAired: 0,
    upcoming: 1,
    unknown: 1,
    holes: [],
  };
}

test("compares exact known fractions and leaves an unknown denominator last in both directions", () => {
  const unknown = sample("east", 9, 2, 0, 0);
  const zero = sample("east", 6, 1, 0, 2);
  const third = sample("east", 2, 1, 1, 3);
  const anotherThird = sample("west", 2, 1, 2, 6);
  const justBelowThird = sample("east", 8, 1, 999, 3000);
  const whole = sample("east", 1, 1, 2, 2);
  const rows = [unknown, third, anotherThird, whole, justBelowThird, zero];
  expect(filterDemoSeasons(rows, {})).toEqual(rows);
  expect(filterDemoSeasons(rows, { sort: "least-complete" })).toEqual([
    zero,
    justBelowThird,
    third,
    anotherThird,
    whole,
    unknown,
  ]);
  expect(filterDemoSeasons(rows, { sort: "most-complete" })).toEqual([
    whole,
    third,
    anotherThird,
    justBelowThird,
    zero,
    unknown,
  ]);
  expect(rows).toEqual([
    unknown,
    third,
    anotherThird,
    whole,
    justBelowThird,
    zero,
  ]);
});

test("series and season select only exact, source-bound references", () => {
  const eastFirst = sample("east", 2, 1, 1, 3);
  const eastSecond = sample("east", 2, 2, 0, 3);
  const westFirst = sample("west", 2, 1, 2, 3);
  const rows = [westFirst, eastSecond, eastFirst];
  expect(
    filterDemoSeasons(rows, { source: "east", sort: "least-complete" }),
  ).toEqual([eastSecond, eastFirst]);
  expect(
    filterDemoSeasons(rows, { source: "east", seriesId: 2, season: 1 }),
  ).toEqual([eastFirst]);
  expect(filterDemoSeasons(rows, { source: "east", season: 2 })).toEqual([
    eastSecond,
  ]);
  expect(filterDemoSeasons(rows, { seriesId: 2 })).toEqual([]);
  expect(filterDemoSeasons(rows, { season: 1 })).toEqual([]);
});
