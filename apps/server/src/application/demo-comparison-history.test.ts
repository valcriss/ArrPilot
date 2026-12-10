import {
  readDemoComparisonHistory,
  type DemoCalendar,
  type DemoComparison,
} from "@arrpilot/core";
import { expect, test } from "vitest";
import { createDemoComparisonHistory } from "./demo-comparison-history.js";

const at = "2026-12-10T09:00:00.000Z";
const calendar: DemoCalendar = {
  asOf: "2026-12-10",
  sources: [
    { id: "sonarr-east", kind: "sonarr", status: "available" },
    { id: "radarr-west", kind: "radarr", status: "unavailable" },
  ],
  comparisonSources: ["sonarr-east"],
  events: [],
};

test("keeps no calendar payload, separates null from zero and scopes each retained summary", () => {
  const history = createDemoComparisonHistory();
  for (let generation = 1; generation <= 6; generation++)
    history.record(generation, at, calendar);
  history.record(6, at, { ...calendar, sources: [] });
  const result = history.read(
    new Set(["sonarr-east", "radarr-west"]),
    new Map([["sonarr-east", 5]]),
  );
  if (result === null) throw new Error("Missing comparison history");
  expect(result.map(({ generation }) => generation)).toEqual([6, 5, 4, 3, 2]);
  expect(result[0]?.sources).toEqual([
    { id: "sonarr-east", counts: { changes: 0, files: 0 } },
    { id: "radarr-west", counts: null },
  ]);
  expect(result[2]?.sources).toEqual([{ id: "radarr-west", counts: null }]);
  expect(
    history.read(new Set(["sonarr-east"]), new Map([["sonarr-east", 6]])),
  ).toHaveLength(1);
  expect(history.read(new Set(), new Map())).toEqual([]);
  expect(
    history.read(new Set(["radarr-west"]), new Map([["radarr-west", 7]])),
  ).toEqual([]);
  expect(readDemoComparisonHistory(result)).toEqual(result);
});

test("rejects malformed aggregates rather than treating them as zero", () => {
  const valid = {
    generation: 1,
    checkedAt: at,
    sources: [{ id: "sonarr-east", counts: { changes: 0, files: 0 } }],
  };
  expect(readDemoComparisonHistory([valid, valid])).toBeNull();
  expect(
    readDemoComparisonHistory([
      { ...valid, checkedAt: "2026-02-31T09:00:00.000Z" },
    ]),
  ).toBeNull();
  expect(
    readDemoComparisonHistory([
      {
        ...valid,
        sources: [{ id: "sonarr-east", counts: { changes: -1, files: 0 } }],
      },
    ]),
  ).toBeNull();
  expect(readDemoComparisonHistory([{ ...valid, sources: [] }])).toBeNull();
});

test("an unsuccessful current write cannot expose older history as current", () => {
  const saved: DemoComparison[] = [
    {
      generation: 1,
      checkedAt: at,
      sources: [{ id: "sonarr-east", counts: { changes: 0, files: 0 } }],
    },
  ];
  const history = createDemoComparisonHistory({
    record(entry) {
      if (entry.generation === 2) return false;
      saved.splice(0, saved.length, entry);
      return true;
    },
    read: () => saved,
  });
  const read = () => history.read(new Set(["sonarr-east"]), new Map());
  history.record(1, at, calendar);
  expect(read()).toMatchObject([{ generation: 1 }]);
  history.record(2, at, calendar);
  expect(read()).toBeNull();
  history.record(3, at, calendar);
  expect(read()).toMatchObject([{ generation: 3 }]);
});
