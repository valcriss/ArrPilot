import { describe, expect, it } from "vitest";
import { searchDemoMovies } from "./demo-movie-search";

describe("fictional film catalogue", () => {
  it("preserves both same-title works with distinct identities", () => {
    expect(
      searchDemoMovies("  signal d'ÂMBRE ", "").map(({ id, year }) => ({
        id,
        year,
      })),
    ).toEqual([
      { id: "demo-ambre-2025", year: 2025 },
      { id: "demo-ambre-1989", year: 1989 },
    ]);
  });

  it("uses an exact year and never falls back to another film", () => {
    expect(searchDemoMovies("ambre", "1989").map(({ id }) => id)).toEqual([
      "demo-ambre-1989",
    ]);
    expect(searchDemoMovies("ambre", "1998")).toEqual([]);
    expect(searchDemoMovies("ambre", "89")).toEqual([]);
  });

  it("rejects empty or oversized queries without listing the catalogue", () => {
    expect(searchDemoMovies(" … ", "")).toEqual([]);
    expect(searchDemoMovies("x".repeat(121), "")).toEqual([]);
  });
});
