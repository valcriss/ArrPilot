import { expect, test } from "vitest";
import {
  privateMixedCatalogueRequest,
  projectPrivateMixedCatalogue,
} from "./private-mixed-catalogue.js";

const sonarrSource = "arr-00000000-0000-0000-0000-000000000001";
const radarrSource = "arr-00000000-0000-0000-0000-000000000002";

test("the two selected sources must be distinct and pages default independently", () => {
  expect(
    privateMixedCatalogueRequest.parse({ sonarrSource, radarrSource }),
  ).toMatchObject({ seriesPage: 1, filmsPage: 1 });
  expect(
    privateMixedCatalogueRequest.safeParse({
      sonarrSource,
      radarrSource: sonarrSource,
    }).success,
  ).toBe(false);
});

test("shared filters preserve independent pages and pre-page file counts", () => {
  const series = Array.from({ length: 22 }, (_, i) => ({
    id: i + 1,
    title: "Étoile " + String(i).padStart(2, "0"),
    year: 2026,
    monitored: true,
    reportedEpisodeFiles: i === 0 ? 0 : 1,
  }));
  const result = projectPrivateMixedCatalogue(
    { title: "etoile", year: 2026, seriesPage: 2, filmsPage: 1 },
    { state: "observed", catalogue: { kind: "sonarr", library: { series } } },
    {
      state: "observed",
      catalogue: {
        kind: "radarr",
        library: {
          movies: [
            {
              id: 1,
              title: "Étoile",
              year: 2026,
              monitored: false,
              hasFile: false,
            },
            {
              id: 2,
              title: "Étoile",
              year: 2025,
              monitored: true,
              hasFile: true,
            },
          ],
        },
      },
    },
  );
  expect(result).toMatchObject({
    state: "observed",
    series: {
      page: 2,
      totalMatches: 22,
      nextPage: null,
      fileCounts: { reported: 21, none: 1, unknown: 0 },
    },
    films: {
      page: 1,
      totalMatches: 1,
      fileCounts: { reported: 0, none: 1, unknown: 0 },
    },
  });
  if (result.series.state !== "observed") throw Error("Series not observed");
  expect(result.series.rows.map(({ title }) => title)).toEqual([
    "Étoile 20",
    "Étoile 21",
  ]);
});

test("partial coverage keeps an oversized source distinct from an observed empty source", () => {
  expect(
    projectPrivateMixedCatalogue(
      { seriesPage: 1, filmsPage: 1 },
      { state: "unavailable", reason: "catalogue-too-large" },
      {
        state: "observed",
        catalogue: { kind: "radarr", library: { movies: [] } },
      },
    ),
  ).toMatchObject({
    state: "partial",
    series: { state: "unavailable", reason: "catalogue-too-large" },
    films: { state: "observed", totalMatches: 0, rows: [] },
  });
});
