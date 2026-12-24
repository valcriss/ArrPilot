import { expect, test } from "vitest";
import { projectPrivateQueue } from "./private-arr-queue.js";
import { projectRelatedTransferHistory } from "./private-arr-history.js";
import {
  projectReleaseLifecycleHistory,
  projectReleaseLifecycleQueue,
  privateReleaseLifecycle,
} from "./private-release-lifecycle.js";
import type { ObservedReleaseTransfer } from "./private-release-evidence-observation.js";

const at = new Date(Date.now() - 10000).toISOString();
const now = new Date();
const transfer: ObservedReleaseTransfer = {
  eventId: 1,
  occurredAt: at,
  identity: {
    downloadId: "fixture-private-transfer",
    media: { kind: "episode", seriesId: 8, episodeId: 91 },
  },
};
const entry = {
  id: 2,
  seriesId: 8,
  episodeId: 91,
  downloadId: transfer.identity.downloadId,
  status: "downloading",
  size: 100,
  sizeleft: 40,
};
const page = (records: unknown[], totalRecords = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords,
  records,
});
function queue(rows: unknown[], total = rows.length) {
  const raw = page(rows, total);
  return projectReleaseLifecycleQueue(
    transfer,
    raw,
    projectPrivateQueue("Sonarr", 1, raw, now, 8),
  );
}
test("exact queue reports native state and progress without raw identity; absence is not an outcome", () => {
  expect(queue([entry])).toEqual({
    state: "observed",
    reportedState: "downloading",
    progress: 60,
    observedAt: now.toISOString(),
  });
  expect(JSON.stringify(queue([entry]))).not.toContain(
    transfer.identity.downloadId,
  );
  expect(queue([])).toMatchObject({ state: "not-observed" });
  expect(
    queue([{ ...entry, episodeId: 92, downloadId: "other" }]),
  ).toMatchObject({ state: "not-observed" });
  expect(queue([{ ...entry, episodeId: 92 }])).toMatchObject({
    state: "ambiguous",
  });
  expect(queue([{ ...entry, episodeId: undefined }])).toMatchObject({
    state: "ambiguous",
  });
  expect(queue([{ ...entry, downloadId: null }])).toMatchObject({
    state: "ambiguous",
  });
  expect(
    queue([{ ...entry, downloadId: entry.downloadId.toUpperCase() }]),
  ).toMatchObject({ state: "ambiguous" });
  expect(queue([entry, { ...entry, id: 3 }])).toMatchObject({
    state: "ambiguous",
  });
  expect(queue([entry, { ...entry, id: 3, seriesId: 9 }])).toMatchObject({
    state: "unverified",
  });
  expect(
    queue(
      [
        entry,
        ...Array.from({ length: 24 }, (_, i) => ({
          ...entry,
          id: i + 3,
          episodeId: 92,
          downloadId: "other" + i,
        })),
      ],
      26,
    ),
  ).toMatchObject({ state: "partial-first-page" });
  expect(
    projectReleaseLifecycleQueue(
      transfer,
      page([{ ...entry, id: 9 }]),
      projectPrivateQueue("Sonarr", 1, page([entry]), now, 8),
    ),
  ).toEqual({ state: "unverified" });
});
test("related imports/failures are independent observations only with the same reverified anchor", () => {
  const base = { seriesId: 8, episodeId: 91, downloadId: entry.downloadId };
  const data = page([
    { ...base, id: 1, eventType: "grabbed", date: at },
    {
      ...base,
      id: 2,
      eventType: "downloadFolderImported",
      date: now.toISOString(),
    },
    { ...base, id: 3, eventType: "downloadFailed", date: now.toISOString() },
    {
      ...base,
      id: 4,
      eventType: "downloadFolderImported",
      date: new Date(Date.parse(at) - 1).toISOString(),
    },
  ]);
  const related = projectRelatedTransferHistory(
    "Sonarr",
    1,
    { page: 1, eventId: 1 },
    transfer.identity,
    data,
  );
  const result = projectReleaseLifecycleHistory(transfer, transfer, related);
  expect(result).toMatchObject({
    state: "observed",
    coverage: "complete-first-page",
    examined: 4,
    grabs: 1,
    imports: 1,
    failures: 1,
    datesUnverified: 1,
  });
  expect(JSON.stringify(result)).not.toContain(entry.downloadId);
  expect(projectReleaseLifecycleHistory(transfer, null, related)).toEqual({
    state: "unverified",
  });
  expect(
    projectReleaseLifecycleHistory(
      transfer,
      { ...transfer, eventId: 2 },
      related,
    ),
  ).toEqual({ state: "unverified" });
  expect(
    projectReleaseLifecycleHistory(
      transfer,
      { ...transfer, occurredAt: now.toISOString() },
      related,
    ),
  ).toEqual({ state: "unverified" });
  const foreign = projectRelatedTransferHistory(
    "Sonarr",
    1,
    { page: 1, eventId: 1 },
    transfer.identity,
    page([{ ...base, id: 1, eventType: "grabbed", episodeId: 92, date: at }]),
  );
  expect(projectReleaseLifecycleHistory(transfer, transfer, foreign)).toEqual({
    state: "unverified",
  });
  expect(
    privateReleaseLifecycle.safeParse({
      state: "observed",
      basis: "reported-transfer-and-target-not-receipt",
      queue: queue([]),
      history: result,
      targetFile: "native-record-verified",
      diskFileVerified: false,
    }).success,
  ).toBe(true);
  expect(
    privateReleaseLifecycle.safeParse({
      state: "observed",
      basis: "reported-transfer-and-target-not-receipt",
      queue: queue([]),
      history: result,
      targetFile: "native-record-verified",
      diskFileVerified: true,
    }).success,
  ).toBe(false);
});
