import { expect, test } from "vitest";
import {
  createLocalPrivateWebConsentRequests,
  createLocalFixtureConsentRequests,
} from "./local-mcp-oauth-consent-requests.js";

const input = {
  providerRequest: "provider-interaction",
  accountId: "owner",
  client: "Client Atlas",
  sources: ["sonarr-demo", "radarr-demo"],
};

test("a local owner approves only allowed sources and the provider takes the decision once", async () => {
  const coordinator = createLocalFixtureConsentRequests({
    readScope: async () => new Set(["sonarr-demo"]),
  });
  const handle = coordinator.open(input)!;
  expect(handle).toMatch(/^[a-f0-9]{32}$/u);
  expect(coordinator.open(input)).toBeNull();
  expect(await coordinator.preview("other", handle)).toBeNull();
  expect(await coordinator.preview("owner", handle)).toEqual({
    client: "Client Atlas",
    scope: "library:read",
    sources: ["sonarr-demo"],
  });
  expect(await coordinator.decide("other", handle, { kind: "deny" })).toBe(
    false,
  );
  expect(
    await coordinator.decide("owner", handle, {
      kind: "approve",
      sources: ["radarr-demo"],
    }),
  ).toBe(false);
  expect(await coordinator.take(input.providerRequest)).toBeNull();
  expect(
    await coordinator.decide("owner", handle, {
      kind: "approve",
      sources: ["sonarr-demo"],
    }),
  ).toBe(true);
  expect(await coordinator.decide("owner", handle, { kind: "deny" })).toBe(
    false,
  );
  expect(await coordinator.take(handle)).toBeNull();
  expect(await coordinator.take(input.providerRequest)).toEqual({
    kind: "approve",
    sources: ["sonarr-demo"],
  });
  expect(await coordinator.take(input.providerRequest)).toBeNull();
  expect(coordinator.open(input)).toBeNull();
});

test("expiry during validation cannot confirm an old interaction", async () => {
  let at = 0;
  let finish!: (value: ReadonlySet<string>) => void;
  const coordinator = createLocalFixtureConsentRequests({
    readScope: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    now: () => at,
  });
  const handle = coordinator.open(input)!;
  const pending = coordinator.decide("owner", handle, { kind: "deny" });
  expect(await coordinator.decide("owner", handle, { kind: "deny" })).toBe(
    false,
  );
  at = 120_000;
  finish(new Set());
  expect(await pending).toBe(false);
  expect(await coordinator.take(input.providerRequest)).toBeNull();
  expect(await coordinator.preview("owner", handle)).toBeNull();
});

test("a lost Web session or source grant cannot become an issued consent", async () => {
  let allowed = true;
  const coordinator = createLocalFixtureConsentRequests({
    readScope: async () => new Set(allowed ? ["sonarr-demo"] : []),
  });
  const handle = coordinator.open(input)!;
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await coordinator.decide("owner", handle, decision, async () => false),
  ).toBe(false);
  expect(await coordinator.take(input.providerRequest)).toBeNull();
  expect(await coordinator.decide("owner", handle, decision)).toBe(true);
  allowed = false;
  expect(await coordinator.take(input.providerRequest)).toEqual({
    kind: "deny",
  });
  expect(await coordinator.take(input.providerRequest)).toBeNull();
});

test("renewal must be offered by the fixture and affirmatively selected", async () => {
  const coordinator = createLocalFixtureConsentRequests({
    readScope: async () => new Set(["sonarr-demo"]),
  });
  const denied = coordinator.open(input)!;
  const decision = {
    kind: "approve" as const,
    sources: ["sonarr-demo"],
    renew: true as const,
  };
  expect(await coordinator.decide("owner", denied, decision)).toBe(false);
  const supported = {
    ...input,
    providerRequest: "renewal-interaction",
    renewalAvailable: true,
  };
  const handle = coordinator.open(supported)!;
  expect(await coordinator.preview("owner", handle)).toMatchObject({
    renewalAvailable: true,
  });
  expect(await coordinator.decide("owner", handle, decision)).toBe(true);
  expect(await coordinator.take(supported.providerRequest)).toEqual(decision);
});

