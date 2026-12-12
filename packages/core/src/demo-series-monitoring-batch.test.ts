import { expect, test } from "vitest";
import {
  projectDemoSeriesMonitoringBatch,
  projectDemoMixedMonitoringBatch,
  readDemoMixedMonitoringBatch,
  type DemoMixedMonitoringBatchRequest,
  readDemoSeriesMonitoringBatch,
  type DemoSeriesMonitoringBatchRequest,
} from "./demo-series-monitoring-batch.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

const east = { id: 21, title: "Test", year: 2020, monitored: false };
const main = { ...east, monitored: true };
const other = { ...east, id: 22, title: "Other", monitored: true };
const mainItem = {
  source: "sonarr-main",
  seriesId: main.id,
  title: main.title,
  year: main.year,
  expectedMonitored: true,
};
const eastItem = {
  ...mainItem,
  source: "sonarr-east",
  expectedMonitored: false,
};
const stale = { ...eastItem, seriesId: other.id, title: other.title };
const unavailable = {
  ...mainItem,
  source: "sonarr-denied",
  title: "Never echo",
};
const fixture: DemoSeriesSnapshot = {
  library: {
    sources: [
      {
        id: "sonarr-main",
        kind: "sonarr",
        status: "available",
        library: { series: [main] },
      },
      {
        id: "sonarr-east",
        kind: "sonarr",
        status: "available",
        library: { series: [east, other] },
      },
    ],
  },
  copies: [
    { source: "sonarr-main", kind: "sonarr", media: main },
    { source: "sonarr-east", kind: "sonarr", media: east },
    { source: "sonarr-east", kind: "sonarr", media: other },
  ],
};
const request: DemoSeriesMonitoringBatchRequest = {
  items: [mainItem, eastItem, stale, unavailable],
  targetMonitored: true,
};

test("previews a group without widening, writing, or disclosing unavailable rows", () => {
  const snapshot = structuredClone(fixture);
  const expected = {
    rows: [
      {
        index: 0,
        state: "unchanged",
        observedMonitored: true,
        simulatedMonitored: true,
        episodeCounts: null,
      },
      {
        index: 1,
        state: "will-change",
        observedMonitored: false,
        simulatedMonitored: true,
        episodeCounts: null,
      },
      {
        index: 2,
        state: "conflict",
        observedMonitored: true,
        simulatedMonitored: null,
        episodeCounts: null,
      },
      { index: 3, state: "unavailable" },
    ],
  };
  const actual = projectDemoSeriesMonitoringBatch(snapshot, request);
  expect(actual).toEqual(expected);
  expect(readDemoSeriesMonitoringBatch(actual, request)).toEqual(expected);
  expect(snapshot).toEqual(fixture);
  expect(
    projectDemoSeriesMonitoringBatch(snapshot, {
      ...request,
      targetMonitored: false,
    })?.rows,
  ).toMatchObject([
    { state: "will-change", simulatedMonitored: false },
    { state: "unchanged", simulatedMonitored: false },
    { state: "conflict", simulatedMonitored: null },
    { state: "unavailable" },
  ]);
  const withdrawn = {
    ...snapshot,
    library: { sources: snapshot.library.sources.slice(1) },
  };
  expect(projectDemoSeriesMonitoringBatch(withdrawn, request)?.rows[0]).toEqual(
    {
      index: 0,
      state: "unavailable",
    },
  );
});

