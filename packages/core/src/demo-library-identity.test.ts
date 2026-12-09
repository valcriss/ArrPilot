import { expect, test } from "vitest";
import {
  indexDemoWorks,
  summarizeDemoWorks,
  readDemoWorksResult,
  readDemoWorkEvidence,
  type DemoWorkCopy,
} from "./demo-library-identity.js";

const series = (
  source: string,
  id: number,
  canonicalId?: number,
  imdbId?: string,
): Extract<DemoWorkCopy, { kind: "sonarr" }> => ({
  kind: "sonarr",
  source,
  media: { id, title: "Même titre", year: 2020, monitored: true },
  ...(canonicalId === undefined ? {} : { canonicalId }),
  ...(imdbId === undefined ? {} : { imdbId }),
});
const movie = (
  source: string,
  id: number,
  canonicalId: number,
  hasFile: boolean,
): DemoWorkCopy => ({
  kind: "radarr",
  source,
  canonicalId,
  media: { id, title: "Même titre", year: 2020, monitored: false, hasFile },
});

test("uses canonical namespaces and retains each observed copy in deterministic order", () => {
  const data = [
    series("sonarr-main", 5, 40),
    series("sonarr-east", 5, 80),
    series("sonarr-west", 9, 40),
    movie("radarr-main", 5, 40, false),
    movie("radarr-east", 5, 40, true),
  ];
  const actual = indexDemoWorks(data);
  expect(actual).toEqual(indexDemoWorks([...data].reverse()));
  expect(
    actual.works.map(({ identity, copies }) => [
      identity,
      copies.map(({ source, media }) => [source, media.id]),
    ]),
  ).toEqual([
    [
      { service: "tmdb", id: 40 },
      [
        ["radarr-east", 5],
        ["radarr-main", 5],
      ],
    ],
    [
      { service: "tvdb", id: 40 },
      [
        ["sonarr-main", 5],
        ["sonarr-west", 9],
      ],
    ],
    [{ service: "tvdb", id: 80 }, [["sonarr-east", 5]]],
  ]);
  expect(
    actual.works[0]?.copies.map(
      ({ media }) => "hasFile" in media && media.hasFile,
    ),
  ).toEqual([true, false]);
  expect(actual.unresolved).toEqual([]);
});

test("does not imply a work match from native ID, title or IMDb alone", () => {
  const known = series("main", 5, 40, "tt0000020");
  const noId = series("east", 5, undefined, "tt0000020");
  const sameTitle = series("west", 5);
  const result = indexDemoWorks([known, noId, sameTitle]);
  expect(result.works[0]?.copies).toEqual([known]);
  expect(result.unresolved).toEqual(
    [noId, sameTitle].map((copy) => ({ reason: "missing-id", copy })),
  );
});

test("quarantines conflicts without removing unrelated works or exemplars", () => {
  const a = series("east", 1, 40, "tt0000001");
  const b = series("east", 2, 41, "tt0000001");
  const c = series("west", 1, 41, "tt0000002");
  const d = series("west", 2, 42, "tt0000003");
  const result = indexDemoWorks([a, b, c, d]);
  expect(result.works.map(({ copies }) => copies)).toEqual([[d]]);
  expect(result.unresolved).toEqual(
    [a, b, c].map((copy) => ({ reason: "conflicting-ids", copy })),
  );
  expect(() => indexDemoWorks([a, { ...b, media: a.media }])).toThrow(
    "Invalid demo copy reference",
  );
});

test("projects only valid external identity evidence of the matching media kind", () => {
  const value = { tvdbId: 40, tmdbId: 60, imdbId: "tt0000001", url: "private" };
  expect(readDemoWorkEvidence("radarr", value)).toEqual({
    canonicalId: 60,
    imdbId: "tt0000001",
  });
  expect(readDemoWorkEvidence("sonarr", value)).toEqual({
    canonicalId: 40,
    imdbId: "tt0000001",
  });
  expect(
    readDemoWorkEvidence("sonarr", { tvdbId: "40", imdbId: "../private" }),
  ).toEqual({});
  expect(readDemoWorkEvidence("radarr", { tmdbId: 0 })).toEqual({});
  expect(readDemoWorkEvidence("radarr", null)).toEqual({});
});

test("publishes only copies from available sources, without raw IMDb evidence", () => {
  const sources = [
    { id: "main", kind: "sonarr", status: "available" },
    { id: "east", kind: "sonarr", status: "unavailable" },
    { id: "films", kind: "radarr", status: "available" },
  ] as const;
  const snapshot = summarizeDemoWorks(
    [
      series("main", 1, 50, "tt0000001"),
      series("main", 2),
      series("east", 1, 50, "tt0000009"),
      series("films", 1, 90),
      movie("films", 5, 50, true),
    ],
    sources,
  );
  expect(snapshot.works.map(({ copies }) => copies.length)).toEqual([1, 1]);
  expect(snapshot.unresolved).toHaveLength(1);
  expect(snapshot.sources).toEqual(sources);
  expect(JSON.stringify(snapshot)).not.toContain("imdbId");
  expect(readDemoWorksResult(snapshot)).toEqual(snapshot);
  const [filmWork, seriesWork] = snapshot.works;
  for (const bad of [
    null,
    {},
    { ...snapshot, unresolved: null },
    { ...snapshot, sources: [sources[0], sources[0]] },
    { ...snapshot, works: [filmWork, filmWork] },
    {
      ...snapshot,
      works: [{ ...filmWork, identity: { service: "tvdb", id: 50 } }],
    },
    { ...snapshot, works: [{ ...filmWork, copies: [] }] },
    {
      ...snapshot,
      works: [
        {
          ...filmWork,
          copies: [{ kind: "radarr", source: "films", media: null }],
        },
      ],
    },
    {
      ...snapshot,
      works: [
        {
          ...seriesWork,
          copies: [
            { kind: "sonarr", source: "east", media: series("east", 1).media },
          ],
        },
      ],
    },
    {
      ...snapshot,
      unresolved: [{ reason: "made-up", copy: series("main", 5) }],
    },
    { ...snapshot, unresolved: [{ reason: "missing-id", copy: null }] },
    {
      ...snapshot,
      unresolved: [{ reason: "missing-id", copy: series("main", 1) }],
    },
  ])
    expect(readDemoWorksResult(bad)).toBeNull();
});
