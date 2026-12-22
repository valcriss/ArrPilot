import { expect, test } from "vitest";
import {
  privateHistoryOutput,
  projectPrivateHistory,
} from "./private-arr-history.js";
import {
  privateMediaEvidenceOutput,
  projectPrivateMediaEvidence,
} from "./private-arr-media-evidence.js";

const now = new Date("2026-12-22T00:00:00Z");
const page = (records: unknown[], totalRecords = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords,
  records,
});
const base = { downloadId: "PRIVATE-TRANSFER", sourceTitle: "/private/title" };
const at = (n: number) => `2026-12-21T00:0${n}:00Z`;

test.each([
  ["Radarr", { movieId: 8 }, { movieId: 9 }],
  ["Sonarr", { seriesId: 8, episodeId: 9 }, { seriesId: 8, episodeId: 10 }],
] as const)(
  "%s groups only exact event identities on the current page; different media, title or case do not link",
  (kind, media, other) => {
    const projected = projectPrivateHistory(
      kind,
      1,
      page([
        { id: 1, ...base, ...media, eventType: "grabbed", date: at(0) },
        { id: 2, ...base, ...media, eventType: "downloadFailed", date: at(1) },
        {
          id: 3,
          ...base,
          ...media,
          eventType: "downloadFolderImported",
          date: at(2),
        },
        { id: 4, ...base, ...other, eventType: "grabbed", date: at(0) },
        { id: 5, ...base, ...other, eventType: "downloadIgnored", date: "bad" },
        {
          id: 6,
          ...base,
          ...media,
          downloadId: "private-transfer",
          eventType: "grabbed",
          date: at(0),
        },
        {
          id: 7,
          ...base,
          ...media,
          downloadId: null,
          eventType: "downloadFailed",
          date: at(0),
        },
        {
          id: 8,
          ...base,
          ...media,
          eventType: "movieFileDeleted",
          date: at(0),
        },
        {
          id: 9,
          ...base,
          ...media,
          downloadId: "/private/path",
          eventType: "grabbed",
        },
        { id: 10, ...base, eventType: "grabbed" },
      ]),
      now,
    );
    expect(projected.state).toBe("observed");
    if (projected.state !== "observed") throw Error("missing page");
    expect(projected.nativeEventGroups).toEqual({
      scope: "current-history-page",
      eligibleEvents: 9,
      identityKnownEvents: 6,
      singletonIdentityEvents: 1,
      groups: [
        {
          eventIds: [1, 2, 3],
          evidence: ["grab-recorded", "import-recorded", "failure-recorded"],
          multipleReportedOutcomes: true,
          datedEvents: 3,
          earliestOccurredAt: "2026-12-21T00:00:00.000Z",
          latestOccurredAt: "2026-12-21T00:02:00.000Z",
          eventSpanSeconds: 120,
        },
        {
          eventIds: [4, 5],
          evidence: ["grab-recorded", "ignored-recorded"],
          multipleReportedOutcomes: false,
          datedEvents: 1,
          earliestOccurredAt: "2026-12-21T00:00:00.000Z",
          latestOccurredAt: "2026-12-21T00:00:00.000Z",
          eventSpanSeconds: null,
        },
      ],
    });
    expect(privateHistoryOutput.safeParse(projected).success).toBe(true);
    expect(JSON.stringify(projected)).not.toMatch(
      /PRIVATE-TRANSFER|private-transfer|\/private/,
    );
    expect(
      privateHistoryOutput.safeParse({
        ...projected,
        rows: [...projected.rows.slice(0, -1), projected.rows[0]],
      }).success,
    ).toBe(false);
    const proof = projected.nativeEventGroups!;
    const [first, second] = proof.groups;
    for (const falseProof of [
      { ...proof, eligibleEvents: 0 },
      { ...proof, identityKnownEvents: 10 },
      { ...proof, singletonIdentityEvents: 0 },
      { ...proof, groups: [{ ...first, eventIds: [1, 2, 99] }, second] },
      { ...proof, groups: [{ ...first, eventIds: [1, 2, 4] }, second] },
      { ...proof, groups: [first, { ...second, eventIds: [4, 1] }] },
      { ...proof, groups: [{ ...first, eventIds: [1, 2, 8] }, second] },
      { ...proof, groups: [{ ...first, eventSpanSeconds: 60 }, second] },
      {
        ...proof,
        groups: [{ ...first, multipleReportedOutcomes: false }, second],
      },
      { ...proof, groups: [{ ...first, evidence: ["grab-recorded"] }, second] },
      { ...proof, groups: [{ ...first, datedEvents: 2 }, second] },
      { ...proof, groups: [first, { ...second, eventSpanSeconds: 0 }] },
      { ...proof, downloadId: "secret" },
    ])
      expect(
        privateHistoryOutput.safeParse({
          ...projected,
          nativeEventGroups: falseProof,
        }).success,
      ).toBe(false);
  },
);
test("history grouping remains available when the queue is unavailable or empty; an import and failure are not file proof", () => {
  const history = projectPrivateHistory(
    "Radarr",
    1,
    page([
      {
        id: 1,
        ...base,
        movieId: 8,
        eventType: "downloadFolderImported",
        date: at(2),
      },
      { id: 2, ...base, movieId: 8, eventType: "downloadFailed", date: at(1) },
    ]),
    now,
    8,
  );
  const media = projectPrivateMediaEvidence(
    "Radarr",
    8,
    { id: 8, title: "Test", hasFile: false },
    now,
  );
  const result = {
    state: "partial",
    source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
    media,
    queue: { state: "unavailable" },
    history,
    identity: "same-source-media-only",
    transferCorrelation: "not-established",
    diskEvidence: "not-checked",
  };
  expect(privateMediaEvidenceOutput.safeParse(result).success).toBe(true);
  expect(history).toMatchObject({
    state: "observed",
    nativeEventGroups: {
      groups: [{ eventIds: [1, 2], multipleReportedOutcomes: true }],
    },
    receiptCorrelation: "not-established",
    fileEvidence: "not-checked",
  });
  expect(media?.fileState).toBe("none");
  expect(
    projectPrivateHistory(
      "Sonarr",
      1,
      page([
        { id: 1, ...base, seriesId: 8, eventType: "grabbed" },
        { id: 2, ...base, seriesId: 8, eventType: "downloadFailed" },
      ]),
      now,
    ),
  ).toMatchObject({
    nativeEventGroups: {
      eligibleEvents: 2,
      identityKnownEvents: 0,
      singletonIdentityEvents: 0,
      groups: [],
    },
  });
  expect(projectPrivateHistory("Radarr", 1, page([]), now)).toMatchObject({
    nativeEventGroups: {
      scope: "current-history-page",
      eligibleEvents: 0,
      identityKnownEvents: 0,
      singletonIdentityEvents: 0,
      groups: [],
    },
  });
  expect(
    projectPrivateHistory(
      "Radarr",
      1,
      page([{ id: 1, ...base, movieId: 8, eventType: "grabbed" }], 2),
      now,
    ),
  ).toEqual({ state: "unavailable" });
});

test("same native identity on different pages is not combined or counted as a unique transfer", () => {
  const first = projectPrivateHistory(
    "Radarr",
    1,
    page(
      [
        { id: 1, ...base, movieId: 8, eventType: "grabbed" },
        ...Array.from({ length: 24 }, (_, i) => ({
          id: i + 2,
          movieId: 8,
          eventType: "movieFileRenamed",
        })),
      ],
      26,
    ),
    now,
  );
  const second = projectPrivateHistory(
    "Radarr",
    2,
    {
      page: 2,
      pageSize: 25,
      totalRecords: 26,
      records: [{ id: 26, ...base, movieId: 8, eventType: "downloadFailed" }],
    },
    now,
  );
  for (const result of [first, second])
    expect(result).toMatchObject({
      state: "observed",
      nativeEventGroups: {
        eligibleEvents: 1,
        identityKnownEvents: 1,
        singletonIdentityEvents: 1,
        groups: [],
      },
    });
  expect(first).toMatchObject({ nextPage: 2 });
  expect(second).toMatchObject({ nextPage: null });
});
