import { expect, test } from "vitest";
import {
  admitsProductionSourceAction,
  productionSourceSelectorsAdmitted,
} from "./production-source-action-policy.js";
test("explicit production allowlist admits pinned connection lifecycle and bounded catalogue queries only", () => {
  for (const action of [
    "list",
    "test",
    "activate",
    "disable",
    "read",
    "library-search",
    "library-overview",
    "calendar-overview",
    "grouped-calendar",
    "source-diagnostics",
    "journal",
    "source-notification-inbox",
    "preference-read",
    "preference-save",
    "watch-read",
    "watch-save",
    "taste-read",
    "taste-save",
    "lists-read",
    "quality-goal-list",
    "quality-goal-read",
    "quality-goal-create",
    "quality-goal-refresh",
    "quality-goal-manage",
  ]) {
    expect(admitsProductionSourceAction({ action }, false)).toBe(true);
    expect(admitsProductionSourceAction({ action }, true)).toBe(false);
  }
  for (const action of [
    "targeted-search-execute",
    "movie-addition-batch-confirm",
    "series-addition-batch-confirm",
    "release-grab-execute",
    "command-reconcile",
    "notification-mark",
    "notification-preference",
    "notification-delivery-test",
    "calendar-subscription-issue",
    "lists-save",
    "review",
    "unknown",
  ])
    expect(admitsProductionSourceAction({ action }, false)).toBe(false);
  for (const review of [
    "wanted",
    "quality",
    "queue",
    "history",
    "media-evidence",
    "radarr-page",
    "radarr-lookup",
    "sonarr-lookup",
    "radarr-prepare-addition",
    "sonarr-prepare-addition",
  ])
    expect(
      admitsProductionSourceAction({ action: "review", review }, true),
    ).toBe(true);
  for (const review of ["releases", "unknown", null])
    expect(
      admitsProductionSourceAction({ action: "review", review }, true),
    ).toBe(false);
  for (const input of [null, [], "list", {}, { action: 5 }])
    expect(admitsProductionSourceAction(input, false)).toBe(false);
});

test("root and query selectors cannot bypass approved source pins", () => {
  const approved = (id: string) => id === "one" || id === "two";
  for (const input of [
    { action: "list" },
    { action: "read", draftId: "one" },
    { action: "library-overview", sources: ["one", "two"] },
    { action: "library-search", query: { sources: ["one"] } },
    { draftId: "two", query: { source: "two" } },
  ])
    expect(productionSourceSelectorsAdmitted(input, approved)).toBe(true);
  for (const input of [
    null,
    [],
    "one",
    { draftId: "foreign" },
    { draftId: 1 },
    { sources: ["one", "foreign"] },
    { sources: "one" },
    { sources: Array(17).fill("one") },
    { query: null },
    { query: [] },
    { query: 1 },
    { query: { sources: ["foreign"] } },
    { query: { source: "foreign" } },
    { draftId: "one", query: { source: undefined } },
  ])
    expect(productionSourceSelectorsAdmitted(input, approved)).toBe(false);
});

test("grouped calendar accepts only bounded unique typed approved selections", () => {
  const ok = (id: string) => id === "first" || id === "second";
  const request = (sources: unknown) => ({
    action: "grouped-calendar",
    query: { sources, window: { from: "2027-01-01", to: "2027-01-14" } },
  });
  expect(
    productionSourceSelectorsAdmitted(
      request([
        { source: "first", kind: "radarr" },
        { source: "second", kind: "sonarr" },
      ]),
      ok,
    ),
  ).toBe(true);
  for (const sources of [
    [],
    ["first"],
    [{ source: "foreign", kind: "radarr" }],
    [{ source: "first", kind: "invalid" }],
    [{ source: "first", kind: "radarr", other: "foreign" }],
    [
      { source: "first", kind: "radarr" },
      { source: "first", kind: "sonarr" },
    ],
    Array(5).fill({ source: "first", kind: "radarr" }),
  ])
    expect(productionSourceSelectorsAdmitted(request(sources), ok)).toBe(false);
  expect(
    productionSourceSelectorsAdmitted({ action: "grouped-calendar" }, ok),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      {
        action: "library-search",
        query: { sources: [{ source: "first", kind: "radarr" }] },
      },
      ok,
    ),
  ).toBe(false);
});

