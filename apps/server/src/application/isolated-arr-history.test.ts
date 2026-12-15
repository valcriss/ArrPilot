import { expect, test } from "vitest";
import { projectIsolatedArrHistory } from "./isolated-arr-history.js";

const film = { kind: "film", movieId: 21 } as const;
const episode = { kind: "episode", seriesId: 21, episodeId: 71 } as const;
const page = (records: unknown[], totalRecords = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords,
  records,
});
const limits = {
  receiptCorrelation: "not-established",
  fileEvidence: "not-checked",
};

test("only exposes bounded native event categories, not receipt, provider or download details", () => {
  expect(
    projectIsolatedArrHistory(
      film,
      page([
        {
          id: 1,
          movieId: 21,
          eventType: "downloadFolderImported",
          downloadId: "do-not-copy",
        },
        {
          id: 2,
          movieId: 21,
          eventType: "grabbed",
          sourceTitle: "do-not-copy",
        },
        {
          id: 3,
          movieId: 21,
          eventType: "movieFileDeleted",
          data: { path: "do-not-copy" },
        },
        { id: 4, movieId: 21, eventType: "downloadFolderImported" },
      ]),
    ),
  ).toEqual({
    status: "observed",
    evidence: ["grab-recorded", "import-recorded", "other-event-recorded"],
    ...limits,
  });
  expect(
    projectIsolatedArrHistory(
      episode,
      page([
        { id: 1, seriesId: 21, episodeId: 71, eventType: "downloadFailed" },
      ]),
    ),
  ).toEqual({ status: "observed", evidence: ["failure-recorded"], ...limits });
  expect(projectIsolatedArrHistory(episode, page([]))).toEqual({
    status: "empty",
    evidence: [],
    ...limits,
  });
});

test("incomplete or misdirected pages never yield item progress", () => {
  const valid = { id: 1, seriesId: 21, episodeId: 71, eventType: "grabbed" };
  for (const raw of [
    null,
    page([], 1),
    page([valid], 26),
    page([valid, valid]),
    page([{ ...valid, seriesId: 22 }]),
    page([{ ...valid, episodeId: 72 }]),
    page([{ ...valid, eventType: 1 }]),
    { ...page([]), page: 2 },
  ])
    expect(projectIsolatedArrHistory(episode, raw)).toEqual({
      status: "unverified",
      evidence: [],
      ...limits,
    });
  expect(
    projectIsolatedArrHistory(
      film,
      page([{ id: 1, movieId: 22, eventType: "grabbed" }]),
    ),
  ).toEqual({ status: "unverified", evidence: [], ...limits });
});
