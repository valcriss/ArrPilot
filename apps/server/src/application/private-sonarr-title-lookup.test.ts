import { expect, test } from "vitest";
import {
  privateSonarrLookupPath,
  projectPrivateSonarrLookup,
  privateSonarrLookupOutput,
} from "./private-sonarr-title-lookup.js";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
test("only explicit qualified TVDB/IMDb and title/year Sonarr lookups can form an encoded single GET route", () => {
  expect(
    privateSonarrLookupPath({
      source,
      query: { mode: "title", title: "L'été & demain", year: 2025 },
    }),
  ).toBe("/api/v3/series/lookup?term=L%27%C3%A9t%C3%A9+%26+demain+2025");
  expect(
    privateSonarrLookupPath({ source, query: { mode: "tvdb", id: 401 } }),
  ).toBe("/api/v3/series/lookup?term=tvdb%3A401");
  expect(
    privateSonarrLookupPath({
      source,
      query: { mode: "imdb", id: "tt1234567" },
    }),
  ).toBe("/api/v3/series/lookup?term=imdb%3Att1234567");
  for (const q of [
    { mode: "tvdb", id: 0 },
    { mode: "tvdb", id: 1.5 },
    { mode: "imdb", id: "ttbad" },
    { mode: "title", title: "tvdb:401" },
    { mode: "title", title: "https://foo" },
    { mode: "title", title: "x" },
    { mode: "title", title: "series", url: "https://untrusted.invalid" },
  ])
    expect(privateSonarrLookupPath({ source, query: q })).toBeNull();
});
test("Sonarr provider candidates keep exact TVDB identities, ordered known seasons and bounded unknown fields without paths or images", () => {
  const q = { source, query: { mode: "title", title: "L'été", year: 2025 } };
  const row = {
    tvdbId: 401,
    title: "L'été",
    year: 2025,
    imdbId: "tt1234567",
    id: 0,
    status: "continuing",
    seriesType: "anime",
    seasons: [
      { seasonNumber: 2 },
      { seasonNumber: 0 },
      { seasonNumber: 1 },
      { seasonNumber: 2 },
    ],
    overview: "x".repeat(900),
    genres: ["Animation"],
    runtime: 24,
    ratings: { value: 7.39, votes: 12, opaque: "secret" },
    path: "/private/path",
    remotePoster: "https://private.invalid/image",
  };
  const result = projectPrivateSonarrLookup(
    q,
    json([
      {
        ...row,
        tvdbId: 402,
        title: "Un titre alternatif",
        alternateTitles: [{ title: "L'été" }],
      },
      { ...row, tvdbId: 403, year: 2023 },
      row,
      { tvdbId: 404, title: "L'été dernier", year: 2025 },
    ]),
    123,
  );
  expect(privateSonarrLookupOutput.parse(result)).toMatchObject({
    state: "observed",
    observedAtMs: 123,
    matching: 3,
    conflicting: 0,
    truncated: false,
    presence: "not-checked",
  });
  if (result?.state !== "observed") throw Error("expected bounded result");
  expect(result.candidates.map((c) => c.tvdbId)).toEqual([401, 402, 404]);
  expect(result.candidates[0]).toMatchObject({
    tvdbId: 401,
    seriesType: "anime",
    rating: { provider: "sonarr-reported", tenths: 73, votes: 12 },
    seasons: [0, 1, 2],
    status: "continuing",
    registration: "not-checked",
    reportedNativeId: null,
  });
  expect(result.candidates[0]?.overview?.length).toBe(500);
  expect(result.candidates[2]).toMatchObject({
    seasons: null,
    status: null,
    seriesType: null,
  });
  expect(JSON.stringify(result)).not.toMatch(/private\/path|private\.invalid/u);
  expect(
    projectPrivateSonarrLookup(
      { source, query: { mode: "tvdb", id: 401 } },
      json([row, { ...row, tvdbId: 402 }]),
      123,
    ),
  ).toBeNull();
  expect(
    projectPrivateSonarrLookup(
      { source, query: { mode: "imdb", id: "tt7654321" } },
      json([row]),
      123,
    ),
  ).toBeNull();
  const matching = projectPrivateSonarrLookup(
    { source, query: { mode: "tvdb", id: 401 } },
    json([row, row]),
    123,
  );
  expect(matching).toMatchObject({
    state: "observed",
    candidates: [],
    matching: 2,
    conflicting: 2,
  });
  expect(
    projectPrivateSonarrLookup(q, json([{ ...row, tvdbId: 0 }]), 123),
  ).toBeNull();
});
test("bounds provider pages, suppresses conflicting TVDB identities and rejects malformed replies", () => {
  const q = { source, query: { mode: "title", title: "Fixture" } };
  const rows = Array.from({ length: 35 }, (_, i) => ({
    tvdbId: i + 1,
    title: "Fixture " + i,
    year: 2025,
    overview: "",
    seasons: [],
    status: "unrecognized",
    seriesType: "unrecognized",
    runtime: 0,
    id: 0,
  }));
  const projected = projectPrivateSonarrLookup(q, json(rows), 123);
  expect(projected).toMatchObject({
    state: "observed",
    matching: 35,
    conflicting: 0,
    truncated: true,
  });
  if (projected?.state !== "observed") throw Error("expected bounded result");
  expect(projected.candidates).toHaveLength(30);
  expect(projected.candidates[0]).toMatchObject({
    runtime: null,
    overview: null,
    seasons: [],
    seriesType: null,
    status: null,
  });
  expect(
    projectPrivateSonarrLookup(q, json([...rows, rows[0]]), 123),
  ).toMatchObject({ matching: 36, conflicting: 2, truncated: true });
  expect(projectPrivateSonarrLookup(q, json([]), 123)).toMatchObject({
    state: "observed",
    matching: 0,
    candidates: [],
    truncated: false,
  });
  expect(projectPrivateSonarrLookup(q, json(rows), -1)).toBeNull();
  expect(projectPrivateSonarrLookup(q, Buffer.from("{broken"), 123)).toBeNull();
  expect(
    projectPrivateSonarrLookup(q, Buffer.alloc(600 * 1024), 123),
  ).toBeNull();
  expect(
    projectPrivateSonarrLookup(q, json(Array(129).fill(rows[0])), 123),
  ).toBeNull();
});

