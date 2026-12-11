import { expect, test } from "vitest";
import {
  projectDemoSeriesSeasons,
  readDemoSeriesSeasons,
} from "./demo-series-seasons.js";
import { queryDemoLibrary } from "./demo-library-query.js";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import type { DemoLibraryResult } from "./demo-library.js";

const east = { id: 21, title: "L’Éclipse", year: 2023, monitored: true };
const west = { ...east, year: 2020 };
const library: DemoLibraryResult = {
  sources: [
    {
      id: "sonarr-east",
      kind: "sonarr",
      status: "available",
      library: { series: [east] },
    },
    {
      id: "sonarr-west",
      kind: "sonarr",
      status: "available",
      library: { series: [west] },
    },
  ],
};
const episode = (season: number, nativeId: number) => ({
  season,
  nativeId,
  episode: 1,
  monitored: true,
  hasFile: true,
});
const eastCopy: DemoWorkCopy = {
  kind: "sonarr",
  source: "sonarr-east",
  media: east,
  episodeEvidence: [episode(2, 1), episode(0, 2), episode(2, 3)],
};
const westCopy: DemoWorkCopy = {
  kind: "sonarr",
  source: "sonarr-west",
  media: west,
  episodeEvidence: [episode(1, 4)],
};
const selection = {
  source: "sonarr-east",
  seriesId: east.id,
  title: east.title,
  year: east.year,
};

test("one year filters identical demo titles; seasons stay attached to the exact selected copy", () => {
  const match = queryDemoLibrary(library, {
    kind: "sonarr",
    title: "eclipse",
    year: 2023,
  });
  expect(match?.rows).toEqual([
    { kind: "sonarr", source: "sonarr-east", media: east },
  ]);
  const snapshot = { library, copies: [eastCopy, westCopy] };
  expect(projectDemoSeriesSeasons(snapshot, selection)).toEqual({
    observation: "observed",
    seasons: [0, 2],
  });
  expect(
    projectDemoSeriesSeasons(snapshot, { ...selection, source: "sonarr-west" }),
  ).toBeNull();
  expect(
    projectDemoSeriesSeasons(snapshot, {
      ...selection,
      title: "Another title",
    }),
  ).toBeNull();
  expect(
    projectDemoSeriesSeasons(
      {
        library: { sources: library.sources.slice(1) },
        copies: [eastCopy, westCopy],
      },
      selection,
    ),
  ).toBeNull();
});

test("lack of trustworthy episode evidence never looks like an empty season list", () => {
  expect(
    projectDemoSeriesSeasons({ library, copies: [westCopy] }, selection),
  ).toEqual({ observation: "unavailable", seasons: null });
  expect(
    projectDemoSeriesSeasons(
      { library, copies: [{ ...eastCopy, episodeEvidence: [] }, westCopy] },
      selection,
    ),
  ).toEqual({ observation: "empty", seasons: [] });
  expect(
    readDemoSeriesSeasons({ observation: "empty", seasons: null }),
  ).toBeNull();
  expect(
    readDemoSeriesSeasons({ observation: "unavailable", seasons: [] }),
  ).toBeNull();
  expect(
    readDemoSeriesSeasons({ observation: "observed", seasons: [1, 1] }),
  ).toBeNull();
  expect(
    readDemoSeriesSeasons({ observation: "observed", seasons: [0, 2] }),
  ).toEqual({ observation: "observed", seasons: [0, 2] });
});
