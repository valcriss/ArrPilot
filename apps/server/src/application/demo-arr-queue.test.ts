import { expect, test } from "vitest";
import { demoQueuePageSize, projectDemoArrQueue } from "./demo-arr-queue.js";

function page(...records: unknown[]) {
  return {
    page: 1,
    pageSize: demoQueuePageSize,
    totalRecords: records.length,
    records,
  };
}
const movie = {
  id: 51,
  movieId: 73,
  status: "downloading",
  title: "private queue text",
};
const episode = {
  id: 52,
  seriesId: 21,
  episodeId: 124,
  status: "completed",
  trackedDownloadState: "importPending",
};

test("complete empty, active imports and terminal entries are handled without emitting raw records", () => {
  expect(projectDemoArrQueue("radarr", page())).toEqual(new Set());
  expect(
    projectDemoArrQueue(
      "radarr",
      page(
        movie,
        { ...movie, id: 53 },
        { ...movie, id: 54, movieId: 81, status: "failed" },
      ),
    ),
  ).toEqual(new Set(["73"]));
  expect(
    projectDemoArrQueue(
      "sonarr",
      page(episode, {
        ...episode,
        id: 55,
        episodeId: 125,
        trackedDownloadState: "imported",
      }),
    ),
  ).toEqual(new Set(["21:124"]));
});

test("incomplete or ambiguous queue pages cannot establish that a transfer is absent", () => {
  for (const payload of [
    null,
    {},
    { ...page(movie), page: 2 },
    { ...page(movie), pageSize: 1 },
    { ...page(movie), totalRecords: 2 },
    page(...Array(26).fill(movie)),
    page(null),
    page({}),
    page(movie, movie),
    page({ ...movie, movieId: null }),
    page({ ...movie, status: "unknown" }),
    page({ ...movie, status: "paused" }),
    page({
      ...movie,
      status: "completed",
      trackedDownloadState: "importBlocked",
    }),
    page({ ...movie, trackedDownloadState: "imported" }),
    page({ ...episode, episodeId: 0 }),
    page({ ...episode, seriesId: "21" }),
  ])
    expect(projectDemoArrQueue("radarr", payload)).toBeNull();
  expect(
    projectDemoArrQueue("sonarr", page({ ...episode, episodeId: 0 })),
  ).toBeNull();
  expect(
    projectDemoArrQueue("sonarr", page({ ...episode, seriesId: "21" })),
  ).toBeNull();
});
