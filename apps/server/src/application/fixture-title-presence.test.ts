import { describe, expect, it } from "vitest";
import {
  fixtureTitlePresenceInput,
  projectFixtureTitlePresence,
} from "./fixture-title-presence.js";

const film = {
  source: "arr-one",
  kind: "radarr",
  candidate: { id: 17, service: "tmdb" },
};
const series = {
  source: "arr-one",
  kind: "sonarr",
  candidate: { id: 17, service: "tvdb" },
};

describe("fixture presence from the exact selected provider identity", () => {
  it("uses only the appropriate identity and file evidence", () => {
    expect(
      projectFixtureTitlePresence(film, [
        { id: 5, tmdbId: 17, hasFile: false },
      ]),
    ).toEqual({
      state: "existing",
      nativeId: 5,
      fileObserved: false,
    });
    expect(
      projectFixtureTitlePresence(series, [
        { id: 55, tvdbId: 17, statistics: { episodeFileCount: 2 } },
      ]),
    ).toEqual({
      state: "existing",
      nativeId: 55,
      fileObserved: true,
    });
    expect(
      projectFixtureTitlePresence(film, [
        { id: 5, tmdbId: 17, hasFile: "unknown" },
      ]),
    ).toEqual({
      state: "existing",
      nativeId: 5,
      fileObserved: null,
    });
    expect(projectFixtureTitlePresence(film, [{ id: 17, tmdbId: 5 }])).toEqual({
      state: "not-observed",
    });
  });
  it("does not mistake conflicting, incomplete, or unavailable evidence for absence", () => {
    expect(
      projectFixtureTitlePresence(series, [
        { id: 1, tvdbId: 17 },
        { id: 2, tvdbId: 17 },
      ]),
    ).toEqual({ state: "conflicting" });
    expect(
      projectFixtureTitlePresence(series, [{ id: 1, tmdbId: 17 }]),
    ).toEqual({ state: "indeterminate" });
    expect(projectFixtureTitlePresence(series, [{ tvdbId: 17 }])).toEqual({
      state: "unavailable",
    });
    expect(projectFixtureTitlePresence(series, null)).toEqual({
      state: "unavailable",
    });
    expect(projectFixtureTitlePresence(series, [])).toEqual({
      state: "not-observed",
    });
    expect(
      projectFixtureTitlePresence({ ...film, kind: "sonarr" }, []),
    ).toEqual({ state: "unavailable" });
  });
  it("bounds and deduplicates explicitly requested targets", () => {
    const input = {
      source: "arr-one",
      kind: "radarr",
      selected: {
        id: 17,
        service: "tmdb",
        title: "Selected",
        year: null,
        seasons: null,
        originalTitle: null,
      },
      query: { title: "Selected" },
      searchId: "487b5e3a-8747-48aa-9ca4-c90cb1d5edbd",
    };
    expect(
      fixtureTitlePresenceInput.safeParse({
        ...input,
        targets: ["arr-one", "arr-two"],
      }).success,
    ).toBe(true);
    for (const targets of [
      [],
      ["arr-one", "arr-one"],
      Array.from({ length: 9 }, (_, i) => "source-" + i),
    ]) {
      expect(
        fixtureTitlePresenceInput.safeParse({ ...input, targets }).success,
      ).toBe(false);
    }
  });
});
