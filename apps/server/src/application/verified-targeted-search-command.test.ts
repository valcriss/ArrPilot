import { expect, test, vi } from "vitest";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createVerifiedTargetedSearchTransport,
  projectTargetedSearchAcceptance,
} from "./verified-targeted-search-command.js";
import { createCommandLedgerCoordinator } from "./command-ledger-coordinator.js";
import type { CommandReceipt } from "@arrpilot/database";

const source = {
  kind: "Radarr" as const,
  instanceId: "films",
  storedBaseUrl: "https://films.lan:9443/arr/",
  addresses: ["10.8.4.2"],
};
const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const episode = {
  kind: "episode" as const,
  seriesId: 8,
  episodeId: 91,
  seasonNumber: 1,
  episodeNumber: 2,
};
const operationId = "f6f5f4f3-a2a1-4b04-8712-010203040506";
const q = {
  sourceId: source.instanceId,
  operationId,
  operation: "targeted-search" as const,
  channel: "mcp" as const,
  target,
};
const now = Date.now();
const raw = {
  id: 71,
  name: "MoviesSearch",
  body: { movieIds: [8] },
  queued: new Date(now).toISOString(),
  status: "queued",
  message: "private data",
};
type Options = Parameters<typeof createVerifiedTargetedSearchTransport>[0];
type Channel = Awaited<ReturnType<NonNullable<Options["connect"]>>>;
function fixture() {
  const key = Buffer.from("fictional-key"),
    events: string[] = [];
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: source.instanceId,
      baseUrl: source.storedBaseUrl,
      addresses: source.addresses,
    },
  ]);
  const peer = vi.fn(() => {
    events.push("peer");
    return {
      address: source.addresses[0],
      port: 9443,
      tls: { authorized: true, identity: "films.lan", protocol: "TLSv1.3" },
    };
  });
  const response = {
    status: 201,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(raw)),
  };
  const dispatch = vi.fn<Channel["dispatch"]>(async () => {
    events.push("dispatch");
    return response;
  });
  const close = vi.fn(() => {
    events.push("close");
  });
  const connect = vi.fn(async () => {
    events.push("connect");
    return { peer, dispatch, close };
  });
  const readKey = vi.fn(async () => {
    events.push("key");
    return key;
  });
  const canContinue = vi.fn(async () => true);
  const permission = { signal: new AbortController().signal, canContinue };
  const transport = createVerifiedTargetedSearchTransport({
    admit,
    connect,
    readKey,
  });
  return {
    key,
    events,
    admit,
    peer,
    response,
    dispatch,
    close,
    connect,
    readKey,
    canContinue,
    permission,
    transport,
  };
}
test("exact native acceptance never treats wrong identity, timestamp, or raw result as success", () => {
  expect(projectTargetedSearchAcceptance(target, raw, now, now)).toEqual({
    status: "accepted",
    nativeCommandId: 71,
  });
  expect(
    projectTargetedSearchAcceptance(
      episode,
      { ...raw, name: "EpisodeSearch", body: { episodeIds: [91] } },
      now,
      now,
    ),
  ).toEqual({ status: "accepted", nativeCommandId: 71 });
  for (const candidate of [
    { ...raw, id: 0 },
    { ...raw, name: "EpisodeSearch" },
    { ...raw, body: { movieIds: [9] } },
    { ...raw, body: { movieIds: [8, 9] } },
    { ...raw, body: { movieIds: [8], episodeIds: [91] } },
    { ...raw, queued: new Date(now - 121000).toISOString() },
    { ...raw, queued: new Date(now + 121000).toISOString() },
    { ...raw, status: "unknown" },
    null,
  ])
    expect(
      projectTargetedSearchAcceptance(target, candidate, now, now),
    ).toEqual({ status: "unknown" });
});
test("only pinned HTTPS source, exact target type, operation and current permission reach the singleton transport", async () => {
  const f = fixture();
  const bound = f.transport(source, f.permission);
  for (const input of [
    { ...q, sourceId: "other" },
    { ...q, operation: "release-grab" },
    { ...q, target: episode },
    { ...q, target: { ...target, rawGuid: "not allowed" } },
    { ...q, operationId: "unknown" },
  ])
    expect(await bound(input)).toEqual({ status: "unknown" });
  expect(
    await f.transport({ ...source, addresses: ["10.8.4.99"] }, f.permission)(q),
  ).toEqual({ status: "unknown" });
  expect(
    await f.transport(
      { ...source, storedBaseUrl: "http://films.lan/arr/" },
      f.permission,
    )(q),
  ).toEqual({ status: "unknown" });
  expect(f.connect).not.toHaveBeenCalled();
  f.canContinue.mockResolvedValueOnce(false);
  expect(await bound(q)).toEqual({ status: "unknown" });
  expect(f.connect).not.toHaveBeenCalled();
  expect(await bound(q)).toEqual({ status: "accepted", nativeCommandId: 71 });
  expect(f.events).toEqual([
    "connect",
    "peer",
    "key",
    "peer",
    "dispatch",
    "close",
  ]);
  expect(f.dispatch).toHaveBeenCalledExactlyOnceWith(
    {
      authority: "films.lan:9443",
      path: "/arr/api/v3/command",
      apiKey: "fictional-key",
      command: { name: "MoviesSearch", movieIds: [8] },
    },
    expect.any(AbortSignal),
  );
  expect(f.key.every((b) => b === 0)).toBe(true);
});
test("peer mismatch and scope revocation before key or sending fail closed; uncertain native response is never retried", async () => {
  const badPeer = fixture();
  badPeer.peer.mockReturnValueOnce({
    address: "10.8.4.99",
    port: 9443,
    tls: { authorized: true, identity: "films.lan", protocol: "TLSv1.3" },
  });
  expect(await badPeer.transport(source, badPeer.permission)(q)).toEqual({
    status: "unknown",
  });
  expect(badPeer.readKey).not.toHaveBeenCalled();
  expect(badPeer.dispatch).not.toHaveBeenCalled();
  expect(badPeer.close).toHaveBeenCalledTimes(1);
  const revoke = fixture();
  revoke.canContinue
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  expect(await revoke.transport(source, revoke.permission)(q)).toEqual({
    status: "unknown",
  });
  expect(revoke.readKey).toHaveBeenCalledTimes(1);
  expect(revoke.dispatch).not.toHaveBeenCalled();
  expect(revoke.key.every((b) => b === 0)).toBe(true);
  for (const response of [
    {
      status: 302,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(raw)),
    },
    {
      status: 201,
      contentType: "text/html",
      body: Buffer.from(JSON.stringify(raw)),
    },
    { status: 201, contentType: "application/json", body: Buffer.from("bad") },
    { status: 201, contentType: "application/json", body: Buffer.alloc(65537) },
    {
      status: 201,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify({ ...raw, body: { movieIds: [9] } })),
    },
  ]) {
    const f = fixture();
    f.dispatch.mockResolvedValueOnce(response);
    expect(await f.transport(source, f.permission)(q)).toEqual({
      status: "unknown",
    });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    expect(f.key.every((b) => b === 0)).toBe(true);
  }
  const after = fixture();
  after.canContinue
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  expect(await after.transport(source, after.permission)(q)).toEqual({
    status: "unknown",
  });
  expect(after.dispatch).toHaveBeenCalledTimes(1);
});
test("coordinator only forwards durable admitted intent to dedicated adapter; repeated command ID does not dispatch", async () => {
  const f = fixture(),
    t = new Date(now).toISOString();
  const receipt: CommandReceipt = {
    ...q,
    state: "reserved",
    reason: "confirmed-intent",
    createdAt: t,
    updatedAt: t,
    dispatchAdmittedAt: null,
    nativeCommandId: null,
    transfer: "not-checked",
    file: "not-checked",
    events: [],
  };
  const accepted = {
    ...receipt,
    state: "accepted" as const,
    nativeCommandId: 71,
  };
  const journal = {
    runArrCommandLedger: vi
      .fn()
      .mockResolvedValueOnce({ state: "recorded", receipt })
      .mockResolvedValueOnce({
        state: "claimed",
        claimId: "fixture-claim",
        receipt: { ...receipt, state: "dispatching" },
      })
      .mockResolvedValueOnce({ state: "admitted" })
      .mockResolvedValueOnce({ state: "recorded", receipt: accepted })
      .mockResolvedValue({ state: "replayed", receipt: accepted }),
  };
  const attempt = createCommandLedgerCoordinator(
    journal,
    async () => true,
    f.transport(source, f.permission),
  );
  expect(await attempt("user", q)).toMatchObject({
    state: "journal-result",
    result: {
      state: "recorded",
      receipt: { state: "accepted", nativeCommandId: 71 },
    },
  });
  expect(await attempt("user", q)).toMatchObject({
    state: "journal-result",
    result: { state: "replayed" },
  });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(journal.runArrCommandLedger.mock.calls.map((c) => c[1])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
    "reserve",
  ]);
});

