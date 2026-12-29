import { describe, expect, it } from "vitest";
import type { PrivateSonarrCalendarRow } from "./private-sonarr-calendar.js";
import {
  privateMixedAgendaInput,
  projectPrivateMixedAgenda,
  matchesPrivateMixedAgendaOutput,
  privateMixedAgendaOutput,
} from "./private-mixed-agenda.js";

const window = { from: "2026-12-17", to: "2027-01-16" };
const input = privateMixedAgendaInput.parse({ window });
const unavailable = { state: "unavailable" } as const;
const episode: PrivateSonarrCalendarRow = {
  seriesTitle: "Example",
  seasonNumber: 1,
  episodeNumber: 2,
  episodeTitle: null,
  airDateUtc: "2026-12-17T19:00:00.000Z",
  monitored: true,
  hasFile: null,
};
const movie = {
  title: "Example",
  year: 2026,
  monitored: true,
  hasFile: false,
  releaseDates: {
    theatricalOn: "2026-12-16",
    digitalOn: "2026-12-17",
    physicalOn: "2027-01-16",
  },
};
function observed<T>(...rows: T[]) {
  return { state: "observed", rows } as const;
}

describe("private mixed agenda projection", () => {
  it("uses a bounded inclusive UTC window and rejects extra fields", () => {
    expect(
      privateMixedAgendaInput.safeParse({
        window: { ...window, to: "2027-01-17" },
      }).success,
    ).toBe(false);
    expect(
      privateMixedAgendaInput.safeParse({ window, sources: ["extra"] }).success,
    ).toBe(false);
    expect(input.page).toBe(1);
  });

  it("keeps episode times and date-only release types separate on the same day", () => {
    const result = projectPrivateMixedAgenda(
      input,
      observed({ ...episode, raw: "not projected" }),
      observed({ ...movie, raw: "not projected" }),
    );
    expect(result.state).toBe("observed");
    expect(result.rows).toEqual([
      { ...episode, kind: "episode", day: "2026-12-17" },
      {
        kind: "movie-release",
        day: "2026-12-17",
        title: movie.title,
        year: movie.year,
        monitored: true,
        hasFile: false,
        releaseKind: "digitalOn",
      },
      {
        kind: "movie-release",
        day: "2027-01-16",
        title: movie.title,
        year: movie.year,
        monitored: true,
        hasFile: false,
        releaseKind: "physicalOn",
      },
    ]);
  });

  it("filters reported absence separately from unknown file state, before paging", () => {
    const series = observed(
      ...Array.from({ length: 22 }, (_, episodeNumber) => ({
        ...episode,
        episodeNumber,
      })),
      { ...episode, hasFile: true },
    );
    const radar = observed(movie);
    const missing = projectPrivateMixedAgenda(
      { ...input, fileState: "none" },
      series,
      radar,
    );
    expect(missing).toMatchObject({
      state: "observed",
      totalMatches: 2,
      nextPage: null,
    });
    expect(
      missing.rows.every(
        (row) => row.kind === "movie-release" && row.hasFile === false,
      ),
    ).toBe(true);
    expect(
      projectPrivateMixedAgenda(
        { ...input, fileState: "unknown", page: 2 },
        series,
        radar,
      ),
    ).toMatchObject({
      totalMatches: 22,
      nextPage: null,
      rows: [{ hasFile: null }, { hasFile: null }],
    });
    expect(
      projectPrivateMixedAgenda(
        { ...input, fileState: "reported" },
        series,
        unavailable,
      ),
    ).toMatchObject({
      state: "partial",
      totalMatches: 1,
      rows: [{ hasFile: true }],
    });
    expect(
      projectPrivateMixedAgenda(
        { ...input, fileState: "unknown" },
        unavailable,
        radar,
      ),
    ).toMatchObject({ state: "partial", totalMatches: 0, rows: [] });
    expect(
      privateMixedAgendaInput.safeParse({ window, fileState: true }).success,
    ).toBe(false);
  });

  it("applies event kinds before paging without hiding an unavailable source", () => {
    const episodes = observed(
      ...Array.from({ length: 22 }, (_, episodeNumber) => ({
        ...episode,
        episodeNumber,
      })),
    );
    const films = observed(movie);
    const filtered = (eventKind: unknown) =>
      privateMixedAgendaInput.parse({ window, eventKind });
    expect(
      projectPrivateMixedAgenda(filtered("episode"), episodes, films),
    ).toMatchObject({
      state: "observed",
      totalMatches: 22,
      nextPage: 2,
    });
    expect(
      projectPrivateMixedAgenda(filtered("movie-release"), episodes, films),
    ).toMatchObject({
      state: "observed",
      totalMatches: 2,
      nextPage: null,
    });
    expect(
      projectPrivateMixedAgenda(filtered("physicalOn"), episodes, films),
    ).toMatchObject({
      state: "observed",
      totalMatches: 1,
      rows: [{ releaseKind: "physicalOn" }],
    });
    expect(
      projectPrivateMixedAgenda(filtered("digitalOn"), unavailable, films),
    ).toMatchObject({
      state: "partial",
      totalMatches: 1,
      rows: [{ releaseKind: "digitalOn" }],
    });
    expect(
      projectPrivateMixedAgenda(filtered("episode"), unavailable, films),
    ).toMatchObject({
      state: "partial",
      totalMatches: 0,
      rows: [],
    });
    expect(
      privateMixedAgendaInput.safeParse({ window, eventKind: "all" }).success,
    ).toBe(false);
  });

  it("reports partial and unavailable separately from observed empty", () => {
    expect(
      projectPrivateMixedAgenda(input, unavailable, observed(movie)),
    ).toMatchObject({
      state: "partial",
      sources: { sonarr: "unavailable", radarr: "observed" },
      totalMatches: 2,
    });
    expect(
      projectPrivateMixedAgenda(input, unavailable, unavailable).state,
    ).toBe("unavailable");
    expect(
      projectPrivateMixedAgenda(input, observed(), observed()),
    ).toMatchObject({ state: "observed", totalMatches: 0 });
  });

  it("does not show unmonitored items by default, nor treat unknown as monitored", () => {
    const series = observed({ ...episode, monitored: null });
    const films = observed({ ...movie, monitored: false });
    expect(projectPrivateMixedAgenda(input, series, films).rows).toEqual([]);
    const explicit = privateMixedAgendaInput.parse({
      window: { ...window, includeUnmonitored: true },
    });
    expect(
      projectPrivateMixedAgenda(explicit, series, films).rows,
    ).toHaveLength(3);
  });

  it("bounds each source before projecting and pages after mixing", () => {
    const episodes = Array.from({ length: 21 }, (_, i) => ({
      ...episode,
      episodeNumber: i,
    }));
    expect(
      projectPrivateMixedAgenda(input, observed(...episodes), observed(movie)),
    ).toMatchObject({ totalMatches: 23, nextPage: 2 });
    expect(
      projectPrivateMixedAgenda(
        { ...input, page: 2 },
        observed(...episodes),
        observed(movie),
      ).rows,
    ).toHaveLength(3);
    expect(
      projectPrivateMixedAgenda(
        input,
        observed(...Array.from({ length: 513 }, () => episode)),
        observed(movie),
      ),
    ).toMatchObject({ state: "partial", totalMatches: 2 });
  });
});

