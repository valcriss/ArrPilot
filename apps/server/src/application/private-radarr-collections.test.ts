import { describe, expect, it } from "vitest";
import {
  maxPrivateRadarrCollectionsBytes,
  privateRadarrCollectionsInput,
  privateRadarrCollectionsOutput,
  privateRadarrCollectionsPath,
  projectPrivateRadarrCollections,
} from "./private-radarr-collections.js";

const source = "arr-11111111-2222-4333-8444-555555555555";
const known = { source, selection: { mode: "known" } };
const exact = { source, selection: { mode: "tmdb", id: 777 } };
const rows = [
  {
    id: 3,
    tmdbId: 777,
    title: "A fictional collection",
    overview: "sensitive fixture text",
    rootFolderPath: "/private/root",
    images: [{ remoteUrl: "https://example.invalid/fixture" }],
    qualityProfileId: 9,
    monitored: true,
    searchOnAdd: false,
    movies: [
      {
        tmdbId: 101,
        title: "First",
        imdbId: "tt1234567",
        year: 2001,
        status: "released",
        isExisting: true,
        isExcluded: false,
        folder: "/fictional/path",
      },
      {
        tmdbId: 102,
        title: "Second",
        year: 0,
        status: "announced",
        isExisting: false,
        isExcluded: false,
      },
      {
        tmdbId: 103,
        title: "Third",
        status: "unknown-native-value",
        isExisting: false,
        isExcluded: true,
      },
    ],
  },
];
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const time = 1700000000000;

describe("private Radarr known collections", () => {
  it("uses exactly the local native collection route and numeric TMDB filter", () => {
    expect(privateRadarrCollectionsPath(known)).toBe("/api/v3/collection");
    expect(privateRadarrCollectionsPath(exact)).toBe(
      "/api/v3/collection?tmdbId=777",
    );
    for (const raw of [
      { ...exact, url: "https://example.invalid/" },
      { ...exact, selection: { mode: "tmdb", id: "777&monitored=true" } },
      { ...exact, selection: { mode: "tmdb", id: 0 } },
      { ...exact, selection: { mode: "tmdb", id: 2147483648 } },
      { ...exact, source: "other" },
    ]) {
      expect(privateRadarrCollectionsInput.safeParse(raw).success).toBe(false);
      expect(privateRadarrCollectionsPath(raw)).toBeNull();
    }
  });

  it("summarizes only the local known catalogue without leaking member metadata", () => {
    const result = projectPrivateRadarrCollections(known, bytes(rows), time);
    expect(result).toEqual({
      state: "known",
      source,
      observedAtMs: time,
      version: "7.0.3.10918",
      catalogueScope: "known-by-this-radarr",
      fileEvidence: "not-checked",
      collections: [
        {
          nativeId: 3,
          tmdbId: 777,
          title: "A fictional collection",
          monitored: true,
          searchOnAdd: false,
          knownMemberCount: 3,
          registeredCount: 1,
          notRegisteredCount: 2,
          excludedCount: 1,
          metadataCompleteness: "not-established",
        },
      ],
    });
    expect(privateRadarrCollectionsOutput.safeParse(result).success).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(
      /private\/root|fixture text|remoteUrl|First|qualityProfileId/u,
    );
  });

  it("distinguishes local registration from file presence, future state and exclusion", () => {
    const result = projectPrivateRadarrCollections(exact, bytes(rows), time);
    expect(result?.state).toBe("detail");
    if (result?.state !== "detail") throw new Error("Expected detail");
    expect(result.collection.members).toEqual([
      {
        tmdbId: 101,
        title: "First",
        imdbId: "tt1234567",
        year: 2001,
        releaseState: "released",
        registration: "reported-registered",
        excluded: false,
        file: "not-checked",
      },
      {
        tmdbId: 102,
        title: "Second",
        imdbId: null,
        year: null,
        releaseState: "announced",
        registration: "reported-not-registered",
        excluded: false,
        file: "not-checked",
      },
      {
        tmdbId: 103,
        title: "Third",
        imdbId: null,
        year: null,
        releaseState: "unknown",
        registration: "reported-not-registered",
        excluded: true,
        file: "not-checked",
      },
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /fictional\/path|unknown-native-value|example\.invalid/u,
    );
    expect(
      privateRadarrCollectionsOutput.safeParse({
        ...result,
        collection: {
          ...result.collection,
          registeredCount: 2,
          notRegisteredCount: 1,
        },
      }).success,
    ).toBe(false);
  });

  it("preserves unknown completeness for an empty native response or known empty collection", () => {
    expect(
      projectPrivateRadarrCollections(exact, bytes([]), time),
    ).toMatchObject({
      state: "not-reported",
      collectionTmdbId: 777,
      fileEvidence: "not-checked",
    });
    expect(
      projectPrivateRadarrCollections(known, bytes([]), time),
    ).toMatchObject({ state: "known", collections: [] });
    expect(
      projectPrivateRadarrCollections(
        exact,
        bytes([{ ...rows[0], movies: [] }]),
        time,
      ),
    ).toMatchObject({
      state: "detail",
      collection: { members: [], metadataCompleteness: "not-established" },
    });
  });

  it("rejects malformed, conflicting, substituted and oversized evidence", () => {
    const invalid = [
      [{ ...rows[0], tmdbId: 778 }],
      [rows[0], rows[0]],
      [{ ...rows[0], movies: [rows[0]!.movies[0], rows[0]!.movies[0]] }],
      [{ ...rows[0], title: "Bad\nname" }],
      [{ ...rows[0], monitored: "true" }],
      [
        {
          ...rows[0],
          movies: [{ ...rows[0]!.movies[0], isExisting: undefined }],
        },
      ],
      [
        {
          ...rows[0],
          movies: Array.from({ length: 201 }, (_, i) => ({
            ...rows[0]!.movies[0],
            tmdbId: i + 1,
          })),
        },
      ],
    ];
    for (const value of invalid)
      expect(
        projectPrivateRadarrCollections(exact, bytes(value), time),
      ).toBeNull();
    expect(
      projectPrivateRadarrCollections(
        known,
        bytes([rows[0], { ...rows[0], id: 4 }]),
        time,
      ),
    ).toBeNull();
    expect(
      projectPrivateRadarrCollections(
        known,
        new Uint8Array(maxPrivateRadarrCollectionsBytes + 1),
        time,
      ),
    ).toBeNull();
    expect(
      projectPrivateRadarrCollections(known, new Uint8Array([0xff]), time),
    ).toBeNull();
    expect(projectPrivateRadarrCollections(known, bytes(rows), 0)).toBeNull();
  });
});
