import { expect, test } from "vitest";
import {
  projectDemoSeriesPause,
  readDemoSeriesPauseResult,
  validDemoSeriesPauseDays,
} from "./demo-series-monitoring-pause.js";
import type { DemoSeriesSnapshot } from "./demo-series-seasons.js";

const source = "sonarr-main";
const series = { id: 21, title: "Test", year: 2020, monitored: true };
const selection = {
  source,
  seriesId: series.id,
  title: series.title,
  year: series.year,
};
const choice = {
  startsOn: "2026-12-10",
  endsOn: "2026-12-12",
  simulatedDay: "2026-12-10",
  expectedMonitored: true,
};
function snapshot(monitored = true): DemoSeriesSnapshot {
  const media = { ...series, monitored };
  return {
    library: {
      sources: [
        {
          id: source,
          kind: "sonarr",
          status: "available",
          library: { series: [media] },
        },
      ],
    },
    copies: [{ source, kind: "sonarr", media }],
  };
}

test("represents the entire UTC interval without ever changing observed state", () => {
  const original = snapshot();
  for (const [simulatedDay, phase, simulatedMonitored] of [
    ["2026-12-09", "before", true],
    ["2026-12-10", "paused", false],
    ["2026-12-11", "paused", false],
    ["2026-12-12", "restored", true],
    ["2026-12-13", "restored", true],
  ] as const) {
    const request = { ...selection, ...choice, simulatedDay };
    const result = projectDemoSeriesPause(original, request);
    expect(result).toEqual({
      state: "preview",
      phase,
      observedMonitored: true,
      simulatedMonitored,
    });
    expect(readDemoSeriesPauseResult(result, request)).toEqual(result);
  }
  expect(original).toEqual(snapshot());
  expect(
    projectDemoSeriesPause(snapshot(false), {
      ...selection,
      ...choice,
      expectedMonitored: false,
      simulatedDay: choice.endsOn,
    }),
  ).toEqual({
    state: "preview",
    phase: "restored",
    observedMonitored: false,
    simulatedMonitored: false,
  });
});

test("rejects invalid dates, contradictions, ambiguous or inaccessible copies and stale outputs", () => {
  const request = { ...selection, ...choice };
  for (const invalid of [
    { ...request, startsOn: "2026-02-29" },
    { ...request, endsOn: "2027-13-01" },
    { ...request, simulatedDay: "when" },
    { ...request, endsOn: request.startsOn },
    { ...request, endsOn: "2027-12-12" },
  ]) {
    expect(validDemoSeriesPauseDays(invalid)).toBe(false);
    expect(projectDemoSeriesPause(snapshot(), invalid)).toBeNull();
    expect(
      readDemoSeriesPauseResult({ state: "conflict" }, invalid),
    ).toBeNull();
  }
  expect(projectDemoSeriesPause(snapshot(false), request)).toEqual({
    state: "conflict",
  });
  expect(readDemoSeriesPauseResult({ state: "conflict" }, request)).toEqual({
    state: "conflict",
  });
  for (const missing of [
    { library: { sources: [] }, copies: snapshot().copies },
    { library: snapshot().library, copies: [] },
    { ...snapshot(), copies: [...snapshot().copies, ...snapshot().copies] },
    { ...snapshot(), copies: snapshot(false).copies },
  ])
    expect(projectDemoSeriesPause(missing, request)).toEqual({
      state: "unavailable",
    });
  for (const invalid of [
    null,
    {},
    { state: "other" },
    { state: "preview" },
    { state: "preview", phase: "before" },
    {
      state: "preview",
      phase: "paused",
      observedMonitored: false,
      simulatedMonitored: false,
    },
    {
      state: "preview",
      phase: "paused",
      observedMonitored: true,
      simulatedMonitored: true,
    },
  ])
    expect(readDemoSeriesPauseResult(invalid, request)).toBeNull();
});

