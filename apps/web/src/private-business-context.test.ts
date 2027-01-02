import { expect, test } from "vitest";
import {
  parseBusinessContext,
  parseBusinessCatalogue,
} from "./private-business-context";
const id = "arr-11111111-1111-4111-8111-111111111111",
  foreign = "arr-22222222-2222-4222-8222-222222222222";
const source = { id, kind: "radarr" as const, name: "Fixture Radarr" };
const capabilities = {
  administrator: false,
  configured: true,
  sources: true,
  catalogue: true,
  metadataSearch: false,
  releaseSearch: false,
  nativeMovieMonitoring: false,
  nativeEpisodeMonitoring: false,
  nativeGroupMonitoring: false,
  wantedReview: false,
  wantedPreferences: false,
  wantedPreferencesWrite: false,
  nativeTargetedSearch: false,
  nativeReleaseGrab: false,
  nativeMovieAddition: false,
  nativeSeriesAddition: false,
  statistics: false,
  queue: false,
  history: false,
  journal: false,
  notificationsHealth: false,
  notificationsDownload: false,
  notificationsCalendar: false,
  diagnostics: false,
  incidents: false,
  calendar: false,
  watch: false,
  taste: false,
  lists: false,
  goals: false,
  goalsWrite: false,
};
const context = {
  state: "listed",
  items: [source],
  truncated: false,
  csrf: "a".repeat(43),
  capabilities,
};
test("read-only context rejects metadata, duplicate, foreign-shaped source and impossible capability combinations", () => {
  expect(parseBusinessContext(context)).toMatchObject({
    items: [source],
    capabilities,
  });
  for (const raw of [
    { ...context, items: [{ ...source, baseUrl: "https://private.invalid" }] },
    { ...context, items: [source, source] },
    { ...context, items: [{ ...source, id: "invalid" }] },
    { ...context, csrf: "not-a-csrf" },
    { ...context, capabilities: { ...capabilities, sources: false } },
    { ...context, capabilities: { ...capabilities, configured: false } },
    { ...context, capabilities: { ...capabilities, releaseGrab: true } },
    { ...context, capabilities: { ...capabilities, goalsWrite: true } },
    {
      ...context,
      capabilities: { ...capabilities, nativeGroupMonitoring: true },
    },
    { ...context, role: "custom:example" },
  ])
    expect(parseBusinessContext(raw)).toBeNull();
});
test("catalogue projection never retains rows from another source or fields outside business display", () => {
  const row = {
    source: id,
    kind: "film",
    nativeId: 7,
    canonicalId: 123,
    title: "Fictional film",
    year: 2027,
    fileState: "reported",
    monitored: true,
    privatePath: "ignored",
  };
  const result = {
    basis: "fresh-authorized-source-copy-search",
    kind: "film",
    physicalFileEvidence: "not-checked",
    sources: [{ source: id, state: "observed", kind: "film" }],
    partial: false,
    total: 1,
    offset: 0,
    pageSize: 20,
    continuationUnavailable: false,
    responseLimited: false,
    nextCursor: null,
    rows: [row],
  };
  expect(
    parseBusinessCatalogue({ state: "library-search", result }, source, "film"),
  ).toMatchObject({
    rows: [{ source: id, nativeId: 7, title: "Fictional film" }],
  });
  expect(
    JSON.stringify(
      parseBusinessCatalogue(
        { state: "library-search", result },
        source,
        "film",
      ),
    ),
  ).not.toContain("privatePath");
  expect(
    parseBusinessCatalogue(
      {
        state: "library-search",
        result: { ...result, rows: [{ ...row, source: foreign }] },
      },
      source,
      "film",
    ),
  ).toBeNull();
  expect(
    parseBusinessCatalogue(
      {
        state: "library-search",
        result: {
          ...result,
          sources: [{ source: foreign, state: "observed" }],
        },
      },
      source,
      "film",
    ),
  ).toBeNull();
  expect(
    parseBusinessCatalogue({ state: "denied" }, source, "film"),
  ).toBeNull();
});

test("scheduler capability is only valid for a configured native search administrator", () => {
  const ready = {
    ...capabilities,
    administrator: true,
    wantedReview: true,
    nativeTargetedSearch: true,
    scheduler: true,
  };
  expect(
    parseBusinessContext({ ...context, capabilities: ready })?.capabilities
      .scheduler,
  ).toBe(true);
  for (const invalid of [
    { ...ready, administrator: false },
    { ...ready, nativeTargetedSearch: false },
    { ...ready, scheduler: false },
  ])
    expect(
      parseBusinessContext({ ...context, capabilities: invalid }),
    ).toBeNull();
});

