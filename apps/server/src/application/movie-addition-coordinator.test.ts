import { expect, test, vi } from "vitest";
import { createMovieAdditionCoordinator } from "./movie-addition-coordinator.js";
import {
  bindMovieAdditionEvidence,
  type MovieAdditionEvidence,
  type MovieAdditionIntent,
} from "./radarr-addition-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const evidence: MovieAdditionEvidence = {
  source,
  activationId,
  writeEpoch,
  tmdbId: 420,
  title: "Synthetic movie",
  year: 2031,
  profile: { id: 2, label: "HD", nativeDigest: "a".repeat(64) },
  folder: { id: 3, path: "/fixture/movies" },
  tags: [{ id: 4, label: "family" }],
  observedRegistration: "not-observed",
  excluded: false,
};
const base: MovieAdditionIntent = {
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  source,
  activationId,
  writeEpoch,
  tmdbId: 420,
  profileId: 2,
  folderId: 3,
  tagIds: [4],
  minimumAvailability: "announced",
  mode: "unmonitored",
  evidenceDigest: "0".repeat(64),
  channel: "web",
};
const intent = {
    ...base,
    evidenceDigest: bindMovieAdditionEvidence(base, evidence)!.hash,
  },
  claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
type Journal = Parameters<typeof createMovieAdditionCoordinator>[0];
function fixture() {
  const actions: string[] = [],
    receipt = {
      operationId: intent.operationId,
      source,
      tmdbId: 420,
      state: "reserved" as const,
      reason: "confirmed",
      nativeMovieId: null,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
      searchRequested: false,
      download: "not-verified" as const,
    };
  const run = vi.fn<Journal["runArrMovieAdditionLedger"]>(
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
          outcome: { state: string; nativeMovieId: number | null };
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
            nativeMovieId: r.outcome.nativeMovieId,
          },
        };
      }
      return { state: "denied" };
    },
  );
  const confirm = vi.fn(async () => true),
    allowed = vi.fn(async () => true),
    preflight = vi.fn<() => Promise<MovieAdditionEvidence | null>>(
      async () => evidence,
    ),
    post = vi.fn<Parameters<typeof createMovieAdditionCoordinator>[4]>(
      async () => ({
        state: "accepted",
        nativeMovieId: 81,
        tmdbId: 420,
        searchRequested: false,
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
    execute: createMovieAdditionCoordinator(
      { runArrMovieAdditionLedger: run },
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
    result: { receipt: { state: "accepted", nativeMovieId: 81 } },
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
