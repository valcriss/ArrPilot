import { expect, test } from "vitest";
import {
  projectDemoSeriesEpisodes,
  readDemoSeriesEpisodes,
} from "./demo-series-episodes.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoLibraryResult } from "./demo-library.js";

const series = { id: 21, title: "L’Éclipse", year: 2023, monitored: true };
const selection = {
  source: "sonarr-east",
  seriesId: series.id,
  title: series.title,
  year: series.year,
};
const position = (season: number, episode: number) => ({ season, episode });
const facts = (season: number, episode: number) => ({
  ...position(season, episode),
  nativeId: episode,
  monitored: true,
  hasFile: true,
});
const east: DemoWorkCopy = {
  kind: "sonarr",
  source: "sonarr-east",
  media: series,
  episodeEvidence: [facts(2, 1), facts(0, 2), facts(1, 9)],
};
const west: DemoWorkCopy = {
  ...east,
  source: "sonarr-west",
  episodeEvidence: [facts(1, 2), facts(3, 5)],
};
const library: DemoLibraryResult = {
  sources: ["sonarr-east", "sonarr-west"].map((id) => ({
    id,
    kind: "sonarr",
    status: "available",
    library: { series: [series] },
  })),
};
const snapshot = { library, copies: [east, west] };
test("exact episode previews never substitute evidence from another instance or season", () => {
  const request = [position(2, 1), position(0, 2)];
  const result = projectDemoSeriesEpisodes(snapshot, selection, request);
  expect(result).toEqual({
    observation: "observed",
    episodes: [position(0, 2), position(1, 9), position(2, 1)],
    observations: {
      seriesMonitored: true,
      episodes: [position(0, 2), position(1, 9), position(2, 1)].map((p) => ({
        ...p,
        monitored: true,
        effectivelyMonitored: true,
        hasFile: true,
      })),
    },
    preview: { state: "resolved", positions: [position(0, 2), position(2, 1)] },
  });
  expect(readDemoSeriesEpisodes(result, request)).toEqual(result);
  expect(
    projectDemoSeriesEpisodes(snapshot, selection, [
      position(0, 2),
      position(1, 2),
    ])?.preview,
  ).toEqual({ state: "unknown-episode", positions: null });
  expect(
    projectDemoSeriesEpisodes(snapshot, selection, [position(3, 5)])?.preview
      ?.state,
  ).toBe("unknown-episode");
  expect(
    projectDemoSeriesEpisodes(snapshot, { ...selection, title: "Wrong" }),
  ).toBeNull();
  expect(
    projectDemoSeriesEpisodes(
      { library: { sources: library.sources.slice(1) }, copies: [east, west] },
      selection,
    ),
  ).toBeNull();
  expect(readDemoSeriesEpisodes(result, [position(1, 9)])).toBeNull();
  expect(readDemoSeriesEpisodes(result)).toBeNull();
});
test("duplicate or unavailable episode observations are not reported as empty", () => {
  const request = [position(1, 9)];
  expect(
    projectDemoSeriesEpisodes({ library, copies: [west] }, selection, request),
  ).toEqual({
    observation: "unavailable",
    episodes: null,
    preview: { state: "unavailable", positions: null },
  });
  expect(
    projectDemoSeriesEpisodes(
      {
        library,
        copies: [{ ...east, episodeEvidence: [facts(1, 9), facts(1, 9)] }],
      },
      selection,
    ),
  ).toEqual({ observation: "unavailable", episodes: null });
  expect(
    projectDemoSeriesEpisodes(
      { library, copies: [{ ...east, episodeEvidence: [] }] },
      selection,
    ),
  ).toEqual({ observation: "empty", episodes: [] });
  expect(
    readDemoSeriesEpisodes({
      observation: "observed",
      episodes: [position(1, 0)],
    }),
  ).toBeNull();
  expect(
    readDemoSeriesEpisodes({ observation: "unavailable", episodes: [] }),
  ).toBeNull();
  expect(
    readDemoSeriesEpisodes({ observation: "empty", episodes: [] }),
  ).toEqual({ observation: "empty", episodes: [] });
});

test("configured monitoring is separate from effective monitoring and file presence", () => {
  const paused = { ...series, monitored: false };
  const pausedLibrary: DemoLibraryResult = {
    sources: [
      {
        id: selection.source,
        kind: "sonarr",
        status: "available",
        library: { series: [paused] },
      },
      ...library.sources.slice(1),
    ],
  };
  const result = projectDemoSeriesEpisodes(
    {
      library: pausedLibrary,
      copies: [
        { ...west, episodeEvidence: [facts(1, 1)] },
        {
          ...east,
          media: paused,
          episodeEvidence: [
            { ...facts(1, 2), monitored: false, hasFile: false },
            facts(1, 1),
          ],
        },
      ],
    },
    selection,
  );
  expect(result?.observations).toEqual({
    seriesMonitored: false,
    episodes: [
      {
        ...position(1, 1),
        monitored: true,
        effectivelyMonitored: false,
        hasFile: true,
      },
      {
        ...position(1, 2),
        monitored: false,
        effectivelyMonitored: false,
        hasFile: false,
      },
    ],
  });
  expect(readDemoSeriesEpisodes(result)).toEqual(result);
});

test("rejects observations that contradict the selected positions or the monitoring evidence", () => {
  const result = projectDemoSeriesEpisodes(snapshot, selection);
  const observations = result!.observations!;
  const [first, ...rest] = observations.episodes;
  const withObservations = (raw: unknown) =>
    readDemoSeriesEpisodes({ ...result, observations: raw });
  for (const invalid of [
    null,
    3,
    {},
    { ...observations, seriesMonitored: "true" },
    { ...observations, episodes: null },
    { ...observations, episodes: rest },
    { ...observations, episodes: [...rest, first] },
    ...[
      null,
      1,
      {},
      ...Object.keys(first!).map((key) =>
        Object.fromEntries(
          Object.entries(first!).filter(([field]) => field !== key),
        ),
      ),
      { ...first, episode: 9 },
      { ...first, hasFile: null },
      { ...first, monitored: "true" },
      { ...first, effectivelyMonitored: false },
    ].map((row) => ({ ...observations, episodes: [row, ...rest] })),
  ])
    expect(withObservations(invalid)).toBeNull();

  expect(
    readDemoSeriesEpisodes({
      observation: "unavailable",
      episodes: null,
      observations,
    }),
  ).toBeNull();
  expect(
    readDemoSeriesEpisodes({
      observation: "empty",
      episodes: [],
      observations,
    }),
  ).toBeNull();
});
