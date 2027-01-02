import { expect, test, vi } from "vitest";
import type {
  NativeTargetedBatchContext,
  NativeReleaseGroupContext,
} from "@arrpilot/database";
import {
  nativeCommandAccess,
  matchesNativeBatchIntent,
  matchesNativeReleaseGroupIntent,
  type NativeCommandStore,
} from "./native-command-access.js";

const mock = vi.hoisted(() => ({
  singleton: {},
  batch: {},
  group: {},
  groupBinding: vi.fn(),
  groupContext: vi.fn(),
  unbranded: {},
  singletonBinding: vi.fn(),
  batchBinding: vi.fn(),
  context: vi.fn(),
}));
vi.mock("@arrpilot/database", async (original) => ({
  ...(await original<typeof import("@arrpilot/database")>()),
  isProductionNativeCommandAuthority: (x: unknown) => x === mock.singleton,
  isProductionNativeTargetedBatchAuthority: (x: unknown) => x === mock.batch,
  productionNativeCommandBinding: mock.singletonBinding,
  productionNativeTargetedBatchBinding: mock.batchBinding,
  productionNativeTargetedBatchContext: mock.context,
  isProductionNativeReleaseGroupAuthority: (x: unknown) => x === mock.group,
  productionNativeReleaseGroupBinding: mock.groupBinding,
  productionNativeReleaseGroupContext: mock.groupContext,
}));
const source = "arr-11111111-1111-4111-8111-111111111111",
  ref = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  child = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002",
  actor = "owner",
  url = "https://fictional.invalid/",
  address = "192.168.244.1",
  digest = new Uint8Array(32),
  open = vi.fn();
const identity = {
  actor,
  source,
  operation: "targeted-search",
  revision: "a".repeat(64),
  activationId: ref,
  writeEpoch: ref,
};
const film = { kind: "film" as const, movieId: 1, tmdbId: 2 },
  episode = {
    kind: "episode" as const,
    seriesId: 3,
    episodeId: 4,
    seasonNumber: 0,
    episodeNumber: 1,
  };
