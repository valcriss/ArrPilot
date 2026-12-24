import { expect, test } from "vitest";
import { projectPrivateHistory } from "./private-arr-history.js";
import {
  commandEvidenceEligibility,
  projectPrivateCommandStatus,
  releaseHistoryEligibility,
  projectPrivateReleaseHistoryContext,
  privateCommandStatusOutput,
  type LocalCommandReceipt,
} from "./private-command-status.js";
const at = "2026-12-23T00:00:00.000Z";
const row: LocalCommandReceipt = {
  operationId: "12345678-1234-4234-8234-123456789abc",
  sourceId: "arr-00000000-0000-0000-0000-000000000001",
  sourceBinding: "current-activation",
  operation: "targeted-search",
  channel: "web",
  target: {
    kind: "episode",
    seriesId: 10,
    episodeId: 11,
    seasonNumber: 1,
    episodeNumber: 2,
  },
  state: "accepted",
  reason: "adapter-accepted",
  createdAt: at,
  updatedAt: at,
  dispatchAdmittedAt: at,
  nativeCommandId: 9,
  transfer: "not-checked",
  file: "not-checked",
  events: [
    {
      sequence: 1,
      state: "reserved",
      origin: "actor",
      reason: "confirmed-intent",
      observedAt: at,
    },
  ],
};
const payload = {
  id: 9,
  name: "EpisodeSearch",
  body: { episodeIds: [11], rawSecret: "private" },
  queued: at,
  status: "completed",
  message: "private",
  exception: "private",
};
test("accepted native command matches exact activation, ID, singleton target and time; strips native text", () => {
  const value = projectPrivateCommandStatus(row, payload, new Date(at));
  expect(value).toEqual({
    state: "observed",
    source: row.sourceId,
    operationId: row.operationId,
    nativeCommandId: 9,
    status: "completed",
    queuedAt: at,
    observedAt: at,
    identity: "current-activation-command-target",
    transfer: "not-checked",
    file: "not-checked",
  });
  expect(JSON.stringify(value)).not.toContain("private");
  const radarr = {
    ...row,
    target: { kind: "film" as const, movieId: 12, tmdbId: 20 },
  };
  expect(
    projectPrivateCommandStatus(
      radarr,
      {
        ...payload,
        name: "MoviesSearch",
        body: { movieIds: [12] },
        status: "failed",
      },
      new Date(at),
    ),
  ).toMatchObject({
    state: "observed",
    status: "failed",
    transfer: "not-checked",
  });
});
test("reject reused ID, wrong or broader target, stale or not bound proof, and unknown status", () => {
  for (const patch of [
    { id: 8 },
    { name: "MoviesSearch" },
    { body: { episodeIds: [11, 12] } },
    { body: { episodeIds: [12] } },
    { body: { episodeIds: [11], movieIds: [12] } },
    { queued: "2026-12-22T23:53:00.000Z" },
    { queued: "2026-12-23T00:10:00.000Z" },
    { status: "invented" },
  ])
    expect(
      projectPrivateCommandStatus(row, { ...payload, ...patch }, new Date(at)),
    ).toBeNull();
  for (const binding of ["unknown", "changed", undefined] as const) {
    const item = { ...row, sourceBinding: binding };
    expect(
      commandEvidenceEligibility(item as LocalCommandReceipt),
    ).not.toBeNull();
    expect(
      projectPrivateCommandStatus(
        item as LocalCommandReceipt,
        payload,
        new Date(at),
      ),
    ).toBeNull();
  }
  expect(commandEvidenceEligibility({ ...row, state: "outcome-unknown" })).toBe(
    "not-accepted-search",
  );
  expect(
    commandEvidenceEligibility({ ...row, operation: "release-grab" }),
  ).toBe("not-accepted-search");
});

const grab: LocalCommandReceipt = {
  ...row,
  operation: "release-grab",
  state: "outcome-unknown",
  reason: "ambiguous-response",
  nativeCommandId: null,
};
const observationTime = new Date("2026-12-23T00:10:00.000Z");
const n = (id: number, eventType: string, date?: string) => ({
  id,
  seriesId: 10,
  episodeId: 11,
  eventType,
  date,
  sourceTitle: "Sensitive internal title",
  data: { Guid: "private-native-guid" },
});
const history = (records: unknown[], total = records.length) =>
  projectPrivateHistory(
    "Sonarr",
    1,
    { page: 1, pageSize: 25, totalRecords: total, records },
    observationTime,
    10,
  );