const episodeWithFile = {
  season: 1,
  episode: 6,
  nativeId: 16,
  monitored: false,
  hasFile: true,
};
const episodeMissing = {
  season: 1,
  episode: 5,
  nativeId: 15,
  monitored: true,
  hasFile: false,
};
const specialWithFile = {
  ...episodeWithFile,
  season: 0,
  episode: 1,
  nativeId: 1,
};
const position = ({ season, episode }: typeof episodeWithFile) => ({
  season,
  episode,
});
const conditionalRequest = {
  ...selection,
  ...choice,
  simulatedDay: choice.endsOn,
  restoreWhenFilesPresent: [position(episodeWithFile)],
};
function withEpisodes(
  episodes: (typeof episodeWithFile)[],
  monitored = true,
): DemoSeriesSnapshot {
  const clean = snapshot(monitored);
  return {
    ...clean,
    copies: [
      {
        source,
        kind: "sonarr",
        media: { ...series, monitored },
        episodeEvidence: episodes,
      },
    ],
  };
}

test("only checks affirmative file evidence for exactly the requested episodes after the earliest review day", () => {
  const original = withEpisodes([
    episodeMissing,
    episodeWithFile,
    specialWithFile,
  ]);
  const restored = projectDemoSeriesPause(original, {
    ...conditionalRequest,
    restoreWhenFilesPresent: [
      position(specialWithFile),
      position(episodeWithFile),
    ],
  });
  expect(restored).toEqual({
    state: "preview",
    phase: "restored",
    observedMonitored: true,
    simulatedMonitored: true,
  });
  const waitingRequest = {
    ...conditionalRequest,
    restoreWhenFilesPresent: [
      position(episodeMissing),
      position(episodeWithFile),
    ],
  };
  const waiting = projectDemoSeriesPause(original, waitingRequest);
  expect(waiting).toEqual({
    state: "preview",
    phase: "waiting-for-files",
    observedMonitored: true,
    simulatedMonitored: false,
  });
  expect(readDemoSeriesPauseResult(waiting, waitingRequest)).toEqual(waiting);
  expect(
    readDemoSeriesPauseResult(waiting, {
      ...choice,
      simulatedDay: choice.endsOn,
    }),
  ).toBeNull();
  expect(
    readDemoSeriesPauseResult(waiting, {
      ...waitingRequest,
      simulatedDay: choice.startsOn,
    }),
  ).toBeNull();
  expect(
    projectDemoSeriesPause(original, {
      ...waitingRequest,
      simulatedDay: choice.startsOn,
    }),
  ).toMatchObject({ phase: "paused" });
  expect(
    projectDemoSeriesPause(withEpisodes([episodeWithFile], false), {
      ...conditionalRequest,
      expectedMonitored: false,
    }),
  ).toMatchObject({ phase: "restored", simulatedMonitored: false });
  expect(original).toEqual(
    withEpisodes([episodeMissing, episodeWithFile, specialWithFile]),
  );
});

test("unknown, unavailable, malformed and stale evidence never creates a simulated next state", () => {
  const unknown = { state: "unknown-episode" };
  expect(projectDemoSeriesPause(withEpisodes([]), conditionalRequest)).toEqual(
    unknown,
  );
  expect(
    projectDemoSeriesPause(withEpisodes([episodeMissing]), {
      ...conditionalRequest,
      restoreWhenFilesPresent: [
        position(episodeWithFile),
        position(episodeMissing),
      ],
    }),
  ).toEqual(unknown);
  expect(readDemoSeriesPauseResult(unknown, conditionalRequest)).toEqual(
    unknown,
  );
  expect(readDemoSeriesPauseResult(unknown, choice)).toBeNull();
  for (const snapshotWithoutProof of [
    snapshot(),
    withEpisodes([episodeWithFile, { ...episodeWithFile, hasFile: false }]),
    withEpisodes([
      { ...episodeWithFile, hasFile: undefined as unknown as boolean },
    ]),
  ]) {
    expect(
      projectDemoSeriesPause(snapshotWithoutProof, conditionalRequest),
    ).toEqual({ state: "unavailable" });
  }
  expect(
    projectDemoSeriesPause(
      withEpisodes([episodeWithFile], false),
      conditionalRequest,
    ),
  ).toEqual({ state: "conflict" });
  for (const restoreWhenFilesPresent of [
    [],
    [position(episodeWithFile), position(episodeWithFile)],
    [{ season: -1, episode: 1 }],
    [{ season: 1, episode: 0 }],
  ]) {
    expect(
      projectDemoSeriesPause(snapshot(), {
        ...conditionalRequest,
        restoreWhenFilesPresent,
      }),
    ).toBeNull();
  }
});