test("rejects malformed, oversized, duplicate or contradictory batch data", () => {
  for (const items of [
    [],
    [mainItem, { ...mainItem, title: "Substitution" }],
    Array.from({ length: 21 }, (_, index) => ({
      ...mainItem,
      seriesId: index + 100,
    })),
  ]) {
    const bad = { ...request, items };
    expect(projectDemoSeriesMonitoringBatch(fixture, bad)).toBeNull();
    expect(readDemoSeriesMonitoringBatch({ rows: [] }, bad)).toBeNull();
  }
  const rows = projectDemoSeriesMonitoringBatch(fixture, request)?.rows ?? [];
  for (const invalid of [
    undefined,
    null,
    {},
    { rows: {} },
    { rows: rows.slice(0, 3) },
    { rows: [null, ...rows.slice(1)] },
    { rows: [{ state: "unavailable" }, ...rows.slice(1)] },
    { rows: [{ index: 1, state: "unavailable" }, ...rows.slice(1)] },
    { rows: [{ index: 0 }, ...rows.slice(1)] },
    {
      rows: [
        { index: 0, state: "unavailable", source: "leak" },
        ...rows.slice(1),
      ],
    },
    {
      rows: [
        { index: 0, state: "unchanged", simulatedMonitored: true },
        ...rows.slice(1),
      ],
    },
    {
      rows: [
        {
          index: 0,
          state: "unchanged",
          observedMonitored: "true",
          simulatedMonitored: true,
        },
        ...rows.slice(1),
      ],
    },
    {
      rows: [
        { index: 0, state: "unchanged", observedMonitored: true },
        ...rows.slice(1),
      ],
    },
    {
      rows: [
        {
          index: 0,
          state: "unchanged",
          observedMonitored: true,
          simulatedMonitored: true,
          source: "extra",
        },
        ...rows.slice(1),
      ],
    },
    {
      rows: [
        {
          index: 0,
          state: "will-change",
          observedMonitored: true,
          simulatedMonitored: true,
        },
        ...rows.slice(1),
      ],
    },
    {
      rows: [
        {
          index: 0,
          state: "unchanged",
          observedMonitored: true,
          simulatedMonitored: false,
        },
        ...rows.slice(1),
      ],
    },
  ])
    expect(readDemoSeriesMonitoringBatch(invalid, request)).toBeNull();
});

test("uses observed episodes only, distinguishing empty, unverified and conflict", () => {
  const snapshot = {
    ...fixture,
    copies: fixture.copies.map((copy) => {
      if (copy.kind !== "sonarr") return copy;
      if (
        copy.source === eastItem.source &&
        copy.media.id === eastItem.seriesId
      ) {
        return {
          ...copy,
          episodeEvidence: [
            {
              nativeId: 1,
              season: 1,
              episode: 1,
              hasFile: true,
              monitored: true,
            },
            {
              nativeId: 2,
              season: 1,
              episode: 2,
              hasFile: false,
              monitored: false,
            },
          ],
        };
      }
      return { ...copy, episodeEvidence: [] };
    }),
  };
  const expected = projectDemoSeriesMonitoringBatch(snapshot, request);
  expect(expected?.rows).toMatchObject([
    {
      episodeCounts: {
        observed: 0,
        configured: 0,
        effectiveBefore: 0,
        effectiveAfter: 0,
      },
    },
    {
      episodeCounts: {
        observed: 2,
        configured: 1,
        effectiveBefore: 0,
        effectiveAfter: 1,
      },
    },
    {
      episodeCounts: {
        observed: 0,
        configured: 0,
        effectiveBefore: 0,
        effectiveAfter: null,
      },
    },
    { index: 3, state: "unavailable" },
  ]);
  expect(readDemoSeriesMonitoringBatch(expected, request)).toEqual(expected);
  const items = expected?.rows ?? [];
  const first = items[0];
  const second = items[1];
  if (!first || !second || second.state === "unavailable")
    throw new Error("Missing observation");
  const correct = second.episodeCounts;
  for (const episodeCounts of [
    [],
    {},
    { ...correct, other: 1 },
    { ...correct, observed: "2" },
    { ...correct, observed: 2.5 },
    { ...correct, observed: -1 },
    { ...correct, observed: 100 },
    { ...correct, configured: "1" },
    { ...correct, configured: 1.5 },
    { ...correct, configured: -1 },
    { ...correct, configured: 3 },
    { ...correct, effectiveBefore: 1 },
    { ...correct, effectiveAfter: 2 },
  ])
    expect(
      readDemoSeriesMonitoringBatch(
        { rows: [first, { ...second, episodeCounts }, ...items.slice(2)] },
        request,
      ),
    ).toBeNull();
});

