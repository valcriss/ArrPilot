import { expect, test } from "vitest";
import {
  projectDemoSeriesPause,
  projectDemoSeriesActivation,
  readDemoSeriesActivationResult,
  type DemoSeriesActivationRequest,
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

const qualityRequest = {
  ...conditionalRequest,
  restoreAtProfileCutoff: true,
} as const;
const knownFile = {
  episodeId: episodeWithFile.nativeId,
  profileId: 17,
  qualityId: 3,
};
const cutoff = {
  id: 17,
  cutoff: 3,
  ranks: [8, 3, 5],
  files: [knownFile],
};
function qualitySnapshot(profile = cutoff, episodes = [episodeWithFile]) {
  const clean = withEpisodes(episodes);
  return {
    ...clean,
    copies: clean.copies.map((copy) =>
      copy.kind === "sonarr"
        ? { ...copy, episodeQualityProfile: profile }
        : copy,
    ),
  };
}

test("classifies an exact file by the profile order, not opaque quality IDs", () => {
  for (const [qualityId, phase, simulatedMonitored] of [
    [3, "restored", true],
    [5, "restored", true],
    [8, "waiting-for-quality", false],
  ] as const) {
    const source = qualitySnapshot({
      ...cutoff,
      files: [{ ...knownFile, qualityId }],
    });
    const result = projectDemoSeriesPause(source, qualityRequest);
    expect(result).toEqual({
      state: "preview",
      phase,
      observedMonitored: true,
      simulatedMonitored,
    });
    expect(readDemoSeriesPauseResult(result, qualityRequest)).toEqual(result);
    if (phase === "waiting-for-quality")
      expect(readDemoSeriesPauseResult(result, conditionalRequest)).toBeNull();
  }
  expect(
    projectDemoSeriesPause(qualitySnapshot(cutoff, [episodeMissing]), {
      ...qualityRequest,
      restoreWhenFilesPresent: [position(episodeMissing)],
    }),
  ).toMatchObject({ phase: "waiting-for-files" });
  expect(
    projectDemoSeriesPause(qualitySnapshot(), {
      ...qualityRequest,
      simulatedDay: choice.startsOn,
    }),
  ).toMatchObject({ phase: "paused" });
  expect(
    projectDemoSeriesPause(qualitySnapshot(), {
      ...qualityRequest,
      restoreWhenFilesPresent: undefined,
    }),
  ).toBeNull();
});

test("incomplete or conflicting quality evidence never proves restoration", () => {
  const unknown = { state: "unknown-quality" };
  expect(readDemoSeriesPauseResult(unknown, qualityRequest)).toEqual(unknown);
  expect(readDemoSeriesPauseResult(unknown, conditionalRequest)).toBeNull();
  expect(
    readDemoSeriesPauseResult(unknown, {
      ...qualityRequest,
      simulatedDay: choice.startsOn,
    }),
  ).toBeNull();
  expect(
    projectDemoSeriesPause(withEpisodes([episodeWithFile]), qualityRequest),
  ).toEqual(unknown);
  for (const policy of [
    { ...cutoff, id: 0 },
    { ...cutoff, ranks: [3, 0] },
    { ...cutoff, ranks: [3, 3] },
    { ...cutoff, cutoff: 99 },
    { ...cutoff, files: [] },
    { ...cutoff, files: [knownFile, knownFile] },
    { ...cutoff, files: [{ ...knownFile, profileId: 29 }] },
    { ...cutoff, files: [{ ...knownFile, qualityId: 7 }] },
    { ...cutoff, files: [{ ...knownFile, episodeId: 22 }] },
  ])
    expect(
      projectDemoSeriesPause(qualitySnapshot(policy), qualityRequest),
    ).toEqual(unknown);

  const otherEpisode = { ...episodeWithFile, episode: 9, nativeId: 19 };
  const lowerAndUnknown = qualitySnapshot(
    { ...cutoff, files: [{ ...knownFile, qualityId: 8 }] },
    [episodeWithFile, otherEpisode],
  );
  expect(
    projectDemoSeriesPause(lowerAndUnknown, {
      ...qualityRequest,
      restoreWhenFilesPresent: [
        position(otherEpisode),
        position(episodeWithFile),
      ],
    }),
  ).toEqual(unknown);
});

const activation: DemoSeriesActivationRequest = {
  ...selection,
  expectedMonitored: false,
  activatesOn: "2026-12-12",
  simulatedDay: "2026-12-12",
};

test("dated activation is an explicit simulation for one inactive series only", () => {
  const previous = snapshot(false);
  for (const [simulatedDay, phase, simulatedMonitored] of [
    ["2026-12-11", "before", false],
    ["2026-12-12", "activated", true],
    ["2026-12-13", "activated", true],
  ] as const) {
    const request = { ...activation, simulatedDay };
    const result = projectDemoSeriesActivation(previous, request);
    expect(result).toEqual({
      state: "preview",
      phase,
      observedMonitored: false,
      simulatedMonitored,
    });
    expect(readDemoSeriesActivationResult(result, request)).toEqual(result);
  }
  expect(previous).toEqual(snapshot(false));
  expect(projectDemoSeriesActivation(snapshot(true), activation)).toEqual({
    state: "conflict",
  });
  expect(
    readDemoSeriesActivationResult({ state: "conflict" }, activation),
  ).toEqual({ state: "conflict" });
});

test("inaccessible or mismatched copies and malformed activation never imply a new state", () => {
  const good = snapshot(false);
  const unavailable = { state: "unavailable" };
  for (const stale of [
    { ...good, library: { sources: [] } },
    { ...good, copies: [] },
    { ...good, copies: snapshot(true).copies },
    { ...good, copies: [...good.copies, ...good.copies] },
  ])
    expect(projectDemoSeriesActivation(stale, activation)).toEqual(unavailable);
  expect(readDemoSeriesActivationResult(unavailable, activation)).toEqual(
    unavailable,
  );
  expect(
    projectDemoSeriesActivation(good, { ...activation, title: "Not this one" }),
  ).toEqual(unavailable);
  for (const request of [
    { ...activation, activatesOn: "2026-02-29" },
    { ...activation, simulatedDay: "now" },
    { ...activation, expectedMonitored: true as unknown as false },
  ]) {
    expect(projectDemoSeriesActivation(good, request)).toBeNull();
    expect(readDemoSeriesActivationResult(unavailable, request)).toBeNull();
  }
  for (const input of [
    undefined,
    null,
    {},
    { state: "restored" },
    { state: "preview" },
    {
      state: "preview",
      phase: "before",
      observedMonitored: false,
      simulatedMonitored: true,
    },
    {
      state: "preview",
      phase: "activated",
      observedMonitored: true,
      simulatedMonitored: true,
    },
    {
      state: "preview",
      phase: "activated",
      observedMonitored: false,
      simulatedMonitored: false,
    },
    { state: "preview", phase: "activated", observedMonitored: false },
  ])
    expect(readDemoSeriesActivationResult(input, activation)).toBeNull();
});
