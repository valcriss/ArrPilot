import { expect, test, vi } from "vitest";
import {
  createSeasonMonitoringPolicyCoordinator,
  type SeasonMonitoringPolicyReceipt,
} from "./season-monitoring-policy-coordinator.js";
import {
  bindSonarrSeasonMonitoringPolicy,
  expectedSonarrSeasonMonitoringPolicy,
} from "./sonarr-season-monitoring-policy-contract.js";
import { projectEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const binding = {
  source,
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const target = { source, tvdbId: 420, seriesId: 81 };
const row = {
  id: 81,
  tvdbId: 420,
  monitored: false,
  monitorNewItems: "none",
  qualityProfileId: 2,
  seriesType: "standard",
  seasonFolder: true,
  path: "/fixture/private",
  seasons: [
    { seasonNumber: 1, monitored: false },
    { seasonNumber: 0, monitored: false },
  ],
  tags: [],
};
const episodes = [
  {
    id: 12,
    seriesId: 81,
    tvdbId: 500,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: false,
    episodeFileId: 0,
  },
];
const evidence = projectEpisodeMonitoringEvidence(binding, row, episodes)!;
const after = projectEpisodeMonitoringEvidence(
  binding,
  {
    ...row,
    seasons: row.seasons.map((s) =>
      s.seasonNumber === 1 ? { ...s, monitored: true } : s,
    ),
  },
  episodes,
)!;
const base = {
  ...binding,
  ...target,
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  channel: "web",
  change: { seasonNumber: 1, monitored: true, includeSpecials: false },
  evidenceDigest: "0".repeat(64),
};
const intent = {
  ...base,
  evidenceDigest: bindSonarrSeasonMonitoringPolicy(base, evidence)!
    .evidenceDigest,
};
type Journal = Parameters<typeof createSeasonMonitoringPolicyCoordinator>[0];
const claimId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
function fixture() {
  const actions: string[] = [];
  const receipt: SeasonMonitoringPolicyReceipt = {
    operationId: intent.operationId,
    source,
    seriesId: 81,
    tvdbId: 420,
    channel: "web",
    seasonNumber: 1,
    beforeEnabled: false,
    enabled: true,
    state: "reserved",
    reason: "confirmed",
    createdAtMs: 100,
    updatedAtMs: 100,
    searchRequested: false,
    download: "not-verified",
  };
  const run = vi.fn<Journal["runArrSeasonMonitoringPolicyLedger"]>(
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
      .fn<Parameters<typeof createSeasonMonitoringPolicyCoordinator>[3]>()
      .mockResolvedValueOnce(evidence)
      .mockResolvedValueOnce(evidence)
      .mockResolvedValue(after),
    put = vi.fn<Parameters<typeof createSeasonMonitoringPolicyCoordinator>[4]>(
      async () => ({
        state: "reported",
        seriesId: 81,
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
    execute: createSeasonMonitoringPolicyCoordinator(
      { runArrSeasonMonitoringPolicyLedger: run },
      confirm,
      allowed,
      read,
      put,
      () => 123,
    ),
  };
}
test("confirmation then two identical fresh snapshots, admission, single exact POST, independent observation", async () => {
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
    receipt: { ...bad.receipt, seriesId: 99 },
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
    else
      f.put.mockResolvedValueOnce({
        state: "reported",
        seriesId: 99,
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

test("special season flag journal binds independent axis without activation and rejects crossed receipt", async () => {
  const f = fixture();
  const draft = {
    ...base,
    change: { seasonNumber: 0, monitored: true, includeSpecials: true },
  };
  const i = {
    ...draft,
    evidenceDigest: bindSonarrSeasonMonitoringPolicy(draft, evidence)!
      .evidenceDigest,
  };
  f.run.mockResolvedValueOnce({
    state: "reserved",
    receipt: { ...f.receipt, seasonNumber: 1 },
  });
  expect(await f.execute("owner", new Uint8Array(32), i)).toEqual({
    state: "needs-reconciliation",
  });
  expect(f.put).not.toHaveBeenCalled();
  expect(f.run).toHaveBeenCalledWith(
    "owner",
    "reserve",
    expect.objectContaining({ intent: i, beforeEnabled: false }),
    expect.any(Uint8Array),
  );
});

test("journal conflict, claim and admission failures never emit", async () => {
  for (const state of [
    "conflict",
    "denied",
    "invalid",
    "unavailable",
  ] as const) {
    const f = fixture();
    f.run.mockResolvedValueOnce({ state });
    expect(await f.execute("owner", new Uint8Array(32), intent)).toMatchObject({
      state: "journal-result",
      result: { state },
    });
    expect(f.put).not.toHaveBeenCalled();
  }
  const f = fixture();
  f.run.mockResolvedValueOnce({ state: "admitted" });
  expect(await f.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "needs-reconciliation",
  });
  expect(f.put).not.toHaveBeenCalled();
  const g = fixture();
  g.run
    .mockResolvedValueOnce({ state: "reserved", receipt: g.receipt })
    .mockResolvedValueOnce({ state: "conflict" });
  expect(await g.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "needs-reconciliation",
  });
  expect(g.put).not.toHaveBeenCalled();
  const h = fixture();
  h.run
    .mockResolvedValueOnce({ state: "reserved", receipt: h.receipt })
    .mockResolvedValueOnce({
      state: "claimed",
      claimId,
      receipt: { ...h.receipt, state: "dispatching" },
    })
    .mockResolvedValueOnce({ state: "denied" });
  expect(await h.execute("owner", new Uint8Array(32), intent)).toMatchObject({
    result: { receipt: { state: "outcome-unknown" } },
  });
  expect(h.put).not.toHaveBeenCalled();
});
test("strong confirmation and independent observation enforce stale inverse and revoked permission", async () => {
  const denied = fixture();
  expect(await denied.execute("owner", new Uint8Array(31), intent)).toEqual({
    state: "not-submitted",
  });
  expect(await denied.execute("", new Uint8Array(32), intent)).toEqual({
    state: "not-submitted",
  });
  expect(
    await denied.execute("owner", new Uint8Array(32), {
      ...intent,
      change: {
        seasonNumber: 1,
        monitored: true,
        includeSpecials: false,
        monitorNewItems: "all",
      },
    }),
  ).toEqual({ state: "not-submitted" });
  expect(denied.run).not.toHaveBeenCalled();
  denied.allowed.mockRejectedValueOnce(Error("revoked"));
  expect(await denied.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "not-submitted",
  });
  expect(denied.put).not.toHaveBeenCalled();
  const unreadable = fixture();
  unreadable.read.mockReset().mockRejectedValueOnce(Error("unavailable"));
  expect(await unreadable.execute("owner", new Uint8Array(32), intent)).toEqual(
    { state: "not-submitted" },
  );
  expect(unreadable.run).not.toHaveBeenCalled();
  const f = fixture(),
    inverse = createSeasonMonitoringPolicyCoordinator(
      { runArrSeasonMonitoringPolicyLedger: f.run },
      f.confirm,
      f.allowed,
      f.read,
      f.put,
      () => 123,
      {
        originalOperationId: "44444444-4444-4444-8444-444444444444",
        currentObservationDigest: "f".repeat(64),
      },
    );
  expect(await inverse("owner", new Uint8Array(32), intent)).toEqual({
    state: "not-submitted",
  });
  expect(f.run).not.toHaveBeenCalled();
  const lost = fixture();
  lost.run.mockImplementation(async (_a, action) => {
    if (action === "reserve")
      return { state: "reserved", receipt: lost.receipt };
    if (action === "claim")
      return {
        state: "claimed",
        claimId,
        receipt: { ...lost.receipt, state: "dispatching" },
      };
    if (action === "admit") {
      lost.allowed.mockResolvedValue(false);
      return { state: "admitted" };
    }
    if (action === "settle")
      return {
        state: "recorded",
        receipt: { ...lost.receipt, state: "outcome-unknown" },
      };
    return { state: "denied" };
  });
  expect(await lost.execute("owner", new Uint8Array(32), intent)).toMatchObject(
    { result: { receipt: { state: "outcome-unknown" } } },
  );
  expect(lost.put).not.toHaveBeenCalled();
});
test("malformed or unavailable settlement and failed independent reconciliation stay unconfirmed", async () => {
  const f = fixture();
  f.run.mockImplementation(async (_a, action) => {
    if (action === "reserve") return { state: "reserved", receipt: f.receipt };
    if (action === "claim")
      return {
        state: "claimed",
        claimId,
        receipt: { ...f.receipt, state: "dispatching" },
      };
    if (action === "admit") return { state: "admitted" };
    if (action === "settle") throw Error("ledger unavailable");
    return { state: "denied" };
  });
  expect(await f.execute("owner", new Uint8Array(32), intent)).toEqual({
    state: "needs-reconciliation",
  });
  expect(f.put).toHaveBeenCalledOnce();
  const g = fixture();
  g.run.mockImplementation(async (_a, action) => {
    if (action === "reserve") return { state: "reserved", receipt: g.receipt };
    if (action === "claim")
      return {
        state: "claimed",
        claimId,
        receipt: { ...g.receipt, state: "dispatching" },
      };
    if (action === "admit") return { state: "admitted" };
    if (action === "settle")
      return {
        state: "recorded",
        receipt: { ...g.receipt, state: "reported" },
      };
    return {
      state: "recorded",
      receipt: { ...g.receipt, seriesId: 999, state: "change-observed" },
    };
  });
  expect(await g.execute("owner", new Uint8Array(32), intent)).toMatchObject({
    result: { receipt: { state: "reported" } },
  });
  expect(g.put).toHaveBeenCalledOnce();
});

test("explicit special season flag and a fresh linked season inverse observe independently without changing the other axis", async () => {
  const future = fixture(),
    draft = {
      ...base,
      change: { seasonNumber: 0, monitored: true, includeSpecials: true },
    };
  const i = {
    ...draft,
    evidenceDigest: bindSonarrSeasonMonitoringPolicy(draft, evidence)!
      .evidenceDigest,
  };
  const next = projectEpisodeMonitoringEvidence(
    binding,
    {
      ...row,
      seasons: row.seasons.map((s) =>
        s.seasonNumber === 0 ? { ...s, monitored: true } : s,
      ),
    },
    episodes,
  )!;
  future.read
    .mockReset()
    .mockResolvedValueOnce(evidence)
    .mockResolvedValueOnce(evidence)
    .mockResolvedValue(next);
  const receipt = { ...future.receipt, seasonNumber: 0 as const };
  future.run.mockImplementation(async (_a, action) => {
    if (action === "reserve") return { state: "reserved", receipt };
    if (action === "claim")
      return {
        state: "claimed",
        claimId,
        receipt: { ...receipt, state: "dispatching" },
      };
    if (action === "admit") return { state: "admitted" };
    if (action === "settle")
      return { state: "recorded", receipt: { ...receipt, state: "reported" } };
    return {
      state: "recorded",
      receipt: { ...receipt, state: "change-observed" },
    };
  });
  expect(await future.execute("owner", new Uint8Array(32), i)).toMatchObject({
    result: {
      receipt: { seasonNumber: 0, state: "change-observed" },
    },
  });
  expect(next.series.monitored).toBe(false);
  expect(future.put).toHaveBeenCalledOnce();
  const f = fixture(),
    undo = {
      originalOperationId: intent.operationId,
      currentObservationDigest: expectedSonarrSeasonMonitoringPolicy(
        intent,
        evidence,
      )!,
    };
  const d = {
    ...base,
    operationId: "44444444-4444-4444-8444-444444444444",
    change: { seasonNumber: 1, monitored: false, includeSpecials: false },
  };
  const inverse = {
    ...d,
    evidenceDigest: bindSonarrSeasonMonitoringPolicy(d, after)!.evidenceDigest,
  };
  const r = {
    ...f.receipt,
    operationId: inverse.operationId,
    beforeEnabled: true,
    enabled: false,
  };
  f.read
    .mockReset()
    .mockResolvedValueOnce(after)
    .mockResolvedValueOnce(after)
    .mockResolvedValue(evidence);
  f.run.mockImplementation(async (_a, action) => {
    if (action === "reserve") return { state: "reserved", receipt: r };
    if (action === "claim")
      return {
        state: "claimed",
        claimId,
        receipt: { ...r, state: "dispatching" },
      };
    if (action === "admit") return { state: "admitted" };
    if (action === "settle")
      return { state: "recorded", receipt: { ...r, state: "reported" } };
    return { state: "recorded", receipt: { ...r, state: "change-observed" } };
  });
  const execute = createSeasonMonitoringPolicyCoordinator(
    { runArrSeasonMonitoringPolicyLedger: f.run },
    f.confirm,
    f.allowed,
    f.read,
    f.put,
    () => 123,
    undo,
  );
  expect(await execute("owner", new Uint8Array(32), inverse)).toMatchObject({
    result: {
      receipt: {
        beforeEnabled: true,
        enabled: false,
        state: "change-observed",
      },
    },
  });
  expect(f.run).toHaveBeenCalledWith(
    "owner",
    "reserve",
    expect.objectContaining({ undo }),
    expect.any(Uint8Array),
  );
  expect(f.put).toHaveBeenCalledOnce();
});
