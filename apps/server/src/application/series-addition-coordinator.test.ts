import { expect, test, vi } from "vitest";
import { createSeriesAdditionCoordinator } from "./series-addition-coordinator.js";
import {
  bindSeriesAdditionEvidence,
  type SeriesAdditionEvidence,
  type SeriesAdditionIntent,
} from "./sonarr-addition-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const evidence: SeriesAdditionEvidence = {
  source,
  activationId,
  writeEpoch,
  revision: "a".repeat(64),
  tvdbId: 420,
  title: "Synthetic series",
  year: 2031,
  profile: { id: 2, label: "HD", nativeDigest: "a".repeat(64) },
  folder: { id: 3, path: "/fixture/series" },
  tags: [{ id: 4, label: "family" }],
  seasons: [0, 1],
  reportedSeriesType: "anime",
  registration: "not-observed",
};
const base: SeriesAdditionIntent = {
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  source,
  activationId,
  writeEpoch,
  revision: "a".repeat(64),
  tvdbId: 420,
  selection: {
    profileId: 2,
    folderId: 3,
    tagIds: [4],
    seriesType: "anime",
    seasonFolder: true,
    mode: "unmonitored",
    seasonSelection: { kind: "none" },
    includeSpecials: false,
    futureSeasons: false,
  },
  evidenceDigest: "0".repeat(64),
  channel: "web",
};
const intent = {
    ...base,
    evidenceDigest: bindSeriesAdditionEvidence(base, evidence)!.hash,
  },
  claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
type Journal = Parameters<typeof createSeriesAdditionCoordinator>[0];
function fixture() {
  const actions: string[] = [],
    receipt = {
      operationId: intent.operationId,
      source,
      tvdbId: 420,
      state: "reserved" as const,
      reason: "confirmed",
      nativeSeriesId: null,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      monitoring: "not-verified" as const,
      episodes: "not-verified" as const,
      searchRequested: false as const,
      download: "not-verified" as const,
    };
  const run = vi.fn<Journal["runArrSeriesAdditionLedger"]>(
    async (_actor, action, raw) => {
      actions.push(action);
      if (action === "reserve") return { state: "reserved", receipt };
      if (action === "claim")
        return {
          state: "claimed",
          claimId,
          receipt: { ...receipt, state: "dispatching" },
        };
      if (action === "admit") return { state: "admitted" };
      if (action === "settle") {
        const r = raw as {
          outcome: { state: string; nativeSeriesId: number | null };
        };
        return {
          state: "recorded",
          receipt: {
            ...receipt,
            state:
              r.outcome.state === "accepted"
                ? "accepted"
                : r.outcome.state === "refused"
                  ? "refused"
                  : "outcome-unknown",
            nativeSeriesId: r.outcome.nativeSeriesId,
          },
        };
      }
      return { state: "denied" };
    },
  );
  const confirm = vi.fn(async () => true),
    allowed = vi.fn(async () => true),
    preflight = vi.fn<() => Promise<SeriesAdditionEvidence | null>>(
      async () => evidence,
    ),
    post = vi.fn<Parameters<typeof createSeriesAdditionCoordinator>[4]>(
      async () => ({
        state: "accepted",
        nativeSeriesId: 81,
        tvdbId: 420,
        monitoring: "series-reported-unmonitored" as const,
        episodes: "not-verified" as const,
        searchRequested: false as const,
        download: "not-verified",
      }),
    );
  return {
    actions,
    run,
    confirm,
    allowed,
    preflight,
    post,
    receipt,
    execute: createSeriesAdditionCoordinator(
      { runArrSeriesAdditionLedger: run },
      confirm,
      allowed,
      preflight,
      post,
    ),
  };
}
test("no native call without explicit fresh confirmation and exact evidence", async () => {
  const f = fixture();
  f.confirm.mockResolvedValueOnce(false);
  expect(await f.execute("owner", Buffer.alloc(32), intent)).toEqual({
    state: "not-submitted",
  });
  f.preflight.mockResolvedValueOnce({
    ...evidence,
    folder: { id: 3, path: "/changed" },
  });
  expect(await f.execute("owner", Buffer.alloc(32), intent)).toEqual({
    state: "not-submitted",
  });
  expect(f.run).not.toHaveBeenCalled();
  expect(f.post).not.toHaveBeenCalled();
});
test("two fresh observations, reserve/claim/admit before single POST; replay does not dispatch", async () => {
  const f = fixture();
  expect(await f.execute("owner", Buffer.alloc(32), intent)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "accepted", nativeSeriesId: 81 } },
  });
  expect(f.actions).toEqual(["reserve", "claim", "admit", "settle"]);
  expect(f.preflight).toHaveBeenCalledTimes(2);
  expect(f.post).toHaveBeenCalledTimes(1);
  f.run.mockResolvedValueOnce({ state: "replayed", receipt: f.receipt });
  expect(await f.execute("owner", Buffer.alloc(32), intent)).toMatchObject({
    state: "journal-result",
    result: { state: "replayed" },
  });
  expect(f.post).toHaveBeenCalledTimes(1);
});
test("changed preflight refuses before admission; ambiguous response is unknown, not retry", async () => {
  const f = fixture();
  f.preflight.mockResolvedValueOnce(evidence).mockResolvedValueOnce(null);
  expect(await f.execute("owner", Buffer.alloc(32), intent)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "refused" } },
  });
  expect(f.actions).toEqual(["reserve", "claim", "settle"]);
  expect(f.post).not.toHaveBeenCalled();
  const g = fixture();
  g.post.mockRejectedValueOnce(Error("lost reply"));
  expect(await g.execute("owner", Buffer.alloc(32), intent)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "outcome-unknown" } },
  });
  expect(g.post).toHaveBeenCalledTimes(1);
  expect(g.actions).toEqual(["reserve", "claim", "admit", "settle"]);
});
