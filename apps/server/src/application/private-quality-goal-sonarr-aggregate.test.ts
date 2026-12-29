import { beforeEach, expect, test, vi } from "vitest";
import { observeQualityGoalGroup } from "./private-quality-goal-group.js";
const mocks = vi.hoisted(() => ({
  catalogue: vi.fn(),
  sample: vi.fn(),
  registration: vi.fn(),
}));
vi.mock("./verified-arr-status.js", async (actual) => ({
  ...(await actual<typeof import("./verified-arr-status.js")>()),
  createVerifiedPrivateCatalogueRows: () => mocks.catalogue,
  createVerifiedPrivateSonarrMonitoringSampleReader: () => mocks.sample,
  createVerifiedSonarrSeriesRegistrationObservation: () => mocks.registration,
}));
const source = "arr-00000000-0000-0000-0000-000000000022";
const instance = { kind: "sonarr-instance" as const, source };
const list = {
  kind: "sonarr-personal-list" as const,
  source,
  listId: "22222222-2222-4222-8222-222222222222",
};
const rows = [
  { nativeId: 21, canonicalId: 401 },
  { nativeId: 22, canonicalId: 402 },
];
const manifest = [
  { seriesId: 21, tvdbId: 401 },
  { seriesId: 22, tvdbId: 402 },
];
type Args = Parameters<typeof observeQualityGoalGroup>;
const input = {
  kind: "Sonarr",
  instanceId: source,
  storedBaseUrl: "https://fixture.invalid/",
  addresses: ["127.0.0.1"],
} as Args[1];
const permit = {
  signal: new AbortController().signal,
  canContinue: async () => true,
};
function observe(ref: Args[3], listRead?: Args[4], existing = false) {
  return observeQualityGoalGroup(
    {} as Args[0],
    input,
    permit,
    ref,
    listRead,
    existing,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.catalogue.mockResolvedValue(rows);
  mocks.sample.mockImplementation(
    async (_input, _permit, seriesId: number) => ({
      episodes:
        seriesId === 21
          ? [{ episodeId: 33, seasonNumber: 1, episodeNumber: 1 }]
          : [],
    }),
  );
  mocks.registration.mockImplementation(
    async (_input, _permit, tvdbId: number) => ({
      nativeSeriesId: tvdbId - 380,
      tvdbId,
    }),
  );
});
test("whole Sonarr instance keeps empty series in the identity manifest and checks membership twice", async () => {
  const obs = await observe(instance);
  expect(obs).toMatchObject({
    state: "observed",
    reference: { ...instance, series: manifest },
    knownCount: 1,
  });
  expect(mocks.catalogue).toHaveBeenCalledTimes(2);
  expect(mocks.sample).toHaveBeenCalledTimes(2);
  expect(
    await observe({
      ...instance,
      series: [{ seriesId: 21, tvdbId: 999 }, manifest[1]!],
    }),
  ).toEqual({
    state: "changed",
    reference: {
      ...instance,
      series: [{ seriesId: 21, tvdbId: 999 }, manifest[1]!],
    },
  });
});
test("unavailable, changing, empty and oversized aggregate never become partial observations", async () => {
  mocks.catalogue.mockResolvedValueOnce(null);
  expect((await observe(instance)).state).toBe("unavailable");
  mocks.catalogue.mockResolvedValueOnce([]);
  expect((await observe(instance)).state).toBe("empty");
  mocks.catalogue.mockResolvedValueOnce(
    Array.from({ length: 26 }, (_, i) => ({
      nativeId: i + 1,
      canonicalId: i + 101,
    })),
  );
  expect((await observe(instance)).state).toBe("limit");
  mocks.catalogue.mockResolvedValueOnce([
    { nativeId: 21, canonicalId: 401 },
    { nativeId: 21, canonicalId: 402 },
  ]);
  expect((await observe(instance)).state).toBe("unavailable");
  mocks.sample.mockResolvedValueOnce(null);
  expect((await observe(instance)).state).toBe("unavailable");
  mocks.sample.mockResolvedValueOnce({
    episodes: Array.from({ length: 26 }, (_, i) => ({
      episodeId: i + 1,
      seasonNumber: 1,
      episodeNumber: i + 1,
    })),
  });
  expect((await observe(instance)).state).toBe("limit");
  mocks.catalogue.mockResolvedValueOnce(rows).mockResolvedValueOnce([rows[0]]);
  expect((await observe(instance)).state).toBe("unavailable");
});
test("owner series list compares two complete snapshots; refusal, removal and unresolved registration fail closed", async () => {
  const read = vi
    .fn()
    .mockResolvedValue({ state: "observed", ids: [401, 402], version: 1 });
  expect(await observe(list, read)).toMatchObject({
    state: "observed",
    reference: { ...list, series: manifest },
    knownCount: 1,
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect((await observe(list)).state).toBe("unavailable");
  read.mockResolvedValueOnce({ state: "missing" });
  expect((await observe(list, read)).state).toBe("unavailable");
  read.mockResolvedValueOnce({ state: "missing" });
  expect((await observe(list, read, true)).state).toBe("empty");
  read.mockResolvedValueOnce({ state: "mixed-kind" });
  expect((await observe(list, read)).state).toBe("mixed-kind");
  mocks.registration.mockResolvedValueOnce(null);
  expect((await observe(list, read)).state).toBe("unavailable");
  read
    .mockResolvedValueOnce({ state: "observed", ids: [401, 402], version: 1 })
    .mockResolvedValueOnce({ state: "observed", ids: [401, 402], version: 2 });
  expect((await observe(list, read)).state).toBe("unavailable");
  expect(
    (
      await observe(
        { ...list, series: manifest },
        async () => ({ state: "observed", ids: [401], version: 2 }),
        true,
      )
    ).state,
  ).toBe("changed");
});
