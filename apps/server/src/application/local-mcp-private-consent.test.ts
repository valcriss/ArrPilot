import { privateCatalogueObservationEpoch } from "./private-catalogue-observation-cache.js";
import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateConsent } from "./local-mcp-private-consent.js";

const series = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const movies = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2";
const grant = {
  id: "gid",
  accountId: "owner",
  clientId: "sdk",
  sources: [series, movies],
};

test("the originating Web session and exact revision are still required after explicit consent", async () => {
  let alive = true;
  let revision = "first";
  const readBinding = vi.fn(async (owner: string, id: string) =>
    owner !== grant.accountId
      ? null
      : { id, revision: id === series ? revision : "movies-v1" },
  );
  const policy = createLocalMcpPrivateConsent({ readBinding });
  expect(await policy.read("absent")).toBeNull();
  expect(
    await policy.activate({
      ...grant,
      accountId: "different",
      stillSignedIn: async () => alive,
    }),
  ).toBe(false);
  expect(
    await policy.activate({ ...grant, stillSignedIn: async () => alive }),
  ).toBe(true);
  expect(await policy.read(grant.id)).toEqual(grant);
  expect(policy.revokeSource("different", grant.id, series)).toBe(false);
  revision = "second";
  expect((await policy.read(grant.id))?.sources).toEqual([movies]);
  revision = "first";
  expect((await policy.read(grant.id))?.sources).toEqual([movies]);
  expect(policy.revokeSource(grant.accountId, grant.id, movies)).toBe(true);
  expect(await policy.read(grant.id)).toBeNull();
  alive = false;
  expect(
    await policy.activate({
      ...grant,
      id: "again",
      stillSignedIn: async () => alive,
    }),
  ).toBe(false);
  policy.close();
  expect(await policy.read(grant.id)).toBeNull();
  expect(
    await policy.activate({
      ...grant,
      id: "closed",
      stillSignedIn: async () => true,
    }),
  ).toBe(false);
});

test("consent is short-lived, rejects invalid scope and is never revived by rolling the clock back", async () => {
  let time = 1024;
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_accountId, id) => ({ id, revision: "v1" }),
    clock: () => time,
  });
  const activation = { ...grant, stillSignedIn: async () => true };
  for (const invalid of [
    { ...activation, id: "" },
    { ...activation, sources: [] },
    { ...activation, sources: [series, series] },
    { ...activation, sources: [series, movies, "not-valid"] },
    { ...activation, sources: ["not-valid"] },
  ])
    expect(await policy.activate(invalid)).toBe(false);
  expect(await policy.activate(activation)).toBe(true);
  expect(await policy.activate(activation)).toBe(false);
  time += 300_000;
  expect(await policy.read(grant.id)).toBeNull();
  time = 1024;
  expect(await policy.read(grant.id)).toBeNull();
  time = Number.NaN;
  expect(await policy.read(grant.id)).toBeNull();
  expect(await policy.activate(activation)).toBe(false);
});

test("an already inactive grant does not repeatedly evict unrelated authorized observations", async () => {
  let alive = true;
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_owner, id) => ({ id, revision: "v1" }),
  });
  try {
    expect(
      await policy.activate({ ...grant, stillSignedIn: async () => alive }),
    ).toBe(true);
    expect(await policy.read(grant.id)).not.toBeNull();
    const before = privateCatalogueObservationEpoch();
    alive = false;
    expect(await policy.read(grant.id)).toBeNull();
    const invalidated = privateCatalogueObservationEpoch();
    expect(invalidated).not.toBe(before);
    expect(await policy.read(grant.id)).toBeNull();
    expect(privateCatalogueObservationEpoch()).toBe(invalidated);
    alive = true;
    expect(await policy.read(grant.id)).not.toBeNull();
    alive = false;
    expect(await policy.read(grant.id)).toBeNull();
    expect(privateCatalogueObservationEpoch()).not.toBe(invalidated);
  } finally {
    policy.close();
  }
});

test("revoke during an active check discards the revoked source without masking the other one", async () => {
  let intercept: (() => void) | undefined;
  let signedIn = true;
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_account, id) => {
      if (id === series) intercept?.();
      return { id, revision: "v1" };
    },
  });
  const activation = { ...grant, stillSignedIn: async () => signedIn };
  intercept = () => {
    signedIn = false;
  };
  expect(await policy.activate(activation)).toBe(false);
  intercept = undefined;
  signedIn = true;
  expect(await policy.activate(activation)).toBe(true);
  intercept = () => {
    policy.revokeSource(grant.accountId, grant.id, series);
  };
  expect((await policy.read(grant.id))?.sources).toEqual([movies]);
  expect(await policy.activate({ ...activation, id: "new" })).toBe(true);
  intercept = () => {
    signedIn = false;
  };
  expect(await policy.read("new")).toBeNull();
});

