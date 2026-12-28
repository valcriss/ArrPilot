import { expect, test, vi } from "vitest";
import { createActiveArrLibraryCollector } from "./active-arr-library-collector.js";
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  movies: vi.fn(),
  series: vi.fn(),
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedRadarrStreamProbe: () => mocks.movies,
  createVerifiedPrivateWebCatalogue: () => mocks.series,
}));
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555";
function fixture(kind: "sonarr" | "radarr" = "radarr") {
  const initial = {
    sourceId: source,
    activationId,
    kind,
    actorId: "admin",
    version: "approved",
  };
  let binding: typeof initial | null = initial;
  let revision = "v1";
  const store = {
    listHealthCollectorSources: vi.fn(async () => [source]),
    readHealthCollectorBinding: vi.fn(async () => binding),
    readActiveArrBinding: vi.fn(async () => ({
      id: source,
      kind,
      revision,
      baseUrl: "https://fixture.invalid/",
    })),
    readActiveArrKey: vi.fn(),
    libraryDailyObservationDue: vi.fn(async () => true),
    recordLibraryDailyObservation: vi.fn(async () => "recorded"),
  };
  const collector = createActiveArrLibraryCollector({
    store,
    approval: {
      find: (id: string) =>
        id === source
          ? {
              baseUrl: "https://fixture.invalid/",
              address: "192.168.10.2",
              keySha256: "b".repeat(64),
            }
          : null,
      admit: vi.fn(),
    },
    openEnvelope: vi.fn(),
  } as unknown as Parameters<typeof createActiveArrLibraryCollector>[0]);
  mocks.status
    .mockReset()
    .mockResolvedValue({ state: "reachable", version: "approved" });
  mocks.movies.mockReset().mockResolvedValue({
    state: "movies-streamed",
    movies: [
      {
        id: 1,
        title: "PRIVATE",
        year: 2026,
        monitored: true,
        hasFile: true,
        reportedFileBytes: 123,
        reportedResolution: 2160,
      },
      { id: 2, title: "PRIVATE 2", year: 0, monitored: false, hasFile: true },
      {
        id: 3,
        title: "PRIVATE 3",
        year: 2023,
        monitored: false,
        hasFile: false,
        reportedFileBytes: 99,
      },
    ],
  });
  mocks.series.mockReset().mockResolvedValue({
    kind: "sonarr",
    library: {
      series: [
        {
          id: 1,
          title: "PRIVATE",
          year: 2026,
          monitored: true,
          reportedEpisodeFiles: 5,
        },
        { id: 2, title: "PRIVATE", year: 0, monitored: false },
      ],
    },
  });
  return {
    store,
    run: () => collector(new AbortController().signal),
    revoke: () => {
      binding = null;
    },
    change: () => {
      revision = "changed";
    },
  };
}
test("checks due before native reads, records only exact full Radarr source count and declared size coverage", async () => {
  const f = fixture();
  f.store.libraryDailyObservationDue.mockResolvedValueOnce(false);
  await f.run();
  expect(mocks.status).not.toHaveBeenCalled();
  expect(mocks.movies).not.toHaveBeenCalled();
  await f.run();
  expect(mocks.status).toHaveBeenCalledTimes(2);
  expect(mocks.movies).toHaveBeenCalledTimes(1);
  expect(f.store.recordLibraryDailyObservation).toHaveBeenCalledTimes(1);
  expect(f.store.recordLibraryDailyObservation).toHaveBeenCalledWith(
    expect.objectContaining({ sourceId: source, activationId }),
    {
      capturedAtMs: expect.any(Number),
      kind: "radarr",
      titles: 3,
      monitored: 1,
      reported: 2,
      noFile: 1,
      unknownFile: 0,
      metricKnown: 1,
      metricUnknown: 1,
      declaredTotal: "123",
    },
  );
  expect(
    JSON.stringify(f.store.recordLibraryDailyObservation.mock.calls),
  ).not.toContain("PRIVATE");
});
test("failed, oversized, changed version, revoked or revised observations never become a zero snapshot", async () => {
  const f = fixture();
  mocks.movies.mockResolvedValueOnce({ state: "unavailable" });
  await f.run();
  expect(f.store.recordLibraryDailyObservation).not.toHaveBeenCalled();
  mocks.status
    .mockResolvedValueOnce({ state: "reachable", version: "approved" })
    .mockResolvedValueOnce({ state: "reachable", version: "changed" });
  await f.run();
  expect(f.store.recordLibraryDailyObservation).not.toHaveBeenCalled();
  mocks.movies.mockImplementationOnce(async () => {
    f.change();
    return { state: "movies-streamed", movies: [] };
  });
  await f.run();
  expect(f.store.recordLibraryDailyObservation).not.toHaveBeenCalled();
  mocks.movies.mockImplementationOnce(async () => {
    f.revoke();
    return { state: "movies-streamed", movies: [] };
  });
  await f.run();
  expect(f.store.recordLibraryDailyObservation).not.toHaveBeenCalled();
});
test("Sonarr reports declared episode-file counts, missing file data remains unknown", async () => {
  const f = fixture("sonarr");
  await f.run();
  expect(mocks.movies).not.toHaveBeenCalled();
  expect(mocks.series).toHaveBeenCalledTimes(1);
  expect(f.store.recordLibraryDailyObservation).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      kind: "sonarr",
      titles: 2,
      reported: 1,
      unknownFile: 1,
      metricKnown: 1,
      metricUnknown: 1,
      declaredTotal: "5",
    }),
  );
});