test("personal reasons require a separate affirmative decision in an active local flow", async () => {
  const options = { readScope: async () => new Set(["sonarr-demo"]) };
  const read = { ...input, preferencesRead: true as const };
  const guard = async () => true;
  expect(createLocalFixtureConsentRequests(options).open(read)).toBeNull();
  expect(createLocalPrivateWebConsentRequests(options).open(read)).toBeNull();
  const c = createLocalPrivateWebConsentRequests({
    ...options,
    enablePreferences: true,
  });
  const basic = c.open(input)!;
  const extra = c.open({ ...read, providerRequest: "extra-scope" })!;
  expect(await c.preview("owner", basic)).toMatchObject({
    scope: "library:read",
  });
  expect(await c.preview("owner", extra)).toMatchObject({
    scope: "library:read preferences:read",
  });
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await c.decideBound(
      "owner",
      basic,
      { ...decision, preferencesRead: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(await c.decideBound("owner", extra, decision, guard, guard)).toBe(
    false,
  );
  expect(
    await c.decideBound(
      "owner",
      extra,
      { ...decision, preferencesRead: true },
      guard,
      guard,
    ),
  ).toBe(true);
  expect(await c.take("extra-scope")).toMatchObject({
    ...decision,
    preferencesRead: true,
  });
  expect(await c.take("extra-scope")).toBeNull();
  expect(await c.decideBound("owner", basic, decision, guard, guard)).toBe(
    true,
  );
  expect(await c.take(input.providerRequest)).not.toHaveProperty(
    "preferencesRead",
  );
});

test("write consent needs an explicit extra checkbox and an exact server-side session binding", async () => {
  const options = {
    readScope: async () => new Set(["sonarr-demo"]),
    enablePreferences: true,
  };
  const request = {
    ...input,
    preferencesRead: true as const,
    preferencesWrite: true as const,
  };
  const guard = async () => true;
  const sessionDigest = () => new Uint8Array(32).fill(9);
  expect(
    createLocalPrivateWebConsentRequests(options).open(request),
  ).toBeNull();
  const c = createLocalPrivateWebConsentRequests({
    ...options,
    enablePreferenceWrite: true,
  });
  expect(
    c.open({ ...request, preferencesRead: false as unknown as true }),
  ).toBeNull();
  const handle = c.open(request)!;
  expect(await c.preview("owner", handle)).toMatchObject({
    scope: "library:read preferences:read preferences:write",
  });
  const decision = {
    kind: "approve" as const,
    sources: ["sonarr-demo"],
    preferencesRead: true as const,
  };
  expect(
    await c.decideBound("owner", handle, decision, guard, guard, sessionDigest),
  ).toBe(false);
  expect(
    await c.decideBound(
      "owner",
      handle,
      { ...decision, preferencesWrite: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await c.decideBound(
      "owner",
      handle,
      { ...decision, preferencesWrite: true },
      guard,
      guard,
      sessionDigest,
    ),
  ).toBe(true);
  const taken = await c.take(request.providerRequest);
  expect(taken).toMatchObject({
    kind: "approve",
    preferencesRead: true,
    preferencesWrite: true,
    sessionDigest,
  });
  expect(await c.take(request.providerRequest)).toBeNull();
});

test("global supervision must be explicitly selected with a live session digest, not a library or write consent", async () => {
  const options = { readScope: async () => new Set(["sonarr-demo"]) };
  const request = {
    ...input,
    providerRequest: "global-supervision",
    supervisionRead: true as const,
  };
  const guard = async () => true,
    sessionDigest = () => new Uint8Array(32).fill(7);
  expect(
    createLocalPrivateWebConsentRequests(options).open(request),
  ).toBeNull();
  const pending = createLocalPrivateWebConsentRequests({
    ...options,
    enableSupervision: true,
  });
  expect(pending.open({ ...request, preferencesRead: true })).toBeNull();
  const handle = pending.open(request)!;
  expect(await pending.preview("owner", handle)).toMatchObject({
    scope: "library:read supervision:read",
  });
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await pending.decideBound(
      "owner",
      handle,
      decision,
      guard,
      guard,
      sessionDigest,
    ),
  ).toBe(false);
  expect(
    await pending.decideBound(
      "owner",
      handle,
      { ...decision, supervisionRead: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await pending.decideBound(
      "owner",
      handle,
      { ...decision, supervisionRead: true },
      guard,
      guard,
      sessionDigest,
    ),
  ).toBe(true);
  expect(await pending.take(request.providerRequest)).toMatchObject({
    kind: "approve",
    supervisionRead: true,
    sessionDigest,
  });
  expect(await pending.take(request.providerRequest)).toBeNull();
});

test("media search consent selects only the current Radarr scope and cannot be widened or reused", async () => {
  let eligible = new Set(["radarr-demo"]);
  const opts = {
    readScope: async () => new Set(input.sources),
    readMediaSearchScope: async () => eligible,
  };
  expect(
    createLocalPrivateWebConsentRequests(opts).open({
      ...input,
      mediaSearch: true,
    }),
  ).toBeNull();
  const mgr = createLocalPrivateWebConsentRequests({
    ...opts,
    enableMediaSearch: true,
  });
  expect(
    mgr.open({ ...input, mediaSearch: true, supervisionRead: true }),
  ).toBeNull();
  const handle = mgr.open({ ...input, mediaSearch: true })!;
  expect(await mgr.preview("owner", handle)).toMatchObject({
    scope: "library:read media:search",
    sources: ["radarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7),
    approve = { kind: "approve" as const, sources: ["radarr-demo"] };
  expect(
    await mgr.decideBound("owner", handle, approve, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, mediaSearch: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, sources: ["sonarr-demo"], mediaSearch: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, mediaSearch: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(input.providerRequest)).toEqual({ kind: "deny" });
  eligible = new Set(["radarr-demo"]);
  expect(await mgr.take(input.providerRequest)).toBeNull();
});

test("movie addition cannot be approved by a metadata-only checkbox or stale grant", async () => {
  let eligible = new Set(["radarr-demo"]);
  const mgr = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableMediaSearch: true,
    enableMediaAdd: true,
    readMediaSearchScope: async () => new Set(["radarr-demo"]),
    readMediaAdditionScope: async () => eligible,
  });
  expect(mgr.open({ ...input, mediaAdd: true })).toBeNull();
  const handle = mgr.open({ ...input, mediaSearch: true, mediaAdd: true })!;
  expect(await mgr.preview("owner", handle)).toMatchObject({
    scope: "library:read media:add media:search",
    sources: ["radarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const approve = {
    kind: "approve" as const,
    sources: ["radarr-demo"],
    mediaSearch: true as const,
  };
  expect(
    await mgr.decideBound("owner", handle, approve, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, mediaAdd: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, mediaAdd: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(input.providerRequest)).toEqual({ kind: "deny" });
});

test("series addition cannot be approved by a metadata-only checkbox or stale grant", async () => {
  let eligible = new Set(["sonarr-demo"]);
  const mgr = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableMediaSearch: true,
    enableSeriesAdd: true,
    readMediaSearchScope: async () => new Set(["sonarr-demo"]),
    readSeriesAdditionScope: async () => eligible,
  });
  expect(mgr.open({ ...input, seriesAdd: true })).toBeNull();
  expect(
    mgr.open({ ...input, mediaSearch: true, seriesAdd: true, mediaAdd: true }),
  ).toBeNull();
  const handle = mgr.open({ ...input, mediaSearch: true, seriesAdd: true })!;
  expect(await mgr.preview("owner", handle)).toMatchObject({
    scope: "library:read media:search series:add",
    sources: ["sonarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const approve = {
    kind: "approve" as const,
    sources: ["sonarr-demo"],
    mediaSearch: true as const,
  };
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, mediaAdd: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound("owner", handle, approve, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, seriesAdd: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      handle,
      { ...approve, seriesAdd: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(input.providerRequest)).toEqual({ kind: "deny" });
});

test("series approval carries only the chosen series permission and originating session into the one-time decision", async () => {
  const manager = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableMediaSearch: true,
    enableSeriesAdd: true,
    readMediaSearchScope: async () => new Set(["sonarr-demo"]),
    readSeriesAdditionScope: async () => new Set(["sonarr-demo"]),
  });
  const handle = manager.open({
    ...input,
    mediaSearch: true,
    seriesAdd: true,
  })!;
  const digest = () => new Uint8Array(32).fill(42),
    guard = async () => true;
  expect(
    await manager.decideBound(
      "owner",
      handle,
      {
        kind: "approve",
        sources: ["sonarr-demo"],
        mediaSearch: true,
        seriesAdd: true,
      },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  const decision = await manager.take(input.providerRequest);
  expect(decision).toMatchObject({
    kind: "approve",
    sources: ["sonarr-demo"],
    mediaSearch: true,
    seriesAdd: true,
    sessionDigest: digest,
    stillSignedIn: guard,
  });
  expect(decision).not.toHaveProperty("mediaAdd");
  expect(await manager.take(input.providerRequest)).toBeNull();
});
test("episode monitoring web consent is an exact separate choice, rechecks source eligibility at consume time", async () => {
  let eligible = new Set(["sonarr-demo"]);
  const mgr = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableSeriesMonitor: true,
    readEpisodeMonitoringScope: async () => eligible,
  });
  expect(
    mgr.open({ ...input, seriesMonitor: true, mediaSearch: true }),
  ).toBeNull();
  const h = mgr.open({ ...input, seriesMonitor: true })!;
  expect(await mgr.preview("owner", h)).toMatchObject({
    scope: "library:read series:monitor",
    sources: ["sonarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await mgr.decideBound("owner", h, decision, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, seriesMonitor: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, seriesMonitor: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  const consumed = await mgr.take(input.providerRequest);
  expect(consumed).toMatchObject({
    ...decision,
    seriesMonitor: true,
    sessionDigest: digest,
    stillSignedIn: guard,
  });
  expect(consumed).not.toHaveProperty("mediaSearch");
  const next = {
      ...input,
      providerRequest: "monitor-next",
      seriesMonitor: true as const,
    },
    nextHandle = mgr.open(next)!;
  expect(
    await mgr.decideBound(
      "owner",
      nextHandle,
      { ...decision, seriesMonitor: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(next.providerRequest)).toEqual({ kind: "deny" });
});

test("movie monitoring web consent is an exact separate choice, rechecks source eligibility at consume time", async () => {
  let eligible = new Set(["radarr-demo"]);
  const mgr = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableMovieMonitor: true,
    readMovieMonitoringScope: async () => eligible,
  });
  expect(
    mgr.open({ ...input, movieMonitor: true, mediaSearch: true }),
  ).toBeNull();
  expect(
    mgr.open({ ...input, movieMonitor: true, seriesMonitor: true }),
  ).toBeNull();
  const h = mgr.open({ ...input, movieMonitor: true })!;
  expect(await mgr.preview("owner", h)).toMatchObject({
    scope: "library:read movie:monitor",
    sources: ["radarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const decision = { kind: "approve" as const, sources: ["radarr-demo"] };
  expect(
    await mgr.decideBound("owner", h, decision, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, movieMonitor: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, movieMonitor: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  const consumed = await mgr.take(input.providerRequest);
  expect(consumed).toMatchObject({
    ...decision,
    movieMonitor: true,
    sessionDigest: digest,
    stillSignedIn: guard,
  });
  expect(consumed).not.toHaveProperty("mediaSearch");
  const next = {
      ...input,
      providerRequest: "monitor-next",
      movieMonitor: true as const,
    },
    nextHandle = mgr.open(next)!;
  expect(
    await mgr.decideBound(
      "owner",
      nextHandle,
      { ...decision, movieMonitor: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(next.providerRequest)).toEqual({ kind: "deny" });
});

test("series policy web consent is an exact separate choice, rechecks source eligibility at consume time", async () => {
  let eligible = new Set(["sonarr-demo"]);
  const mgr = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableSeriesPolicy: true,
    readSeriesMonitoringPolicyScope: async () => eligible,
  });
  expect(
    mgr.open({ ...input, seriesPolicy: true, mediaSearch: true }),
  ).toBeNull();
  expect(
    mgr.open({ ...input, seriesPolicy: true, seriesMonitor: true }),
  ).toBeNull();
  expect(
    mgr.open({ ...input, seriesPolicy: true, movieMonitor: true }),
  ).toBeNull();
  const h = mgr.open({ ...input, seriesPolicy: true })!;
  expect(await mgr.preview("owner", h)).toMatchObject({
    scope: "library:read series:policy",
    sources: ["sonarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await mgr.decideBound("owner", h, decision, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, seriesPolicy: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, seriesPolicy: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  const consumed = await mgr.take(input.providerRequest);
  expect(consumed).toMatchObject({
    ...decision,
    seriesPolicy: true,
    sessionDigest: digest,
    stillSignedIn: guard,
  });
  expect(consumed).not.toHaveProperty("mediaSearch");
  const next = {
      ...input,
      providerRequest: "monitor-next",
      seriesPolicy: true as const,
    },
    nextHandle = mgr.open(next)!;
  expect(
    await mgr.decideBound(
      "owner",
      nextHandle,
      { ...decision, seriesPolicy: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(next.providerRequest)).toEqual({ kind: "deny" });
});

test("season policy web consent is an exact separate choice, rechecks source eligibility at consume time", async () => {
  let eligible = new Set(["sonarr-demo"]);
  const mgr = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(input.sources),
    enableSeasonPolicy: true,
    readSeasonMonitoringPolicyScope: async () => eligible,
  });
  expect(
    mgr.open({ ...input, seasonPolicy: true, mediaSearch: true }),
  ).toBeNull();
  expect(
    mgr.open({ ...input, seasonPolicy: true, seriesMonitor: true }),
  ).toBeNull();
  expect(
    mgr.open({ ...input, seasonPolicy: true, movieMonitor: true }),
  ).toBeNull();
  expect(
    mgr.open({ ...input, seasonPolicy: true, seriesPolicy: true }),
  ).toBeNull();
  const h = mgr.open({ ...input, seasonPolicy: true })!;
  expect(await mgr.preview("owner", h)).toMatchObject({
    scope: "library:read season:policy",
    sources: ["sonarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await mgr.decideBound("owner", h, decision, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, seasonPolicy: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, seasonPolicy: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  const consumed = await mgr.take(input.providerRequest);
  expect(consumed).toMatchObject({
    ...decision,
    seasonPolicy: true,
    sessionDigest: digest,
    stillSignedIn: guard,
  });
  expect(consumed).not.toHaveProperty("mediaSearch");
  const next = {
      ...input,
      providerRequest: "monitor-next",
      seasonPolicy: true as const,
    },
    nextHandle = mgr.open(next)!;
  expect(
    await mgr.decideBound(
      "owner",
      nextHandle,
      { ...decision, seasonPolicy: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(next.providerRequest)).toEqual({ kind: "deny" });
});

test("release grab consent is explicit, disabled by default, MFA session-bound, provider-one-use and source-revalidated", async () => {
  let eligible = new Set(["sonarr-demo"]);
  const opts = {
    readScope: async () => new Set(input.sources),
    readReleaseGrabScope: async () => eligible,
  };
  expect(
    createLocalFixtureConsentRequests(opts).open({
      ...input,
      releaseGrab: true,
    }),
  ).toBeNull();
  expect(
    createLocalPrivateWebConsentRequests(opts).open({
      ...input,
      releaseGrab: true,
    }),
  ).toBeNull();
  const mgr = createLocalPrivateWebConsentRequests({
    ...opts,
    enableReleaseGrab: true,
  });
  for (const extra of [
    { mediaSearch: true },
    { movieMonitor: true },
    { seriesMonitor: true },
    { seriesPolicy: true },
    { seasonPolicy: true },
    { mediaAdd: true },
    { seriesAdd: true },
    { targetedSearch: true },
    { preferencesRead: true },
    { preferencesWrite: true },
    { supervisionRead: true },
  ] as const)
    expect(mgr.open({ ...input, releaseGrab: true, ...extra })).toBeNull();
  const h = mgr.open({ ...input, releaseGrab: true })!;
  expect(await mgr.preview("owner", h)).toEqual({
    client: input.client,
    scope: "library:read release:grab",
    sources: ["sonarr-demo"],
  });
  const guard = async () => true,
    digest = () => new Uint8Array(32).fill(7);
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  expect(
    await mgr.decideBound("owner", h, decision, guard, guard, digest),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, releaseGrab: true },
      guard,
      guard,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, sources: ["radarr-demo"], releaseGrab: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(false);
  expect(
    await mgr.decideBound(
      "owner",
      h,
      { ...decision, releaseGrab: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  expect(await mgr.take(input.providerRequest)).toEqual({
    ...decision,
    releaseGrab: true,
    sessionDigest: digest,
    stillSignedIn: guard,
  });
  expect(await mgr.take(input.providerRequest)).toBeNull();
  const next = {
    ...input,
    providerRequest: "grab-revoked",
    releaseGrab: true as const,
  };
  const n = mgr.open(next)!;
  expect(
    await mgr.decideBound(
      "owner",
      n,
      { ...decision, releaseGrab: true },
      guard,
      guard,
      digest,
    ),
  ).toBe(true);
  eligible = new Set();
  expect(await mgr.take(next.providerRequest)).toEqual({ kind: "deny" });
});

test("explicit durable read-only fixture binds the exact session digest without enabling wider scopes", async () => {
  const c = createLocalPrivateWebConsentRequests({
    readScope: async () => new Set(["sonarr-demo"]),
    bindReadSessionDigest: true,
    enablePreferences: true,
  });
  const handle = c.open(input)!;
  expect(
    c.open({ ...input, providerRequest: "other-scope", preferencesRead: true }),
  ).toBeNull();
  const decision = { kind: "approve" as const, sources: ["sonarr-demo"] };
  const yes = async () => true;
  expect(await c.decideBound("owner", handle, decision, yes, yes)).toBe(false);
  const digest = () => new Uint8Array(32).fill(42);
  expect(await c.decideBound("owner", handle, decision, yes, yes, digest)).toBe(
    true,
  );
  const accepted = await c.take(input.providerRequest);
  expect(accepted?.kind).toBe("approve");
  if (accepted?.kind === "approve")
    expect(accepted.sessionDigest?.()).toEqual(digest());
  expect(await c.take(input.providerRequest)).toBeNull();
  const gone = c.open({ ...input, providerRequest: "session-lost" })!;
  let alive = true;
  const guard = async () => alive;
  expect(
    await c.decideBound("owner", gone, decision, guard, guard, digest),
  ).toBe(true);
  alive = false;
  expect(await c.take("session-lost")).toEqual({ kind: "deny" });
});

test("only the explicit session-bound CIMD fixture displays the exact admitted metadata URL", async () => {
  const document = "https://client.example.test:8443/metadata.json";
  const options = {
    readScope: async () => new Set(["sonarr-demo"]),
    fixtureMetadataClientId: document,
  };
  const withoutSession = createLocalPrivateWebConsentRequests(options);
  expect(withoutSession.open({ ...input, client: document })).toBeNull();
  const coordinator = createLocalPrivateWebConsentRequests({
    ...options,
    bindReadSessionDigest: true,
  });
  for (const foreign of [
    document + "?x=1",
    "https://other.invalid:8443/metadata.json",
  ]) {
    expect(coordinator.open({ ...input, client: foreign })).toBeNull();
  }
  const handle = coordinator.open({ ...input, client: document });
  expect(handle).toMatch(/^[a-f0-9]{32}$/u);
  expect((await coordinator.preview("owner", handle!))?.client).toBe(document);
});
