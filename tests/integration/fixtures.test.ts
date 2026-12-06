import { describe, expect, it } from "vitest";
import { makeCatalog } from "../fixtures/catalog.js";
import { manualClock } from "../fixtures/manual-clock.js";

describe("isolated fixtures", () => {
  it("creates reproducible but independently editable datasets", () => {
    const first = makeCatalog("standard");
    const next = makeCatalog("standard");
    expect(first).toEqual(next);
    expect(first.movies).toHaveLength(100);
    expect(first.series).toHaveLength(20);
    first.movies.pop();
    expect(next.movies).toHaveLength(100);
  });

  it("generates exactly 50,000 unique episode references for load tests", () => {
    const data = makeCatalog("large");
    const ids = data.series.flatMap((s) =>
      s.seasons.flatMap((season) =>
        season.episodes.map((episode) => episode.fixtureId),
      ),
    );
    expect(data.movies).toHaveLength(10_000);
    expect(ids).toHaveLength(50_000);
    expect(new Set(ids).size).toBe(50_000);
  });

  it("advances one fixture clock without affecting another", () => {
    const date = new Date("2026-03-29T00:59:59Z");
    const first = manualClock(date);
    const second = manualClock(date);
    date.setFullYear(2000);
    first.advance(1_000);
    first.now().setFullYear(2001);
    expect(first.now().toISOString()).toBe("2026-03-29T01:00:00.000Z");
    expect(second.now().toISOString()).toBe("2026-03-29T00:59:59.000Z");
    expect(() => first.advance(-1)).toThrow(RangeError);
    expect(() => first.advance(Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    expect(() => manualClock(new Date(Number.NaN))).toThrow(RangeError);
  });
});
