import { describe, expect, it } from "vitest";
import {
  privateRadarrMoviePreparationInput,
  privateRadarrMoviePreparationOutput,
  projectRadarrMoviePreparation,
  readExactRadarrRegistration,
  readRadarrPreparationReferences,
} from "./private-radarr-movie-preparation.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const input = { source, tmdbId: 123 };
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const empty = readExactRadarrRegistration(123, bytes([]));
const profile = [{ id: 2, name: "HD" }],
  folders = [{ id: 3, path: "/secret/path/movies" }],
  tags = [{ id: 4, label: "family" }];
const refs = readRadarrPreparationReferences(
  bytes(profile),
  bytes(folders),
  bytes(tags),
);
const candidate = {
  tmdbId: 123,
  imdbId: "tt1234567",
  title: "Movie Test",
  originalTitle: null,
  year: 2031,
  overview: null,
  genres: null,
  runtime: null,
  rating: null,
  reportedStatus: null,
  collection: null,
  excluded: false,
  reportedNativeId: null,
  registration: "not-checked",
};
const lookup = {
  state: "observed",
  source,
  observedAtMs: 10,
  lookupVersion: "7.0.3.10918",
  candidates: [candidate],
  matching: 1,
  conflicting: 0,
  truncated: false,
  presence: "not-checked",
};
const selection = {
  profileId: 2,
  folderId: 3,
  tagIds: [4],
  minimumAvailability: "announced",
  mode: "unmonitored",
};
describe("consultative Radarr movie preparation", () => {
  it("requires exact TMDB registration evidence, ignores all unrelated fields", () => {
    expect(empty).toEqual({ state: "not-observed" });
    const row = {
      id: 1,
      tmdbId: 123,
      title: "Existing",
      year: 2020,
      monitored: true,
      qualityProfileId: 2,
      hasFile: true,
      path: "/private",
      movieFile: {
        quality: { quality: { name: "Bluray-1080p" } },
        path: "/secret",
      },
    };
    expect(readExactRadarrRegistration(123, bytes([row]))).toEqual({
      state: "existing",
      movie: {
        nativeId: 1,
        tmdbId: 123,
        title: "Existing",
        year: 2020,
        monitored: true,
        profileId: 2,
        fileState: "reported",
        quality: "Bluray-1080p",
      },
    });
    expect(
      readExactRadarrRegistration(123, bytes([{ ...row, tmdbId: 124 }])),
    ).toBeNull();
    expect(readExactRadarrRegistration(123, bytes([row, row]))).toBeNull();
    expect(readExactRadarrRegistration(123, bytes({ records: [] }))).toBeNull();
    expect(readExactRadarrRegistration(123, new Uint8Array(300000))).toBeNull();
    const result = projectRadarrMoviePreparation(
      input,
      readExactRadarrRegistration(123, bytes([row])),
      null,
      null,
      20,
    );
    expect(result?.state).toBe("existing");
    expect(privateRadarrMoviePreparationOutput.safeParse(result).success).toBe(
      true,
    );
  });
  it("returns only bounded IDs and labels; rejects duplicate and malformed references", () => {
    expect(refs).toEqual({
      profiles: [{ id: 2, label: "HD" }],
      folders: [{ id: 3, label: "movies" }],
      tags: [{ id: 4, label: "family" }],
    });
    expect(
      readRadarrPreparationReferences(
        bytes([...profile, ...profile]),
        bytes(folders),
        bytes(tags),
      ),
    ).toBeNull();
    expect(
      readRadarrPreparationReferences(
        bytes(profile),
        bytes(folders),
        bytes([{ id: 4, label: "token: abc" }]),
      ),
    ).toBeNull();
  });
  it("retains the pinned Radarr default profile whose name contains a slash without exposing paths", () => {
    const nativeProfiles = [...profile, { id: 8, name: "HD - 720p/1080p" }];
    const nativeRefs = readRadarrPreparationReferences(
      bytes(nativeProfiles),
      bytes(folders),
      bytes(tags),
    );
    expect(nativeRefs?.profiles).toEqual([
      { id: 2, label: "HD" },
      { id: 8, label: "HD - 720p/1080p" },
    ]);
    const prepared = projectRadarrMoviePreparation(
      { ...input, selection: { ...selection, profileId: 8 } },
      empty,
      lookup,
      nativeRefs,
      20,
    );
    expect(prepared).toMatchObject({
      state: "prepared",
      settings: { profile: { id: 8, label: "HD - 720p/1080p" } },
    });
    expect(
      privateRadarrMoviePreparationOutput.safeParse(prepared).success,
    ).toBe(true);
    for (const unsafe of [
      "/private/profiles",
      "other/slash",
      "token: secret",
    ]) {
      expect(
        readRadarrPreparationReferences(
          bytes([{ id: 8, name: unsafe }]),
          bytes(folders),
          bytes(tags),
        ),
      ).toBeNull();
    }
    expect(
      readRadarrPreparationReferences(
        bytes(profile),
        bytes(folders),
        bytes([{ id: 4, label: "HD - 720p/1080p" }]),
      ),
    ).toBeNull();
  });
  it("distinguishes no result, a conflicting provider registration, exclusion and incompatibility", () => {
    expect(
      projectRadarrMoviePreparation(
        input,
        empty,
        { ...lookup, candidates: [], matching: 0 },
        refs,
      )?.state,
    ).toBe("metadata-not-resolved");
    expect(
      projectRadarrMoviePreparation(
        input,
        empty,
        { ...lookup, candidates: [{ ...candidate, reportedNativeId: 5 }] },
        refs,
      )?.state,
    ).toBe("registration-conflict");
    expect(
      projectRadarrMoviePreparation(
        input,
        empty,
        { ...lookup, candidates: [{ ...candidate, excluded: true }] },
        refs,
      )?.state,
    ).toBe("metadata-excluded");
    expect(
      projectRadarrMoviePreparation(
        input,
        empty,
        { source, state: "incompatible" },
        refs,
      )?.state,
    ).toBe("incompatible");
    expect(
      projectRadarrMoviePreparation(
        input,
        empty,
        { ...lookup, source: "arr-22222222-2222-4333-8444-555555555555" },
        refs,
      )?.state,
    ).toBe("unavailable");
  });
  it("requires explicit selection, never creates an approval or accepts paths", () => {
    expect(
      projectRadarrMoviePreparation(input, empty, lookup, refs)?.state,
    ).toBe("choose-settings");
    expect(
      projectRadarrMoviePreparation(
        { ...input, selection: { ...selection, folderId: 999 } },
        empty,
        lookup,
        refs,
      )?.state,
    ).toBe("settings-unavailable");
    expect(
      privateRadarrMoviePreparationInput.safeParse({
        ...input,
        selection: { ...selection, rootFolderPath: "/media" },
      }).success,
    ).toBe(false);
    expect(
      privateRadarrMoviePreparationInput.safeParse({
        ...input,
        selection: { ...selection, tagIds: [4, 4] },
      }).success,
    ).toBe(false);
  });
  it.each([
    ["automatic-search", true, true],
    ["manual-later", true, false],
    ["monitor-only", true, false],
    ["unmonitored", false, false],
  ])(
    "maps %s without implying a download",
    (mode, monitored, searchForMovie) => {
      const result = projectRadarrMoviePreparation(
        { ...input, selection: { ...selection, mode } },
        empty,
        lookup,
        refs,
        20,
      );
      expect(result).toMatchObject({
        state: "prepared",
        registration: "not-observed",
        authorization: "not-granted",
        settings: {
          monitored,
          searchForMovie,
          futureAutomaticSearchPossible: monitored,
          mode,
        },
      });
      expect(
        privateRadarrMoviePreparationOutput.safeParse(result).success,
      ).toBe(true);
    },
  );
});
