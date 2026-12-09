import { expect, test } from "vitest";
import type { DemoWorkCopy } from "./demo-library-identity.js";
import {
  projectDemoEpisodeComparisons,
  readDemoEpisodeComparisons,
} from "./demo-episode-comparisons.js";
import type {
  DemoEpisodeFacts,
  DemoMissingEpisode,
  DemoMissingEpisodes,
} from "./demo-missing-episodes.js";

const series = { id: 21, title: "Test", year: 2026, monitored: true };
const anchor: DemoMissingEpisode = {
  source: "east",
  series,
  season: 1,
  episode: 2,
  airedOn: "2026-12-01",
  monitored: true,
  inProgress: false,
  state: "eligible",
  genres: null,
};
const seriesStates: DemoMissingEpisodes["seriesStates"] = [
  {
    source: "east",
    series,
    lifecycle: "unknown",
    episodesObservation: "observed",
    endedWithKnownGaps: false,
  },
  {
    source: "main",
    series: { ...series, id: 42 },
    lifecycle: "unknown",
    episodesObservation: "observed",
    endedWithKnownGaps: false,
  },
];
const copy = (
  source: string,
  id: number,
  canonicalId?: number,
): DemoWorkCopy => ({
  source,
  kind: "sonarr",
  media: { ...series, id },
  ...(canonicalId === undefined ? {} : { canonicalId }),
});
const both = [
  copy("east", 21, 100),
  copy("main", 42, 100),
  copy("hidden", 99, 100),
];
const fact: DemoEpisodeFacts = {
  season: 1,
  episode: 2,
  airedOn: "2026-12-01",
  monitored: true,
  hasFile: true,
  inProgress: false,
};
const peer = { ...anchor, source: "main", series: { ...series, id: 42 } };

test("joins only observed, authorized positions of a confirmed TVDB series", () => {
  const cases: {
    facts: DemoEpisodeFacts[] | undefined;
    state: string;
    peerObserved: "observed" | "empty" | "unavailable";
    rows: DemoMissingEpisode[];
  }[] = [
    {
      facts: [fact],
      state: "present",
      peerObserved: "observed",
      rows: [anchor],
    },
    {
      facts: [{ ...fact, hasFile: false }],
      state: "missing",
      peerObserved: "observed",
      rows: [anchor, peer],
    },
    {
      facts: [{ ...fact, airedOn: "2026-12-02" }],
      state: "conflicting-dates",
      peerObserved: "observed",
      rows: [anchor],
    },
    {
      facts: [{ ...fact, episode: 3 }],
      state: "unobserved",
      peerObserved: "observed",
      rows: [anchor],
    },
    { facts: [], state: "unobserved", peerObserved: "empty", rows: [anchor] },
    {
      facts: undefined,
      state: "unavailable",
      peerObserved: "unavailable",
      rows: [anchor],
    },
  ];
  for (const { facts, state, peerObserved, rows } of cases) {
    const status = seriesStates.map((row) =>
      row.source === "main"
        ? { ...row, episodesObservation: peerObserved }
        : row,
    );
    const result = projectDemoEpisodeComparisons(
      rows,
      both,
      status,
      (source) => (source === "main" ? facts : [{ ...fact, hasFile: false }]),
    );
    expect(result[0]).toEqual({
      source: "east",
      seriesId: 21,
      season: 1,
      episode: 2,
      tvdbId: 100,
      peers: [{ source: "main", seriesId: 42, observation: state }],
    });
    expect(readDemoEpisodeComparisons(result, rows, status)).toEqual(result);
  }
  expect(
    projectDemoEpisodeComparisons(
      [anchor],
      [copy("east", 21, 100), copy("main", 42)],
      seriesStates,
      () => [fact],
    ),
  ).toEqual([]);
  expect(
    projectDemoEpisodeComparisons(
      [{ ...anchor, season: 0 }],
      both,
      seriesStates,
      () => [fact],
    ),
  ).toEqual([]);
  expect(
    projectDemoEpisodeComparisons(
      [anchor],
      both,
      seriesStates.filter(({ source }) => source === "east"),
      () => [fact],
    ),
  ).toEqual([]);
  const duplicate = [
    ...seriesStates,
    {
      source: "main",
      series: { ...series, id: 43 },
      lifecycle: "unknown",
      episodesObservation: "observed",
      endedWithKnownGaps: false,
    } as const,
  ];
  expect(
    projectDemoEpisodeComparisons(
      [anchor],
      [...both, copy("main", 43, 100)],
      duplicate,
      () => [fact],
    ),
  ).toEqual([]);
});

test("rejects foreign, fabricated and contradictory peer claims", () => {
  const [comparison] = projectDemoEpisodeComparisons(
    [anchor],
    both,
    seriesStates,
    () => [fact],
  );
  if (!comparison) throw new Error("Missing test comparison");
  const [seenPeer] = comparison.peers;
  if (!seenPeer) throw new Error("Missing test peer");
  for (const invalid of [
    null,
    [null],
    [{}],
    [{ ...comparison, tvdbId: -1 }],
    [{ ...comparison, season: 0 }],
    [{ ...comparison, episode: 3 }],
    [{ ...comparison, peers: [] }],
    [{ ...comparison, peers: [null] }],
    [{ ...comparison, peers: [{ ...seenPeer, source: "hidden" }] }],
    [{ ...comparison, peers: [{ ...seenPeer, source: "east" }] }],
    [{ ...comparison, peers: [{ ...seenPeer, observation: "wrong" }] }],
    [{ ...comparison, peers: [{ ...seenPeer, observation: "missing" }] }],
    [{ ...comparison, peers: [{ ...seenPeer, observation: "unavailable" }] }],
  ])
    expect(
      readDemoEpisodeComparisons(invalid, [anchor], seriesStates),
    ).toBeNull();
});