test("named series capability requires independent operator flag and editable goal context", () => {
  const raw = {
    ...context,
    capabilities: {
      ...capabilities,
      goals: true,
      goalsWrite: true,
      qualityGoalSeries: true,
    },
  };
  expect(parseBusinessContext(raw)).toMatchObject({
    capabilities: { qualityGoalSeries: true },
  });
  expect(
    parseBusinessContext({
      ...raw,
      capabilities: { ...raw.capabilities, goalsWrite: false },
    }),
  ).toBeNull();
  expect(
    parseBusinessContext({
      ...raw,
      capabilities: { ...raw.capabilities, qualityGoalSeries: false },
    }),
  ).toBeNull();
});

test("named Radarr reference capability requires the editable goal context", () => {
  const raw = {
    ...context,
    capabilities: {
      ...capabilities,
      goals: true,
      goalsWrite: true,
      qualityGoalFilmReferences: true,
    },
  };
  expect(parseBusinessContext(raw)).toMatchObject({
    capabilities: { qualityGoalFilmReferences: true },
  });
  expect(
    parseBusinessContext({
      ...raw,
      capabilities: { ...raw.capabilities, goalsWrite: false },
    }),
  ).toBeNull();
  expect(
    parseBusinessContext({
      ...raw,
      capabilities: { ...raw.capabilities, qualityGoalFilmReferences: false },
    }),
  ).toBeNull();
});

test("named schedule capability cannot leak without manual reference and independent scheduler capability", () => {
  const raw = {
    ...context,
    capabilities: {
      ...capabilities,
      goals: true,
      goalsWrite: true,
      qualityGoalSeries: true,
      qualityGoalScheduler: true,
      qualityGoalNamedScheduler: true,
    },
  };
  expect(parseBusinessContext(raw)).toMatchObject({
    capabilities: { qualityGoalNamedScheduler: true },
  });
  const { qualityGoalSeries: _, ...withoutSeries } = raw.capabilities;
  void _;
  expect(
    parseBusinessContext({ ...raw, capabilities: withoutSeries }),
  ).toBeNull();
  const { qualityGoalScheduler: skip, ...withoutScheduler } = raw.capabilities;
  void skip;
  expect(
    parseBusinessContext({ ...raw, capabilities: withoutScheduler }),
  ).toBeNull();
});

test("Sonarr aggregate hint is rejected without exact-series capability", () => {
  const raw = {
    ...context,
    capabilities: {
      ...capabilities,
      goals: true,
      goalsWrite: true,
      qualityGoalSeries: true,
      qualityGoalSeriesAggregates: true,
    },
  };
  expect(parseBusinessContext(raw)).toMatchObject({
    capabilities: { qualityGoalSeriesAggregates: true },
  });
  const { qualityGoalSeries: skip, ...rest } = raw.capabilities;
  void skip;
  expect(parseBusinessContext({ ...raw, capabilities: rest })).toBeNull();
  expect(
    parseBusinessContext({
      ...raw,
      capabilities: { ...raw.capabilities, qualityGoalSeriesAggregates: false },
    }),
  ).toBeNull();
});

test("aggregate schedule hint requires manual aggregate and named schedule capabilities", () => {
  const raw = {
    ...context,
    capabilities: {
      ...capabilities,
      goals: true,
      goalsWrite: true,
      qualityGoalSeries: true,
      qualityGoalSeriesAggregates: true,
      qualityGoalScheduler: true,
      qualityGoalNamedScheduler: true,
      qualityGoalSeriesAggregateScheduler: true,
    },
  };
  expect(parseBusinessContext(raw)).toMatchObject({
    capabilities: { qualityGoalSeriesAggregateScheduler: true },
  });
  const { qualityGoalSeriesAggregates: skip, ...withoutAggregate } =
    raw.capabilities;
  void skip;
  expect(
    parseBusinessContext({ ...raw, capabilities: withoutAggregate }),
  ).toBeNull();
  const { qualityGoalNamedScheduler: skip2, ...withoutNamed } =
    raw.capabilities;
  void skip2;
  expect(
    parseBusinessContext({ ...raw, capabilities: withoutNamed }),
  ).toBeNull();
});