const film = {
  id: east.id,
  title: east.title,
  year: east.year,
  monitored: false,
  hasFile: true,
};
const movie = {
  kind: "movie",
  source: "radarr-main",
  movieId: film.id,
  title: film.title,
  year: film.year,
  expectedMonitored: false,
} as const;
const mixed: DemoMixedMonitoringBatchRequest = {
  items: [movie, { ...eastItem, kind: "series" }],
  targetMonitored: true,
};
function mixedSnapshot(): DemoSeriesSnapshot {
  return {
    library: {
      sources: [
        ...fixture.library.sources,
        {
          id: movie.source,
          kind: "radarr",
          status: "available",
          library: { movies: [film] },
        },
      ],
    },
    copies: [
      ...fixture.copies,
      { source: movie.source, kind: "radarr", media: film },
    ],
  };
}

test("mixed group never substitutes across adapters, even when title, year and native ID match", () => {
  const snapshot = mixedSnapshot();
  const result = projectDemoMixedMonitoringBatch(snapshot, mixed);
  expect(result).toEqual({
    rows: [
      {
        index: 0,
        state: "will-change",
        observedMonitored: false,
        simulatedMonitored: true,
        episodeCounts: null,
        filmHasFile: true,
      },
      {
        index: 1,
        state: "will-change",
        observedMonitored: false,
        simulatedMonitored: true,
        episodeCounts: null,
      },
    ],
  });
  expect(readDemoMixedMonitoringBatch(result, mixed)).toEqual(result);
  expect(
    readDemoSeriesMonitoringBatch(result, {
      items: [eastItem, mainItem],
      targetMonitored: true,
    }),
  ).toBeNull();
  const wrongKind: DemoMixedMonitoringBatchRequest = {
    ...mixed,
    items: [
      { ...movie, source: eastItem.source },
      { ...eastItem, kind: "series" },
    ],
  };
  expect(projectDemoMixedMonitoringBatch(snapshot, wrongKind)?.rows[0]).toEqual(
    { index: 0, state: "unavailable" },
  );
  const denied = { ...snapshot, library: { sources: fixture.library.sources } };
  expect(projectDemoMixedMonitoringBatch(denied, mixed)?.rows[0]).toEqual({
    index: 0,
    state: "unavailable",
  });
  expect(mixedSnapshot()).toEqual(snapshot);
});

test("film evidence needs a unique exact observation and matching flags", () => {
  const snapshot = mixedSnapshot();
  for (const copies of [
    fixture.copies,
    [
      ...snapshot.copies,
      { source: movie.source, kind: "radarr", media: film } as const,
    ],
    [
      ...fixture.copies,
      {
        source: movie.source,
        kind: "radarr",
        media: { ...film, monitored: true },
      } as const,
    ],
    [
      ...fixture.copies,
      {
        source: movie.source,
        kind: "radarr",
        media: { ...film, hasFile: false },
      } as const,
    ],
  ])
    expect(
      projectDemoMixedMonitoringBatch({ ...snapshot, copies }, mixed)?.rows[0],
    ).toEqual({ index: 0, state: "unavailable" });
  expect(
    projectDemoMixedMonitoringBatch(snapshot, {
      ...mixed,
      items: [movie, { ...movie, title: "Not exact" }],
    }),
  ).toBeNull();
  const rows = projectDemoMixedMonitoringBatch(snapshot, mixed)?.rows ?? [];
  const first = rows[0],
    second = rows[1];
  if (!first || !second) throw new Error("Missing observation");
  for (const row of [
    { ...first, filmHasFile: "true" },
    { ...first, filmHasFile: undefined },
    {
      ...first,
      episodeCounts: {
        observed: 1,
        configured: 1,
        effectiveBefore: 0,
        effectiveAfter: 1,
      },
    },
  ])
    expect(
      readDemoMixedMonitoringBatch({ rows: [row, second] }, mixed),
    ).toBeNull();
  expect(
    readDemoMixedMonitoringBatch(
      { rows: [first, { ...second, filmHasFile: true }] },
      mixed,
    ),
  ).toBeNull();
});
