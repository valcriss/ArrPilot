import { expect, test } from "vitest";
import {
  inspectMovieMonitoringWebInput,
  prepareMovieMonitoringWebInput,
  executeMovieMonitoringWebInput,
  readMovieMonitoringReceiptWebInput,
  reconcileMovieMonitoringReceiptWebInput,
  movieMonitoringInspectionOutput,
  movieMonitoringReviewOutput,
  movieMonitoringReceipt,
  movieMonitoringExecutionOutput,
  movieMonitoringReceiptOutput,
  movieMonitoringHistoryOutput,
  movieMonitoringUndoReviewOutput,
  movieMonitoringHistoryWebInput,
  prepareMovieMonitoringUndoWebInput,
} from "./movie-monitoring-web-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  other = "arr-11111111-2222-4333-8444-555555555556";
const proof = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const target = { source, tmdbId: 420, nativeMovieId: 81 };
test("every web operation must use the exact source and bounded targeting", () => {
  const requests = [
    [
      inspectMovieMonitoringWebInput,
      { action: "movie-monitoring-inspect", draftId: source, query: target },
    ],
    [
      prepareMovieMonitoringWebInput,
      {
        action: "movie-monitoring-prepare",
        draftId: source,
        query: { ...target, monitored: true },
      },
    ],
    [
      executeMovieMonitoringWebInput,
      {
        action: "movie-monitoring-confirm",
        draftId: source,
        query: { source, proof },
      },
    ],
    [
      readMovieMonitoringReceiptWebInput,
      {
        action: "movie-monitoring-receipt",
        draftId: source,
        query: { source, operationId: proof },
      },
    ],
    [
      reconcileMovieMonitoringReceiptWebInput,
      {
        action: "movie-monitoring-reconcile",
        draftId: source,
        query: { source, operationId: proof },
      },
    ],
  ] as const;
  for (const [schema, value] of requests) {
    expect(schema.safeParse(value).success).toBe(true);
    expect(schema.safeParse({ ...value, draftId: other }).success).toBe(false);
    expect(
      schema.safeParse({ ...value, query: { ...value.query, path: "unsafe" } })
        .success,
    ).toBe(false);
  }
});
test("only exact state, change and non-transfer receipt are externally projectable", () => {
  const inspection = {
    state: "movie-monitoring-inspection",
    ...target,
    title: "Film",
    year: 2020,
    monitored: false,
    effectiveMonitored: false,
    hasFile: null,
    searchRequested: false,
  };
  expect(movieMonitoringInspectionOutput.safeParse(inspection).success).toBe(
    true,
  );
  expect(
    movieMonitoringInspectionOutput.safeParse({
      ...inspection,
      effectiveMonitored: true,
    }).success,
  ).toBe(false);
  const review = {
    state: "movie-monitoring-review",
    ...target,
    title: "Film",
    year: 2020,
    proof,
    expiresInMs: 120000,
    before: false,
    after: true,
    hasFile: null,
    futureAutomaticSearchPossible: true,
    searchRequested: false,
    otherSettingsChanged: false,
    authorization: "confirmation-required",
  };
  expect(movieMonitoringReviewOutput.safeParse(review).success).toBe(true);
  expect(
    movieMonitoringReviewOutput.safeParse({ ...review, before: true }).success,
  ).toBe(false);
  expect(
    movieMonitoringReviewOutput.safeParse({
      ...review,
      futureAutomaticSearchPossible: false,
    }).success,
  ).toBe(false);
  const receipt = {
    operationId: proof,
    source,
    tmdbId: 420,
    nativeMovieId: 81,
    channel: "mcp",
    beforeMonitored: false,
    monitored: true,
    state: "outcome-unknown",
    reason: "transport-unknown",
    createdAtMs: 10,
    updatedAtMs: 20,
    searchRequested: false,
    download: "not-verified",
  };
  expect(movieMonitoringReceipt.safeParse(receipt).success).toBe(true);
  expect(
    movieMonitoringReceipt.safeParse({ ...receipt, beforeMonitored: true })
      .success,
  ).toBe(false);
  expect(
    movieMonitoringReceipt.safeParse({ ...receipt, updatedAtMs: 1 }).success,
  ).toBe(false);
  expect(
    movieMonitoringReceipt.safeParse({ ...receipt, download: "verified" })
      .success,
  ).toBe(false);
  expect(
    movieMonitoringExecutionOutput.safeParse({
      state: "journal-result",
      result: { state: "recorded", receipt },
    }).success,
  ).toBe(true);
  expect(
    movieMonitoringReceiptOutput.safeParse({
      state: "movie-monitoring-receipt",
      receipt,
    }).success,
  ).toBe(true);
});

