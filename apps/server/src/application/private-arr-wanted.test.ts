import { expect, test } from "vitest";
import {
  privateWantedInput,
  privateWantedOutput,
  projectPrivateWanted,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
const source = "arr-12345678-1234-1234-1234-123456789abc";
const now = new Date("2026-12-23T00:00:00Z");
const page = (records: unknown[], number = 1, total = records.length) => ({
  page: number,
  pageSize: 25,
  totalRecords: total,
  records,
});
const movie = {
  id: 1,
  title: "Fictional movie",
  monitored: true,
  hasFile: false,
  isAvailable: true,
  qualityProfileId: 9,
  digitalRelease: "2024-01-02T00:00:00Z",
  path: "/secret",
  movieFile: { path: "/private" },
};
const ep = {
  id: 2,
  title: "Fictional episode",
  seriesId: 3,
  seasonNumber: 0,
  episodeNumber: 1,
  monitored: true,
  hasFile: false,
  airDateUtc: "2027-01-02T00:00:00Z",
  series: {
    id: 3,
    title: "Fictional series",
    monitored: true,
    qualityProfileId: 5,
    path: "/secret",
  },
};
const missing = privateWantedInput.parse({ source, mode: "missing" });
test("native missing and cutoff lists are disjoint declarations, not physical files, searchability or an aggregate", () => {
  const a = projectPrivateWanted("Radarr", missing, page([movie]), now);
  expect(a).toMatchObject({
    state: "observed",
    mode: "missing",
    rows: [
      {
        declaredFile: "absent",
        evidence: "native-missing",
        media: {
          movieId: 1,
          availability: "reported-available",
          qualityProfileId: 9,
        },
      },
    ],
    transferEvidence: "not-checked",
    diskEvidence: "not-checked",
    actionability: "not-established",
  });
  const b = projectPrivateWanted(
    "Radarr",
    { ...missing, mode: "cutoff" },
    page([{ ...movie, hasFile: true }]),
    now,
  );
  expect(b).toMatchObject({
    state: "observed",
    mode: "cutoff",
    rows: [{ declaredFile: "present", evidence: "native-cutoff-unmet" }],
  });
  expect(JSON.stringify(a)).not.toContain("/secret");
  expect(JSON.stringify(b)).not.toContain("/private");
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, hasFile: true }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Radarr",
      { ...missing, mode: "cutoff" },
      page([movie]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(matchesPrivateWantedPage(a, missing)).toBe(true);
  expect(matchesPrivateWantedPage(a, { ...missing, mode: "cutoff" })).toBe(
    false,
  );
});
test("Sonarr effective monitoring combines series and episode; special, future and unknown remain distinct", () => {
  const a = projectPrivateWanted(
    "Sonarr",
    missing,
    page([ep, { ...ep, id: 4, seasonNumber: 1, airDateUtc: undefined }]),
    now,
  );
  expect(a).toMatchObject({
    state: "observed",
    rows: [
      { media: { episodeId: 2, seasonNumber: 0, airing: "future" } },
      { media: { episodeId: 4, airing: "unknown" } },
    ],
    summary: {
      entries: 2,
      futureEpisodes: 1,
      specials: 1,
      availabilityUnknown: 1,
    },
  });
  expect(
    projectPrivateWanted(
      "Sonarr",
      missing,
      page([{ ...ep, series: { ...ep.series, monitored: false } }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Sonarr",
      { ...missing, monitored: false },
      page([{ ...ep, series: { ...ep.series, monitored: false } }]),
      now,
    ),
  ).toMatchObject({
    state: "observed",
    rows: [
      {
        monitored: false,
        media: { episodeMonitored: true, seriesMonitored: false },
      },
    ],
  });
  expect(
    projectPrivateWanted(
      "Sonarr",
      missing,
      page([{ ...ep, series: { ...ep.series, id: 7 } }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
});
test("pagination and schemas reject duplicate or malformed rows, bad monitoring, unexpected claims", () => {
  const a = projectPrivateWanted(
    "Radarr",
    { ...missing, page: 2 },
    page([movie], 2, 26),
    now,
  );
  expect(a).toMatchObject({
    state: "observed",
    page: 2,
    totalRecords: 26,
    nextPage: null,
    summary: { entries: 1 },
  });
  expect(
    projectPrivateWanted("Radarr", missing, page([movie, movie]), now),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted("Radarr", missing, page([movie], 1, 2), now),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, monitored: false }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, hasFile: null }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    privateWantedOutput.safeParse({ ...a, actionability: "confirmed" }).success,
  ).toBe(false);
  expect(
    privateWantedInput.safeParse({
      source,
      mode: "missing",
      path: "/wanted/missing",
    }).success,
  ).toBe(false);
});

test("contradictory reported file pointers do not establish file evidence", () => {
  expect(
    projectPrivateWanted(
      "Radarr",
      missing,
      page([{ ...movie, movieFileId: 7 }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    projectPrivateWanted(
      "Sonarr",
      { ...missing, mode: "cutoff" },
      page([{ ...ep, hasFile: true, episodeFileId: 0 }]),
      now,
    ),
  ).toEqual({ state: "unavailable" });
});

test("native Radarr wanted rows preserve a positive canonical identity only when declared", () => {
  const request = {
    source,
    mode: "missing" as const,
    monitored: true,
    page: 1,
  };
  const entry = { ...movie, tmdbId: 401 };
  expect(projectPrivateWanted("Radarr", request, page([entry]))).toMatchObject({
    state: "observed",
    rows: [{ media: { movieId: movie.id, tmdbId: 401 } }],
  });
  const unknown = projectPrivateWanted(
    "Radarr",
    request,
    page([{ ...movie, tmdbId: 0 }]),
  );
  if (unknown.state !== "observed")
    throw new Error("expected observed native row");
  expect(unknown.rows[0]?.media).not.toHaveProperty("tmdbId");
});
