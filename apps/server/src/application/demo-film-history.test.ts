import { expect, it } from "vitest";
import { projectDemoFilmHistory } from "./demo-film-history.js";
import { demoHistoryWindow } from "./demo-episode-history.js";

const target = {
  source: "radarr-main",
  filmId: 38,
  tmdbId: 900078,
  candidateId: "candidate-2",
};
const event = {
  ...target,
  id: 1,
  at: "2026-12-13T04:00:00.000Z",
  event: "requested",
};
const page = (records: unknown[]) => ({
  source: target.source,
  ...demoHistoryWindow,
  page: 1,
  pageSize: 25,
  totalRecords: records.length,
  records,
});

it("distinguishes exact history from unrelated films, results and failure", () => {
  expect(projectDemoFilmHistory(target, page([]))).toBe("clear");
  expect(
    projectDemoFilmHistory(
      target,
      page([
        { ...event, filmId: 31, tmdbId: 900031 },
        { ...event, id: 2, candidateId: "candidate-1" },
      ]),
    ),
  ).toBe("clear");
  expect(projectDemoFilmHistory(target, page([event]))).toBe("requested");
  expect(
    projectDemoFilmHistory(target, page([{ ...event, event: "failed" }])),
  ).toBe("failed");
  expect(
    projectDemoFilmHistory(
      target,
      page([
        event,
        { ...event, id: 2, event: "imported" },
        { ...event, id: 3, event: "failed" },
      ]),
    ),
  ).toBe("imported");
});

it("fails closed for missing pages, inconsistent identity or malformed records", () => {
  for (const data of [
    null,
    { ...page([event]), source: "radarr-west" },
    { ...page([]), totalRecords: 1 },
    page([event, event]),
    page([{ ...event, source: "radarr-west" }]),
    page([{ ...event, at: demoHistoryWindow.before }]),
    page([{ ...event, tmdbId: 900031 }]),
    page([{ ...event, event: "unknown" }]),
  ])
    expect(projectDemoFilmHistory(target, data)).toBeNull();
});
