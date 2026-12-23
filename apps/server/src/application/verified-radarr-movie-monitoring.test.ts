import { expect, test, vi } from "vitest";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import { createVerifiedRadarrMovieMonitoringTransport } from "./verified-radarr-movie-monitoring.js";
import {
  bindMovieMonitoringEvidence,
  readExactRadarrMovieMonitoring,
} from "./radarr-movie-monitoring-contract.js";
const source = {
  kind: "Radarr" as const,
  instanceId: "arr-11111111-2222-4333-8444-555555555555",
  storedBaseUrl: "https://movies.lan:9443/arr/",
  addresses: ["10.8.4.2"],
};
const target = { source: source.instanceId, tmdbId: 420, nativeMovieId: 81 };
const row = {
  id: 81,
  tmdbId: 420,
  title: "Test",
  year: 2020,
  monitored: false,
  qualityProfileId: 2,
  minimumAvailability: "released",
  path: "/fixture/film",
  rootFolderPath: "/fixture",
  tags: [],
  hasFile: true,
};
const evidence = readExactRadarrMovieMonitoring(
  target,
  Buffer.from(JSON.stringify([row])),
)!;
const base = {
  ...target,
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  monitored: true,
  channel: "mcp",
  evidenceDigest: "0".repeat(64),
};
const intent = {
  ...base,
  evidenceDigest: bindMovieMonitoringEvidence(base, evidence)!.hash,
};
type Options = Parameters<
  typeof createVerifiedRadarrMovieMonitoringTransport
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
    tls: {
      authorized: true,
      identity: "movies.lan",
      protocol: "TLSv1.3",
    },
  }));
  const response = {
    status: 200,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify([{ ...row, monitored: true }])),
  };
  const dispatch = vi.fn<Channel["dispatch"]>(async () => response),
    close = vi.fn(),
    connect = vi.fn(async () => ({ peer, dispatch, close }));
  const readKey = vi.fn(async () => key),
    canContinue = vi.fn(async () => true);
  const permission = { signal: new AbortController().signal, canContinue };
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
    transport: createVerifiedRadarrMovieMonitoringTransport({
      admit,
      connect,
      readKey,
    }),
  };
}
test("a single exact editor PUT uses the pinned peer, current permission and no other setting", async () => {
  const f = fixture(),
    send = f.transport(source, f.permission);
  expect(
    await send({ ...intent, evidenceDigest: "f".repeat(64) }, evidence),
  ).toEqual({ state: "unknown" });
  expect(await send(intent, { ...evidence, monitored: true })).toEqual({
    state: "unknown",
  });
  expect(f.connect).not.toHaveBeenCalled();
  expect(await send(intent, evidence)).toEqual({
    state: "accepted",
    nativeMovieId: 81,
    tmdbId: 420,
    monitored: true,
  });
  expect(f.dispatch).toHaveBeenCalledExactlyOnceWith(
    {
      authority: "movies.lan:9443",
      path: "/arr/api/v3/movie/editor",
      apiKey: "fictional-key",
      command: { movieIds: [81], monitored: true, moveFiles: false },
    },
    expect.any(AbortSignal),
  );
  expect(await send(intent, evidence)).toEqual({ state: "unknown" });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(f.key.every((b) => b === 0)).toBe(true);
  expect(f.close).toHaveBeenCalledOnce();
});
test("revoked permission, changed peer and uncertain response never retry or assert observation", async () => {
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
    tls: { authorized: true, identity: "movies.lan", protocol: "TLSv1.3" },
  });
  expect(await bad.transport(source, bad.permission)(intent, evidence)).toEqual(
    { state: "unknown" },
  );
  expect(bad.readKey).not.toHaveBeenCalled();
  for (const response of [
    { status: 202, contentType: "application/json", body: Buffer.from("[]") },
    { status: 200, contentType: "text/html", body: Buffer.from("[]") },
    { status: 200, contentType: "application/json", body: Buffer.from("bad") },
    {
      status: 200,
      contentType: "application/json",
      body: Buffer.from(
        JSON.stringify([{ ...row, tmdbId: 421, monitored: true }]),
      ),
    },
  ]) {
    const f = fixture();
    f.dispatch.mockResolvedValueOnce(response);
    const send = f.transport(source, f.permission);
    expect(await send(intent, evidence)).toEqual({ state: "unknown" });
    expect(await send(intent, evidence)).toEqual({ state: "unknown" });
    expect(f.dispatch).toHaveBeenCalledOnce();
  }
});

test("monitoring evidence reads exact registered movie only, denies mismatches and unqualified versions", async () => {
  const { createVerifiedRadarrMovieMonitoringEvidenceReader } =
    await import("./verified-arr-status.js");
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: source.instanceId,
      baseUrl: source.storedBaseUrl,
      addresses: source.addresses,
    },
  ]);
  for (const [version, native, expected] of [
    ["7.0.3.10918", [row], true],
    ["7.0.3.10918", [{ ...row, id: 82 }], false],
    ["7.0.3.10918", [row, row], false],
    ["7.0.3.10918", [], false],
    ["8.0.0", [row], false],
  ] as const) {
    const paths: string[] = [];
    const readKey = vi.fn(async () => Buffer.from("fictional-key"));
    const peer = () => ({
      address: "10.8.4.2",
      port: 9443,
      tls: {
        authorized: true,
        identity: "movies.lan",
        protocol: "TLSv1.3",
      },
    });
    const exchange = vi.fn(
      async (request: { path: string; method: string }) => {
        paths.push(request.method + " " + request.path);
        return {
          status: 200,
          contentType: "application/json",
          body: Buffer.from(
            JSON.stringify(
              request.path.endsWith("/system/status")
                ? { appName: "Radarr", version }
                : native,
            ),
          ),
        };
      },
    );
    const read = createVerifiedRadarrMovieMonitoringEvidenceReader({
      admit,
      readKey,
      connect: async () => ({ peer, exchange, close: () => undefined }),
    });
    const permission = {
      signal: new AbortController().signal,
      canContinue: async () => true,
    };
    expect(
      await read(source, permission, {
        ...target,
        source: "arr-11111111-2222-4333-8444-555555555556",
      }),
    ).toBeNull();
    expect(
      await read(
        source,
        { ...permission, canContinue: async () => false },
        target,
      ),
    ).toBeNull();
    expect(exchange).not.toHaveBeenCalled();
    const result = await read(source, permission, target);
    if (expected) expect(result).toEqual(evidence);
    else expect(result).toBeNull();
    expect(paths).toEqual(
      version === "7.0.3.10918"
        ? ["GET /arr/api/v3/system/status", "GET /arr/api/v3/movie?tmdbId=420"]
        : ["GET /arr/api/v3/system/status"],
    );
  }
});
