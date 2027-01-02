import { expect, test } from "vitest";
import {
  parseMonitorInspection,
  parseMonitorReview,
  parseMonitorReceipt,
  type MonitorIdentity,
} from "./private-business-monitor-contract";
const source = "arr-11111111-1111-4111-8111-111111111111",
  proof = "11111111-1111-4111-8111-111111111111";
const movie: MonitorIdentity = {
  source,
  kind: "film",
  nativeId: 7,
  canonicalId: 42,
};
const series: MonitorIdentity = {
  source,
  kind: "series",
  nativeId: 8,
  canonicalId: 43,
};
const p = { seasonNumber: 1, episodeNumber: 2 };
test("movie review and receipt bind exact native/canonical ID, before/after and no search", () => {
  const id = { source, nativeMovieId: 7, tmdbId: 42 };
  expect(
    parseMonitorInspection(
      {
        state: "movie-monitoring-inspection",
        ...id,
        monitored: false,
        effectiveMonitored: false,
        hasFile: true,
        searchRequested: false,
      },
      movie,
    ),
  ).toMatchObject({ monitored: false });
  const review = {
    state: "movie-monitoring-review",
    ...id,
    proof,
    expiresInMs: 120000,
    before: false,
    after: true,
    hasFile: true,
    searchRequested: false,
    otherSettingsChanged: false,
    futureAutomaticSearchPossible: true,
    authorization: "confirmation-required",
  };
  const parsed = parseMonitorReview(review, movie, false, true, null)!;
  expect(parsed).toMatchObject({ proof, after: true });
  expect(
    parseMonitorReview(
      { ...review, searchRequested: true },
      movie,
      false,
      true,
      null,
    ),
  ).toBeNull();
  expect(
    parseMonitorReview({ ...review, tmdbId: 43 }, movie, false, true, null),
  ).toBeNull();
  expect(
    parseMonitorReceipt(
      {
        state: "movie-monitoring-receipt",
        receipt: {
          ...id,
          operationId: proof,
          beforeMonitored: false,
          monitored: true,
          searchRequested: false,
          download: "not-verified",
          state: "outcome-unknown",
        },
      },
      movie,
      parsed,
    ),
  ).toMatchObject({ state: "outcome-unknown" });
});
test("episode review refuses broader changes, mismatched positions, series activation and duplicate receipt targets", () => {
  const id = { source, seriesId: 8, tvdbId: 43 };
  expect(
    parseMonitorInspection(
      {
        state: "episode-monitoring-inspection",
        ...id,
        searchRequested: false,
        seriesMonitored: false,
        episodes: [{ ...p, monitored: false, hasFile: true }],
      },
      series,
    ),
  ).toMatchObject({ seriesMonitored: false, episodes: [{ position: p }] });
  const r = {
    state: "episode-monitoring-review",
    ...id,
    proof,
    expiresInMs: 120000,
    operation: "add-only",
    episodes: [{ ...p, before: false, after: true, hasFile: true }],
    includeSpecials: false,
    seriesActivationRequested: false,
    seasonFlagsChanged: false,
    futurePolicyChanged: false,
    searchRequested: false,
    authorization: "confirmation-required",
  };
  const parsed = parseMonitorReview(r, series, false, true, p)!;
  expect(parsed).toMatchObject({ position: p, after: true });
  expect(
    parseMonitorReview(
      { ...r, seriesActivationRequested: true },
      series,
      false,
      true,
      p,
    ),
  ).toBeNull();
  expect(
    parseMonitorReview(
      {
        ...r,
        episodes: [...r.episodes, { ...r.episodes[0], episodeNumber: 3 }],
      },
      series,
      false,
      true,
      p,
    ),
  ).toBeNull();
  const receipt = {
    ...id,
    operationId: proof,
    operation: "add-only",
    targets: [{ ...p, id: 91, tvdbId: 44 }],
    changedIds: [91],
    seriesActivationRequested: false,
    searchRequested: false,
    state: "change-observed",
  };
  expect(
    parseMonitorReceipt(
      { state: "episode-monitoring-receipt", receipt },
      series,
      parsed,
    ),
  ).toMatchObject({ state: "change-observed" });
  expect(
    parseMonitorReceipt(
      {
        state: "episode-monitoring-receipt",
        receipt: { ...receipt, changedIds: [92] },
      },
      series,
      parsed,
    ),
  ).toBeNull();
});