test("production permits only owner-local list operations, not sharing or malformed requests", () => {
  for (const action of [
    "create",
    "rename",
    "delete",
    "add-item",
    "remove-item",
    "move-item",
  ])
    expect(
      admitsProductionSourceAction(
        { action: "lists-save", operation: { action } },
        false,
      ),
    ).toBe(true);
  for (const operation of [
    null,
    [],
    { action: "share" },
    { action: "unshare" },
    { action: "unknown" },
  ])
    expect(
      admitsProductionSourceAction({ action: "lists-save", operation }, false),
    ).toBe(false);
});

test("single-film goal source pin rejects unknown nested source, group and multi-target", () => {
  const approved = (id: string) => id === "one";
  const target = {
    source: "one",
    target: { kind: "film", movieId: 1, tmdbId: 2 },
  };
  const good = {
    action: "quality-goal-create",
    query: {
      targets: [target],
      criterion: "declared-file",
      dueOn: null,
      confirmedByUser: true,
    },
  };
  expect(productionSourceSelectorsAdmitted(good, approved)).toBe(true);
  for (const query of [
    { ...good.query, targets: [{ ...target, source: "foreign" }] },
    { ...good.query, targets: [target, target] },
    { ...good.query, group: {} },
    {
      ...good.query,
      targets: [
        { ...target, target: { kind: "episode", movieId: 1, tmdbId: 2 } },
      ],
    },
  ])
    expect(
      productionSourceSelectorsAdmitted({ ...good, query }, approved),
    ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      { action: "quality-goal-list", query: { sources: ["one"], page: 1 } },
      approved,
    ),
  ).toBe(true);
  expect(
    productionSourceSelectorsAdmitted(
      {
        action: "quality-goal-list",
        query: { sources: ["one", "one"], page: 1 },
      },
      approved,
    ),
  ).toBe(false);
});

test("production singleton native addition requires an explicit opt-in and never admits batch or other writes", () => {
  for (const kind of ["movie", "series"]) {
    for (const action of [
      "availability",
      "access-status",
      "access-prepare",
      "access-confirm",
      "prepare",
      "confirm",
      "receipt",
      "reconcile",
    ]) {
      const value = { action: kind + "-addition-" + action };
      expect(admitsProductionSourceAction(value, false)).toBe(false);
      expect(admitsProductionSourceAction(value, false, true)).toBe(true);
      expect(admitsProductionSourceAction(value, true, true)).toBe(false);
    }
    for (const suffix of [
      "batch-confirm",
      "batch-prepare",
      "execute",
      "cancel",
    ])
      expect(
        admitsProductionSourceAction(
          { action: kind + "-addition-" + suffix },
          false,
          true,
        ),
      ).toBe(false);
  }
  for (const action of [
    "release-grab-execute",
    "targeted-search-execute",
    "movie-monitoring-confirm",
    "episode-monitoring-confirm",
  ])
    expect(admitsProductionSourceAction({ action }, false, true)).toBe(false);
});

test("production release review admits only explicit bounded consultative requests", () => {
  const source = "arr-11111111-1111-4111-8111-111111111111";
  const request = (query: unknown) => ({
    action: "review",
    review: "releases",
    draftId: source,
    query,
  });
  const base = { source, target: { kind: "film", movieId: 7, tmdbId: 42 } };
  const sessionId = "11111111-1111-4111-8111-111111111111";
  for (const q of [
    base,
    { ...base, sessionId, page: 2, filter: "rejected" },
    { ...base, sessionId, compareRanks: [1, 2] },
    { ...base, sessionId, compareFileRank: 1 },
  ]) {
    expect(admitsProductionSourceAction(request(q), true)).toBe(true);
    expect(admitsProductionSourceAction(request(q), false, true)).toBe(false);
  }
  for (const q of [
    { ...base, prepareRank: 1, sessionId },
    { ...base, confirmPreparationRef: sessionId, sessionId },
    { ...base, compareFileRank: 1 },
    { ...base, page: 2 },
    { ...base, pageSize: 31 },
    { ...base, arbitraryUrl: "https://example.invalid" },
    { ...base, sessionId, compareRanks: [1, 2], compareFileRank: 1 },
  ])
    expect(admitsProductionSourceAction(request(q), true, true)).toBe(false);
});

