import { expect, test } from "vitest";
import {
  projectDemoSeriesPause,
  readDemoSeriesPauseResult,
  validDemoSeriesPauseDays,
} from "./demo-series-monitoring-pause.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

const source = "sonarr-main";
const series = { id: 21, title: "Test", year: 2020, monitored: true };
const selection = {
  source,
  seriesId: series.id,
  title: series.title,
  year: series.year,
};
const choice = {
  startsOn: "2026-12-10",
  endsOn: "2026-12-12",
  simulatedDay: "2026-12-10",
  expectedMonitored: true,
};
function snapshot(monitored = true): DemoSeriesSnapshot {
  const media = { ...series, monitored };
  return {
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
}

test("represents the entire UTC interval without ever changing observed state", () => {
  const original = snapshot();
  for (const [simulatedDay, phase, simulatedMonitored] of [
    ["2026-12-09", "before", true],
    ["2026-12-10", "paused", false],
    ["2026-12-11", "paused", false],
    ["2026-12-12", "restored", true],
    ["2026-12-13", "restored", true],
  ] as const) {
    const request = { ...selection, ...choice, simulatedDay };
    const result = projectDemoSeriesPause(original, request);
    expect(result).toEqual({
      state: "preview",
      phase,
      observedMonitored: true,
      simulatedMonitored,
    });
    expect(readDemoSeriesPauseResult(result, request)).toEqual(result);
  }
  expect(original).toEqual(snapshot());
  expect(
    projectDemoSeriesPause(snapshot(false), {
      ...selection,
      ...choice,
      expectedMonitored: false,
      simulatedDay: choice.endsOn,
    }),
  ).toEqual({
    state: "preview",
    phase: "restored",
    observedMonitored: false,
    simulatedMonitored: false,
  });
});

test("rejects invalid dates, contradictions, ambiguous or inaccessible copies and stale outputs", () => {
  const request = { ...selection, ...choice };
  for (const invalid of [
    { ...request, startsOn: "2026-02-29" },
    { ...request, endsOn: "2027-13-01" },
    { ...request, simulatedDay: "when" },
    { ...request, endsOn: request.startsOn },
    { ...request, endsOn: "2027-12-12" },
  ]) {
    expect(validDemoSeriesPauseDays(invalid)).toBe(false);
    expect(projectDemoSeriesPause(snapshot(), invalid)).toBeNull();
    expect(
      readDemoSeriesPauseResult({ state: "conflict" }, invalid),
    ).toBeNull();
  }
  expect(projectDemoSeriesPause(snapshot(false), request)).toEqual({
    state: "conflict",
  });
  expect(readDemoSeriesPauseResult({ state: "conflict" }, request)).toEqual({
    state: "conflict",
  });
  for (const missing of [
    { library: { sources: [] }, copies: snapshot().copies },
    { library: snapshot().library, copies: [] },
    { ...snapshot(), copies: [...snapshot().copies, ...snapshot().copies] },
    { ...snapshot(), copies: snapshot(false).copies },
  ])
    expect(projectDemoSeriesPause(missing, request)).toEqual({
      state: "unavailable",
    });
  for (const invalid of [
    null,
    {},
    { state: "other" },
    { state: "preview" },
    { state: "preview", phase: "before" },
    {
      state: "preview",
      phase: "paused",
      observedMonitored: false,
      simulatedMonitored: false,
    },
    {
      state: "preview",
      phase: "paused",
      observedMonitored: true,
      simulatedMonitored: true,
    },
  ])
    expect(readDemoSeriesPauseResult(invalid, request)).toBeNull();
});