const base = {
  stage: "child" as const,
  childId: child,
  batchRef: ref,
  position: 1,
  size: 2,
  planDigest: "b".repeat(64),
};
const context = { ...base, target: film };
function fixture() {
  vi.resetAllMocks();
  mock.batchBinding.mockImplementation((a) =>
    a === mock.batch ? identity : null,
  );
  mock.singletonBinding.mockImplementation((a) =>
    a === mock.singleton ? identity : null,
  );
  mock.context.mockReturnValue(context);
  const mb = vi.fn().mockResolvedValue(identity),
    mk = vi.fn().mockResolvedValue(Buffer.from("fixture")),
    ml = vi.fn().mockResolvedValue({ state: "not-visible" }),
    sb = vi.fn().mockResolvedValue(identity),
    sk = vi.fn().mockResolvedValue(Buffer.from("fixture")),
    sl = vi.fn().mockResolvedValue({ state: "not-visible" });
  const store = {
    readProductionNativeTargetedBatchBinding: mb,
    readProductionNativeTargetedBatchKey: mk,
    runProductionNativeTargetedBatchLedger: ml,
    readProductionNativeCommandBinding: sb,
    readProductionNativeCommandKey: sk,
    runProductionNativeCommandLedger: sl,
  } as unknown as NativeCommandStore;
  return { store, mb, mk, ml, sb, sk, sl };
}
test("brand-specific binding, key and ledger dispatch never fall back to another capability", async () => {
  const f = fixture();
  expect(nativeCommandAccess(f.store, {})).toBeNull();
  mock.singletonBinding.mockReturnValueOnce(identity);
  expect(nativeCommandAccess(f.store, mock.unbranded)).toBeNull();
  mock.context.mockReturnValueOnce(null);
  expect(nativeCommandAccess(f.store, mock.batch)).toBeNull();
  mock.batchBinding.mockReturnValueOnce({
    ...identity,
    operation: "release-grab",
  });
  expect(nativeCommandAccess(f.store, mock.batch)).toBeNull();
  const b = nativeCommandAccess(f.store, mock.batch)!;
  expect(b.context).toEqual(context);
  expect([b.hasBinding, b.hasKey, b.hasLedger]).toEqual([true, true, true]);
  expect(
    await b.binding(
      actor,
      source,
      url,
      address,
      digest,
      "targeted-search",
      open,
    ),
  ).toEqual(identity);
  expect(
    await b.key(
      actor,
      source,
      url,
      address,
      digest,
      "targeted-search",
      open,
      identity.revision,
      ref,
      ref,
    ),
  ).toEqual(Buffer.from("fixture"));
  expect(await b.ledger(actor, "read", { operationId: child })).toEqual({
    state: "not-visible",
  });
  expect(f.mb).toHaveBeenCalledWith(
    actor,
    source,
    url,
    address,
    digest,
    mock.batch,
    open,
  );
  expect(f.mk).toHaveBeenCalledWith(
    actor,
    source,
    url,
    address,
    digest,
    mock.batch,
    open,
    identity.revision,
    ref,
    ref,
  );
  expect(f.ml).toHaveBeenCalledWith(
    actor,
    "read",
    { operationId: child },
    mock.batch,
  );
  expect(
    await b.binding(actor, source, url, address, digest, "release-grab", open),
  ).toBeNull();
  expect(
    await b.key(
      actor,
      source,
      url,
      address,
      digest,
      "release-grab",
      open,
      identity.revision,
      ref,
      ref,
    ),
  ).toBeNull();
  expect(f.sb).not.toHaveBeenCalled();
  expect(f.sk).not.toHaveBeenCalled();
  expect(f.sl).not.toHaveBeenCalled();
  const s = nativeCommandAccess(f.store, mock.singleton)!;
  expect(s.context).toBeNull();
  expect([s.hasBinding, s.hasKey, s.hasLedger]).toEqual([true, true, true]);
  expect(
    await s.binding(
      actor,
      source,
      url,
      address,
      digest,
      "targeted-search",
      open,
    ),
  ).toEqual(identity);
  expect(
    await s.key(
      actor,
      source,
      url,
      address,
      digest,
      "targeted-search",
      open,
      identity.revision,
      ref,
      ref,
    ),
  ).toEqual(Buffer.from("fixture"));
  expect(await s.ledger(actor, "read", { operationId: child })).toEqual({
    state: "not-visible",
  });
  expect(f.sb).toHaveBeenCalledWith(
    actor,
    source,
    url,
    address,
    digest,
    mock.singleton,
    "targeted-search",
    open,
  );
  expect(f.sk).toHaveBeenCalledWith(
    actor,
    source,
    url,
    address,
    digest,
    mock.singleton,
    "targeted-search",
    open,
    identity.revision,
    ref,
    ref,
  );
  expect(f.sl).toHaveBeenCalledWith(
    actor,
    "read",
    { operationId: child },
    mock.singleton,
  );
  for (const authority of [mock.batch, mock.singleton]) {
    const missing = nativeCommandAccess({}, authority)!;
    expect([missing.hasBinding, missing.hasKey, missing.hasLedger]).toEqual([
      false,
      false,
      false,
    ]);
    expect(
      await missing.binding(
        actor,
        source,
        url,
        address,
        digest,
        "targeted-search",
        open,
      ),
    ).toBeNull();
    expect(
      await missing.key(
        actor,
        source,
        url,
        address,
        digest,
        "targeted-search",
        open,
        identity.revision,
        ref,
        ref,
      ),
    ).toBeNull();
    expect(await missing.ledger(actor, "read", {})).toEqual({
      state: "unavailable",
    });
  }
});
test("only an exact child can dispatch, with every coordinate and ordered batch identity preserved", () => {
  const value = {
    operationId: child,
    target: film,
    batch: { reference: ref, position: 1, size: 2 },
  };
  expect(
    matchesNativeBatchIntent(null, { operationId: child, target: film }),
  ).toBe(true);
  expect(matchesNativeBatchIntent(null, value)).toBe(false);
  expect(matchesNativeBatchIntent(context, value)).toBe(true);
  for (const wrong of [
    { ...value, operationId: ref },
    { ...value, batch: undefined },
    { ...value, batch: { ...value.batch, reference: child } },
    { ...value, batch: { ...value.batch, position: 2 } },
    { ...value, batch: { ...value.batch, size: 3 } },
    { ...value, target: episode },
    { ...value, target: { ...film, movieId: 9 } },
    { ...value, target: { ...film, tmdbId: 9 } },
  ])
    expect(matchesNativeBatchIntent(context, wrong)).toBe(false);
  for (const c of [
    { stage: "review" as const },
    { ...context, stage: "receipt" as const },
  ])
    expect(matchesNativeBatchIntent(c, value)).toBe(false);
  const ec: NativeTargetedBatchContext = { ...base, target: episode };
  const ev = { ...value, target: episode };
  expect(matchesNativeBatchIntent(ec, ev)).toBe(true);
  for (const t of [
    film,
    { ...episode, seriesId: 6 },
    { ...episode, episodeId: 7 },
    { ...episode, seasonNumber: 2 },
    { ...episode, episodeNumber: 2 },
  ])
    expect(matchesNativeBatchIntent(ec, { ...ev, target: t })).toBe(false);
});