test("Sonarr native adapter derives EpisodeSearch only from exact canonical episode coordinates", async () => {
  const f = fixture(),
    sonarr = {
      ...source,
      kind: "Sonarr" as const,
      instanceId: "series",
      storedBaseUrl: "https://films.lan:9443/arr/",
    };
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: sonarr.instanceId,
      baseUrl: sonarr.storedBaseUrl,
      addresses: sonarr.addresses,
    },
  ]);
  const transport = createVerifiedTargetedSearchTransport({
    admit,
    connect: f.connect,
    readKey: f.readKey,
  });
  f.dispatch.mockResolvedValueOnce({
    status: 200,
    contentType: "application/json",
    body: Buffer.from(
      JSON.stringify({
        ...raw,
        name: "EpisodeSearch",
        body: { episodeIds: [91] },
      }),
    ),
  });
  expect(
    await transport(
      sonarr,
      f.permission,
    )({ ...q, sourceId: "series", target: episode }),
  ).toEqual({ status: "accepted", nativeCommandId: 71 });
  expect(f.dispatch).toHaveBeenCalledExactlyOnceWith(
    {
      authority: "films.lan:9443",
      path: "/arr/api/v3/command",
      apiKey: "fictional-key",
      command: { name: "EpisodeSearch", episodeIds: [91] },
    },
    expect.any(AbortSignal),
  );
});
