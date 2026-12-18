import { expect, test } from "vitest";
import {
  privateCataloguePageInput,
  privateCataloguePageOutput,
  projectPrivateCataloguePage,
} from "./local-mcp-private-catalogue-page.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
test("sorts and filters one bounded catalogue without exposing native or canonical identifiers or paths", () => {
  const film = {
    title: "L’Île",
    year: 2026,
    monitored: true,
    hasFile: true,
    path: "/private",
    canonicalId: 31,
    imdbId: "tt1234567",
  };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        { ...film, id: 2 },
        { ...film, id: 1, hasFile: false },
        { ...film, id: 3, title: "Ailleurs", year: 0 },
      ],
    },
  };
  const query = privateCataloguePageInput.parse({ source, title: "ILE" });
  expect(projectPrivateCataloguePage(catalogue, query)).toEqual({
    state: "observed",
    kind: "radarr",
    totalMatches: 2,
    nextPage: null,
    page: 1,
    rows: [
      { title: "L’Île", year: 2026, monitored: true, files: "none" },
      { title: "L’Île", year: 2026, monitored: true, files: "reported" },
    ],
  });
  expect(
    projectPrivateCataloguePage(catalogue, { ...query, page: 2 }),
  ).toMatchObject({
    nextPage: null,
    totalMatches: 2,
    rows: [],
  });
  expect(
    privateCataloguePageInput.safeParse({ source, page: 27 }).success,
  ).toBe(false);
  expect(
    privateCataloguePageInput.safeParse({ source, address: "ignored" }).success,
  ).toBe(false);
});
test("distinguishes an empty observation from unknown file evidence for a series", () => {
  const input = privateCataloguePageInput.parse({ source });
  const series = { id: 1, title: "Série", year: 2026, monitored: false };
  expect(
    projectPrivateCataloguePage(
      { kind: "sonarr", library: { series: [] } },
      input,
    ),
  ).toMatchObject({
    state: "observed",
    totalMatches: 0,
    rows: [],
  });
  expect(
    projectPrivateCataloguePage(
      { kind: "sonarr", library: { series: [series] } },
      input,
    ),
  ).toMatchObject({
    state: "observed",
    totalMatches: 1,
    rows: [{ files: "unknown" }],
  });
});

test("filters by exact provider identity without exposing it in rows", () => {
  const film = { title: "L’Île", year: 2026, monitored: true, hasFile: true };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        { ...film, id: 1, canonicalId: 31 },
        { ...film, id: 31, canonicalId: 32, title: "tmdb:31" },
        { ...film, id: 3, title: "Sans identifiant" },
      ],
    },
  };
  const query = (title: string) =>
    projectPrivateCataloguePage(
      catalogue,
      privateCataloguePageInput.parse({ source, title }),
    );
  expect(query(" TMDB:31 ")).toEqual({
    state: "observed",
    kind: "radarr",
    totalMatches: 1,
    page: 1,
    nextPage: null,
    rows: [{ title: "L’Île", year: 2026, monitored: true, files: "reported" }],
  });
  for (const title of ["tvdb:31", "tmdb:3"])
    expect(query(title)).toMatchObject({
      state: "observed",
      rows: [],
      totalMatches: 0,
    });
  for (const title of ["tmdb:031", "tmdb:31x", "tmdb:2147483648"])
    expect(privateCataloguePageInput.safeParse({ source, title }).success).toBe(
      false,
    );
});

test("returns only opt-in Radarr release dates and preserves the reported file state", () => {
  const title = "L’Île";
  const film = { id: 1, title, year: 2026, monitored: true, hasFile: false };
  const dates = { theatricalOn: "2026-03-29", digitalOn: "2026-04-04" };
  const catalogue = {
    kind: "radarr" as const,
    library: {
      movies: [
        { ...film, releaseDates: dates },
        { ...film, id: 2, hasFile: true },
      ],
    },
  };
  const input = privateCataloguePageInput.parse({ source, title });
  const result = projectPrivateCataloguePage(catalogue, {
    ...input,
    includeReleaseDates: true,
  });
  const first = { title, year: 2026, monitored: true, files: "none" };
  const second = { ...first, files: "reported" };
  expect(privateCataloguePageOutput.parse(result)).toMatchObject({
    rows: [{ ...first, releaseDates: dates }, second],
  });
  expect(projectPrivateCataloguePage(catalogue, input)).toMatchObject({
    rows: [first, second],
  });
  if (result.state !== "observed") throw new Error("Expected an observation");
  expect(result.rows[1]).toEqual(second);
  expect(
    privateCataloguePageOutput.safeParse({
      ...result,
      rows: [{ ...first, releaseDates: { physicalOn: "2026-02-29" } }],
    }).success,
  ).toBe(false);
  expect(
    privateCataloguePageOutput.safeParse({
      ...result,
      rows: [
        {
          ...first,
          releaseDates: { theatricalOn: "2026-03-29", path: "/private" },
        },
      ],
    }).success,
  ).toBe(false);
});