test("monitoring production flag admits exact singleton operations only", () => {
  for (const kind of ["movie", "episode"]) {
    for (const action of [
      "access-status",
      "access-prepare",
      "access-confirm",
      "inspect",
      "confirm",
      "receipt",
      "reconcile",
    ]) {
      const input = { action: kind + "-monitoring-" + action };
      expect(admitsProductionSourceAction(input, false, true, false)).toBe(
        false,
      );
      expect(admitsProductionSourceAction(input, false, false, true)).toBe(
        true,
      );
      expect(admitsProductionSourceAction(input, true, false, true)).toBe(
        false,
      );
    }
  }
  expect(
    admitsProductionSourceAction(
      {
        action: "episode-monitoring-prepare",
        query: { positions: [{ seasonNumber: 1, episodeNumber: 2 }] },
      },
      false,
      false,
      true,
    ),
  ).toBe(true);
  for (const positions of [
    [],
    [
      { seasonNumber: 1, episodeNumber: 2 },
      { seasonNumber: 1, episodeNumber: 3 },
    ],
    null,
  ])
    expect(
      admitsProductionSourceAction(
        { action: "episode-monitoring-prepare", query: { positions } },
        false,
        true,
        true,
      ),
    ).toBe(false);
  for (const action of [
    "movie-monitoring-batch-confirm",
    "episode-mode-confirm",
    "episode-monitoring-undo-confirm",
    "series-policy-confirm",
    "monitoring-rule",
    "targeted-search-execute",
  ])
    expect(admitsProductionSourceAction({ action }, false, true, true)).toBe(
      false,
    );
});

test("targeted search admits only opted-in exact singleton missing monitored review and confirmed execute", () => {
  const draftId = "arr-12345678-1234-1234-1234-123456789abc";
  const target = { kind: "film", movieId: 7, tmdbId: 77 };
  const query = {
    source: draftId,
    mode: "missing",
    monitored: true,
    page: 1,
    triage: true,
    selection: [target],
    targetedSearch: { stage: "prepare" },
  };
  const review = { action: "review", review: "wanted", draftId, query };
  const allowed = (value: unknown, isReview: boolean) =>
    admitsProductionSourceAction(value, isReview, false, false, true);
  expect(admitsProductionSourceAction(review, true, true, true)).toBe(false);
  expect(allowed(review, true)).toBe(true);
  expect(allowed(review, false)).toBe(false);
  for (const bad of [
    { mode: "cutoff" },
    { monitored: false },
    { triage: undefined },
    { selection: [target, { ...target, movieId: 8 }] },
    { sourceTotals: true },
  ])
    expect(allowed({ ...review, query: { ...query, ...bad } }, true)).toBe(
      false,
    );
  const execute = { action: "targeted-search-execute", draftId, query };
  expect(allowed(execute, false)).toBe(false);
  const confirmed = {
    ...execute,
    query: {
      ...query,
      targetedSearch: {
        stage: "confirm",
        preparationRef: "12345678-1234-4234-8234-123456789abc",
      },
    },
  };
  expect(allowed(confirmed, false)).toBe(true);
  expect(admitsProductionSourceAction(confirmed, false, true, true)).toBe(
    false,
  );
  expect(
    allowed(
      { action: "targeted-access-prepare", draftId, enable: true },
      false,
    ),
  ).toBe(true);
  expect(allowed({ action: "release-grab-execute", draftId }, false)).toBe(
    false,
  );
  expect(allowed({ action: "command-reconcile", draftId }, false)).toBe(false);
});