test("only one activation can hold the same provider grant and closure also stops a pending activation", async () => {
  let resume!: (allowed: boolean) => void;
  const waiting = new Promise<boolean>((done) => {
    resume = done;
  });
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_account, id) => ({ id, revision: "v1" }),
  });
  const pending = policy.activate({ ...grant, stillSignedIn: () => waiting });
  expect(
    await policy.activate({ ...grant, stillSignedIn: async () => true }),
  ).toBe(false);
  policy.close();
  resume(true);
  expect(await pending).toBe(false);
  expect(await policy.read(grant.id)).toBeNull();
});

test("a failed live source check never discloses a consent or its error", async () => {
  let failed = false;
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_account, id) => {
      if (failed) throw new Error("never expose upstream details");
      return { id, revision: "v1" };
    },
  });
  expect(
    await policy.activate({ ...grant, stillSignedIn: async () => true }),
  ).toBe(true);
  failed = true;
  expect(await policy.read(grant.id)).toBeNull();
  expect(
    await policy.activate({
      ...grant,
      id: "another",
      stillSignedIn: async () => true,
    }),
  ).toBe(false);
});

test("write capability expires and fails closed on revoked exact source, identity or grant", async () => {
  let time = 10_000;
  let revision = "v1";
  let owner = true;
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_account, id) => ({ id, revision }),
    clock: () => time,
  });
  const sessionDigest = vi.fn(() => new Uint8Array(32).fill(7));
  const activation = {
    ...grant,
    preferencesRead: true as const,
    preferencesWrite: true as const,
    stillSignedIn: async () => owner,
    sessionDigest,
  };
  expect(
    await policy.activate({
      ...activation,
      preferencesRead: false as unknown as true,
    }),
  ).toBe(false);
  expect(
    await policy.activate({
      ...activation,
      sessionDigest: undefined,
    } as unknown as typeof activation),
  ).toBe(false);
  expect(await policy.activate(activation)).toBe(true);
  const auth = {
    token: "opaque-test",
    clientId: grant.clientId,
    scopes: ["library:read", "preferences:read", "preferences:write"],
    expiresAt: 20,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const cancel = new AbortController();
  const guard = policy.writeAuthorization(auth, series, cancel.signal)!;
  expect(guard(grant.accountId, series, "v1")).toEqual(
    new Uint8Array(32).fill(7),
  );
  expect(guard("other", series, "v1")).toBeNull();
  expect(guard(grant.accountId, movies, "v1")).toBeNull();
  expect(guard(grant.accountId, series, "v2")).toBeNull();
  expect(
    policy.writeAuthorization(
      { ...auth, scopes: ["library:read", "preferences:read"] },
      series,
      cancel.signal,
    ),
  ).toBeNull();
  expect(
    policy.writeAuthorization(
      { ...auth, clientId: "other" },
      series,
      cancel.signal,
    ),
  ).toBeNull();
  expect(
    policy.writeAuthorization(
      { ...auth, extra: { ...auth.extra, accountId: "other" } },
      series,
      cancel.signal,
    ),
  ).toBeNull();
  expect(policy.writeAuthorization(auth, "unknown", cancel.signal)).toBeNull();
  cancel.abort();
  expect(guard(grant.accountId, series, "v1")).toBeNull();
  const fresh = new AbortController();
  const expiryGuard = policy.writeAuthorization(auth, series, fresh.signal)!;
  time = 20_000;
  expect(expiryGuard(grant.accountId, series, "v1")).toBeNull();
  time = 10_000;
  expect(expiryGuard(grant.accountId, series, "v1")).toBeNull();
  const newGuard = policy.writeAuthorization(
    { ...auth, expiresAt: 30 },
    series,
    fresh.signal,
  )!;
  revision = "v2";
  expect(await policy.read(grant.id)).toBeNull();
  expect(newGuard(grant.accountId, series, "v1")).toBeNull();
  expect(await policy.activate({ ...activation, id: "new" })).toBe(true);
  const guard2 = policy.writeAuthorization(
    { ...auth, expiresAt: 30, extra: { ...auth.extra, consentId: "new" } },
    movies,
    fresh.signal,
  )!;
  expect(policy.revokeSource(grant.accountId, "new", movies)).toBe(true);
  expect(guard2(grant.accountId, movies, "v2")).toBeNull();
  owner = false;
  expect(await policy.read("new")).toBeNull();
  policy.close();
  expect(guard2(grant.accountId, movies, "v2")).toBeNull();
});

