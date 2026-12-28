import { expect, test, vi } from "vitest";
import {
  createPrivateLibraryTaste,
  privateLibraryTasteWriteInput,
  projectLibraryCandidates,
  privateLibraryCandidatesInput,
  privateLibraryCandidatesOutput,
} from "./private-library-taste.js";
import { readLibraryRowMetadata } from "./private-library-metadata.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const observedAt = "2026-12-28T12:00:00.000Z";
const p = {
  likedGenres: ["drama", "comedy"] as ("drama" | "comedy")[],
  excludedGenres: ["horror"] as "horror"[],
  minimumRatingTenths: 70,
  endedSeriesOnly: true,
  version: 2,
  updatedAtMs: 1000,
};
const base = {
  title: "Title",
  year: 2026,
  reportedEpisodeFiles: 1,
  genreKeys: ["drama"] as "drama"[],
  rating: { provider: "sonarr-reported" as const, tenths: 80 },
  endedSeries: true,
};
test("local candidates apply exact exclusion, unknown coverage, minimum rating and ended status; likes rank then declared rating", () => {
  const catalogue = {
    kind: "sonarr" as const,
    library: {
      series: [
        { ...base, id: 1, title: "One" },
        {
          ...base,
          id: 2,
          title: "Two",
          genreKeys: ["drama", "comedy"] as ("drama" | "comedy")[],
          rating: { provider: "sonarr-reported" as const, tenths: 70 },
        },
        {
          ...base,
          id: 3,
          title: "Excluded",
          genreKeys: ["horror"] as "horror"[],
        },
        {
          ...base,
          id: 4,
          title: "Unknown genre",
          genreKeys: ["other"] as "other"[],
        },
        {
          ...base,
          id: 5,
          title: "Below",
          rating: { provider: "sonarr-reported" as const, tenths: 69 },
        },
        {
          id: 6,
          title: "No rating",
          year: 2026,
          reportedEpisodeFiles: 1,
          genreKeys: ["drama"] as "drama"[],
          endedSeries: true,
        },
        { ...base, id: 7, title: "Continuing", endedSeries: false },
        {
          id: 8,
          title: "Unknown ended",
          year: 2026,
          reportedEpisodeFiles: 1,
          genreKeys: ["drama"] as "drama"[],
          rating: base.rating,
        },
        { ...base, id: 9, title: "Missing", reportedEpisodeFiles: 0 },
      ],
    },
  };
  const result = projectLibraryCandidates(
    catalogue,
    privateLibraryCandidatesInput.parse({ source }),
    p,
    observedAt,
  );
  expect(result).toMatchObject({
    source,
    scope: "observed-source-copies-only",
    preferenceVersion: 2,
    total: 2,
    coverage: {
      observed: 9,
      excludedFileState: 1,
      excludedGenre: 1,
      unknownGenre: 1,
      belowRating: 1,
      unknownRating: 1,
      notEnded: 1,
      unknownSeriesStatus: 1,
    },
    rows: [
      {
        title: "Two",
        fileState: "reported",
        matchedLikedGenres: ["drama", "comedy"],
      },
      { title: "One", matchedLikedGenres: ["drama"] },
    ],
  });
  expect(
    privateLibraryCandidatesOutput.safeParse({
      ...result,
      coverage: { ...result!.coverage, observed: 10 },
    }).success,
  ).toBe(false);
  const all = projectLibraryCandidates(
    catalogue,
    privateLibraryCandidatesInput.parse({ source, fileState: "all" }),
    p,
    observedAt,
  );
  expect(all?.rows.find((r) => r.title === "Missing")?.fileState).toBe("none");
});
test("no fabricated rating or ongoing/ended status; malformed preference confirmation rejected", () => {
  expect(
    readLibraryRowMetadata(
      { ratings: { tmdb: { votes: 10, value: 7.59 } }, status: "ended" },
      "radarr",
    ),
  ).toEqual({ rating: { provider: "tmdb", tenths: 75 } });
  expect(
    readLibraryRowMetadata(
      { ratings: { votes: 0, value: 10 }, status: "unknown" },
      "sonarr",
    ),
  ).toEqual({});
  expect(
    readLibraryRowMetadata(
      { ratings: { votes: 4, value: 8 }, status: "ended" },
      "sonarr",
    ),
  ).toMatchObject({
    rating: { provider: "sonarr-reported", tenths: 80 },
    endedSeries: true,
  });
  expect(
    privateLibraryTasteWriteInput.safeParse({
      source,
      expectedVersion: 0,
      preference: {
        likedGenres: ["drama"],
        excludedGenres: ["drama"],
        minimumRatingTenths: null,
        endedSeriesOnly: false,
      },
      confirmedByUser: true,
    }).success,
  ).toBe(false);
  expect(
    privateLibraryTasteWriteInput.safeParse({
      source,
      expectedVersion: 0,
      preference: {
        likedGenres: [],
        excludedGenres: [],
        minimumRatingTenths: null,
        endedSeriesOnly: false,
      },
    }).success,
  ).toBe(false);
});
const mocks = vi.hoisted(() => ({
  withActive: vi.fn(),
  status: vi.fn(),
  series: vi.fn(),
  movies: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.withActive,
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateWebCatalogue: () => mocks.series,
  createVerifiedRadarrStreamProbe: () => mocks.movies,
}));
test("app verifies active scope without a native call for own tastes and refuses changed preference versions during recommendation", async () => {
  const permit = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => ({
    state: "available",
    value: await fn(
      {},
      { kind: "Sonarr" },
      { canContinue: async () => true },
      "a".repeat(64),
    ),
  }));
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.series.mockReset().mockResolvedValue({
    kind: "sonarr",
    library: { series: [{ ...base, id: 1 }] },
  });
  const store = {
    runLibraryTastePreference: vi.fn(async () => ({
      state: "visible" as const,
      preference: p,
      canEdit: true,
    })),
  };
  const service = createPrivateLibraryTaste({ store } as unknown as Parameters<
    typeof createPrivateLibraryTaste
  >[0]);
  expect(await service.read("admin", { source }, permit)).toMatchObject({
    state: "visible",
    source,
    preference: p,
  });
  expect(mocks.status).not.toHaveBeenCalled();
  expect(mocks.series).not.toHaveBeenCalled();
  expect(await service.candidates("admin", { source }, permit)).toMatchObject({
    total: 1,
    preferenceVersion: 2,
  });
  expect(mocks.series).toHaveBeenCalledOnce();
  store.runLibraryTastePreference
    .mockResolvedValueOnce({ state: "visible", preference: p, canEdit: true })
    .mockResolvedValueOnce({
      state: "visible",
      preference: { ...p, version: 3 },
      canEdit: true,
    });
  expect(await service.candidates("admin", { source }, permit)).toBeNull();
});

test("one process-wide candidate observation at a time; refused overlap performs no native reads", async () => {
  const signal = new AbortController().signal;
  const permit = { signal, stillSignedIn: async () => true };
  let release!: (value: null) => void;
  const promise = new Promise<null>((resolve) => {
    release = resolve;
  });
  mocks.withActive
    .mockReset()
    .mockImplementationOnce(() =>
      promise.then(() => ({ state: "unavailable" })),
    );
  const service = createPrivateLibraryTaste({
    store: {},
  } as unknown as Parameters<typeof createPrivateLibraryTaste>[0]);
  const first = service.candidates("a", { source }, permit);
  expect(await service.candidates("b", { source }, permit)).toBeNull();
  expect(mocks.withActive).toHaveBeenCalledOnce();
  release(null);
  expect(await first).toBeNull();
});
