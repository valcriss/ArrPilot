import { expect, test } from "vitest";
import {
  projectDemoRadarrWorks,
  projectDemoSonarrWorks,
} from "./demo-work-projection.js";

const media = { id: 21, title: "Exemple", year: 2020, monitored: false };

test("separates evidence from the existing transport DTO and drops unrelated fields", () => {
  const tv = { ...media, tvdbId: 12, tmdbId: 90, privatePath: "hide" };
  const film = {
    ...media,
    hasFile: true,
    tmdbId: 90,
    tvdbId: 12,
    privatePath: "hide",
  };
  expect(projectDemoSonarrWorks("local", [tv])).toEqual({
    catalogue: { series: [media] },
    copies: [{ source: "local", kind: "sonarr", media, canonicalId: 12 }],
  });
  const cleanFilm = { ...media, hasFile: true };
  expect(projectDemoRadarrWorks("local", [film])).toEqual({
    catalogue: { movies: [cleanFilm] },
    copies: [
      { source: "local", kind: "radarr", media: cleanFilm, canonicalId: 90 },
    ],
  });
});

test("rejects malformed catalogues and preserves records with no external ID", () => {
  for (const project of [projectDemoSonarrWorks, projectDemoRadarrWorks]) {
    expect(project("local", null)).toBeNull();
    expect(project("local", [{ invalid: true }])).toBeNull();
  }
  expect(projectDemoSonarrWorks("local", [media])?.copies).toEqual([
    { media, source: "local", kind: "sonarr" },
  ]);
});

test("projected release evidence retains only known calendars and never changes the catalogue DTO", () => {
  const film = { ...media, hasFile: false };
  const observations = projectDemoRadarrWorks("local", [
    {
      ...film,
      minimumAvailability: "released",
      inCinemas: "2024-02-29",
      digitalRelease: "2026-12-09T23:59:59.1234567Z",
      physicalRelease: "2026-12-10T00:00:00+00:00",
    },
    {
      ...film,
      id: 22,
      minimumAvailability: "inCinemas",
      inCinemas: "2026-02-29T00:00:00Z",
      digitalRelease: "2026-12-10T24:00:00Z",
      physicalRelease: "2026-12-10T00:00:00",
    },
    {
      ...film,
      id: 23,
      minimumAvailability: "announced",
      inCinemas: "2026-04-04",
    },
    {
      ...film,
      id: 24,
      minimumAvailability: "released",
      physicalRelease: "2026-12-10T00:15:00+01:00",
    },
  ]);
  expect(observations?.catalogue.movies).toEqual(
    [21, 22, 23, 24].map((id) => ({ ...film, id })),
  );
  expect(
    observations?.copies.map(
      (copy) => copy.kind === "radarr" && copy.releaseEvidence,
    ),
  ).toEqual([
    {
      minimum: "released",
      theatricalOn: "2024-02-29",
      digitalOn: "2026-12-09",
      physicalOn: "2026-12-10",
    },
    { minimum: "theatrical" },
    { theatricalOn: "2026-04-04" },
    { minimum: "released" },
  ]);
});

test("genres are recognized, unique and confined to authorized observations", () => {
  const film = { ...media, hasFile: false };
  const empty = { ...film, id: 22, genres: [] };
  const bad = {
    ...film,
    id: 23,
    genres: ["private catalogue value", {}, "x".repeat(80)],
  };
  const excessive = { ...film, id: 24, genres: Array(33).fill("Drama") };
  const known = {
    ...film,
    genres: [" Sci-Fi ", "Science Fiction", "Drama", "Drama", "unmapped"],
  };
  for (const project of [projectDemoRadarrWorks, projectDemoSonarrWorks])
    expect(
      project("local", [known, empty, bad, excessive])?.copies.map(
        ({ genres }) => genres,
      ),
    ).toEqual([["drama", "science-fiction"], [], undefined, undefined]);
  expect(projectDemoRadarrWorks("local", [known])?.catalogue.movies).toEqual([
    film,
  ]);
});