test("metadata search consent cannot inherit other privileges and remains bound to a live source revision", async () => {
  let revision = "r1",
    alive = true;
  const p = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision }),
  });
  const data = {
    ...grant,
    sources: [movies],
    mediaSearch: true as const,
    stillSignedIn: async () => alive,
  };
  expect(await p.activate(data)).toBe(false);
  const digest = () => new Uint8Array(32).fill(1);
  expect(
    await p.activate({ ...data, sessionDigest: digest, preferencesRead: true }),
  ).toBe(false);
  expect(await p.activate({ ...data, sessionDigest: digest })).toBe(true);
  expect(await p.read(grant.id)).toMatchObject({
    mediaSearch: true,
    sources: [movies],
  });
  revision = "r2";
  expect(await p.read(grant.id)).toBeNull();
  revision = "r1";
  expect(await p.read(grant.id)).toBeNull();
  alive = false;
  expect(await p.activate({ ...data, id: "next", sessionDigest: digest })).toBe(
    false,
  );
});

test("addition consent binds the originating MFA session and irreversibly drops a changed write epoch", async () => {
  let epoch = "epoch1";
  const digest = () => new Uint8Array(32).fill(7);
  const readBinding = async (_actor: string, id: string) => ({
    id,
    revision: "v1",
  });
  const policy = createLocalMcpPrivateConsent({
    readBinding,
    readMovieAdditionBinding: async (_actor, id, token) =>
      id === movies && token[0] === 7
        ? { id, revision: "v1", activationId: "activation1", writeEpoch: epoch }
        : null,
    clock: () => 1000,
  });
  const input = {
    ...grant,
    sources: [movies],
    sessionDigest: digest,
    stillSignedIn: async () => true,
    mediaSearch: true as const,
    mediaAdd: true as const,
  };
  expect(
    await policy.activate({
      ...grant,
      sources: [movies],
      sessionDigest: digest,
      stillSignedIn: input.stillSignedIn,
      mediaAdd: true,
    }),
  ).toBe(false);
  expect(
    await policy.activate({
      ...grant,
      sources: [movies],
      stillSignedIn: input.stillSignedIn,
      mediaSearch: true,
      mediaAdd: true,
    }),
  ).toBe(false);
  expect(await policy.activate({ ...input, sources: [series] })).toBe(false);
  expect(await policy.activate(input)).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "media:add", "media:search"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  expect(await policy.read(grant.id)).toMatchObject({
    mediaSearch: true,
    mediaAdd: true,
    sources: [movies],
  });
  expect(policy.movieAdditionDigest(auth, movies, signal)).toEqual(digest());
  expect(policy.movieAdditionDigest(auth, series, signal)).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search"] },
      movies,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, clientId: "different" },
      movies,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.movieAdditionDigest({ ...auth, expiresAt: 1 }, movies, signal),
  ).toBeNull();
  epoch = "epoch2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "epoch1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.movieAdditionDigest(auth, movies, signal)).toBeNull();
});

