import { expect, test } from "vitest";
import {
  commandEvidenceEligibility,
  projectPrivateCommandStatus,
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
