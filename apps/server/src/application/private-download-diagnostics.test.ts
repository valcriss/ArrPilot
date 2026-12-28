import { expect, test } from "vitest";
import { projectPrivateDownloadDiagnostics as project } from "./private-download-diagnostics.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
import { projectRelatedTransferHistory } from "./private-arr-history.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  now = new Date("2026-12-28T08:00:00Z");
const anchor = { page: 1, queueId: 3 };
const input = { source, anchor };
const page = (records: unknown[], totalRecords = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords,
  records,
});
const row = {
  id: 3,
  movieId: 8,
  downloadId: "secret-native",
  title: "Secret title",
  status: "completed",
  trackedDownloadState: "importBlocked",
  trackedDownloadStatus: "error",
  statusMessages: [{ title: "hidden", messages: ["SECRET"] }],
  size: 100,
  sizeleft: 0,
};
const queue = () => projectPrivateQueue("Radarr", 1, page([row]), now);
const linked = () => {
  const out = projectRelatedTransferHistory(
    "Radarr",
    1,
    anchor,
    { downloadId: "secret-native", media: { kind: "movie", movieId: 8 } },
    page([
      {
        id: 12,
        movieId: 8,
        downloadId: "secret-native",
        eventType: "downloadFailed",
      },
      {
        id: 13,
        movieId: 8,
        downloadId: "secret-native",
        eventType: "downloadFolderImported",
      },
    ]),
  );
  if (out.state !== "observed") throw Error("fixture unavailable");
  return { ...out, observedAt: now.toISOString() };
};

test("queue block and historical failure/import coexist without inferring an outcome", () => {
  const result = project(input, queue(), linked(), now)!;
  expect(result.history).toBe("linked-page");
  expect(result.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "queue-state",
        queueState: "import-blocked",
        severity: "error",
      }),
      expect.objectContaining({
        code: "history-event-reported",
        event: "failure-recorded",
        certainty: "reported",
        count: 1,
      }),
      expect.objectContaining({
        code: "history-event-reported",
        event: "import-recorded",
        certainty: "reported",
        count: 1,
      }),
    ]),
  );
  expect(result.limitations).toContain("reported-state-not-final-outcome");
  expect(JSON.stringify(result)).not.toMatch(
    /SECRET|Secret title|secret-native/,
  );
});
test("partial evidence is explicit; missing, different and stale anchors fail closed", () => {
  const partial = project(input, queue(), { state: "unavailable" }, now)!;
  expect(partial).toMatchObject({
    history: "unavailable",
    evidenceState: "partial",
  });
  expect(partial.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "history-unavailable",
        certainty: "unknown",
      }),
    ]),
  );
  expect(
    project(
      { ...input, anchor: { ...anchor, queueId: 9 } },
      queue(),
      { state: "unavailable" },
      now,
    ),
  ).toBeNull();
  expect(
    project(
      { ...input, anchor: { ...anchor, downloadId: "secret-native" } },
      queue(),
      linked(),
      now,
    ),
  ).toBeNull();
  expect(
    project(input, queue(), linked(), new Date(now.getTime() + 60001)),
  ).toBeNull();
  expect(
    project(input, queue(), linked(), new Date(now.getTime() - 1)),
  ).toBeNull();
  expect(
    project(
      input,
      queue(),
      {
        ...linked(),
        relatedHistory: {
          ...linked().relatedHistory,
          anchor: { ...anchor, queueId: 99 },
        },
      },
      now,
    ),
  ).toBeNull();
  expect(project(input, { ...queue(), page: 2 }, linked(), now)).toBeNull();
});