test("Sonarr addition consent binds the originating MFA session and irreversibly drops a changed write epoch", async () => {
  let epoch = "epoch1";
  const digest = () => new Uint8Array(32).fill(7);
  const readBinding = async (_actor: string, id: string) => ({
    id,
    revision: "v1",
  });
  const policy = createLocalMcpPrivateConsent({
    readBinding,
    readSeriesAdditionBinding: async (_actor, id, token) =>
      id === series && token[0] === 7
        ? { id, revision: "v1", activationId: "activation1", writeEpoch: epoch }
        : null,
    clock: () => 1000,
  });
  const input = {
    ...grant,
    sources: [series],
    sessionDigest: digest,
    stillSignedIn: async () => true,
    mediaSearch: true as const,
    seriesAdd: true as const,
  };
  expect(
    await policy.activate({
      ...grant,
      sources: [series],
      sessionDigest: digest,
      stillSignedIn: input.stillSignedIn,
      seriesAdd: true,
    }),
  ).toBe(false);
  expect(
    await policy.activate({
      ...grant,
      sources: [series],
      stillSignedIn: input.stillSignedIn,
      mediaSearch: true,
      seriesAdd: true,
    }),
  ).toBe(false);
  expect(await policy.activate({ ...input, sources: [movies] })).toBe(false);
  expect(await policy.activate({ ...input, mediaAdd: true })).toBe(false);
  expect(await policy.activate(input)).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "series:add", "media:search"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  expect(await policy.read(grant.id)).toMatchObject({
    mediaSearch: true,
    seriesAdd: true,
    sources: [series],
  });
  expect(policy.seriesAdditionDigest(auth, series, signal)).toEqual(digest());
  expect(policy.seriesAdditionDigest(auth, movies, signal)).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "media:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest(
      { ...auth, clientId: "different" },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest({ ...auth, expiresAt: 1 }, series, signal),
  ).toBeNull();
  epoch = "epoch2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "epoch1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.seriesAdditionDigest(auth, series, signal)).toBeNull();
});
test("episode monitoring consent is independent, MFA-bound, and drops stale source epoch permanently", async () => {
  let epoch = "monitor-1";
  const digest = () => new Uint8Array(32).fill(7);
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision: "v1" }),
    readEpisodeMonitoringBinding: async (_actor, id, token) =>
      id === series && token[0] === 7
        ? { id, revision: "v1", activationId: "a1", writeEpoch: epoch }
        : null,
    clock: () => 1000,
  });
  const input = {
    ...grant,
    sources: [series],
    sessionDigest: digest,
    stillSignedIn: async () => true,
    seriesMonitor: true as const,
  };
  for (const other of [
    { mediaSearch: true },
    { mediaAdd: true },
    { seriesAdd: true },
    { targetedSearch: true },
    { preferencesRead: true },
    { preferencesWrite: true },
    { supervisionRead: true },
  ] as const)
    expect(await policy.activate({ ...input, ...other })).toBe(false);
  expect(await policy.activate({ ...input, sources: [movies] })).toBe(false);
  const { sessionDigest, ...without } = input;
  expect(sessionDigest()).toEqual(digest());
  expect(await policy.activate(without)).toBe(false);
  expect(await policy.activate(input)).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "series:monitor"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  expect(await policy.read(grant.id)).toMatchObject({
    seriesMonitor: true,
    sources: [series],
  });
  expect(policy.episodeMonitoringDigest(auth, series, signal)).toEqual(
    digest(),
  );
  expect(policy.episodeMonitoringDigest(auth, movies, signal)).toBeNull();
  expect(
    policy.episodeMonitoringDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "media:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  epoch = "monitor-2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "monitor-1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.episodeMonitoringDigest(auth, series, signal)).toBeNull();
});

test("movie monitoring consent is independent, MFA-bound, and drops stale source epoch permanently", async () => {
  let epoch = "monitor-1";
  const digest = () => new Uint8Array(32).fill(7);
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision: "v1" }),
    readMovieMonitoringBinding: async (_actor, id, token) =>
      id === movies && token[0] === 7
        ? { id, revision: "v1", activationId: "a1", writeEpoch: epoch }
        : null,
    clock: () => 1000,
  });
  const input = {
    ...grant,
    sources: [movies],
    sessionDigest: digest,
    stillSignedIn: async () => true,
    movieMonitor: true as const,
  };
  for (const other of [
    { mediaSearch: true },
    { mediaAdd: true },
    { seriesAdd: true },
    { seriesMonitor: true },
    { targetedSearch: true },
    { preferencesRead: true },
    { preferencesWrite: true },
    { supervisionRead: true },
  ] as const)
    expect(await policy.activate({ ...input, ...other })).toBe(false);
  expect(await policy.activate({ ...input, sources: [series] })).toBe(false);
  const { sessionDigest, ...without } = input;
  expect(sessionDigest()).toEqual(digest());
  expect(await policy.activate(without)).toBe(false);
  expect(await policy.activate(input)).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "movie:monitor"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  expect(await policy.read(grant.id)).toMatchObject({
    movieMonitor: true,
    sources: [movies],
  });
  expect(policy.movieMonitoringDigest(auth, movies, signal)).toEqual(digest());
  expect(policy.movieMonitoringDigest(auth, series, signal)).toBeNull();
  expect(
    policy.movieMonitoringDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      movies,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      movies,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "media:add"] },
      movies,
      signal,
    ),
  ).toBeNull();
  expect(policy.episodeMonitoringDigest(auth, movies, signal)).toBeNull();
  epoch = "monitor-2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "monitor-1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.movieMonitoringDigest(auth, movies, signal)).toBeNull();
});

