import { describe, expect, it, vi } from "vitest";
import { createLocalDualArrLibrary } from "./local-dual-arr-library.js";

const series = { id: 1, title: "Série isolée", year: 2020, monitored: true };
const movie = {
  id: 1,
  title: "Film isolé",
  year: 2021,
  monitored: true,
  hasFile: false,
};
const initial = ["sonarr-iso", "radarr-iso"];

function fixture() {
  let allowed: string[] | null = [...initial];
  const sonarr = {
    id: initial[0]!,
    read: vi.fn(async () => ({
      catalogue: { series: [series] },
      queue: "observed" as const,
      episodes: new Map([
        [
          series.id,
          [
            {
              season: 1,
              episode: 1,
              monitored: true,
              hasFile: false,
              airedOn: "2026-12-01",
              inProgress: false,
            },
          ],
        ],
      ]),
    })),
  };
  const radarr = {
    id: initial[1]!,
    read: vi.fn(async () => ({
      catalogue: { movies: [movie] },
      queue: "observed" as const,
      films: new Map([
        [movie.id, { minimum: "released" as const, digitalOn: "2026-12-02" }],
      ]),
    })),
  };
  return {
    sonarr,
    radarr,
    setScope: (scope: string[] | null) => {
      allowed = scope;
    },
    getScope: () => (allowed === null ? null : new Set(allowed)),
    asOf: "2026-12-12",
  };
}

describe("isolated dual Arr library", () => {
  it("projects both missing views from the same authorized catalogue without confusing native IDs", async () => {
    const f = fixture();
    const read = createLocalDualArrLibrary(f);
    const result = await read("test-subject");
    expect(result?.library.sources).toEqual([
      {
        id: f.radarr.id,
        kind: "radarr",
        status: "available",
        library: { movies: [movie] },
      },
      {
        id: f.sonarr.id,
        kind: "sonarr",
        status: "available",
        library: { series: [series] },
      },
    ]);
    expect(result?.missingEpisodes?.rows).toEqual([
      expect.objectContaining({
        source: f.sonarr.id,
        series,
        season: 1,
        episode: 1,
        state: "eligible",
      }),
    ]);
    expect(result?.missingFilms?.rows).toEqual([
      expect.objectContaining({
        source: f.radarr.id,
        film: movie,
        state: "eligible",
      }),
    ]);
    expect(f.sonarr.read).toHaveBeenCalledOnce();
    expect(f.radarr.read).toHaveBeenCalledOnce();
  });

  it("does not call an unauthorized reader or infer anything from an unavailable subject", async () => {
    const f = fixture();
    const read = createLocalDualArrLibrary(f);
    f.setScope([f.radarr.id]);
    expect(
      (await read("test-subject"))?.library.sources.map(({ id }) => id),
    ).toEqual([f.radarr.id]);
    expect(f.sonarr.read).not.toHaveBeenCalled();
    f.setScope(null);
    expect(await read("test-subject")).toBeNull();
    expect(f.radarr.read).toHaveBeenCalledOnce();
  });

  it("drops revoked material in every view when permissions change during a read", async () => {
    const f = fixture();
    const original = f.sonarr.read.getMockImplementation()!;
    f.sonarr.read.mockImplementationOnce(async () => {
      f.setScope([f.radarr.id]);
      return original();
    });
    const read = createLocalDualArrLibrary(f);
    const result = await read("test-subject");
    expect(result?.library.sources.map(({ id }) => id)).toEqual([f.radarr.id]);
    expect(result?.missingEpisodes?.sources).toEqual([]);
    expect(result?.missingEpisodes?.rows).toEqual([]);
    expect(result?.missingFilms?.rows).toHaveLength(1);
  });

  it("serializes permission lookups while allowing both source reads", async () => {
    const f = fixture();
    let busy = false;
    const getScope = vi.fn(async () => {
      if (busy) throw new Error("lease overlaps");
      busy = true;
      await Promise.resolve();
      busy = false;
      return f.getScope();
    });
    const read = createLocalDualArrLibrary({ ...f, getScope });
    expect((await read("test-subject"))?.library.sources).toHaveLength(2);
    expect(getScope).toHaveBeenCalledTimes(4);
  });

  it("keeps an unavailable source separate from an available empty catalogue and redacts vendor errors", async () => {
    const f = fixture();
    f.sonarr.read.mockRejectedValueOnce(new Error("not for clients"));
    f.radarr.read.mockResolvedValueOnce({
      catalogue: { movies: [] },
      queue: "observed",
      films: new Map(),
    });
    const result = await createLocalDualArrLibrary(f)("test-subject");
    expect(result?.library.sources).toEqual([
      {
        id: f.radarr.id,
        kind: "radarr",
        status: "available",
        library: { movies: [] },
      },
      { id: f.sonarr.id, kind: "sonarr", status: "unavailable" },
    ]);
    expect(result?.missingEpisodes?.rows).toEqual([]);
    expect(result?.missingFilms?.rows).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("not for clients");
  });
});
