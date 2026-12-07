import { afterEach, describe, expect, it, vi } from "vitest";
import { copyFor, readLocale, saveLocale } from "./i18n";

afterEach(() => vi.unstubAllGlobals());

describe("preview locale", () => {
  it("uses copy matching the selected language and plural count", () => {
    const fr = copyFor("fr");
    const en = copyFor("en");
    expect(fr("overview")).toBe("Vue d’ensemble");
    expect(en("overview")).toBe("Overview");
    expect(fr("result", { count: 2 })).toBe("2 résultats");
    expect(en("result", { count: 1 })).toBe("1 result");
    expect(en("result", { count: 0 })).toBe("0 results");
    expect(
      en("selected", { title: "Le Signal d’Ambre", year: 1989 }),
    ).toContain("Le Signal d’Ambre (1989)");
  });

  it("stores the selected language and defaults to French for unknown values", () => {
    let value = "it";
    vi.stubGlobal("localStorage", {
      getItem: () => value,
      setItem: (_key: string, next: string) => {
        value = next;
      },
    });
    expect(readLocale()).toBe("fr");
    saveLocale("en");
    expect(readLocale()).toBe("en");
  });

  it("works when storage is disabled", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw Error("Storage unavailable");
      },
      setItem: () => {
        throw Error("Storage unavailable");
      },
    });
    expect(readLocale()).toBe("fr");
    expect(() => saveLocale("en")).not.toThrow();
  });
});
