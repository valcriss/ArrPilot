import { expect, test } from "vitest";
import {
  privateRadarrLookupInput,
  privateRadarrLookupPath,
  projectPrivateRadarrLookup,
  maxPrivateRadarrLookupBytes,
} from "./private-radarr-title-lookup.js";
const source = "arr-00000000-0000-0000-0000-000000000001";
const title = {
  source,
  query: { mode: "title", title: "L'été & demain", year: 2025 },
};
const row = {
  tmdbId: 420,
  title: "L'été & demain",
  originalTitle: "Tomorrow",
  year: 2025,
  imdbId: "tt0000420",
  id: 0,
  overview: "Fixture\nsummary",
  genres: ["Drama"],
  runtime: 120,
  ratings: {
    tmdb: { value: 8.29, votes: 50, url: "https://private.invalid" },
    imdb: { value: 9, votes: 99 },
  },
  status: "released",
  collection: { tmdbId: 321, title: "Fixture saga", path: "/secret" },
  path: "/secret/path",
  remotePoster: "https://fixture.invalid/poster",
  images: [{ url: "secret" }],
  apiKey: "sensitive",
  isExcluded: true,
};
const bytes = (x: unknown) => Buffer.from(JSON.stringify(x));
test("metadata lookup path is single encoded GET query and exact IDs are bounded", () => {
  const path = privateRadarrLookupPath(title)!;
  expect(path).toBe(
    "/api/v3/movie/lookup?term=L%27%C3%A9t%C3%A9+%26+demain+2025",
  );
  expect(new URL(path, "https://fixture.invalid").searchParams.size).toBe(1);
  expect(
    privateRadarrLookupPath({ source, query: { mode: "tmdb", id: 420 } }),
  ).toBe("/api/v3/movie/lookup?term=tmdb%3A420");
  expect(
    privateRadarrLookupPath({
      source,
      query: { mode: "imdb", id: "tt0000420" },
    }),
  ).toBe("/api/v3/movie/lookup?term=imdb%3Att0000420");
  for (const query of [
    { mode: "title", title: "https://fixture.invalid" },
    { mode: "title", title: "imdb:tt0000420" },
    { mode: "title", title: "x\u0000y" },
    { mode: "tmdb", id: 0 },
    { mode: "tmdb", id: 2147483648 },
    { mode: "imdb", id: "tt123" },
    { mode: "title", title: "Fixture", url: "https://fixture.invalid" },
  ])
    expect(privateRadarrLookupInput.safeParse({ source, query }).success).toBe(
      false,
    );
});
test("provider evidence projects only bounded fields, ranks exact and preserves unknown local registration", () => {
  const output = projectPrivateRadarrLookup(
    title,
    bytes([
      {
        ...row,
        tmdbId: 1,
        title: "Other",
        alternateTitles: [{ title: row.title }],
      },
      row,
      { ...row, tmdbId: 2, year: 2024 },
      {
        ...row,
        tmdbId: 3,
        title: "Different",
        overview: "x".repeat(800),
        isExcluded: undefined,
        id: 7,
      },
    ]),
  );
  expect(output).toMatchObject({
    state: "observed",
    source,
    presence: "not-checked",
    matching: 3,
    conflicting: 0,
    truncated: false,
    candidates: [
      {
        tmdbId: 420,
        title: row.title,
        overview: "Fixture summary",
        genres: ["Drama"],
        runtime: 120,
        rating: { provider: "tmdb", tenths: 82, votes: 50 },
        reportedStatus: "released",
        collection: { tmdbId: 321, title: "Fixture saga" },
        registration: "not-checked",
        excluded: true,
        reportedNativeId: null,
      },
      { tmdbId: 1 },
      {
        tmdbId: 3,
        overview: "x".repeat(500),
        excluded: null,
        reportedNativeId: 7,
      },
    ],
  });
  expect(JSON.stringify(output)).not.toMatch(
    /secret|https:|apiKey|image|poster|sensitive/iu,
  );
});
test("ambiguous IDs, different exact provider identity, malformed and oversized replies never produce false local presence", () => {
  expect(
    projectPrivateRadarrLookup(title, bytes([row, { ...row, year: 2024 }])),
  ).toMatchObject({
    state: "observed",
    matching: 1,
    conflicting: 1,
    candidates: [],
  });
  const exact = { source, query: { mode: "tmdb", id: 420 } };
  expect(
    projectPrivateRadarrLookup(exact, bytes([{ ...row, tmdbId: 421 }])),
  ).toBeNull();
  expect(
    projectPrivateRadarrLookup(
      { source, query: { mode: "imdb", id: "tt0000421" } },
      bytes([row]),
    ),
  ).toBeNull();
  expect(projectPrivateRadarrLookup(exact, bytes([]))).toMatchObject({
    state: "observed",
    matching: 0,
    candidates: [],
    presence: "not-checked",
  });
  for (const body of [
    bytes([{ ...row, tmdbId: 0 }]),
    bytes({ ...row }),
    Buffer.from([0xff]),
    Buffer.alloc(maxPrivateRadarrLookupBytes + 1),
    bytes(Array(129).fill(row)),
  ])
    expect(projectPrivateRadarrLookup(title, body)).toBeNull();
  expect(
    projectPrivateRadarrLookup(
      { source, query: { mode: "title", title: "Fixture" } },
      bytes(Array.from({ length: 31 }, (_, i) => ({ ...row, tmdbId: i + 1 }))),
    ),
  ).toMatchObject({
    state: "observed",
    matching: 31,
    truncated: true,
    candidates: Array.from({ length: 30 }, (_, i) =>
      expect.objectContaining({ tmdbId: i + 1 }),
    ),
  });
});

test("unverified rating provider, malformed votes, status and collection remain unknown without dropping exact title", () => {
  const exact = { source, query: { mode: "tmdb", id: 420 } };
  for (const ratings of [
    undefined,
    { imdb: { value: 9, votes: 50 } },
    { tmdb: { value: 8, votes: 0 } },
    { tmdb: { value: 11, votes: 5 } },
    { tmdb: { value: 8, votes: 1.5 } },
  ]) {
    const result = projectPrivateRadarrLookup(
      exact,
      bytes([
        {
          ...row,
          ratings,
          status: "unknown",
          collection: { tmdbId: 0, title: "Secret collection" },
        },
      ]),
    );
    expect(result).toMatchObject({
      state: "observed",
      candidates: [
        {
          tmdbId: 420,
          rating: null,
          reportedStatus: null,
          collection: null,
          registration: "not-checked",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("Secret collection");
  }
});

test("full bounded metadata observation can be paged without exposing a session as a native lookup", () => {
  const raw = { source, query: { mode: "title", title: "Fixture" } },
    sessionId = "11111111-2222-4333-8444-555555555555";
  expect(
    privateRadarrLookupPath({ ...raw, sessionId, page: 2, pageSize: 10 }),
  ).toBeNull();
  expect(privateRadarrLookupPath({ ...raw, page: 1, pageSize: 10 })).toBe(
    "/api/v3/movie/lookup?term=Fixture",
  );
  const full = projectPrivateRadarrLookup(
    raw,
    bytes(Array.from({ length: 128 }, (_, i) => ({ ...row, tmdbId: i + 1 }))),
    123,
    true,
  );
  expect(full).toMatchObject({
    state: "observed",
    matching: 128,
    conflicting: 0,
    truncated: false,
  });
  if (full?.state !== "observed") throw Error("expected observation");
  expect(full.candidates).toHaveLength(128);
});
