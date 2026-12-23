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
