import { expect, test, vi } from "vitest";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import { createVerifiedSonarrSeriesAdditionTransport } from "./verified-sonarr-series-addition.js";
import {
  bindSeriesAdditionEvidence,
  type SeriesAdditionIntent,
  type SeriesAdditionEvidence,
} from "./sonarr-addition-contract.js";
const source = {
    kind: "Sonarr" as const,
    instanceId: "arr-11111111-2222-4333-8444-555555555555",
    storedBaseUrl: "https://series.lan:9443/arr/",
    addresses: ["10.8.4.2"],
  },
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const evidence: SeriesAdditionEvidence = {
  source: source.instanceId,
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
  source: source.instanceId,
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
};
type Options = Parameters<
  typeof createVerifiedSonarrSeriesAdditionTransport
>[0];
type Channel = Awaited<ReturnType<NonNullable<Options["connect"]>>>;
function fixture() {
  const key = Buffer.from("fictional-key"),
    admit = createArrPrivateTargetPolicy([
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
    status: 201,
    contentType: "application/json",
    body: Buffer.from(
      JSON.stringify({
        id: 81,
        tvdbId: 420,
        qualityProfileId: 2,
        rootFolderPath: "/fixture/series",
        monitored: false,
        title: "Synthetic series",
        seriesType: "anime",
        seasonFolder: true,
        monitorNewItems: "none",
        seasons: [
          { seasonNumber: 0, monitored: false },
          { seasonNumber: 1, monitored: false },
        ],
        tags: [4],
      }),
    ),
  };
  const dispatch = vi.fn<Channel["dispatch"]>(async () => response),
    close = vi.fn(),
    connect = vi.fn(async () => ({ peer, dispatch, close })),
    readKey = vi.fn(async () => key),
    canContinue = vi.fn(async () => true),
    permission = { signal: new AbortController().signal, canContinue };
  return {
    key,
    peer,
    response,
    dispatch,
    close,
    connect,
    readKey,
    canContinue,
    permission,
    transport: createVerifiedSonarrSeriesAdditionTransport({
      admit,
      connect,
      readKey,
    }),
  };
}
test("single pinned exact Sonarr POST with verified peer and no replay", async () => {
  const f = fixture(),
    bound = f.transport(source, f.permission);
  expect(
    await bound(
      { ...intent, source: "arr-22222222-2222-4333-8444-555555555555" },
      evidence,
    ),
  ).toEqual({ state: "unknown" });
  expect(
    await bound(intent, { ...evidence, folder: { id: 3, path: "/different" } }),
  ).toEqual({ state: "unknown" });
  expect(f.connect).not.toHaveBeenCalled();
  expect(await bound(intent, evidence)).toEqual({
    state: "accepted",
    nativeSeriesId: 81,
    tvdbId: 420,
    monitoring: "series-reported-unmonitored",
    episodes: "not-verified",
    searchRequested: false,
    download: "not-verified",
  });
  expect(f.dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "/arr/api/v3/series",
      authority: "series.lan:9443",
      command: {
        tvdbId: 420,
        title: "Synthetic series",
        qualityProfileId: 2,
        rootFolderPath: "/fixture/series",
        monitored: false,
        seriesType: "anime",
        seasonFolder: true,
        monitorNewItems: "none",
        seasons: [
          { seasonNumber: 0, monitored: false },
          { seasonNumber: 1, monitored: false },
        ],
        tags: [4],
        addOptions: {
          monitor: "none",
          searchForMissingEpisodes: false,
          searchForCutoffUnmetEpisodes: false,
        },
      },
    }),
    expect.any(AbortSignal),
  );
  expect(await bound(intent, evidence)).toEqual({ state: "unknown" });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(f.key.every((b) => b === 0)).toBe(true);
  expect(f.close).toHaveBeenCalled();
});
test("permission, address, TLS and ambiguous response failures never report accepted or resend", async () => {
  const denied = fixture();
  denied.canContinue.mockResolvedValueOnce(false);
  expect(
    await denied.transport(source, denied.permission)(intent, evidence),
  ).toEqual({ state: "unknown" });
  expect(denied.connect).not.toHaveBeenCalled();
  const bad = fixture();
  bad.peer.mockReturnValueOnce({
    address: "10.8.4.9",
    port: 9443,
    tls: { authorized: true, identity: "series.lan", protocol: "TLSv1.3" },
  });
  expect(await bad.transport(source, bad.permission)(intent, evidence)).toEqual(
    { state: "unknown" },
  );
  expect(bad.dispatch).not.toHaveBeenCalled();
  const transport = fixture();
  transport.dispatch.mockRejectedValueOnce(Error("lost reply"));
  const bound = transport.transport(source, transport.permission);
  expect(await bound(intent, evidence)).toEqual({ state: "unknown" });
  expect(await bound(intent, evidence)).toEqual({ state: "unknown" });
  expect(transport.dispatch).toHaveBeenCalledTimes(1);
  for (const response of [
    { status: 409 },
    { contentType: "text/html" },
    { body: Buffer.from("{}") },
    { body: Buffer.from("{broken") },
  ]) {
    const f = fixture();
    Object.assign(f.response, response);
    expect(await f.transport(source, f.permission)(intent, evidence)).toEqual({
      state: "unknown",
    });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
  }
});
test("revoked grants, invalid keys and peer changes fail closed at every admission boundary", async () => {
  for (const stage of [2, 3, 4]) {
    const f = fixture();
    for (let i = 1; i < stage; i++) f.canContinue.mockResolvedValueOnce(true);
    f.canContinue.mockResolvedValueOnce(false);
    expect(await f.transport(source, f.permission)(intent, evidence)).toEqual({
      state: "unknown",
    });
    expect(f.dispatch).toHaveBeenCalledTimes(stage === 4 ? 1 : 0);
    expect(f.close).toHaveBeenCalledOnce();
  }
  for (const key of [
    null,
    Buffer.alloc(0),
    Buffer.alloc(257, 65),
    Buffer.from("a b"),
  ]) {
    const f = fixture();
    const transport = createVerifiedSonarrSeriesAdditionTransport({
      admit: createArrPrivateTargetPolicy([
        {
          instanceId: source.instanceId,
          baseUrl: source.storedBaseUrl,
          addresses: source.addresses,
        },
      ]),
      connect: f.connect,
      readKey: async () => key,
    });
    expect(await transport(source, f.permission)(intent, evidence)).toEqual({
      state: "unknown",
    });
    expect(f.dispatch).not.toHaveBeenCalled();
    expect(key?.every((byte) => byte === 0) ?? true).toBe(true);
    expect(f.close).toHaveBeenCalledOnce();
  }
  const drift = fixture();
  drift.peer.mockReturnValueOnce(drift.peer()).mockReturnValueOnce({
    address: "10.8.4.99",
    port: 9443,
    tls: { authorized: true, identity: "series.lan", protocol: "TLSv1.3" },
  });
  expect(
    await drift.transport(source, drift.permission)(intent, evidence),
  ).toEqual({ state: "unknown" });
  expect(drift.dispatch).not.toHaveBeenCalled();
  expect(drift.key.every((byte) => byte === 0)).toBe(true);
  const aborted = fixture(),
    controller = new AbortController();
  controller.abort();
  expect(
    await aborted.transport(source, {
      ...aborted.permission,
      signal: controller.signal,
    })(intent, evidence),
  ).toEqual({ state: "unknown" });
  expect(aborted.connect).not.toHaveBeenCalled();
  const over = fixture();
  over.response.body = Buffer.alloc(262145, 65);
  expect(
    await over.transport(source, over.permission)(intent, evidence),
  ).toEqual({ state: "unknown" });
  expect(over.dispatch).toHaveBeenCalledOnce();
  const failed = fixture();
  failed.close.mockImplementationOnce(() => {
    throw Error("close failed");
  });
  expect(
    await failed.transport(source, failed.permission)(intent, evidence),
  ).toMatchObject({ state: "accepted" });
  expect(failed.key.every((byte) => byte === 0)).toBe(true);
  expect(() =>
    createVerifiedSonarrSeriesAdditionTransport({
      admit: createArrPrivateTargetPolicy([]),
      readKey: async () => null,
      timeoutMs: 0,
    }),
  ).toThrow("Invalid series addition timeout");
});
