import { describe, expect, it } from "vitest";
import { copyFor } from "./i18n";
import { previewSearch, previewSelection, textFallback } from "./mcp-selection";

describe("fictional MCP search", () => {
  it("distinguishes two results with the same title without preselecting either", () => {
    const result = previewSearch("ambiguous");
    expect(result.data.matches.map((match) => match.title)).toEqual([
      "Le Signal d’Ambre",
      "Le Signal d’Ambre",
    ]);
    expect(result.code).toBe("AMBIGUOUS_SELECTION");
    expect(previewSelection("ambiguous")).toBeUndefined();
    expect(previewSelection("ambiguous", "invalid")).toBeUndefined();
    expect(previewSelection("ambiguous", "demo-ambre-1989")?.year).toBe(1989);
  });

  it("never substitutes a remaining result for an unavailable choice", () => {
    const result = previewSearch("partial");
    expect(result.partial).toBe(true);
    expect(result.data.matches.map(({ id }) => id)).toEqual([
      "demo-ambre-1989",
    ]);
    expect(previewSelection("partial", "demo-ambre-2025")).toBeUndefined();
    expect(result.sideEffects).toEqual([]);
  });

  it("removes expired results and identifiers from both representations", () => {
    expect(previewSearch("expired")).toMatchObject({
      status: "error",
      code: "SEARCH_EXPIRED",
      data: { matches: [] },
      sideEffects: [],
    });
    expect(previewSelection("expired", "demo-ambre-1989")).toBeUndefined();
    expect(textFallback("expired", copyFor("en"), "demo-ambre-1989")).toMatch(
      /^Search expired\./,
    );
    expect(textFallback("expired", copyFor("en"))).not.toContain("demo-ambre");
  });

  it("uses the same fictional identifiers and localized disambiguators in text", () => {
    const fr = textFallback("ambiguous", copyFor("fr"), "demo-ambre-2025");
    expect(fr).toContain(
      "Radarr · Films 4K · Catalogue fictif 4K [demo-ambre-2025]",
    );
    expect(fr).toContain("Sélection locale");
    const en = textFallback("partial", copyFor("en"));
    expect(en).toContain("Partial results:");
    expect(en).toContain(
      "Radarr · HD Movies · Fictional HD archive [demo-ambre-1989]",
    );
    expect(en).not.toContain("demo-ambre-2025");
  });
});