test("owner history and inverse review schemas reject identity substitution, leakage and wrong linkage", () => {
  const reversal = "bbbbbbbb-1111-4111-8111-111111111111";
  const receipt = {
    operationId: proof,
    ...target,
    channel: "web",
    beforeMonitored: false,
    monitored: true,
    state: "change-observed",
    reason: "change-observed",
    createdAtMs: 1000,
    updatedAtMs: 1001,
    searchRequested: false,
    download: "not-verified",
  };
  const e = {
    actor: "owner",
    receipt,
    undoOf: null,
    events: [
      {
        observedAtMs: 1001,
        state: "change-observed",
        reason: "change-observed",
      },
    ],
  };
  const history = {
    state: "movie-monitoring-history",
    source,
    entries: [e],
    next: { createdAtMs: 1000, operationId: proof },
  };
  expect(movieMonitoringHistoryOutput.safeParse(history).success).toBe(true);
  for (const v of [
    { ...history, entries: [e, e] },
    { ...history, entries: [{ ...e, receipt: { ...receipt, source: other } }] },
    { ...history, entries: [{ ...e, undoOf: proof }] },
    { ...history, next: { createdAtMs: 1000, operationId: reversal } },
    { ...history, entries: [{ ...e, events: [] }] },
    {
      ...history,
      entries: [{ ...e, receipt: { ...receipt, evidenceDigest: "private" } }],
    },
  ])
    expect(movieMonitoringHistoryOutput.safeParse(v).success).toBe(false);
  const review = {
    state: "movie-monitoring-undo-review",
    ...target,
    title: "Film",
    year: 2020,
    proof: reversal,
    undoOf: proof,
    expiresInMs: 120000,
    before: true,
    after: false,
    hasFile: null,
    futureAutomaticSearchPossible: false,
    searchRequested: false,
    otherSettingsChanged: false,
    authorization: "confirmation-required",
    downloadCancellation: false,
  };
  expect(movieMonitoringUndoReviewOutput.safeParse(review).success).toBe(true);
  for (const v of [
    { ...review, undoOf: reversal },
    { ...review, downloadCancellation: true },
    { ...review, after: true },
    { ...review, futureAutomaticSearchPossible: true },
  ])
    expect(movieMonitoringUndoReviewOutput.safeParse(v).success).toBe(false);
  expect(
    movieMonitoringHistoryWebInput.safeParse({
      action: "movie-monitoring-history",
      draftId: source,
      query: { source, limit: 10, before: null },
    }).success,
  ).toBe(true);
  expect(
    movieMonitoringHistoryWebInput.safeParse({
      action: "movie-monitoring-history",
      draftId: other,
      query: { source, limit: 10, before: null },
    }).success,
  ).toBe(false);
  expect(
    prepareMovieMonitoringUndoWebInput.safeParse({
      action: "movie-monitoring-undo-prepare",
      draftId: source,
      query: { source, operationId: proof },
    }).success,
  ).toBe(true);
  expect(
    prepareMovieMonitoringUndoWebInput.safeParse({
      action: "movie-monitoring-undo-prepare",
      draftId: other,
      query: { source, operationId: proof },
    }).success,
  ).toBe(false);
});