test("admitted release-grab evidence is exact target time context, never a correlated receipt or transfer", () => {
  const data = history([
    n(1, "grabbed", "2026-12-22T23:59:00Z"),
    n(2, "downloadFolderImported", "2026-12-23T00:02:00Z"),
    n(3, "downloadFailed", "2026-12-23T00:03:00Z"),
    n(4, "downloadIgnored", "2026-12-23T00:04:00Z"),
    n(5, "grabbed", "2026-12-22T23:50:00Z"),
    n(6, "grabbed"),
    n(7, "grabbed", "2026-12-23T01:00:00Z"),
  ]);
  expect(releaseHistoryEligibility(grab)).toBeNull();
  const context = projectPrivateReleaseHistoryContext(
    grab,
    data,
    observationTime,
  );
  expect(context).toEqual({
    state: "release-history-context",
    source: grab.sourceId,
    operationId: grab.operationId,
    receiptState: "outcome-unknown",
    observedAt: observationTime.toISOString(),
    windowStart: "2026-12-22T23:58:00.000Z",
    timeToleranceSeconds: 120,
    identity: "current-activation-target-only",
    receiptCorrelation: "not-established",
    transfer: "not-checked",
    file: "not-checked",
    history: {
      coverage: "complete-first-page",
      totalRecords: 7,
      examined: 7,
      grabRecordedInWindow: 1,
      importRecordedInWindow: 1,
      failureRecordedInWindow: 1,
      otherEventsInWindow: 1,
      beforeWindow: 1,
      timeUnverified: 2,
    },
  });
  expect(JSON.stringify(context)).not.toMatch(
    /Sensitive|private-native-guid|nativeCommandId|eventId/,
  );
  expect(
    privateCommandStatusOutput.safeParse({
      ...context,
      receiptCorrelation: "confirmed",
    }).success,
  ).toBe(false);
  expect(
    privateCommandStatusOutput.safeParse({
      ...context,
      history: {
        ...(context?.state === "release-history-context"
          ? context.history
          : {}),
        timeUnverified: 0,
      },
    }).success,
  ).toBe(false);
  const partial = history(
    Array.from({ length: 25 }, (_, i) =>
      n(i + 1, "grabbed", "2026-12-23T00:01:00Z"),
    ),
    26,
  );
  expect(
    projectPrivateReleaseHistoryContext(
      { ...grab, state: "accepted" },
      partial,
      observationTime,
    ),
  ).toMatchObject({
    receiptState: "accepted",
    history: {
      coverage: "partial-first-page",
      totalRecords: 26,
      examined: 25,
      grabRecordedInWindow: 25,
    },
  });
  const film = {
    ...grab,
    target: { kind: "film" as const, movieId: 8, tmdbId: 401 },
  };
  const filmHistory = projectPrivateHistory(
    "Radarr",
    1,
    {
      page: 1,
      pageSize: 25,
      totalRecords: 1,
      records: [{ id: 1, movieId: 8, eventType: "grabbed", date: at }],
    },
    observationTime,
    8,
  );
  expect(
    projectPrivateReleaseHistoryContext(film, filmHistory, observationTime),
  ).toMatchObject({ history: { grabRecordedInWindow: 1 } });
});
test("release history context refuses other receipts, stale time, wrong native target and incomplete or malformed observations", () => {
  for (const item of [
    row,
    { ...grab, state: "rejected" as const },
    { ...grab, dispatchAdmittedAt: null },
    { ...grab, nativeCommandId: 9 },
    { ...grab, sourceBinding: "changed" as const },
    { ...grab, sourceBinding: "unknown" as const },
  ]) {
    expect(releaseHistoryEligibility(item)).not.toBeNull();
    expect(
      projectPrivateReleaseHistoryContext(item, history([]), observationTime),
    ).toBeNull();
  }
  for (const raw of [
    null,
    { state: "unavailable" },
    history([{ ...n(1, "grabbed", at), episodeId: 12 }]),
    history([{ ...n(1, "grabbed", at), episodeId: undefined }]),
    history([{ ...n(1, "grabbed", at), seriesId: 99 }]),
    { ...history([]), page: 2 },
    { ...history([]), observedAt: "2026-12-22T23:00:00Z" },
    { ...history([]), observedAt: "2026-12-23T01:00:00Z" },
    { ...history([]), totalRecords: 10 },
  ])
    expect(
      projectPrivateReleaseHistoryContext(grab, raw, observationTime),
    ).toBeNull();
  expect(
    projectPrivateReleaseHistoryContext(
      { ...grab, updatedAt: "2026-12-22T23:50:00Z" },
      history([]),
      observationTime,
    ),
  ).toBeNull();
  expect(
    projectPrivateReleaseHistoryContext(
      { ...grab, updatedAt: "2026-12-23T01:00:00Z" },
      history([]),
      observationTime,
    ),
  ).toBeNull();
});