describe("agenda statistics and monitoring filters", () => {
  it("counts the whole filtered period before paging and keeps unknown source coverage separate", () => {
    const q = privateMixedAgendaInput.parse({
      window: { ...window, includeUnmonitored: true },
      includeStatistics: true,
      page: 2,
    });
    const series = observed(
      ...Array.from({ length: 22 }, (_, episodeNumber) => ({
        ...episode,
        episodeNumber,
        monitored: episodeNumber % 2 === 0 ? false : null,
      })),
    );
    const result = projectPrivateMixedAgenda(q, series, unavailable);
    expect(result).toMatchObject({
      state: "partial",
      totalMatches: 22,
      rows: [{ episodeNumber: 20 }, { episodeNumber: 21 }],
      statistics: {
        basis: "filtered-source-declared-events",
        coverage: "partial",
        sourceEvents: { sonarr: 22, radarr: null },
        kinds: { episode: 22, theatricalOn: 0, digitalOn: 0, physicalOn: 0 },
        monitoring: { monitored: 0, unmonitored: 11, unknown: 11 },
        fileState: { reported: 0, none: 0, unknown: 22 },
        days: [{ day: "2026-12-17", count: 22 }],
      },
    });
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse(result),
        q,
      ),
    ).toBe(true);
    const falseCoverage = {
      ...result,
      statistics: {
        ...result.statistics,
        sourceEvents: { sonarr: 22, radarr: 0 },
      },
    };
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse(falseCoverage),
        q,
      ),
    ).toBe(false);
    const full = projectPrivateMixedAgenda(
      { ...q, page: 1 },
      series,
      observed(movie),
    );
    expect(full.statistics?.sourceEvents).toEqual({ sonarr: 22, radarr: 2 });
    expect(full.totalMatches).toBe(24);
  });
  it("filters explicitly unmonitored versus unknown without inferring either", () => {
    const q = privateMixedAgendaInput.parse({
      window: { ...window, includeUnmonitored: true },
      monitoring: "unmonitored",
      includeStatistics: true,
    });
    const series = observed(
      { ...episode, monitored: false },
      { ...episode, episodeNumber: 3, monitored: null },
    );
    const result = projectPrivateMixedAgenda(
      q,
      series,
      observed({ ...movie, monitored: false }),
    );
    expect(result.totalMatches).toBe(3);
    expect(result.rows.every((row) => row.monitored === false)).toBe(true);
    expect(result.statistics?.monitoring).toEqual({
      monitored: 0,
      unmonitored: 3,
      unknown: 0,
    });
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse(result),
        q,
      ),
    ).toBe(true);
    const unknown = projectPrivateMixedAgenda(
      { ...q, monitoring: "unknown" },
      series,
      observed(movie),
    );
    expect(unknown.totalMatches).toBe(1);
    expect(unknown.rows[0]?.monitored).toBeNull();
    expect(
      privateMixedAgendaInput.safeParse({ window, monitoring: "unmonitored" })
        .success,
    ).toBe(false);
    expect(
      privateMixedAgendaInput.safeParse({ window, includeStatistics: false })
        .success,
    ).toBe(false);
  });
  it("refuses false page or filter evidence and treats both unavailable sources as unknown", () => {
    const q = privateMixedAgendaInput.parse({
      window,
      includeStatistics: true,
      eventKind: "movie-release",
    });
    const result = projectPrivateMixedAgenda(q, unavailable, unavailable);
    expect(result).toMatchObject({
      state: "unavailable",
      totalMatches: 0,
      statistics: {
        coverage: "unavailable",
        sourceEvents: { sonarr: null, radarr: null },
        days: [],
      },
    });
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse(result),
        q,
      ),
    ).toBe(true);
    const observedResult = projectPrivateMixedAgenda(
      q,
      observed(episode),
      observed(movie),
    );
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse(observedResult),
        q,
      ),
    ).toBe(true);
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse({ ...observedResult, rows: [] }),
        q,
      ),
    ).toBe(false);
    expect(
      matchesPrivateMixedAgendaOutput(
        privateMixedAgendaOutput.parse({
          ...observedResult,
          statistics: {
            ...observedResult.statistics,
            kinds: { episode: 1, digitalOn: 0, physicalOn: 1, theatricalOn: 0 },
          },
        }),
        q,
      ),
    ).toBe(false);
  });
});
