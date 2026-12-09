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
