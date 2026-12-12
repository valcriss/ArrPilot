import { expect, test } from "vitest";
import {
  projectDemoMonitoringEvidence,
  readDemoMonitoringEvidence,
} from "./demo-monitoring-evidence.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

const inactive = { id: 21, title: "Test", year: 2020, monitored: false };
const missing = { ...inactive, id: 22 };
const active = { ...inactive, id: 23, monitored: true };
const sources: DemoSeriesSnapshot["library"]["sources"] = [
  {
    id: "sonarr-main",
    kind: "sonarr",
    status: "available",
    library: { series: [inactive, missing, active] },
  },
  {
    id: "sonarr-east",
    kind: "sonarr",
    status: "available",
    library: { series: [inactive] },
  },
  { id: "offline", kind: "sonarr", status: "unavailable" },
  {
    id: "radarr-main",
    kind: "radarr",
    status: "available",
    library: { movies: [] },
  },
];
const first = {
  nativeId: 1,
  season: 0,
  episode: 1,
  monitored: true,
  hasFile: true,
};
const next = {
  nativeId: 2,
  season: 1,
  episode: 2,
  monitored: false,
  hasFile: false,
};
function copy(
  source: string,
  media: typeof inactive,
  episodeEvidence: readonly (typeof first)[],
): DemoWorkCopy {
  return { kind: "sonarr", source, media, episodeEvidence };
}

test("reports only exact observed positions and differentiates incomplete evidence", () => {
  const snapshot = {
    library: { sources },
    copies: [
      copy("sonarr-main", inactive, [next, first]),
      copy("sonarr-main", active, [first]),
      copy("sonarr-east", inactive, []),
    ],
  };
  const expected = {
    source: "sonarr-main",
    state: "partial",
    rows: [
      {
        series: inactive,
        reason: "series-disabled",
        positions: [{ season: 0, episode: 1 }],
      },
    ],
  };
  expect(projectDemoMonitoringEvidence(snapshot, "sonarr-main")).toEqual(
    expected,
  );
  expect(readDemoMonitoringEvidence(expected, "sonarr-main")).toEqual(expected);
  for (const [source, state] of [
    ["sonarr-east", "observed"],
    ["offline", "unavailable"],
  ]) {
    const result = projectDemoMonitoringEvidence(snapshot, source!);
    expect(result).toEqual({ source, state, rows: [] });
    expect(readDemoMonitoringEvidence(result, source!)).toEqual(result);
  }
  expect(projectDemoMonitoringEvidence(snapshot, "missing")).toBeNull();
  expect(projectDemoMonitoringEvidence(snapshot, "radarr-main")).toBeNull();
  expect(
    projectDemoMonitoringEvidence(
      {
        ...snapshot,
        copies: [
          copy("sonarr-main", { ...inactive, monitored: true }, [first]),
          copy("sonarr-main", missing, [first, first]),
        ],
      },
      "sonarr-main",
    ),
  ).toEqual({ source: "sonarr-main", state: "unavailable", rows: [] });
});

test("rejects foreign sources, ambiguous positions and contradictory rows", () => {
  const row = {
    series: inactive,
    reason: "series-disabled",
    positions: [{ season: 1, episode: 2 }],
  };
  const good = { source: "exact", state: "observed", rows: [row] };
  expect(readDemoMonitoringEvidence(good, "exact")).toEqual(good);
  expect(readDemoMonitoringEvidence(good, "elsewhere")).toBeNull();
  expect(
    readDemoMonitoringEvidence({ ...good, source: "Bad" }, "Bad"),
  ).toBeNull();
  for (const bad of [
    null,
    { ...good, rows: null },
    { ...good, rows: [row, row] },
    { ...good, rows: Array.from({ length: 21 }, () => row) },
    { ...good, state: "guessed" },
    { ...good, state: "unavailable" },
    ...[
      null,
      { ...row, reason: "unknown" },
      { ...row, positions: {} },
      { ...row, positions: [] },
      {
        ...row,
        positions: Array.from({ length: 25 }, (_, season) => ({
          season,
          episode: 1,
        })),
      },
      { ...row, positions: [row.positions[0], row.positions[0]] },
      { ...row, positions: [null] },
      { ...row, positions: [{ season: -1, episode: 1 }] },
      { ...row, positions: [{ season: 1, episode: 0 }] },
      { ...row, series: active },
      { ...row, series: { ...inactive, title: "" } },
    ].map((invalid) => ({ ...good, rows: [invalid] })),
  ])
    expect(readDemoMonitoringEvidence(bad, "exact")).toBeNull();
});