test("series policy consent is independent, MFA-bound, and drops stale source epoch permanently", async () => {
  let epoch = "monitor-1";
  const digest = () => new Uint8Array(32).fill(7);
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision: "v1" }),
    readSeriesMonitoringPolicyBinding: async (_actor, id, token) =>
      id === series && token[0] === 7
        ? { id, revision: "v1", activationId: "a1", writeEpoch: epoch }
        : null,
    clock: () => 1000,
  });
  const input = {
    ...grant,
    sources: [series],
    sessionDigest: digest,
    stillSignedIn: async () => true,
    seriesPolicy: true as const,
  };
  for (const other of [
    { mediaSearch: true },
    { movieMonitor: true },
    { seriesMonitor: true },
    { mediaAdd: true },
    { seriesAdd: true },
    { targetedSearch: true },
    { preferencesRead: true },
    { preferencesWrite: true },
    { supervisionRead: true },
  ] as const)
    expect(await policy.activate({ ...input, ...other })).toBe(false);
  expect(await policy.activate({ ...input, sources: [movies] })).toBe(false);
  const { sessionDigest, ...without } = input;
  expect(sessionDigest()).toEqual(digest());
  expect(await policy.activate(without)).toBe(false);
  expect(await policy.activate(input)).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "series:policy"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  expect(await policy.read(grant.id)).toMatchObject({
    seriesPolicy: true,
    sources: [series],
  });
  expect(policy.seriesMonitoringPolicyDigest(auth, series, signal)).toEqual(
    digest(),
  );
  expect(policy.seriesMonitoringPolicyDigest(auth, movies, signal)).toBeNull();
  expect(
    policy.episodeMonitoringDigest(
      { ...auth, scopes: ["library:read", "series:monitor"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesMonitoringPolicyDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "media:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  epoch = "monitor-2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "monitor-1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.seriesMonitoringPolicyDigest(auth, series, signal)).toBeNull();
});

test("season policy consent is independent, MFA-bound, and drops stale source epoch permanently", async () => {
  let epoch = "monitor-1";
  const digest = () => new Uint8Array(32).fill(7);
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision: "v1" }),
    readSeasonMonitoringPolicyBinding: async (_actor, id, token) =>
      id === series && token[0] === 7
        ? { id, revision: "v1", activationId: "a1", writeEpoch: epoch }
        : null,
    clock: () => 1000,
  });
  const input = {
    ...grant,
    sources: [series],
    sessionDigest: digest,
    stillSignedIn: async () => true,
    seasonPolicy: true as const,
  };
  for (const other of [
    { mediaSearch: true },
    { movieMonitor: true },
    { seriesMonitor: true },
    { seriesPolicy: true },
    { mediaAdd: true },
    { seriesAdd: true },
    { targetedSearch: true },
    { preferencesRead: true },
    { preferencesWrite: true },
    { supervisionRead: true },
  ] as const)
    expect(await policy.activate({ ...input, ...other })).toBe(false);
  expect(await policy.activate({ ...input, sources: [movies] })).toBe(false);
  const { sessionDigest, ...without } = input;
  expect(sessionDigest()).toEqual(digest());
  expect(await policy.activate(without)).toBe(false);
  expect(await policy.activate(input)).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "season:policy"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  expect(await policy.read(grant.id)).toMatchObject({
    seasonPolicy: true,
    sources: [series],
  });
  expect(policy.seasonMonitoringPolicyDigest(auth, series, signal)).toEqual(
    digest(),
  );
  expect(policy.seasonMonitoringPolicyDigest(auth, movies, signal)).toBeNull();
  expect(
    policy.episodeMonitoringDigest(
      { ...auth, scopes: ["library:read", "series:monitor"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seasonMonitoringPolicyDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.seriesAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "series:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  expect(
    policy.movieAdditionDigest(
      { ...auth, scopes: ["library:read", "media:search", "media:add"] },
      series,
      signal,
    ),
  ).toBeNull();
  epoch = "monitor-2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "monitor-1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.seasonMonitoringPolicyDigest(auth, series, signal)).toBeNull();
});