test("native single-release grab is a distinct opt-in, only exact current session review and confirmed execute", () => {
  const draftId = "arr-12345678-1234-1234-1234-123456789abc",
    target = { kind: "film", movieId: 7, tmdbId: 77 },
    sessionId = "12345678-1234-4234-8234-123456789abc",
    preparationRef = "12345678-1234-4234-8234-123456789abd";
  const query = {
    source: draftId,
    target,
    sessionId,
    page: 1,
    pageSize: 10,
    filter: "compatible",
    prepareRank: 1,
  };
  const review = { action: "review", review: "releases", draftId, query };
  const allowed = (input: unknown, isReview: boolean) =>
    admitsProductionSourceAction(input, isReview, false, false, false, true);
  expect(admitsProductionSourceAction(review, true, true, true, true)).toBe(
    false,
  );
  expect(allowed(review, true)).toBe(true);
  expect(allowed(review, false)).toBe(false);
  expect(
    allowed({ ...review, query: { ...query, filter: "pack" } }, true),
  ).toBe(false);
  expect(
    allowed(
      { ...review, query: { ...query, target: { kind: "film", movieId: 7 } } },
      true,
    ),
  ).toBe(false);
  expect(
    allowed({ ...review, query: { ...query, sessionId: undefined } }, true),
  ).toBe(false);
  expect(
    allowed(
      {
        ...review,
        query: {
          ...query,
          prepareRank: undefined,
          confirmPreparationRef: preparationRef,
        },
      },
      true,
    ),
  ).toBe(true);
  const execute = {
    action: "release-grab-execute",
    draftId,
    query: {
      source: draftId,
      target,
      sessionId,
      preparationRef,
      confirmed: true,
    },
  };
  expect(allowed(execute, false)).toBe(true);
  expect(admitsProductionSourceAction(execute, false, true, true, true)).toBe(
    false,
  );
  expect(
    allowed(
      { ...execute, query: { ...execute.query, confirmed: false } },
      false,
    ),
  ).toBe(false);
  expect(
    allowed(
      {
        ...execute,
        query: { ...execute.query, url: "https://fixture.invalid" },
      },
      false,
    ),
  ).toBe(false);
  expect(
    allowed({ action: "release-grab-access-status", draftId }, false),
  ).toBe(true);
  expect(
    allowed({ action: "release-grab-batch-execute", draftId }, false),
  ).toBe(false);
});

test("group monitoring requires explicit opt-in and one root-pinned source; no implicit selection or cross-source batch", () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    other = "arr-22222222-2222-4222-8222-222222222222";
  const item = (n: number, s = source) => ({
    source: s,
    nativeMovieId: n,
    tmdbId: n + 100,
    monitored: true,
  });
  const film = {
    action: "movie-monitoring-batch-prepare",
    draftId: source,
    query: { items: [item(1), item(2)] },
  };
  const episode = {
    action: "episode-monitoring-prepare",
    draftId: source,
    query: {
      source,
      seriesId: 2,
      tvdbId: 3,
      operation: "add-only",
      includeSpecials: false,
      positions: [
        { seasonNumber: 1, episodeNumber: 1 },
        { seasonNumber: 1, episodeNumber: 2 },
      ],
    },
  };
  const approve = (id: string) => id === source || id === other;
  const allowed = (input: unknown, flag = true, native = true) =>
    admitsProductionSourceAction(
      input,
      false,
      false,
      native,
      false,
      false,
      flag,
    );
  for (const input of [film, episode]) {
    expect(allowed(input)).toBe(true);
    expect(allowed(input, false)).toBe(false);
    expect(allowed(input, true, false)).toBe(false);
    expect(productionSourceSelectorsAdmitted(input, approve)).toBe(true);
  }
  for (const input of [
    { ...film, draftId: undefined },
    { ...film, query: { items: [item(1), item(2, other)] } },
    {
      ...film,
      query: { items: Array.from({ length: 11 }, (_, n) => item(n + 1)) },
    },
    { ...film, query: { items: [item(1), item(1)] } },
    { ...episode, query: { ...episode.query, source: other } },
    { ...episode, query: { ...episode.query, includeSpecials: true } },
    {
      ...episode,
      query: {
        ...episode.query,
        positions: [episode.query.positions[0], episode.query.positions[0]],
      },
    },
    {
      action: "episode-monitoring-batch-prepare",
      draftId: source,
      query: { items: [episode.query, episode.query] },
    },
  ])
    expect(allowed(input)).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      { ...film, query: { items: [item(1), item(2, other)] } },
      approve,
    ),
  ).toBe(false);
  const ref = {
    batchRef: "11111111-1111-4111-8111-111111111111",
    planDigest: "a".repeat(64),
  };
  expect(
    allowed({ action: "movie-monitoring-batch-confirm", query: ref }),
  ).toBe(false);
  expect(
    allowed({
      action: "movie-monitoring-batch-confirm",
      draftId: source,
      query: ref,
    }),
  ).toBe(true);
  expect(
    allowed({
      action: "movie-monitoring-batch-receipts",
      draftId: other,
      query: { batchRef: ref.batchRef, plan: film.query },
    }),
  ).toBe(false);
});

