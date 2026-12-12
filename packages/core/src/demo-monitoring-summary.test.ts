import { expect, test } from "vitest";
import {
  readDemoMonitoringSummary,
  summarizeDemoMonitoring,
} from "./demo-monitoring-summary.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoSourceResult } from "./demo-library.js";

const on = { id: 1, title: "Test", year: 2020, monitored: true };
const off = { ...on, monitored: false };
const missing = { ...on, id: 2, title: "Other" };
const episode = {
  nativeId: 1,
  season: 0,
  episode: 1,
  monitored: true,
  hasFile: false,
};
function sonarr(id: string, ...series: (typeof on)[]): DemoSourceResult {
  return { id, kind: "sonarr", status: "available", library: { series } };
}
function copy(
  source: string,
  media: typeof on,
  episodeEvidence: readonly (typeof episode)[],
): DemoWorkCopy {
  return { kind: "sonarr", source, media, episodeEvidence };
}

test("keeps configured and effective counts separate for exact source copies", () => {
  const sources = [
    sonarr("sonarr-main", on),
    sonarr("sonarr-east", off, missing),
  ];
  const copies = [
    copy("sonarr-main", on, [
      episode,
      { ...episode, nativeId: 2, season: 1, monitored: false },
    ]),
    copy("sonarr-east", off, [episode]),
    copy("outside", missing, [episode]),
  ];
  expect(summarizeDemoMonitoring({ library: { sources }, copies })).toEqual({
    sources: [
      {
        id: "sonarr-main",
        kind: "sonarr",
        status: "available",
        contents: { monitored: 1, unmonitored: 0 },
        episodes: {
          state: "observed",
          scope: "observed-only",
          seriesWithEvidence: 1,
          seriesWithoutEvidence: 0,
          counts: { observed: 2, configured: 1, effective: 1 },
        },
      },
      {
        id: "sonarr-east",
        kind: "sonarr",
        status: "available",
        contents: { monitored: 1, unmonitored: 1 },
        episodes: {
          state: "partial",
          scope: "observed-only",
          seriesWithEvidence: 1,
          seriesWithoutEvidence: 1,
          counts: { observed: 1, configured: 1, effective: 0 },
        },
      },
    ],
  });
});

test("distinguishes confirmed empty from offline, missing and contradictory episode evidence", () => {
  const sources: DemoSourceResult[] = [
    sonarr("empty"),
    sonarr("no-episodes", on),
    sonarr("missing", on),
    sonarr("wrong-flag", on),
    sonarr("same-position", on),
    sonarr("ambiguous-copy", on),
    { id: "offline", kind: "sonarr", status: "unavailable" },
    {
      id: "radarr-main",
      kind: "radarr",
      status: "available",
      library: {
        movies: [
          { ...on, hasFile: true },
          { ...off, id: 2, hasFile: false },
        ],
      },
    },
  ];
  const copies = [
    copy("no-episodes", on, []),
    copy("wrong-flag", off, [episode]),
    copy("same-position", on, [episode, episode]),
    copy("ambiguous-copy", on, [episode]),
    copy("ambiguous-copy", on, [episode]),
  ];
  const result = summarizeDemoMonitoring({ library: { sources }, copies });
  expect(result.sources.slice(0, 2)).toMatchObject([
    {
      contents: { monitored: 0, unmonitored: 0 },
      episodes: {
        state: "empty",
        counts: { observed: 0, configured: 0, effective: 0 },
      },
    },
    {
      episodes: {
        state: "empty",
        seriesWithEvidence: 1,
        counts: { observed: 0 },
      },
    },
  ]);
  expect(result.sources.slice(2, 6)).toMatchObject(
    Array.from({ length: 4 }, () => ({
      episodes: {
        state: "unavailable",
        seriesWithoutEvidence: 1,
        counts: null,
      },
    })),
  );
  expect(readDemoMonitoringSummary(result)).toEqual(result);
  expect(result.sources.slice(6)).toEqual([
    { id: "offline", kind: "sonarr", status: "unavailable" },
    {
      id: "radarr-main",
      kind: "radarr",
      status: "available",
      contents: { monitored: 1, unmonitored: 1 },
    },
  ]);
  expect(summarizeDemoMonitoring({ library: { sources: [] }, copies })).toEqual(
    { sources: [] },
  );
});

test("the browser reader rejects impossible, oversized or ambiguous counters", () => {
  const valid = {
    id: "sonarr-test",
    kind: "sonarr",
    status: "available",
    contents: { monitored: 0, unmonitored: 2 },
    episodes: {
      state: "partial",
      scope: "observed-only",
      seriesWithEvidence: 1,
      seriesWithoutEvidence: 1,
      counts: { observed: 1, configured: 1, effective: 0 },
    },
  };
  expect(readDemoMonitoringSummary({ sources: [valid] })).toEqual({
    sources: [valid],
  });
  expect(readDemoMonitoringSummary({ sources: [] })).toEqual({ sources: [] });
  const bad = [
    null,
    {},
    { sources: {} },
    { sources: [valid, valid] },
    { sources: Array.from({ length: 9 }, () => valid) },
    ...[
      null,
      { ...valid, id: " Bad source" },
      { ...valid, kind: "unknown" },
      { ...valid, status: "offline" },
      { ...valid, status: "unavailable" },
      { ...valid, kind: "radarr" },
      { ...valid, contents: null },
      { ...valid, contents: { monitored: -1, unmonitored: 0 } },
      { ...valid, contents: { monitored: 10, unmonitored: 11 } },
      ...[
        null,
        { ...valid.episodes, scope: "everything" },
        { ...valid.episodes, seriesWithoutEvidence: -1 },
        { ...valid.episodes, seriesWithEvidence: 2 },
        { ...valid.episodes, seriesWithoutEvidence: 0 },
        { ...valid.episodes, state: "observed" },
        { ...valid.episodes, counts: null },
        {
          ...valid.episodes,
          counts: { observed: 0.5, configured: 0, effective: 0 },
        },
        {
          ...valid.episodes,
          counts: { observed: 25, configured: 0, effective: 0 },
        },
        {
          ...valid.episodes,
          counts: { observed: 1, configured: 2, effective: 0 },
        },
        {
          ...valid.episodes,
          counts: { observed: 1, configured: 0, effective: 1 },
        },
        {
          ...valid.episodes,
          counts: { observed: 1, configured: 1, effective: 1 },
        },
        { ...valid.episodes, seriesWithEvidence: 0, seriesWithoutEvidence: 2 },
        {
          ...valid.episodes,
          seriesWithEvidence: 0,
          seriesWithoutEvidence: 2,
          state: "unavailable",
        },
      ].map((episodes) => ({ ...valid, episodes })),
    ].map((row) => ({ sources: [row] })),
  ];
  for (const input of bad) expect(readDemoMonitoringSummary(input)).toBeNull();
});
