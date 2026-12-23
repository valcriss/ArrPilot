import { expect, test } from "vitest";
import {
  privateNativeCalendarObservationPath,
  projectPrivateNativeCalendarObservation,
} from "./private-native-calendar-observation.js";
const window = {
  kind: "near" as const,
  slot: 1,
  from: "2026-12-01",
  to: "2026-12-31",
};
test("native Sonarr calendar preserves exact episode identity and explicit UTC time without leaking raw data", () => {
  const raw = {
    id: 23,
    tvdbId: 123,
    seriesId: 7,
    seasonNumber: 2,
    episodeNumber: 4,
    title: "Fixture episode",
    series: { id: 7, title: "Fixture series" },
    airDateUtc: "2026-12-14T20:00:00+01:00",
    episodeFileId: 8,
    hasFile: true,
    finaleType: "season",
    path: "/private/location",
    apiKey: "fictional-unused",
  };
  expect(
    projectPrivateNativeCalendarObservation("Sonarr", [raw], window),
  ).toEqual([
    {
      mediaKind: "episode",
      nativeId: 23,
      externalId: 123,
      seriesId: 7,
      seasonNumber: 2,
      episodeNumber: 4,
      label: "Fixture series — Fixture episode",
      airAt: "2026-12-14T19:00:00.000Z",
      cinemaDate: null,
      digitalDate: null,
      physicalDate: null,
      fileState: true,
      finaleType: "season",
    },
  ]);
  expect(
    projectPrivateNativeCalendarObservation(
      "Sonarr",
      [{ ...raw, series: { id: 8, title: "Other" } }],
      window,
    ),
  ).toBeNull();
  expect(
    projectPrivateNativeCalendarObservation("Sonarr", [raw, raw], window),
  ).toBeNull();
  expect(
    projectPrivateNativeCalendarObservation(
      "Sonarr",
      [raw, { ...raw, id: 24 }],
      window,
    ),
  ).toBeNull();
  expect(
    projectPrivateNativeCalendarObservation(
      "Sonarr",
      [{ ...raw, airDateUtc: "2027-01-02T00:00:00Z" }],
      window,
    ),
  ).toEqual([]);
  expect(
    projectPrivateNativeCalendarObservation(
      "Sonarr",
      [{ ...raw, episodeFileId: 0 }],
      window,
    )?.[0]?.fileState,
  ).toBeNull();
  expect(
    projectPrivateNativeCalendarObservation(
      "Sonarr",
      [{ ...raw, episodeFileId: 0, hasFile: false }],
      window,
    )?.[0]?.fileState,
  ).toBe(false);
});
test("native Radarr calendar dates remain date-only and a release date never proves a file", () => {
  const movie = {
    id: 7,
    tmdbId: 444,
    title: "Fixture film",
    inCinemas: "2026-12-06T00:00:00Z",
    digitalRelease: "2026-12-22",
    physicalRelease: "2027-01-06T00:00:00Z",
    hasFile: false,
    movieFileId: 0,
    isAvailable: true,
    releaseDate: "2026-12-10",
    path: "/fixture/private",
  };
  expect(
    projectPrivateNativeCalendarObservation("Radarr", [movie], window),
  ).toEqual([
    {
      mediaKind: "movie",
      nativeId: 7,
      externalId: 444,
      seriesId: null,
      seasonNumber: null,
      episodeNumber: null,
      label: "Fixture film",
      airAt: null,
      cinemaDate: "2026-12-06",
      digitalDate: "2026-12-22",
      physicalDate: "2027-01-06",
      fileState: false,
      finaleType: null,
    },
  ]);
  expect(
    projectPrivateNativeCalendarObservation(
      "Radarr",
      [{ ...movie, movieFileId: 10, hasFile: null }],
      window,
    )?.[0]?.fileState,
  ).toBeNull();
  expect(
    projectPrivateNativeCalendarObservation(
      "Radarr",
      [{ ...movie, movieFileId: 10, hasFile: true }],
      window,
    )?.[0]?.fileState,
  ).toBe(true);
  expect(
    projectPrivateNativeCalendarObservation(
      "Radarr",
      [
        {
          ...movie,
          inCinemas: "2026-12-06T00:00:00+01:00",
          digitalRelease: null,
          physicalRelease: null,
        },
      ],
      window,
    ),
  ).toEqual([]);
  expect(
    projectPrivateNativeCalendarObservation("Radarr", [movie, movie], window),
  ).toBeNull();
  expect(
    projectPrivateNativeCalendarObservation(
      "Radarr",
      Array(513).fill(movie),
      window,
    ),
  ).toBeNull();
  expect(privateNativeCalendarObservationPath("Radarr", window)).toBe(
    "/api/v3/calendar?start=2026-12-01T00%3A00%3A00.000Z&end=2026-12-31T23%3A59%3A59.999Z&unmonitored=true",
  );
  expect(privateNativeCalendarObservationPath("Sonarr", window)).toContain(
    "includeSeries=true",
  );
  expect(
    privateNativeCalendarObservationPath("Radarr", {
      ...window,
      to: "2027-01-01",
    }),
  ).toBeNull();
});