test("Sonarr global, future and exact season policies require the independent opt-in and exact source-bound contract", () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    foreign = "arr-22222222-2222-4222-8222-222222222222",
    identity = { source, seriesId: 8, tvdbId: 401 };
  const inputs = [
    { action: "series-policy-access-status", draftId: source },
    { action: "series-policy-inspect", draftId: source, query: identity },
    {
      action: "series-policy-prepare",
      draftId: source,
      query: {
        ...identity,
        change: { kind: "future-seasons", monitorNewItems: "none" },
      },
    },
    {
      action: "season-policy-prepare",
      draftId: source,
      query: {
        ...identity,
        change: { seasonNumber: 0, monitored: false, includeSpecials: true },
      },
    },
  ];
  const admits = (input: unknown, base = true, policy = true) =>
    admitsProductionSourceAction(
      input,
      false,
      false,
      base,
      false,
      false,
      false,
      policy,
    );
  for (const input of inputs) {
    expect(admits(input)).toBe(true);
    expect(admits(input, true, false)).toBe(false);
    expect(admits(input, false, true)).toBe(false);
    expect(
      productionSourceSelectorsAdmitted(input, (id) => id === source),
    ).toBe(true);
  }
  for (const invalid of [
    { ...inputs[1], query: { ...identity, source: foreign } },
    { ...inputs[1], query: { ...identity, other: true } },
    {
      ...inputs[2],
      query: {
        ...identity,
        change: { kind: "future-seasons", monitorNewItems: "pilot" },
      },
    },
    {
      ...inputs[3],
      query: {
        ...identity,
        change: { seasonNumber: 0, monitored: false, includeSpecials: false },
      },
    },
    { action: "series-policy-mutate-anything", draftId: source },
  ])
    expect(admits(invalid)).toBe(false);
});

