import { expect, test, vi } from "vitest";
import type { EpisodeMonitoringReceipt } from "@arrpilot/database";
import { createEpisodeMonitoringCoordinator } from "./episode-monitoring-coordinator.js";
import {
  projectSonarrEpisodeModeEvidence,
  prepareSonarrEpisodeModePlan,
} from "./sonarr-episode-mode-plan.js";
import {
  executeReviewedSonarrEpisodeMode,
  sonarrModeChildId,
} from "./sonarr-episode-mode-execution.js";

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
  seasons: [{ seasonNumber: 1, monitored: true }],
  tags: [],
};
const initial = [
  {
    id: 12,
    tvdbId: 101,
    seriesId: 81,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: false,
    episodeFileId: 0,
    airDateUtc: "2026-01-01T00:00:00Z",
  },
  {
    id: 13,
    tvdbId: 102,
    seriesId: 81,
    seasonNumber: 1,
    episodeNumber: 2,
    monitored: false,
    hasFile: true,
    episodeFileId: 21,
    airDateUtc: "2026-01-02T00:00:00Z",
  },
];
const base = {
  ...binding,
  seriesId: 81,
  tvdbId: 420,
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  channel: "web",
  strategy: "replacement",
  includeSpecials: false,
  asOfMs: Date.parse("2026-12-24T00:00:00Z"),
  mode: { kind: "existing-file" },
  decisionFence: "e".repeat(64),
  planDigest: "0".repeat(64),
};
type Journal = Parameters<typeof createEpisodeMonitoringCoordinator>[0];
function fixture({
  lost = false,
  dateDrift = false,
  secondRefused = false,
} = {}) {
  const rows = initial.map((r) => ({ ...r }));
  const read = vi.fn(async () =>
    projectSonarrEpisodeModeEvidence(binding, series, rows),
  );
  const planned = prepareSonarrEpisodeModePlan(
    base,
    projectSonarrEpisodeModeEvidence(binding, series, rows),
  );
  if (planned.state !== "ready") throw Error("fixture");
  const mode = { ...base, planDigest: planned.planDigest };
  let receipt: EpisodeMonitoringReceipt | undefined;
  const run = vi.fn<Journal["runArrEpisodeMonitoringLedger"]>(
    async (_actor, action, raw) => {
      if (action === "reserve") {
        const p = raw as {
          intent: {
            operationId: string;
            operation: "add-only" | "remove-only";
            targets: EpisodeMonitoringReceipt["targets"];
          };
          changedIds: number[];
          modeStep: { step: number };
        };
        if (secondRefused && p.modeStep.step === 2) return { state: "denied" };
        receipt = {
          operationId: p.intent.operationId,
          source,
          seriesId: 81,
          tvdbId: 420,
          operation: p.intent.operation,
          targets: p.intent.targets,
          changedIds: p.changedIds,
          state: "reserved",
          reason: "fixture",
          createdAtMs: 1000,
          updatedAtMs: 1001,
          searchRequested: false,
          seriesActivationRequested: false,
        };
        return { state: "reserved", receipt };
      }
      if (!receipt) return { state: "denied" };
      if (action === "claim")
        return {
          state: "claimed",
          claimId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          receipt: { ...receipt, state: "dispatching" },
        };
      if (action === "admit") return { state: "admitted" };
      if (action === "settle")
        return {
          state: "recorded",
          receipt: {
            ...receipt,
            state:
              (raw as { outcome: string }).outcome === "reported"
                ? "reported"
                : "outcome-unknown",
          },
        };
      if (action === "reconcile") {
        if (dateDrift && receipt.operation === "remove-only")
          rows[1]!.airDateUtc = "2026-01-03T00:00:00Z";
        return {
          state: "recorded",
          receipt: { ...receipt, state: "change-observed" },
        };
      }
      return { state: "denied" };
    },
  );
  const put = vi.fn<Parameters<typeof createEpisodeMonitoringCoordinator>[4]>(
    async (i) => {
      const ids = i.targets.map((t) => t.id);
      for (const r of rows)
        if (ids.includes(r.id)) r.monitored = i.operation === "add-only";
      if (lost && i.operation === "remove-only") return { state: "unknown" };
      return { state: "reported", episodeIds: ids };
    },
  );
  const authorized = vi.fn(async () => true),
    fence = vi.fn(async () => mode.decisionFence);
  return {
    mode,
    rows,
    run,
    read,
    put,
    authorized,
    fence,
    execute: () =>
      executeReviewedSonarrEpisodeMode(
        { runArrEpisodeMonitoringLedger: run },
        "owner",
        new Uint8Array(32),
        mode,
        authorized,
        read,
        fence,
        put,
        () => 123,
      ),
  };
}
test("replacement is non-atomic, exact and ordered with distinct durable child IDs and prior observed binding", async () => {
  const f = fixture(),
    result = await f.execute();
  expect(result).toMatchObject({
    state: "mode-execution",
    atomic: false,
    finalObservation: "matched",
    searchRequested: false,
    steps: [
      { operation: "remove-only", outcome: "change-observed" },
      { operation: "add-only", outcome: "change-observed" },
    ],
  });
  expect(f.rows.map((x) => x.monitored)).toEqual([false, true]);
  const reserves = f.run.mock.calls.filter(([, a]) => a === "reserve");
  expect(reserves[0]![2]).toMatchObject({
    modeStep: {
      step: 1,
      priorOperationId: null,
      decisionDigest: f.mode.decisionFence,
    },
  });
  expect(reserves[1]![2]).toMatchObject({
    modeStep: {
      step: 2,
      priorOperationId: sonarrModeChildId(
        f.mode.operationId,
        f.mode.planDigest,
        0,
      ),
    },
  });
  expect(sonarrModeChildId(f.mode.operationId, f.mode.planDigest, 0)).not.toBe(
    sonarrModeChildId(f.mode.operationId, f.mode.planDigest, 1),
  );
  expect(f.put).toHaveBeenCalledTimes(2);
});
test("lost first response, changed UTC metadata or later fence refusal stop the replacement without replay", async () => {
  for (const opt of [
    { lost: true },
    { dateDrift: true },
    { secondRefused: true },
  ]) {
    const f = fixture(opt);
    expect(await f.execute()).toMatchObject({
      state: "mode-execution",
      steps: [
        {},
        {
          outcome: opt.secondRefused ? "not-submitted" : "not-attempted",
        },
      ],
    });
    expect(f.put).toHaveBeenCalledTimes(1);
    expect(f.rows.map((x) => x.monitored)).toEqual([false, false]);
  }
});
test("changed initial decision fence denies a stale mode review before any intent or write", async () => {
  const f = fixture();
  f.fence.mockResolvedValueOnce("f".repeat(64));
  expect(await f.execute()).toEqual({ state: "not-submitted" });
  expect(f.run).not.toHaveBeenCalled();
  expect(f.put).not.toHaveBeenCalled();
});
