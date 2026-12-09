import { expect, test } from "vitest";
import { projectDemoRadarrCollections } from "./demo-radarr-collections.js";
import { projectDemoRadarrWorks } from "./demo-work-projection.js";

const raw = {
  id: 9,
  title: "La Côte de papier",
  rootFolderPath: "/fixture/private-collection-path",
  movies: [
    { tmdbId: 31, title: "L’Écho des dunes", untrusted: "discarded" },
    { tmdbId: 32, title: "L’Heure du phare" },
    { tmdbId: 33, title: "Un matin sur la côte" },
    { tmdbId: 34, title: "Titre identique" },
  ],
};

const movie = (id: number, tmdbId: number, title = "Titre identique") => ({
  id,
  tmdbId,
  title,
  year: 2026,
  monitored: true,
  hasFile: true,
});

test("joins only unique TMDB observations in the same source, not native ids or titles", () => {
  const local = projectDemoRadarrWorks("local", [
    movie(1, 31),
    movie(2, 33),
    movie(3, 33),
    movie(34, 41),
  ]);
  const other = projectDemoRadarrWorks("west", [movie(7, 32)]);
  expect(
    projectDemoRadarrCollections(
      "local",
      [...(local?.copies ?? []), ...(other?.copies ?? [])],
      [raw],
    ),
  ).toEqual([
    {
      id: "collection-9",
      title: raw.title,
      members: [
        { title: "L’Écho des dunes", movieId: 1 },
        { title: "L’Heure du phare", movieId: null },
        { title: "Un matin sur la côte", movieId: null },
        { title: "Titre identique", movieId: null },
      ],
    },
  ]);
});

test("preserves an empty observation and rejects malformed or ambiguous collection input", () => {
  expect(projectDemoRadarrCollections("local", [], [])).toEqual([]);
  expect(
    projectDemoRadarrCollections("local", [], [{ ...raw, movies: [] }]),
  ).toEqual([]);
  for (const payload of [
    null,
    [null],
    [{}],
    [{ ...raw, id: "9" }],
    [{ ...raw, title: " " }],
    [{ ...raw, title: "a".repeat(161) }],
    [{ ...raw, title: "A\u0000B" }],
    [{ ...raw, title: "A\u202EB" }],
    [raw, raw],
    Array.from({ length: 9 }, (_, i) => ({ ...raw, id: i + 1 })),
    [{ ...raw, movies: null }],
    [{ ...raw, movies: Array(13).fill(raw.movies[0]) }],
    [{ ...raw, movies: [null] }],
    [{ ...raw, movies: [{}] }],
    [{ ...raw, movies: [{ tmdbId: 0, title: raw.title }] }],
    [{ ...raw, movies: [{ tmdbId: 1, title: null }] }],
    [{ ...raw, movies: [...raw.movies, raw.movies[0]] }],
    [{ ...raw, movies: [...raw.movies, { ...raw.movies[0], tmdbId: 99 }] }],
  ])
    expect(projectDemoRadarrCollections("local", [], payload)).toBeNull();
});