test("release grab consent is separate, bound to originating MFA session and exact source epoch, and cannot revive", async () => {
  let epoch = "grab-1",
    signedIn = true;
  const issued: Uint8Array[] = [];
  const digest = () => {
    const d = new Uint8Array(32).fill(7);
    issued.push(d);
    return d;
  };
  const readBinding = vi.fn(async (_actor: string, id: string) => ({
    id,
    revision: "v1",
  }));
  const readReleaseGrabBinding = vi.fn(
    async (actor: string, id: string, token: Uint8Array) =>
      actor === grant.accountId && id === series && token[0] === 7
        ? { id, revision: "v1", activationId: "a1", writeEpoch: epoch }
        : null,
  );
  const policy = createLocalMcpPrivateConsent({
    readBinding,
    readReleaseGrabBinding,
    clock: () => 1000,
  });
  const activation = {
    ...grant,
    sources: [series],
    sessionDigest: digest,
    stillSignedIn: async () => signedIn,
    releaseGrab: true as const,
  };
  for (const other of [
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
    expect(await policy.activate({ ...activation, ...other })).toBe(false);
  expect(readBinding).not.toHaveBeenCalled();
  expect(await policy.activate({ ...activation, sources: [movies] })).toBe(
    false,
  );
  const { sessionDigest, ...without } = activation;
  expect(sessionDigest).toBe(digest);
  expect(await policy.activate(without)).toBe(false);
  expect(
    await createLocalMcpPrivateConsent({ readBinding }).activate(activation),
  ).toBe(false);
  expect(await policy.activate(activation)).toBe(true);
  expect(await policy.read(grant.id)).toEqual({
    ...grant,
    sources: [series],
    releaseGrab: true,
  });
  expect(issued.every((d) => d.every((b) => b === 0))).toBe(true);
  const auth = {
    token: "opaque",
    clientId: grant.clientId,
    scopes: ["library:read", "release:grab"],
    expiresAt: 200,
    extra: { consentId: grant.id, accountId: grant.accountId },
  };
  const signal = new AbortController().signal;
  const grantDigest = policy.releaseGrabDigest(auth, series, signal);
  expect(grantDigest).toEqual(new Uint8Array(32).fill(7));
  grantDigest?.fill(0);
  expect(policy.releaseGrabDigest(auth, movies, signal)).toBeNull();
  expect(
    policy.releaseGrabDigest({ ...auth, clientId: "other" }, series, signal),
  ).toBeNull();
  for (const scopes of [
    ["library:read"],
    ["library:read", "releases:search", "downloads:write"],
    ["library:read", "release:grab", "downloads:write"],
    ["library:read", "movie:monitor"],
  ])
    expect(
      policy.releaseGrabDigest({ ...auth, scopes }, series, signal),
    ).toBeNull();
  expect(
    policy.movieMonitoringDigest(
      { ...auth, scopes: ["library:read", "movie:monitor"] },
      series,
      signal,
    ),
  ).toBeNull();
  signedIn = false;
  expect(await policy.read(grant.id)).toBeNull();
  signedIn = true;
  epoch = "grab-2";
  expect(await policy.read(grant.id)).toBeNull();
  epoch = "grab-1";
  expect(await policy.read(grant.id)).toBeNull();
  expect(policy.releaseGrabDigest(auth, series, signal)).toBeNull();
});

test("quality goal read capability is exact, revocable and cannot authorize a preference write", async () => {
  let revision = "v1";
  const policy = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision }),
  });
  expect(
    await policy.activate({
      ...grant,
      preferencesRead: true,
      stillSignedIn: async () => true,
    }),
  ).toBe(true);
  const signal = new AbortController();
  const auth = {
    token: "fixture",
    clientId: grant.clientId,
    scopes: ["library:read", "preferences:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 120,
    extra: { accountId: grant.accountId, consentId: grant.id },
  };
  const read = policy.qualityGoalReadAuthorization(auth, series, signal.signal);
  expect(read?.(grant.accountId, series, "v1")).toBe(true);
  expect(read?.("other", series, "v1")).toBe(false);
  expect(read?.(grant.accountId, movies, "v1")).toBe(false);
  expect(read?.(grant.accountId, series, "other-rev")).toBe(false);
  expect(policy.writeAuthorization(auth, series, signal.signal)).toBeNull();
  expect(
    policy.qualityGoalReadAuthorization(
      { ...auth, scopes: ["library:read"] },
      series,
      signal.signal,
    ),
  ).toBeNull();
  revision = "v2";
  await policy.read(grant.id);
  expect(read?.(grant.accountId, series, "v1")).toBe(false);
  signal.abort();
  expect(read?.(grant.accountId, series, "v1")).toBe(false);
  policy.close();
});