test("release group material and ledger are independent from singleton and targeted batch credentials", async () => {
  const f = fixture(),
    groupIdentity = { ...identity, operation: "release-grab" };
  const selection = {
    target: film,
    sessionId: ref,
    preparationRef: child,
    rank: 1,
  };
  const grouped: NativeReleaseGroupContext = {
    stage: "child",
    groupRef: ref,
    childId: child,
    planDigest: "b".repeat(64),
    position: 1,
    size: 2,
    selection,
  };
  mock.groupBinding.mockReturnValue(groupIdentity);
  mock.groupContext.mockReturnValue(grouped);
  mock.groupContext.mockReturnValueOnce(null);
  expect(nativeCommandAccess(f.store, mock.group)).toBeNull();
  mock.groupBinding.mockReturnValueOnce(identity);
  expect(nativeCommandAccess(f.store, mock.group)).toBeNull();
  const gb = vi.fn().mockResolvedValue(groupIdentity),
    gk = vi.fn().mockResolvedValue(Buffer.from("fixture")),
    gl = vi.fn().mockResolvedValue({ state: "visible" });
  const store = {
    ...f.store,
    readProductionNativeReleaseGroupBinding: gb,
    readProductionNativeReleaseGroupKey: gk,
    runProductionNativeReleaseGroupLedger: gl,
  } as unknown as NativeCommandStore;
  const g = nativeCommandAccess(store, mock.group)!;
  expect(g.context).toBeNull();
  expect(g.releaseGroupContext).toEqual(grouped);
  expect([g.hasBinding, g.hasKey, g.hasLedger]).toEqual([true, true, true]);
  expect(
    await g.binding(actor, source, url, address, digest, "release-grab", open),
  ).toEqual(groupIdentity);
  expect(
    await g.binding(
      actor,
      source,
      url,
      address,
      digest,
      "targeted-search",
      open,
    ),
  ).toBeNull();
  expect(
    await g.key(
      actor,
      source,
      url,
      address,
      digest,
      "release-grab",
      open,
      identity.revision,
      ref,
      ref,
    ),
  ).toEqual(Buffer.from("fixture"));
  expect(
    await g.key(
      actor,
      source,
      url,
      address,
      digest,
      "targeted-search",
      open,
      identity.revision,
      ref,
      ref,
    ),
  ).toBeNull();
  expect(await g.ledger(actor, "read", { operationId: child })).toEqual({
    state: "visible",
  });
  expect([gb, gk, gl].every((fn) => fn.mock.calls.length === 1)).toBe(true);
  for (const fn of [f.mb, f.mk, f.ml, f.sb, f.sk, f.sl])
    expect(fn).not.toHaveBeenCalled();
  const missing = nativeCommandAccess({}, mock.group)!;
  expect([missing.hasBinding, missing.hasKey, missing.hasLedger]).toEqual([
    false,
    false,
    false,
  ]);
  expect(
    await missing.binding(
      actor,
      source,
      url,
      address,
      digest,
      "release-grab",
      open,
    ),
  ).toBeNull();
  expect(
    await missing.key(
      actor,
      source,
      url,
      address,
      digest,
      "release-grab",
      open,
      identity.revision,
      ref,
      ref,
    ),
  ).toBeNull();
  expect(await missing.ledger(actor, "read", {})).toEqual({
    state: "unavailable",
  });
  const exact = { operationId: child, target: film };
  expect(matchesNativeReleaseGroupIntent(null, exact)).toBe(true);
  expect(matchesNativeReleaseGroupIntent(grouped, exact)).toBe(true);
  for (const wrong of [
    { ...exact, operationId: ref },
    { ...exact, batch: { reference: ref, position: 1, size: 2 } },
    { ...exact, target: { ...film, movieId: 9 } },
    { ...exact, target: { ...film, tmdbId: 9 } },
    { ...exact, target: episode },
  ])
    expect(matchesNativeReleaseGroupIntent(grouped, wrong)).toBe(false);
  expect(
    matchesNativeReleaseGroupIntent({ ...grouped, stage: "receipt" }, exact),
  ).toBe(false);
  expect(matchesNativeReleaseGroupIntent({ stage: "review" }, exact)).toBe(
    false,
  );
  const eg = { ...grouped, selection: { ...selection, target: episode } };
  expect(
    matchesNativeReleaseGroupIntent(eg, {
      operationId: child,
      target: episode,
    }),
  ).toBe(true);
  for (const t of [
    film,
    { ...episode, seriesId: 9 },
    { ...episode, episodeId: 9 },
    { ...episode, seasonNumber: 9 },
    { ...episode, episodeNumber: 9 },
  ])
    expect(
      matchesNativeReleaseGroupIntent(eg, { operationId: child, target: t }),
    ).toBe(false);
});
