import { expect, test, vi } from "vitest";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import { createVerifiedSonarrSeasonMonitoringPolicyTransport } from "./verified-sonarr-season-monitoring-policy.js";
import { bindSonarrSeasonMonitoringPolicy } from "./sonarr-season-monitoring-policy-contract.js";
import { projectEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
const source = {
  kind: "Sonarr" as const,
  instanceId: "arr-11111111-2222-4333-8444-555555555555",
  storedBaseUrl: "https://series.lan:9443/arr/",
  addresses: ["10.8.4.2"],
};
const binding = {
  source: source.instanceId,
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
const series = {
  id: 81,
  tvdbId: 420,
  monitored: false,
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
const base = {
  ...binding,
  channel: "web",
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  seriesId: 81,
  tvdbId: 420,
  change: { seasonNumber: 1, monitored: true, includeSpecials: false },
  evidenceDigest: "0".repeat(64),
};
const intent = {
  ...base,
  evidenceDigest: bindSonarrSeasonMonitoringPolicy(base, evidence)!
    .evidenceDigest,
};
type Options = Parameters<
  typeof createVerifiedSonarrSeasonMonitoringPolicyTransport
>[0];
type Channel = Awaited<ReturnType<NonNullable<Options["connect"]>>>;
function fixture() {
  const key = Buffer.from("fictional-key");
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: source.instanceId,
      baseUrl: source.storedBaseUrl,
      addresses: source.addresses,
    },
  ]);
  const peer = vi.fn(() => ({
    address: "10.8.4.2",
    port: 9443,
    tls: { authorized: true, identity: "series.lan", protocol: "TLSv1.3" },
  }));
  const response = {
    status: 202,
    contentType: "application/json",
    body: Buffer.from("{}"),
  };
  const dispatch = vi.fn<Channel["dispatch"]>(async () => response),
    close = vi.fn(),
    connect = vi.fn(async () => ({ peer, dispatch, close }));
  const readKey = vi.fn(async () => key),
    canContinue = vi.fn(async () => true),
    permission = { signal: new AbortController().signal, canContinue };
  return {
    key,
    admit,
    peer,
    response,
    dispatch,
    close,
    connect,
    readKey,
    canContinue,
    permission,
    transport: createVerifiedSonarrSeasonMonitoringPolicyTransport({
      admit,
      connect,
      readKey,
    }),
  };
}
test("single pinned exact season policy POST, reported only, no search or retry", async () => {
  const f = fixture(),
    send = f.transport(source, f.permission);
  expect(
    await send(
      { ...intent, source: "arr-22222222-2222-4333-8444-555555555555" },
      evidence,
    ),
  ).toEqual({ state: "unknown" });
  expect(
    await send({ ...intent, evidenceDigest: "0".repeat(64) }, evidence),
  ).toEqual({ state: "unknown" });
  expect(
    await send(intent, {
      ...evidence,
      series: { ...evidence.series, monitored: true },
    }),
  ).toEqual({ state: "unknown" });
  expect(f.connect).not.toHaveBeenCalled();
  expect(await send(intent, evidence)).toEqual({
    state: "reported",
    seriesId: 81,
  });
  expect(f.dispatch).toHaveBeenCalledExactlyOnceWith(
    {
      authority: "series.lan:9443",
      path: "/arr/api/v3/seasonpass",
      apiKey: "fictional-key",
      command: {
        series: [{ id: 81, seasons: [{ seasonNumber: 1, monitored: true }] }],
      },
    },
    expect.any(AbortSignal),
  );
  expect(await send(intent, evidence)).toEqual({ state: "unknown" });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(f.key.every((b) => b === 0)).toBe(true);
  expect(f.close).toHaveBeenCalledOnce();
});
test("permission, TLS failure and uncertain response never report a change or resend", async () => {
  for (const stage of [1, 2, 3, 4]) {
    const f = fixture();
    for (let i = 1; i < stage; i++) f.canContinue.mockResolvedValueOnce(true);
    f.canContinue.mockResolvedValueOnce(false);
    const send = f.transport(source, f.permission);
    expect(await send(intent, evidence)).toEqual({ state: "unknown" });
    expect(await send(intent, evidence)).toEqual({ state: "unknown" });
    expect(f.dispatch).toHaveBeenCalledTimes(stage === 4 ? 1 : 0);
  }
  const bad = fixture();
  bad.peer.mockReturnValue({
    address: "10.8.4.9",
    port: 9443,
    tls: { authorized: true, identity: "series.lan", protocol: "TLSv1.3" },
  });
  expect(await bad.transport(source, bad.permission)(intent, evidence)).toEqual(
    { state: "unknown" },
  );
  expect(bad.readKey).not.toHaveBeenCalled();
  const lost = fixture();
  lost.dispatch.mockRejectedValueOnce(Error("lost response"));
  const send = lost.transport(source, lost.permission);
  expect(await send(intent, evidence)).toEqual({ state: "unknown" });
  expect(await send(intent, evidence)).toEqual({ state: "unknown" });
  expect(lost.dispatch).toHaveBeenCalledOnce();
  for (const override of [
    { status: 200 },
    { contentType: "text/html" },
    { body: Buffer.from('{"id":81}') },
    { body: Buffer.from("{broken") },
  ]) {
    const f = fixture();
    Object.assign(f.response, override);
    expect(await f.transport(source, f.permission)(intent, evidence)).toEqual({
      state: "unknown",
    });
    expect(f.dispatch).toHaveBeenCalledOnce();
  }
});
test("no-change never opens a channel, invalid key cannot dispatch, admission snapshot is independent of caller mutations", async () => {
  const f = fixture(),
    noChangeEvidence = projectEpisodeMonitoringEvidence(
      binding,
      { ...series, seasons: [{ seasonNumber: 1, monitored: true }] },
      [episode],
    )!;
  const noChangeIntent = {
    ...base,
    evidenceDigest: bindSonarrSeasonMonitoringPolicy(base, noChangeEvidence)!
      .evidenceDigest,
  };
  expect(
    await f.transport(source, f.permission)(noChangeIntent, noChangeEvidence),
  ).toEqual({ state: "unknown" });
  expect(f.connect).not.toHaveBeenCalled();
  for (const key of [
    null,
    Buffer.alloc(0),
    Buffer.alloc(257, 65),
    Buffer.from("a b"),
  ]) {
    const f = fixture();
    expect(
      await createVerifiedSonarrSeasonMonitoringPolicyTransport({
        ...f,
        readKey: async () => key,
      })(source, f.permission)(intent, evidence),
    ).toEqual({ state: "unknown" });
    expect(f.dispatch).not.toHaveBeenCalled();
  }
  const copy = structuredClone(intent),
    snapshot = structuredClone(evidence),
    safe = fixture();
  safe.canContinue.mockImplementationOnce(async () => {
    copy.seriesId = 99;
    snapshot.episodes[0]!.id = 99;
    return true;
  });
  expect(await safe.transport(source, safe.permission)(copy, snapshot)).toEqual(
    { state: "reported", seriesId: 81 },
  );
});
