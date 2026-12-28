import { expect, vi, test } from "vitest";
import {
  createPrivateLibraryWatch,
  matchesWatchEntry,
} from "./private-library-watch.js";
const mocks = vi.hoisted(() => ({
  withActive: vi.fn(),
  status: vi.fn(),
  catalogue: vi.fn(),
  sample: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.withActive,
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateWebCatalogue: () => mocks.catalogue,
  createVerifiedPrivateSonarrMonitoringSampleReader: () => mocks.sample,
}));
const source = "arr-00000000-0000-0000-0000-000000000001";
const target = {
  kind: "episode" as const,
  canonicalId: 42,
  seasonNumber: 1,
  episodeNumber: 1,
};
const entry = {
  target,
  status: "unknown" as const,
  version: 0,
  updatedAtMs: null,
};
const query = { source, target };
const saved = {
  state: "saved" as const,
  canEdit: true,
  entry: { target, status: "watched" as const, version: 1, updatedAtMs: 1000 },
};
const update = {
  ...query,
  status: "watched" as const,
  confirmedByUser: true as const,
  expectedVersion: 0,
};
const visible = { state: "visible" as const, canEdit: true, entry };
const unavailable = { state: "unavailable" };
function fixture() {
  const run = vi.fn(async () => visible as unknown),
    store = { runLibraryWatchStatus: run };
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  const permit = { canContinue: async () => true };
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => ({
    state: "available",
    value: await fn({}, { kind: "Sonarr" }, permit, "a".repeat(64)),
  }));
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.catalogue.mockReset().mockResolvedValue({
    kind: "sonarr",
    library: { series: [{ id: 7, canonicalId: 42 }] },
  });
  mocks.sample.mockReset().mockResolvedValue({
    seriesId: 7,
    tvdbId: 42,
    episodes: [
      { seasonNumber: 1, episodeNumber: 1, title: null, hasFile: false },
    ],
  });
  return {
    run,
    permission,
    permit,
    service: createPrivateLibraryWatch({ store } as unknown as Parameters<
      typeof createPrivateLibraryWatch
    >[0]),
  };
}
test("exact target, version and confirmation; no native read, current grant and session required", async () => {
  const { run, permission, permit, service } = fixture();
  expect(matchesWatchEntry(visible, query)).toBe(true);
  expect(
    matchesWatchEntry(visible, {
      ...query,
      target: { ...target, episodeNumber: 2 },
    }),
  ).toBe(false);
  expect(matchesWatchEntry(visible, update)).toBe(false);
  expect(matchesWatchEntry(saved, update)).toBe(true);
  expect(
    matchesWatchEntry(
      { ...saved, entry: { ...saved.entry, version: 2 } },
      update,
    ),
  ).toBe(false);
  expect(await service.read("member", query, permission)).toEqual(visible);
  expect(run).toHaveBeenLastCalledWith("member", "read", {
    ...query,
    revision: "a".repeat(64),
  });
  expect(mocks.status).not.toHaveBeenCalled();
  expect(
    await service.read("member", { ...query, actor: "foreign" }, permission),
  ).toEqual(unavailable);
  expect(
    await service.read("member", query, {
      ...permission,
      stillSignedIn: async () => false,
    }),
  ).toEqual(unavailable);
  expect(await service.save("member", update, permission)).toEqual(unavailable);
  expect(
    await service.save(
      "member",
      { ...update, confirmedByUser: false },
      permission,
      undefined,
      () => new Uint8Array(32),
    ),
  ).toEqual(unavailable);
  const guard = () => new Uint8Array(32);
  run.mockResolvedValueOnce(saved);
  expect(
    await service.save("member", update, permission, undefined, guard),
  ).toEqual(saved);
  expect(run).toHaveBeenLastCalledWith(
    "member",
    "save",
    {
      source,
      target,
      status: "watched",
      expectedVersion: 0,
      revision: "a".repeat(64),
    },
    undefined,
    guard,
  );
  run.mockResolvedValueOnce({ state: "conflict" });
  expect(
    await service.save("member", update, permission, undefined, guard),
  ).toEqual({ state: "conflict" });
  run.mockResolvedValueOnce({
    ...saved,
    entry: { ...saved.entry, target: { ...target, canonicalId: 43 } },
  });
  expect(
    await service.save("member", update, permission, undefined, guard),
  ).toEqual(unavailable);
  permit.canContinue = async () => false;
  expect(await service.read("member", query, permission)).toEqual(unavailable);
});
test("progress checks exact canonical identity, current declaration snapshot, source and session; bound overlap", async () => {
  const { run, permission, permit, service } = fixture(),
    q = { source, canonicalId: 42 };
  const series = {
    state: "series",
    canonicalId: 42,
    entries: [saved.entry],
    canEdit: true,
  };
  run.mockResolvedValue(series);
  expect(await service.series("member", q, permission)).toMatchObject({
    total: 1,
    coverage: { watched: 1 },
    next: null,
    rows: [{ title: null, fileState: "none" }],
  });
  expect(mocks.sample).toHaveBeenCalledOnce();
  expect(
    await service.series(
      "member",
      { ...q, episodeFilter: { seasonNumber: 1, fileState: "none" } },
      permission,
    ),
  ).toMatchObject({
    total: 1,
    fileCoverage: { reported: 0, none: 1, unknown: 0 },
    episodeFilter: { seasonNumber: 1, fileState: "none" },
  });
  const calls = mocks.withActive.mock.calls.length;
  expect(
    await service.series(
      "member",
      { ...q, episodeFilter: { seasonNumber: 0 } },
      permission,
    ),
  ).toBeNull();
  expect(
    await service.series(
      "member",
      { ...q, episodeFilter: { episodeNumber: 1 } },
      permission,
    ),
  ).toBeNull();
  expect(mocks.withActive).toHaveBeenCalledTimes(calls);

  expect(
    await service.series("member", { source, canonicalId: 0 }, permission),
  ).toBeNull();
  run.mockResolvedValueOnce({ state: "series", canonicalId: 43, entries: [] });
  expect(await service.series("member", q, permission)).toBeNull();
  mocks.catalogue.mockResolvedValueOnce({
    kind: "sonarr",
    library: {
      series: [
        { id: 7, canonicalId: 42 },
        { id: 8, canonicalId: 42 },
      ],
    },
  });
  expect(await service.series("member", q, permission)).toBeNull();
  mocks.sample.mockResolvedValueOnce({ seriesId: 9, tvdbId: 42, episodes: [] });
  expect(await service.series("member", q, permission)).toBeNull();
  run
    .mockResolvedValueOnce(series)
    .mockResolvedValueOnce({ ...series, entries: [] });
  expect(await service.series("member", q, permission)).toBeNull();
  mocks.status.mockResolvedValueOnce({ state: "unavailable" });
  expect(await service.series("member", q, permission)).toBeNull();
  expect(
    await service.series("member", q, {
      ...permission,
      stillSignedIn: async () => false,
    }),
  ).toBeNull();
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  mocks.sample.mockImplementationOnce(async () => {
    await wait;
    return { seriesId: 7, tvdbId: 42, episodes: [] };
  });
  const first = service.series("member", q, permission);
  expect(await service.series("member", q, permission)).toBeNull();
  release();
  expect(await first).not.toBeNull();
  permit.canContinue = async () => false;
  expect(await service.series("member", q, permission)).toBeNull();
});
