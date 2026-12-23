import { expect, test, vi } from "vitest";
import type { MovieMonitoringReceipt } from "@arrpilot/database";
import { createMovieMonitoringCoordinator } from "./movie-monitoring-coordinator.js";
import {
  bindMovieMonitoringEvidence,
  readExactRadarrMovieMonitoring,
} from "./radarr-movie-monitoring-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const binding = {
  source,
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const target = { source, tmdbId: 420, nativeMovieId: 81 };
const row = {
  id: 81,
  tmdbId: 420,
  title: "Fixture",
  year: 2020,
  monitored: false,
  qualityProfileId: 2,
  minimumAvailability: "released",
  path: "/fixture/movie",
  rootFolderPath: "/fixture",
  tags: [],
  hasFile: false,
};
const evidence = readExactRadarrMovieMonitoring(
  target,
  Buffer.from(JSON.stringify([row])),
)!;
const after = readExactRadarrMovieMonitoring(
  target,
  Buffer.from(JSON.stringify([{ ...row, monitored: true }])),
)!;
const base = {
  ...binding,
  ...target,
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  channel: "web",
  monitored: true,
  evidenceDigest: "0".repeat(64),
};
const intent = {
  ...base,
  evidenceDigest: bindMovieMonitoringEvidence(base, evidence)!.hash,
};
type Journal = Parameters<typeof createMovieMonitoringCoordinator>[0];
const claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
function fixture() {
  const actions: string[] = [];
  const receipt: MovieMonitoringReceipt = {
    operationId: intent.operationId,
    source,
    nativeMovieId: 81,
    tmdbId: 420,
    channel: "web",
    beforeMonitored: false,
    monitored: true,
    state: "reserved",
    reason: "confirmed",
    createdAtMs: 100,
    updatedAtMs: 100,
    searchRequested: false,
    download: "not-verified",
  };
  const run = vi.fn<Journal["runArrMovieMonitoringLedger"]>(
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
        const v = raw as { outcome: string };
        return {
          state: "recorded",
          receipt: {
            ...receipt,
            state:
              v.outcome === "reported"
                ? "reported"
                : v.outcome === "refused"
                  ? "refused"
                  : "outcome-unknown",
          },
        };
      }
      if (action === "reconcile")
        return {
          state: "recorded",
          receipt: { ...receipt, state: "change-observed" },
        };
      return { state: "denied" };
    },
  );
  const confirm = vi.fn(async () => true),
    allowed = vi.fn(async () => true),
    read = vi
      .fn<Parameters<typeof createMovieMonitoringCoordinator>[3]>()
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce(evidence)
      .mockResolvedValue(after),
    put = vi.fn<Parameters<typeof createMovieMonitoringCoordinator>[4]>(
      async () => ({
        state: "accepted",
        nativeMovieId: 81,
        tmdbId: 420,
        monitored: true,
      }),
    );
  return {
    actions,
    run,
    confirm,
    allowed,
    read,
    put,
    receipt,
    execute: createMovieMonitoringCoordinator(
      { runArrMovieMonitoringLedger: run },
      confirm,
      allowed,
      read,
      put,
      () => 123,
    ),
  };
}
test("confirmation then two identical fresh snapshots, admission, single exact PUT, independent observation", async () => {
  const f = fixture();
  expect(await f.execute("owner", new Uint8Array(32), intent)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  expect(f.actions).toEqual([
    "reserve",
    "claim",
    "admit",
    "settle",
    "reconcile",
  ]);
  expect(f.read).toHaveBeenCalledTimes(3);
  expect(f.put).toHaveBeenCalledTimes(1);
  expect(f.run).toHaveBeenLastCalledWith(
    "owner",
    "reconcile",
    expect.objectContaining({
      source,
      operationId: intent.operationId,
      revision: intent.revision,
      observedAtMs: 123,
      observationDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    }),
    expect.any(Uint8Array),
  );
});
test("no confirmation, stale preflight, replay and wrong receipt cannot dispatch", async () => {
  const denied = fixture();
  denied.confirm.mockResolvedValueOnce(false);
  expect(await denied.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "not-submitted",
  });
  expect(denied.run).not.toHaveBeenCalled();
  const stale = fixture();
  stale.read
    .mockReset()
    .mockResolvedValueOnce(evidence)
    .mockResolvedValueOnce(after);
  expect(
    await stale.execute("owner", new Uint8Array(32), intent),
  ).toMatchObject({ result: { receipt: { state: "refused" } } });
  expect(stale.put).not.toHaveBeenCalled();
  const replay = fixture();
  replay.run.mockResolvedValueOnce({
    state: "replayed",
    receipt: replay.receipt,
  });
  expect(
    await replay.execute("owner", new Uint8Array(32), intent),
  ).toMatchObject({ result: { state: "replayed" } });
  expect(replay.put).not.toHaveBeenCalled();
  const bad = fixture();
  bad.run.mockResolvedValueOnce({
    state: "reserved",
    receipt: { ...bad.receipt, nativeMovieId: 99 },
  });
  expect(await bad.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "needs-reconciliation",
  });
  expect(bad.put).not.toHaveBeenCalled();
});
test("lost response and wrong native identity remain unknown; positive 200 without exact observation only reported", async () => {
  for (const mode of ["lost", "wrong"]) {
    const f = fixture();
    if (mode === "lost") f.put.mockRejectedValueOnce(Error("response lost"));
    else
      f.put.mockResolvedValueOnce({
        state: "accepted",
        nativeMovieId: 99,
        tmdbId: 420,
        monitored: true,
      });
    expect(await f.execute("owner", new Uint8Array(32), intent)).toMatchObject({
      result: { receipt: { state: "outcome-unknown" } },
    });
    expect(f.actions).toEqual(["reserve", "claim", "admit", "settle"]);
    expect(f.put).toHaveBeenCalledOnce();
  }
  const f = fixture();
  f.read.mockReset().mockResolvedValue(evidence);
  expect(await f.execute("owner", new Uint8Array(32), intent)).toMatchObject({
    result: { receipt: { state: "reported" } },
  });
  expect(f.actions).toEqual(["reserve", "claim", "admit", "settle"]);
});
