import { expect, test } from "vitest";
import {
  parseReleaseReview,
  type ReleaseQuery,
} from "./private-business-release-contract";
import {
  grabCandidate,
  parseReleaseGrabPreparation,
  parseReleaseGrabConfirmation,
  parseReleaseGrabOutcome,
} from "./private-business-release-grab-contract";

const ref = "11111111-1111-4111-8111-111111111111";
const receipt = "22222222-2222-4222-8222-222222222222";
const q: ReleaseQuery = {
  source: "arr-11111111-1111-4111-8111-111111111111",
  target: {
    kind: "episode",
    seriesId: 7,
    seasonNumber: 1,
    episodeNumber: 2,
    episodeId: 8,
  },
  sessionId: ref,
  page: 1,
  pageSize: 10,
  filter: "compatible",
};
const candidate = {
  rank: 1,
  scope: "episode",
  decision: "approved",
  title: "Fictional Release",
  rejectionCount: 0,
  mappedEpisodeNumbers: [2],
  fullSeason: false,
};
const observedAt = "2027-01-01T12:00:00Z";
const page = {
  source: q.source,
  target: q.target,
  sessionId: ref,
  observedAt,
  feedHealth: "unverified",
  status: "observed",
  filter: "compatible",
  page: 1,
  pageSize: 10,
  nextPage: null,
  total: 1,
  compatible: 1,
  rejected: 0,
  packs: 0,
  observedRows: 1,
  omitted: 0,
  nativeRows: 1,
  truncated: false,
  rows: [candidate],
};
const preparation = {
  status: "revalidated",
  rank: 1,
  currentRank: 1,
  candidate,
  preparationRef: ref,
  observedAt,
  expiresAt: "2027-01-01T12:05:00Z",
  duplicateCheck: "not-proven",
  execution: "not-authorized",
};
const empty = {
  state: "observed",
  totalRecords: 0,
  examined: 0,
  more: false,
  matches: [],
  observedAt,
};
const confirmation = {
  status: "selection-recorded",
  rank: 1,
  currentRank: 1,
  candidate,
  preparationRef: ref,
  receiptId: receipt,
  preparedAt: observedAt,
  confirmedAt: observedAt,
  execution: "not-authorized",
  command: "not-sent",
  decision: "earlier-observation",
  duplicateEvidence: {
    scope: "first-queue-and-history-pages",
    nativeFilter: "series",
    historyFilter: "episode",
    result: "not-proven",
    queue: empty,
    history: empty,
  },
};
test("preparation and confirmation bind the exact visible candidate and complete empty episode evidence", () => {
  const parsed = parseReleaseReview(page, q);
  if (!parsed || !("rows" in parsed)) throw new Error("invalid fixture");
  const row = parsed.rows[0]!;
  expect(grabCandidate(row)).toBe(true);
  expect(grabCandidate({ ...row, scope: "pack" })).toBe(false);
  expect(grabCandidate({ ...row, rejectionCount: null })).toBe(false);
  const prepared = parseReleaseGrabPreparation(
    { ...page, preparation },
    q,
    row,
  );
  if (prepared?.state !== "prepared") throw new Error("invalid preparation");
  expect(prepared.value.ref).toBe(ref);
  expect(
    parseReleaseGrabPreparation(
      {
        ...page,
        preparation: {
          ...preparation,
          candidate: { ...candidate, title: "other" },
        },
      },
      q,
      row,
    ),
  ).toBeNull();
  expect(
    parseReleaseGrabPreparation(
      { ...page, preparation: { ...preparation, expiresAt: observedAt } },
      q,
      row,
    ),
  ).toBeNull();
  expect(
    parseReleaseGrabConfirmation({ ...page, confirmation }, q, prepared.value),
  ).toEqual({ clear: true });
  expect(
    parseReleaseGrabConfirmation(
      { ...page, confirmation: { ...confirmation, preparationRef: receipt } },
      q,
      prepared.value,
    ),
  ).toBeNull();
  for (const duplicateEvidence of [
    { ...confirmation.duplicateEvidence, queue: { ...empty, totalRecords: 1 } },
    {
      ...confirmation.duplicateEvidence,
      history: { ...empty, state: "unavailable" },
    },
    { ...confirmation.duplicateEvidence, historyFilter: "series" },
  ]) {
    expect(
      parseReleaseGrabConfirmation(
        { ...page, confirmation: { ...confirmation, duplicateEvidence } },
        q,
        prepared.value,
      ),
    ).toEqual({ clear: false });
  }
});
test("native acknowledgment is never interpreted as a downloaded file", () => {
  const staged = {
    state: "staged",
    operationId: ref,
    acknowledgment: "needs-reconciliation",
    transfer: "not-checked",
    file: "not-checked",
  };
  expect(parseReleaseGrabOutcome(staged)).toEqual({
    state: "needs-reconciliation",
    operationId: ref,
  });
  expect(parseReleaseGrabOutcome({ ...staged, file: "imported" })).toBeNull();
  expect(
    parseReleaseGrabOutcome({ ...staged, acknowledgment: "downloaded" }),
  ).toBeNull();
  expect(
    parseReleaseGrabOutcome({ state: "not-qualified", operationId: ref }),
  ).toBeNull();
});
