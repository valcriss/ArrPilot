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
