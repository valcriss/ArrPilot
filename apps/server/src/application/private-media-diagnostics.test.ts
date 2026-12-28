import { expect, test } from "vitest";
import { projectPrivateMediaDiagnostics as project } from "./private-media-diagnostics.js";
import { projectPrivateMediaEvidence } from "./private-arr-media-evidence.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
import { projectPrivateHistory } from "./private-arr-history.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  now = new Date("2026-12-28T07:00:00Z");
const nativeId = 8;
const input = { source, kind: "radarr", nativeId };
const makeMedia = () =>
  projectPrivateMediaEvidence(
    "Radarr",
    nativeId,
    {
      id: nativeId,
      title: "Fixture",
      hasFile: false,
      monitored: false,
      qualityProfileId: 2,
      digitalRelease: "2027-01-03T00:00:00Z",
      path: "/secret",
      apiKey: "SECRET",
    },
    now,
  )!;
const page = (records: unknown[], totalRecords = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords,
  records,
});
const base = {
  source,
  state: "partial",
  identity: "same-source-media-only",
  transferCorrelation: "not-established",
  diskEvidence: "not-checked",
  queue: { state: "unavailable" },
  history: { state: "unavailable" },
};
test("exact native declarations and future dates, not a causal claim or a file check", () => {
  const media = makeMedia(),
    value = project(input, { ...base, media }, now)!;
  expect(value.evidenceState).toBe("partial");
  expect(value.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "file-none", certainty: "reported" }),
      expect.objectContaining({
        code: "monitoring-off",
        certainty: "reported",
      }),
      expect.objectContaining({ code: "profile-reported", profileId: 2 }),
      expect.objectContaining({
        code: "future-digital-date",
        certainty: "derived",
        reportedDay: "2027-01-03",
      }),
      expect.objectContaining({
        code: "queue-unavailable",
        certainty: "unknown",
      }),
    ]),
  );
  expect(JSON.stringify(value)).not.toMatch(/SECRET|\/secret|Fixture/);
  expect(value.limitations).toContain("profile-id-not-profile-compatibility");
});
test("empty observed pages are not proof no release exists", () => {
  const media = makeMedia();
  const value = project(
    input,
    {
      ...base,
      state: "observed",
      media,
      queue: projectPrivateQueue("Radarr", 1, page([]), now),
      history: projectPrivateHistory("Radarr", 1, page([]), now, nativeId),
    },
    now,
  )!;
  expect(value.evidenceState).toBe("observed");
  expect(value.findings.map((x) => x.code)).toEqual(
    expect.arrayContaining(["queue-empty", "history-empty"]),
  );
  expect(value.limitations).toContain("no-causal-proof-or-transfer-total");
});
test("refuses mismatched, filtered, stale, future or wrong resource evidence", () => {
  const media = makeMedia(),
    e = { ...base, media };
  expect(project({ ...input, nativeId: 9 }, e, now)).toBeNull();
  expect(project({ ...input, action: "search" }, e, now)).toBeNull();
  expect(project(input, e, new Date(now.getTime() + 60001))).toBeNull();
  expect(project(input, e, new Date(now.getTime() - 1))).toBeNull();
  expect(
    project(
      input,
      { ...e, source: "arr-85c70004-a050-48dd-a8fa-410f31be87f1" },
      now,
    ),
  ).toBeNull();
  expect(
    project(input, { ...e, media: { ...media, episodeFileCount: 2 } }, now),
  ).toBeNull();
  expect(
    project(
      input,
      {
        ...e,
        queue: projectPrivateQueue("Radarr", 1, page([]), now, nativeId, {
          nativeStatus: "queued",
        }),
      },
      now,
    ),
  ).toBeNull();
});
test("series observations never establish episode completeness and malformed file counts fail closed", () => {
  const media = projectPrivateMediaEvidence(
    "Sonarr",
    nativeId,
    {
      id: nativeId,
      title: "Series",
      statistics: { episodeFileCount: 3 },
      monitored: true,
    },
    now,
  )!;
  const q = { ...input, kind: "sonarr" };
  const value = project(q, { ...base, media }, now)!;
  expect(value.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "series-files-reported", count: 3 }),
    ]),
  );
  expect(value.limitations).toContain("series-not-episode-completeness");
  expect(
    project(q, { ...base, media: { ...media, fileState: "none" } }, now),
  ).toBeNull();
});

test("native queue and history risks are counted on the current page, never deduplicated or causal", () => {
  const media = makeMedia();
  const queue = projectPrivateQueue(
    "Radarr",
    1,
    page([
      {
        id: 1,
        movieId: nativeId,
        status: "completed",
        trackedDownloadState: "importBlocked",
      },
      { id: 2, movieId: nativeId, status: "failed" },
      { id: 3, movieId: nativeId, status: "paused" },
      { id: 4, movieId: nativeId, status: "downloading" },
    ]),
    now,
    nativeId,
  );
  const history = projectPrivateHistory(
    "Radarr",
    1,
    page([
      { id: 1, movieId: nativeId, eventType: "downloadFailed" },
      { id: 2, movieId: nativeId, eventType: "downloadFolderImported" },
    ]),
    now,
    nativeId,
  );
  const value = project(
    input,
    { ...base, state: "observed", media, queue, history },
    now,
  )!;
  expect(value.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "queue-active",
        count: 1,
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "queue-blocked",
        count: 1,
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "queue-failure",
        count: 1,
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "queue-paused",
        count: 1,
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "history-failures",
        count: 1,
        certainty: "reported",
      }),
      expect.objectContaining({
        code: "history-imports",
        count: 1,
        certainty: "reported",
      }),
    ]),
  );
  expect(value.limitations).toContain("no-causal-proof-or-transfer-total");
});
