import { expect, test } from "vitest";
import {
  projectDemoMonitoringAiring,
  readDemoMonitoringAiring,
} from "./demo-monitoring-airing.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

const asOf = "2026-12-09";
const source = "sonarr-main";
const series = { id: 21, title: "Test", year: 2020, monitored: true };
const episode = {
  nativeId: 1,
  season: 1,
  episode: 1,
  monitored: false,
  hasFile: false,
  airedOn: "2026-12-08",
};
type Facts = NonNullable<
  Extract<DemoWorkCopy, { kind: "sonarr" }>["episodeEvidence"]
>[number];
function snapshot(...episodeEvidence: Facts[]): DemoSeriesSnapshot {
  return {
    library: {
      sources: [
        {
          id: source,
          kind: "sonarr",
          status: "available",
          library: { series: [series] },
        },
      ],
    },
    copies: [{ source, kind: "sonarr", media: series, episodeEvidence }],
  };
}

test("requires a strictly prior declared date, explicit missing flag, exact episode and observed queue", () => {
  const cases: Partial<Facts>[] = [
    { season: 0 },
    { monitored: true },
    { hasFile: true },
    { airedOn: asOf },
    { airedOn: "2026-12-10" },
    { airedOn: "2026-02-29" },
    { nativeId: -1 },
    {}, // active transfer
  ];
  const origin = snapshot(
    episode,
    ...cases.map((row, i) => ({
      ...episode,
      nativeId: i + 2,
      episode: i + 2,
      ...row,
    })),
  );
  const queue = new Set(["21:9", "22:1"]);
  const result = projectDemoMonitoringAiring(origin, source, { asOf, queue });
  expect(result).toEqual({
    asOf,
    state: "partial",
    rows: [
      { series, positions: [{ season: 1, episode: 1, airedOn: "2026-12-08" }] },
    ],
  });
  expect(readDemoMonitoringAiring(result)).toEqual(result);
  expect(projectDemoMonitoringAiring(origin, source, { asOf })).toEqual({
    asOf,
    state: "unavailable",
    rows: [],
  });
  expect(
    projectDemoMonitoringAiring(origin, "sonarr-unknown", { asOf, queue }),
  ).toEqual({ asOf, state: "unavailable", rows: [] });
  expect(
    projectDemoMonitoringAiring(origin, source, { asOf: "2026-02-30", queue }),
  ).toBeUndefined();
  expect(
    projectDemoMonitoringAiring(
      snapshot(episode, { ...episode, episode: 2 }),
      source,
      { asOf, queue },
    ),
  ).toEqual({ asOf, state: "unavailable", rows: [] });
  expect(
    projectDemoMonitoringAiring(
      snapshot(episode, { ...episode, nativeId: 2 }),
      source,
      { asOf, queue },
    ),
  ).toEqual({ asOf, state: "unavailable", rows: [] });
  expect(
    projectDemoMonitoringAiring(snapshot(), source, { asOf, queue }),
  ).toEqual({ asOf, state: "observed", rows: [] });
});

test("rejects malformed, future and contradictory observations in the response", () => {
  const position = { season: 1, episode: 1, airedOn: episode.airedOn };
  const row = { series, positions: [position] };
  const result = { asOf, state: "observed", rows: [row] };
  expect(readDemoMonitoringAiring(result)).toEqual(result);
  const variants = [
    null,
    { ...result, asOf: "bad" },
    { ...result, rows: {} },
    { ...result, rows: [row, row] },
    { ...result, state: "unavailable" },
    { ...result, state: "empty" },
    { ...result, rows: Array.from({ length: 21 }, () => row) },
    ...[
      null,
      { ...row, positions: [] },
      { ...row, positions: null },
      { ...row, positions: Array.from({ length: 25 }, () => position) },
      { ...row, series: { ...series, title: "" } },
      ...[
        [null],
        [position, position],
        [{ ...position, airedOn: asOf }],
        [{ ...position, airedOn: "2026-12-10" }],
        [{ ...position, airedOn: "2026-11-31" }],
        [{ ...position, season: 0 }],
        [{ ...position, episode: 0 }],
      ].map((positions) => ({ ...row, positions })),
    ].map((invalid) => ({ ...result, rows: [invalid] })),
  ];
  for (const bad of variants) expect(readDemoMonitoringAiring(bad)).toBeNull();
});