test("Sonarr uses only the declared native rating and a positive integer vote count", () => {
  const input = { source, query: { mode: "tvdb", id: 401 } };
  for (const ratings of [
    undefined,
    { tmdb: { value: 8, votes: 20 } },
    { value: 8, votes: 0 },
    { value: -1, votes: 12 },
    { value: 8, votes: "12" },
  ])
    expect(
      projectPrivateSonarrLookup(
        input,
        json([{ tvdbId: 401, title: "Fixture", ratings }]),
      ),
    ).toMatchObject({
      state: "observed",
      candidates: [{ tvdbId: 401, rating: null, registration: "not-checked" }],
    });
});

test("cached lookup request cannot form a fresh Sonarr native route; full capture is bounded", () => {
  const raw = { source, query: { mode: "title", title: "Fixture" } },
    sessionId = "11111111-2222-4333-8444-555555555555";
  expect(
    privateSonarrLookupPath({ ...raw, sessionId, page: 2, pageSize: 10 }),
  ).toBeNull();
  expect(privateSonarrLookupPath({ ...raw, page: 1, pageSize: 10 })).toBe(
    "/api/v3/series/lookup?term=Fixture",
  );
  const full = projectPrivateSonarrLookup(
    raw,
    json(
      Array.from({ length: 128 }, (_, i) => ({
        tvdbId: i + 1,
        title: "Fixture",
      })),
    ),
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
