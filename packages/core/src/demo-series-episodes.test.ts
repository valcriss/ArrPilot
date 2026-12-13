import { expect, test } from "vitest";
import {
  projectDemoSeriesEpisodes,
  readDemoSeriesEpisodes,
  withDemoEpisodeMonitoring,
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

test("additive keeps unrelated observed monitoring; exclusive removes it without touching file evidence", () => {
  const request = [position(1, 9), position(2, 1)];
  const result = projectDemoSeriesEpisodes(
    {
      library,
      copies: [
        west,
        {
          ...east,
          media: { ...series, monitored: false },
          episodeEvidence: [
            facts(0, 2),
            { ...facts(1, 9), monitored: false },
            facts(2, 1),
          ],
        },
      ],
    },
    selection,
    request,
  )!;
  const additive = withDemoEpisodeMonitoring(result, "additive");
  const exclusive = withDemoEpisodeMonitoring(result, "exclusive");
  expect(additive.monitoringPreview).toEqual({
    mode: "additive",
    state: "consultative",
    scope: "observed-only",
    effects: [
      { ...position(0, 2), effect: "keep" },
      { ...position(1, 9), effect: "enable" },
      { ...position(2, 1), effect: "keep" },
    ],
  });
  expect(exclusive.monitoringPreview?.effects).toEqual([
    { ...position(0, 2), effect: "disable" },
    { ...position(1, 9), effect: "enable" },
    { ...position(2, 1), effect: "keep" },
  ]);
  expect(exclusive.observations).toEqual(result.observations);
  expect(exclusive.observations?.seriesMonitored).toBe(false);
  expect(exclusive.observations?.episodes.every(({ hasFile }) => hasFile)).toBe(
    true,
  );
  expect(readDemoSeriesEpisodes(additive, request, "additive")).toEqual(
    additive,
  );
  expect(readDemoSeriesEpisodes(exclusive, request, "exclusive")).toEqual(
    exclusive,
  );
  expect(readDemoSeriesEpisodes(exclusive, request)).toBeNull();
  expect(readDemoSeriesEpisodes(result, request, "exclusive")).toBeNull();
  expect(readDemoSeriesEpisodes(additive, request, "exclusive")).toBeNull();

  const comparison = exclusive.monitoringPreview!;
  const [first, ...rest] = comparison.effects!;
  for (const bad of [
    null,
    "exclusive",
    {},
    { ...comparison, state: "applied" },
    { ...comparison, scope: "all" },
    { ...comparison, effects: null },
    { ...comparison, effects: rest },
    { ...comparison, effects: [null, ...rest] },
    { ...comparison, effects: [position(0, 2), ...rest] },
    { ...comparison, effects: [{ ...first, effect: "keep" }, ...rest] },
    { ...comparison, effects: [{ ...first, episode: 3 }, ...rest] },
  ])
    expect(
      readDemoSeriesEpisodes(
        {
          ...exclusive,
          monitoringPreview: bad,
        },
        request,
        "exclusive",
      ),
    ).toBeNull();
});

test("comparison fails closed for absent, unknown or unproven scope", () => {
  const missing = projectDemoSeriesEpisodes(
    { ...snapshot, copies: [] },
    selection,
  )!;
  const absent = projectDemoSeriesEpisodes(snapshot, selection)!;
  const empty = projectDemoSeriesEpisodes(
    { ...snapshot, copies: [{ ...east, episodeEvidence: [] }] },
    selection,
  )!;
  const unknown = projectDemoSeriesEpisodes(snapshot, selection, [
    position(3, 5),
  ])!;
  for (const [result, request, state] of [
    [missing, undefined, "unavailable"],
    [absent, undefined, "needs-selection"],
    [empty, undefined, "needs-selection"],
    [unknown, [position(3, 5)], "needs-selection"],
    [
      { observation: "observed", episodes: [position(1, 9)] },
      undefined,
      "unavailable",
    ],
  ] as const) {
    const input = {
      ...result,
      episodes: result.episodes === null ? null : [...result.episodes],
    };
    const compared = withDemoEpisodeMonitoring(input, "exclusive");
    expect(compared.monitoringPreview).toEqual({
      mode: "exclusive",
      state,
      scope: "observed-only",
      effects: null,
    });
    expect(readDemoSeriesEpisodes(compared, request, "exclusive")).toEqual(
      compared,
    );
    expect(
      readDemoSeriesEpisodes(
        {
          ...compared,
          monitoringPreview: { ...compared.monitoringPreview, effects: [] },
        },
        request,
        "exclusive",
      ),
    ).toBeNull();
  }
});

test("season comparisons expand exact observed positions and keep unselected specials unchanged", () => {
  const result = projectDemoSeriesEpisodes(
    {
      library,
      copies: [
        west,
        {
          ...east,
          episodeEvidence: [
            facts(0, 2),
            { ...facts(0, 3), monitored: false },
            { ...facts(1, 9), monitored: false },
            facts(2, 1),
          ],
        },
      ],
    },
    selection,
  )!;
  const exclusive = withDemoEpisodeMonitoring(result, "exclusive", [1]);
  expect(exclusive.monitoringPreview).toEqual({
    mode: "exclusive",
    state: "consultative",
    scope: "observed-only",
    seasons: [1],
    effects: [
      { ...position(0, 2), effect: "keep" },
      { ...position(1, 9), effect: "enable" },
      { ...position(2, 1), effect: "disable" },
    ],
  });
  const explicitSpecial = withDemoEpisodeMonitoring(result, "additive", [1, 0]);
  expect(explicitSpecial.monitoringPreview).toMatchObject({
    seasons: [0, 1],
    effects: [
      { ...position(0, 2), effect: "keep" },
      { ...position(0, 3), effect: "enable" },
      { ...position(1, 9), effect: "enable" },
      { ...position(2, 1), effect: "keep" },
    ],
  });
  expect(
    readDemoSeriesEpisodes(explicitSpecial, undefined, "additive", [0, 1]),
  ).toEqual(explicitSpecial);
  expect(
    readDemoSeriesEpisodes(exclusive, undefined, "exclusive", [2]),
  ).toBeNull();
  expect(readDemoSeriesEpisodes(exclusive, undefined, "exclusive")).toBeNull();
  expect(
    readDemoSeriesEpisodes(exclusive, [position(1, 9)], "exclusive", [1]),
  ).toBeNull();
  expect(
    readDemoSeriesEpisodes(exclusive, undefined, undefined, [1]),
  ).toBeNull();
  for (const seasons of [undefined, [2], [1, 2], null, "1"]) {
    const preview = { ...exclusive.monitoringPreview, seasons };
    expect(
      readDemoSeriesEpisodes(
        { ...exclusive, monitoringPreview: preview },
        undefined,
        "exclusive",
        [1],
      ),
    ).toBeNull();
  }
  const preview = { ...exclusive.monitoringPreview };
  delete preview.seasons;
  expect(
    readDemoSeriesEpisodes(
      { ...exclusive, monitoringPreview: preview },
      undefined,
      "exclusive",
      [1],
    ),
  ).toBeNull();
  expect(exclusive.observations).toEqual(result.observations);
  for (const seasons of [[1, 3], [1, 1], [], [-1]]) {
    const declined = withDemoEpisodeMonitoring(result, "exclusive", seasons);
    expect(declined.monitoringPreview).toEqual({
      mode: "exclusive",
      state: "unknown-season",
      scope: "observed-only",
      effects: null,
    });
    expect(
      readDemoSeriesEpisodes(declined, undefined, "exclusive", seasons),
    ).toEqual(declined);
  }
  const missing = projectDemoSeriesEpisodes(
    { library, copies: [west] },
    selection,
  )!;
  expect(
    withDemoEpisodeMonitoring(missing, "exclusive", [1]).monitoringPreview,
  ).toMatchObject({ state: "unavailable", effects: null });
});

test("only advertises file comparison for an observed present non-special episode", () => {
  const record = {
    episodeId: 9,
    fileId: 90,
    resolution: null,
    sizeBytes: null,
    customFormatScore: null,
  };
  const result = projectDemoSeriesEpisodes(
    {
      library,
      copies: [
        { ...east, episodeReleaseFiles: [record, { ...record, episodeId: 2 }] },
        west,
      ],
    },
    selection,
  );
  expect(
    result?.observations?.episodes.map((row) => row.fileComparisonAvailable),
  ).toEqual([undefined, true, undefined]);
  expect(readDemoSeriesEpisodes(result)).toEqual(result);
  const tampered = structuredClone(result);
  if (!tampered?.observations) throw new Error("Missing observations");
  const present = tampered.observations.episodes.find(
    (row) => row.fileComparisonAvailable,
  );
  if (!present) throw new Error("Missing marker");
  present.hasFile = false;
  expect(readDemoSeriesEpisodes(tampered)).toBeNull();
});
