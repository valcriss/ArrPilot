import { describe, expect, it } from "vitest";
import type { PrivateSonarrCalendarRow } from "./private-sonarr-calendar.js";
import {
  privateMixedAgendaInput,
  projectPrivateMixedAgenda,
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
