import { describe, expect, it } from "vitest";
import {
  projectFixtureTitleDetail,
  projectFixtureTitleSearch,
  revalidateFixtureTitle,
} from "./fixture-title-discovery.js";

const query = { kind: "radarr", title: "L'île" };
const films = [
  { title: "L’île (partie 2)", originalTitle: "The Island II", tmdbId: 7 },
  { title: "L'île", year: 2005, tmdbId: 1 },
  { title: "L'île", year: 2020, tmdbId: 2 },
  {
    title: "The Island",
    alternateTitles: [{ title: "L'île" }],
    year: 2001,
    tmdbId: 3,
  },
];

describe("native-shaped title lookup fixture", () => {
  it("keeps homonyms separate, prioritizes exact titles, and honors a year", () => {
    const actual = projectFixtureTitleSearch(query, films);
    expect(
      actual?.state === "observed" && actual.candidates.map((c) => c.id),
    ).toEqual([2, 1, 3, 7]);
    expect(
      projectFixtureTitleSearch({ ...query, year: 2005 }, films),
    ).toMatchObject({ state: "observed", candidates: [{ id: 1 }] });
    expect(
      projectFixtureTitleSearch({ ...query, title: "the island" }, films),
    ).toMatchObject({ state: "observed", candidates: [{ id: 3 }, { id: 7 }] });
  });

  it("never treats malformed or oversized evidence as an empty result", () => {
    expect(projectFixtureTitleSearch(query, [])).toEqual({
      state: "observed",
      candidates: [],
      conflicting: 0,
      truncated: false,
    });
    for (const payload of [
      null,
      [{}],
      [...films, { title: "Other", tmdbId: 0 }],
      Array(129).fill(films[1]),
    ])
      expect(projectFixtureTitleSearch(query, payload)).toEqual({
        state: "unavailable",
      });
    expect(
      projectFixtureTitleSearch({ ...query, title: "" }, films),
    ).toBeNull();
    expect(
      projectFixtureTitleSearch({ ...query, title: "\u0301\u0301" }, films),
    ).toBeNull();
  });

  it("does not allow a repeated provider identity even when only one row matches", () => {
    const evidence = [...films, { tmdbId: 2, title: "Other" }];
    expect(projectFixtureTitleSearch(query, evidence)).toMatchObject({
      conflicting: 1,
      candidates: [{ id: 1 }, { id: 3 }, { id: 7 }],
    });
    const selected = projectFixtureTitleSearch(query, films);
    if (selected?.state !== "observed") throw new Error("Missing observation");
    expect(
      revalidateFixtureTitle(query, selected.candidates[0], evidence),
    ).toEqual({ state: "conflict" });
  });

  it("bounds selection to the results actually shown", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      title: "L'île",
      tmdbId: i + 1,
    }));
    expect(projectFixtureTitleSearch(query, many)).toMatchObject({
      truncated: true,
    });
    const last = projectFixtureTitleSearch(query, [many[24]]);
    expect(
      revalidateFixtureTitle(
        query,
        last?.state === "observed" && last.candidates[0],
        many,
      ),
    ).toEqual({ state: "changed" });
  });

  it("distinguishes unknown and empty Sonarr seasons without inventing dates or seasons", () => {
    const q = { kind: "sonarr", title: "serie" };
    const fixtures = [
      {
        title: "Série",
        tvdbId: 12,
        year: 2025,
        seasons: [
          { seasonNumber: 3 },
          { seasonNumber: 0 },
          { seasonNumber: 3 },
        ],
      },
      { title: "Série", tvdbId: 13, year: 0, seasons: [] },
      { title: "Série", tvdbId: 14 },
    ];
    const result = projectFixtureTitleSearch(q, fixtures);
    expect(result).toMatchObject({
      state: "observed",
      candidates: [
        { id: 12, seasons: [0, 3], service: "tvdb" },
        { id: 13, seasons: [], year: null },
        { id: 14, seasons: null, year: null },
      ],
    });
    if (result?.state !== "observed") throw new Error("Missing observation");
    const selected = result.candidates[0];
    expect(revalidateFixtureTitle(q, selected, fixtures)).toMatchObject({
      state: "selected",
    });
    expect(revalidateFixtureTitle(q, selected, [fixtures[1]])).toEqual({
      state: "changed",
    });
    expect(
      revalidateFixtureTitle(q, selected, [{ ...fixtures[0], seasons: [] }]),
    ).toEqual({ state: "changed" });
    expect(revalidateFixtureTitle(q, selected, null)).toEqual({
      state: "unavailable",
    });
    expect(revalidateFixtureTitle(query, selected, films)).toBeNull();
  });
  it("keeps details separate from identity and omits unrequested metadata", () => {
    const found = projectFixtureTitleSearch(query, films);
    if (found?.state !== "observed") throw new Error("Missing observation");
    const selected = found.candidates[0];
    const evidence = films.map((film) => ({
      ...film,
      overview: film.tmdbId === 2 ? " Film synopsis " : "Another film",
      genres: [" Thriller "],
      runtime: 92,
      status: "released",
      images: [{ remoteUrl: "https://example.invalid/never-load" }],
    }));
    expect(projectFixtureTitleDetail(query, selected, evidence)).toEqual({
      state: "selected",
      candidate: selected,
      details: {
        synopsis: "Film synopsis",
        genres: ["Thriller"],
        status: "released",
        runtimeMinutes: 92,
      },
    });
    expect(
      projectFixtureTitleDetail(query, selected, [...evidence, evidence[2]]),
    ).toEqual({ state: "conflict" });
    expect(
      projectFixtureTitleDetail(
        query,
        selected,
        evidence.filter(({ tmdbId }) => tmdbId !== 2),
      ),
    ).toEqual({ state: "changed" });
    expect(projectFixtureTitleDetail(query, selected, null)).toEqual({
      state: "unavailable",
    });
    expect(projectFixtureTitleDetail(query, null, evidence)).toBeNull();
  });

  it("reports missing or out-of-bounds fields separately from known empty genres", () => {
    const q = { kind: "sonarr", title: "Test" };
    const source = [{ title: "Test", tvdbId: 90 }];
    const found = projectFixtureTitleSearch(q, source);
    if (found?.state !== "observed") throw new Error("Missing observation");
    expect(
      projectFixtureTitleDetail(q, found.candidates[0], source),
    ).toMatchObject({
      state: "selected",
      details: {
        synopsis: null,
        genres: null,
        status: null,
        runtimeMinutes: null,
      },
    });
    expect(
      projectFixtureTitleDetail(q, found.candidates[0], [
        {
          ...source[0],
          overview: "z".repeat(2049),
          genres: [],
          status: "unrecognized",
          runtime: 0,
        },
      ]),
    ).toMatchObject({
      state: "selected",
      details: {
        synopsis: null,
        genres: [],
        status: null,
        runtimeMinutes: null,
      },
    });
  });
  it("limits the synopsis to 500 characters without splitting non-BMP characters", () => {
    const found = projectFixtureTitleSearch(query, films);
    if (found?.state !== "observed") throw new Error("Missing observation");
    const film = { ...films[2], overview: "😀".repeat(501) };
    expect(
      projectFixtureTitleDetail(query, found.candidates[0], [film]),
    ).toMatchObject({
      details: { synopsis: "😀".repeat(499) + "…" },
    });
  });
});