test("production scheduling is independently opt-in and does not widen native search or review", () => {
  const request = {
    action: "scheduled-rule-confirm",
    draftId: "arr-00000000-0000-4000-8000-000000000001",
  };
  expect(admitsProductionSourceAction(request, false, false, false, true)).toBe(
    false,
  );
  expect(
    admitsProductionSourceAction(
      request,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(false);
  expect(
    admitsProductionSourceAction(
      request,
      true,
      false,
      false,
      true,
      false,
      false,
      false,
      true,
    ),
  ).toBe(false);
  expect(
    admitsProductionSourceAction(
      request,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      true,
    ),
  ).toBe(true);
  expect(
    admitsProductionSourceAction(
      { ...request, action: "scheduled-arbitrary-command" },
      false,
      false,
      false,
      true,
      false,
      false,
      false,
      true,
    ),
  ).toBe(false);
});

test("quality goal scheduling and internal notices are a distinct single-source Web opt-in", () => {
  const source = "arr-00000000-0000-4000-8000-000000000001";
  const request = {
    action: "quality-goal-configure-schedule",
    query: { sources: [source] },
  };
  expect(admitsProductionSourceAction(request, false)).toBe(false);
  expect(
    admitsProductionSourceAction(
      request,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(true);
  expect(
    admitsProductionSourceAction(
      request,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(request, (id) => id === source),
  ).toBe(true);
  expect(
    productionSourceSelectorsAdmitted(
      { ...request, query: { sources: [source, source] } },
      (id) => id === source,
    ),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      { ...request, query: { sources: null } },
      (id) => id === source,
    ),
  ).toBe(false);
});

test("selected production film goal group requires the separate bounded exact source opt-in", () => {
  const approved = (id: string) => ["one", "two"].includes(id);
  const target = (id: number, source = "one") => ({
    source,
    target: { kind: "film", movieId: id, tmdbId: id + 100 },
  });
  const goal = (targets: unknown[]) => ({
    action: "quality-goal-create",
    query: {
      targets,
      criterion: "declared-file",
      dueOn: null,
      confirmedByUser: true,
    },
  });
  expect(
    productionSourceSelectorsAdmitted(goal([target(1), target(2)]), approved),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      goal([target(1), target(2)]),
      approved,
      true,
    ),
  ).toBe(true);
  for (const rows of [
    [target(1), target(2, "two")],
    [target(1), target(2, "foreign")],
    [target(1), target(1)],
    Array.from({ length: 11 }, (_, i) => target(i + 1)),
  ])
    expect(productionSourceSelectorsAdmitted(goal(rows), approved, true)).toBe(
      false,
    );
  expect(
    productionSourceSelectorsAdmitted(
      {
        ...goal([target(1), target(2)]),
        query: {
          ...goal([target(1), target(2)]).query,
          group: { kind: "radarr-instance", source: "one" },
        },
      },
      approved,
      true,
    ),
  ).toBe(false);
});

test("named Sonarr series admits only a pinned exact bounded membership under its independent flag", () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    foreign = "arr-22222222-2222-4222-8222-222222222222",
    approved = (s: string) => s === source || s === foreign;
  const group = { kind: "sonarr-series", source, seriesId: 7, tvdbId: 42000 };
  const target = (episodeId: number, episodeNumber: number) => ({
    source,
    target: {
      kind: "episode",
      seriesId: 7,
      episodeId,
      seasonNumber: 1,
      episodeNumber,
    },
  });
  const preview = { action: "quality-goal-preview-group", query: group };
  const create = (targets: unknown[], groupRef: unknown = group) => ({
    action: "quality-goal-create",
    query: {
      group: groupRef,
      targets,
      criterion: "declared-file",
      dueOn: null,
      confirmedByUser: true,
    },
  });
  expect(admitsProductionSourceAction(preview, false)).toBe(false);
  expect(
    admitsProductionSourceAction(
      preview,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(true);
  expect(
    admitsProductionSourceAction(
      preview,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
      true,
    ),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(preview, approved, true, false),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(preview, approved, false, true),
  ).toBe(true);
  expect(
    productionSourceSelectorsAdmitted(
      create([target(91, 1), target(92, 2)]),
      approved,
      false,
      true,
    ),
  ).toBe(true);
  expect(
    productionSourceSelectorsAdmitted(
      create([target(91, 1), target(92, 2)]),
      approved,
      true,
      false,
    ),
  ).toBe(false);
  for (const rows of [
    [target(91, 1), target(91, 2)],
    [target(91, 1), target(92, 1)],
    [target(91, 1), { ...target(92, 2), source: foreign }],
    [
      target(91, 1),
      { ...target(92, 2), target: { ...target(92, 2).target, seriesId: 8 } },
    ],
    Array.from({ length: 26 }, (_, i) => target(i + 1, i + 1)),
    [],
  ])
    expect(
      productionSourceSelectorsAdmitted(create(rows), approved, false, true),
    ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      create([target(91, 1)], { kind: "sonarr-instance", source }),
      approved,
      true,
      true,
    ),
  ).toBe(false);
  expect(
    productionSourceSelectorsAdmitted(
      {
        action: preview.action,
        query: { ...group, source: "arr-33333333-3333-4333-8333-333333333333" },
      },
      approved,
      false,
      true,
    ),
  ).toBe(false);
});

test("Radarr named film references require independent opt-in and exact homogeneous pinned selection", () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    foreign = "arr-22222222-2222-4222-8222-222222222222",
    approved = (s: string) => s === source || s === foreign;
  const targets = [1, 2].map((n) => ({
    source,
    target: { kind: "film", movieId: n, tmdbId: n + 100 },
  }));
  const refs = [
    { kind: "radarr-instance", source },
    { kind: "radarr-collection", source, collectionId: 7, tmdbId: 42000 },
    {
      kind: "radarr-personal-list",
      source,
      listId: "11111111-1111-4111-8111-111111111111",
    },
  ];
  const create = (group: unknown, rows: unknown[] = targets) => ({
    action: "quality-goal-create",
    query: {
      group,
      targets: rows,
      criterion: "declared-file",
      dueOn: null,
      confirmedByUser: true,
    },
  });
  for (const ref of refs) {
    const preview = { action: "quality-goal-preview-group", query: ref };
    expect(
      productionSourceSelectorsAdmitted(preview, approved, true, true, false),
    ).toBe(false);
    expect(
      productionSourceSelectorsAdmitted(preview, approved, false, false, true),
    ).toBe(true);
    expect(
      productionSourceSelectorsAdmitted(
        create(ref),
        approved,
        false,
        false,
        true,
      ),
    ).toBe(true);
    expect(
      productionSourceSelectorsAdmitted(
        create(ref, [targets[0], { ...targets[1], source: foreign }]),
        approved,
        true,
        true,
        true,
      ),
    ).toBe(false);
    expect(
      productionSourceSelectorsAdmitted(
        create(ref, [targets[0], targets[0]]),
        approved,
        true,
        true,
        true,
      ),
    ).toBe(false);
    expect(
      productionSourceSelectorsAdmitted(
        create(
          ref,
          Array.from({ length: 26 }, (_, i) => ({
            source,
            target: { kind: "film", movieId: i + 1, tmdbId: 100 + i },
          })),
        ),
        approved,
        true,
        true,
        true,
      ),
    ).toBe(false);
  }
  for (const ref of [
    {
      kind: "mixed-personal-list",
      filmSource: source,
      seriesSource: foreign,
      listId: refs[2]!.listId,
    },
    { kind: "sonarr-instance", source },
    { kind: "sonarr-personal-list", source, listId: refs[2]!.listId },
  ])
    expect(
      productionSourceSelectorsAdmitted(
        create(ref),
        approved,
        true,
        true,
        true,
      ),
    ).toBe(false);
});

test("Sonarr aggregate references separately require enabled manifest, exact known positions and one approved source", () => {
  const source = "arr-11111111-1111-4111-8111-111111111111",
    foreign = "arr-22222222-2222-4222-8222-222222222222";
  const approved = (s: string) => s === source || s === foreign;
  const request = { kind: "sonarr-instance", source };
  const group = {
    ...request,
    series: [
      { seriesId: 7, tvdbId: 42000 },
      { seriesId: 8, tvdbId: 42001 },
    ],
  };
  const targets = [7, 8].map((n) => ({
    source,
    target: {
      kind: "episode",
      seriesId: n,
      episodeId: n + 90,
      seasonNumber: 1,
      episodeNumber: 1,
    },
  }));
  const preview = { action: "quality-goal-preview-group", query: request };
  const create = (g: unknown, rows: unknown[] = targets) => ({
    action: "quality-goal-create",
    query: {
      group: g,
      targets: rows,
      criterion: "declared-file",
      dueOn: null,
      confirmedByUser: true,
    },
  });
  const allowed = (input: unknown) =>
    productionSourceSelectorsAdmitted(
      input,
      approved,
      false,
      true,
      false,
      true,
    );
  expect(
    productionSourceSelectorsAdmitted(preview, approved, false, true, false),
  ).toBe(false);
  expect(allowed(preview)).toBe(true);
  expect(allowed(create(group))).toBe(true);
  expect(allowed(create(request))).toBe(false);
  expect(
    allowed(create(group, [targets[0], { ...targets[1], source: foreign }])),
  ).toBe(false);
  expect(allowed(create({ ...group, series: [group.series[0]] }))).toBe(false);
  expect(allowed(create(group, [targets[0], targets[0]]))).toBe(false);
  expect(
    allowed({
      action: "quality-goal-preview-group",
      query: {
        kind: "mixed-personal-list",
        listId: "11111111-1111-4111-8111-111111111111",
        filmSource: foreign,
        seriesSource: source,
      },
    }),
  ).toBe(false);
});
