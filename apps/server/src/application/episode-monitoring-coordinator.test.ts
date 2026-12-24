import { expect, test, vi } from "vitest";
import type { EpisodeMonitoringReceipt } from "@arrpilot/database";
import { createEpisodeMonitoringCoordinator } from "./episode-monitoring-coordinator.js";
import {
  bindEpisodeMonitoringEvidence,
  projectEpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const binding = {
  source,
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const series = {
  id: 81,
  tvdbId: 420,
  monitored: true,
  monitorNewItems: "none",
  qualityProfileId: 2,
  seriesType: "standard",
  seasonFolder: true,
  path: "/fixture/series",
  seasons: [{ seasonNumber: 1, monitored: false }],
  tags: [],
};
const episode = {
  id: 12,
  tvdbId: 102,
  seriesId: 81,
  seasonNumber: 1,
  episodeNumber: 1,
  monitored: false,
  hasFile: false,
  episodeFileId: 0,
};
const evidence = projectEpisodeMonitoringEvidence(binding, series, [episode])!;
const after = projectEpisodeMonitoringEvidence(binding, series, [
  { ...episode, monitored: true },
])!;
const base = {
  ...binding,
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  channel: "web",
  seriesId: 81,
  tvdbId: 420,
  operation: "add-only",
  includeSpecials: false,
  targets: [{ id: 12, tvdbId: 102, seasonNumber: 1, episodeNumber: 1 }],
  evidenceDigest: "0".repeat(64),
};
const intent = {
  ...base,
  evidenceDigest: bindEpisodeMonitoringEvidence(base, evidence)!.hash,
};
type Journal = Parameters<typeof createEpisodeMonitoringCoordinator>[0];
const claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
function fixture() {
  const actions: string[] = [];
  const receipt: EpisodeMonitoringReceipt = {
    operationId: intent.operationId,
    source,
    seriesId: 81,
    tvdbId: 420,
    operation: "add-only",
    targets: intent.targets,
    changedIds: [12],
    state: "reserved",
    reason: "confirmed",
    createdAtMs: 100,
    updatedAtMs: 100,
    searchRequested: false,
    seriesActivationRequested: false,
  };
  const run = vi.fn<Journal["runArrEpisodeMonitoringLedger"]>(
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
      .fn<Parameters<typeof createEpisodeMonitoringCoordinator>[3]>()
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce(evidence)
      .mockResolvedValue(after),
    put = vi.fn<Parameters<typeof createEpisodeMonitoringCoordinator>[4]>(
      async () => ({ state: "reported", episodeIds: [12] }),
    );
  return {
    actions,
    run,
    confirm,
    allowed,
    read,
    put,
    receipt,
    execute: createEpisodeMonitoringCoordinator(
      { runArrEpisodeMonitoringLedger: run },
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
    receipt: { ...bad.receipt, changedIds: [99] },
  });
  expect(await bad.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "needs-reconciliation",
  });
  expect(bad.put).not.toHaveBeenCalled();
});
test("lost response and wrong native identity remain unknown; positive 202 without exact observation only reported", async () => {
  for (const mode of ["lost", "wrong"]) {
    const f = fixture();
    if (mode === "lost") f.put.mockRejectedValueOnce(Error("response lost"));
    else f.put.mockResolvedValueOnce({ state: "reported", episodeIds: [99] });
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

test("mode child sends exact immutable decision fence in reserve, claim, admit and settles only its own observed target", async () => {
  const f = fixture();
  const { createHash } = await import("node:crypto");
  const modeStep = {
    reviewId: "cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa",
    step: 1 as const,
    decisionDigest: "c".repeat(64),
    beforeObservationDigest: createHash("sha256")
      .update(JSON.stringify(evidence))
      .digest("hex"),
    priorOperationId: null,
  };
  const exec = createEpisodeMonitoringCoordinator(
    { runArrEpisodeMonitoringLedger: f.run },
    f.confirm,
    f.allowed,
    f.read,
    f.put,
    () => 123,
    undefined,
    modeStep,
  );
  expect(await exec("owner", new Uint8Array(32), intent)).toMatchObject({
    state: "journal-result",
    result: { receipt: { state: "change-observed" } },
  });
  expect(f.run.mock.calls.find(([, a]) => a === "reserve")?.[2]).toMatchObject({
    modeStep,
  });
  expect(f.run.mock.calls.find(([, a]) => a === "claim")?.[2]).toMatchObject({
    modeStep,
  });
  expect(f.run.mock.calls.find(([, a]) => a === "admit")?.[2]).toMatchObject({
    plan: { modeStep },
  });
});
