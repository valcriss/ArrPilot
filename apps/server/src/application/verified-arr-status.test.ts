import { setTimeout as delay } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import {
  ArrReadBodyLimit,
  maxVerifiedArrReadBytes,
} from "../network/local-verified-arr-channel.js";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedArrFixtureReferences,
  createVerifiedArrFixtureRegistration,
  createVerifiedArrReferences,
  createVerifiedArrStatus,
  createVerifiedRadarrMovieRegistrationObservation,
  createVerifiedPrivateRadarrCollectionsReader,
  createVerifiedSonarrSeriesAdditionEvidenceReader,
  createVerifiedSonarrSeriesRegistrationObservation,
  createVerifiedSonarrEpisodeMonitoringEvidenceReader,
  createVerifiedSonarrEpisodeModeEvidenceReader,
  createVerifiedArrVersionStatus,
  createVerifiedArrUpdates,
  projectSupervisionHealth,
  projectSupervisionStorage,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
  createVerifiedPrivateSonarrCalendarReader,
  createVerifiedNativeCalendarObservationReader,
  createVerifiedPrivateSonarrEpisodeReader,
  createVerifiedPrivateHistoryReader,
} from "./verified-arr-status.js";

const address = "10.8.4.2";
const input = {
  kind: "Sonarr",
  instanceId: "arr-one",
  storedBaseUrl: "https://sonarr.lan:9443/arr/",
  addresses: [address],
} as const;

function fixture(peerOverrides: Partial<ReturnType<typeof fixturePeer>> = {}) {
  const events: string[] = [];
  const key = Buffer.from("synthetic-key-for-fixture");
  const readKey = vi.fn(async () => {
    events.push("key");
    return key;
  });
  const reply = {
    status: 200,
    contentType: "application/json; charset=utf-8",
    body: Buffer.from(
      JSON.stringify({
        appName: "Sonarr",
        version: "4.0.20.3014",
        irrelevant: "fixture-data",
      }),
    ),
  };
  const peer = vi.fn(() => {
    events.push("peer");
    return { ...fixturePeer(), ...peerOverrides };
  });
  const exchange = vi.fn(async () => {
    events.push("send");
    return reply;
  });
  const close = vi.fn(() => {
    events.push("close");
  });
  const connect = vi.fn(async () => {
    events.push("connect");
    return { peer, exchange, close };
  });
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: input.instanceId,
      baseUrl: input.storedBaseUrl,
      addresses: [address, "10.8.4.3"],
    },
  ]);
  return { events, key, readKey, peer, reply, exchange, close, connect, admit };
}

function fixturePeer() {
  return {
    address,
    port: 9443,
    tls: { authorized: true, identity: "sonarr.lan", protocol: "TLSv1.3" },
  };
}

test("obtains the key only after a validated channel and sends one fixed read", async () => {
  const f = fixture();
  const status = createVerifiedArrStatus(f);
  expect(await status(input)).toEqual({
    state: "reachable",
    version: "4.0.20.3014",
  });
  expect(f.events).toEqual(["connect", "peer", "key", "peer", "send", "close"]);
  expect(f.connect).toHaveBeenCalledExactlyOnceWith(
    { address, port: 9443, identity: "sonarr.lan", secure: true },
    expect.any(AbortSignal),
  );
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    {
      method: "GET",
      authority: "sonarr.lan:9443",
      path: "/arr/api/v3/system/status",
      headers: {
        Accept: "application/json",
        "X-Api-Key": "synthetic-key-for-fixture",
      },
    },
    32 * 1024,
    expect.any(AbortSignal),
  );
  expect(f.key.every((octet) => octet === 0)).toBe(true);
});

test("episode transport uses only the bounded Sonarr GET after admission", async () => {
  const f = fixture();
  f.reply.body = Buffer.from("[]");
  const read = createVerifiedPrivateSonarrEpisodeReader(f);
  const permission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  expect(await read({ ...input, kind: "Radarr" }, permission, 7)).toBeNull();
  expect(await read(input, permission, 7.1)).toBeNull();
  expect(
    await read(input, { ...permission, canContinue: async () => false }, 7),
  ).toBeNull();
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
  expect(await read(input, permission, 7)).toEqual([]);
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      method: "GET",
      path: "/arr/api/v3/episode?seriesId=7",
    }),
    1024 * 1024,
    expect.any(AbortSignal),
  );
  expect(f.key.every((octet) => octet === 0)).toBe(true);
});

test("file details require opt-in and use one exact bounded request", async () => {
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify([
      {
        id: 21,
        seriesId: 7,
        seasonNumber: 1,
        episodeNumber: 1,
        hasFile: true,
        episodeFileId: 5,
        episodeFile: {
          id: 5,
          seriesId: 7,
          size: 345_678_901,
          mediaInfo: { resolution: "1920x1080" },
          path: "/fixture/private-video.mkv",
        },
      },
    ]),
  );
  const read = createVerifiedPrivateSonarrEpisodeReader(f);
  const permission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  expect(
    await read(
      input,
      { ...permission, canContinue: async () => false },
      7,
      true,
    ),
  ).toBeNull();
  expect(f.exchange).not.toHaveBeenCalled();
  const result = await read(input, permission, 7, true);
  expect(result?.[0]?.declaredFile).toEqual({
    sizeBytes: 345_678_901,
    resolution: "1920x1080",
  });
  expect(JSON.stringify(result)).not.toContain("private-video");
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      method: "GET",
      path: "/arr/api/v3/episode?seriesId=7&includeEpisodeFile=true",
    }),
    1024 * 1024,
    expect.any(AbortSignal),
  );
});

test("denied targets do not dial, read credentials or write", async () => {
  const f = fixture();
  const status = createVerifiedArrStatus(f);
  expect(await status({ ...input, instanceId: "arr-two" })).toEqual({
    state: "target-denied",
  });
  expect(await status({ ...input, addresses: [] })).toEqual({
    state: "target-denied",
  });
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
  expect(f.exchange).not.toHaveBeenCalled();
});

test.each([
  { address: "10.8.4.3" },
  { port: 443 },
  { tls: { authorized: false, identity: "sonarr.lan", protocol: "TLSv1.3" } },
  { tls: { authorized: true, identity: "other.lan", protocol: "TLSv1.3" } },
])(
  "rejects an incorrect peer before retrieving the credential",
  async (observed) => {
    const f = fixture(observed);
    const status = createVerifiedArrStatus(f);
    expect(
      await status({ ...input, addresses: [address, "10.8.4.3"] }),
    ).toEqual({ state: "peer-denied" });
    expect(f.readKey).not.toHaveBeenCalled();
    expect(f.exchange).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledOnce();
  },
);

test("checks the same channel again after key lookup and wipes an unused key", async () => {
  const f = fixture();
  f.peer.mockReturnValueOnce(fixturePeer());
  f.peer.mockReturnValueOnce({ ...fixturePeer(), port: 443 });
  const status = createVerifiedArrStatus(f);
  expect(await status(input)).toEqual({ state: "peer-denied" });
  expect(f.readKey).toHaveBeenCalledOnce();
  expect(f.exchange).not.toHaveBeenCalled();
  expect(f.key.every((octet) => octet === 0)).toBe(true);
  expect(f.close).toHaveBeenCalledOnce();
});

test("blocks invalid keys and keeps status and transport errors redacted", async () => {
  const f = fixture();
  const invalid = Buffer.from([0]);
  f.readKey.mockResolvedValueOnce(invalid);
  const status = createVerifiedArrStatus(f);
  expect(await status(input)).toEqual({ state: "key-unavailable" });
  expect(f.exchange).not.toHaveBeenCalled();

  const cases = [
    { ...f.reply, status: 302 },
    { ...f.reply, contentType: "text/plain" },
    { ...f.reply, body: Buffer.alloc(33 * 1024) },
  ];
  for (const response of cases) {
    f.readKey.mockResolvedValueOnce(Buffer.from("synthetic"));
    f.exchange.mockResolvedValueOnce(response);
    expect(await status(input)).toEqual({ state: "unexpected-service" });
  }
  f.readKey.mockResolvedValueOnce(Buffer.from("synthetic"));
  f.exchange.mockRejectedValueOnce(new Error("internal fixture details"));
  f.close.mockImplementationOnce(() => {
    throw new Error("internal cleanup");
  });
  expect(await status(input)).toEqual({ state: "unavailable" });
  expect(f.close).toHaveBeenCalledTimes(5);
});

test("honors the operation-wide deadline before sending", async () => {
  const f = fixture();
  const status = createVerifiedArrStatus({
    ...f,
    timeoutMs: 20,
    readKey: async (_id, signal) => {
      await delay(1000, undefined, { signal });
      return null;
    },
  });
  expect(await status(input)).toEqual({ state: "timeout" });
  expect(f.exchange).not.toHaveBeenCalled();
  expect(f.close).toHaveBeenCalledOnce();
  expect(() => createVerifiedArrStatus({ ...f, timeoutMs: 0 })).toThrow(
    "Invalid Arr status deadline",
  );
});

test("reads only the two fixed references and rejects unusable lists", async () => {
  const f = fixture();
  const validProfiles = {
    ...f.reply,
    body: Buffer.from(
      JSON.stringify([{ id: 11, name: "Profile", extra: "unused" }]),
    ),
  };
  const validFolders = {
    ...f.reply,
    body: Buffer.from(
      JSON.stringify([{ id: 51, path: "/fixture/root", extra: "unused" }]),
    ),
  };
  f.readKey.mockImplementation(async () => Buffer.from("synthetic-key"));
  const references = createVerifiedArrReferences(f);
  f.exchange
    .mockResolvedValueOnce(validProfiles)
    .mockResolvedValueOnce(validFolders);
  expect(await references(input)).toStrictEqual({
    profiles: [{ id: 11, name: "Profile" }],
    folders: [{ id: 51, path: "/fixture/root" }],
  });
  const called: unknown[][] = f.exchange.mock.calls;
  expect(called.map(([request]) => (request as { path: string }).path)).toEqual(
    ["/arr/api/v3/qualityprofile", "/arr/api/v3/rootfolder"],
  );
  f.exchange
    .mockResolvedValueOnce({
      ...validProfiles,
      body: Buffer.from('[{"id":11,"name":"one"},{"id":11,"name":"two"}]'),
    })
    .mockResolvedValueOnce(validFolders);
  expect(await references(input)).toBeNull();
  f.exchange
    .mockResolvedValueOnce(validProfiles)
    .mockResolvedValueOnce({ ...validFolders, body: Buffer.from("invalid") });
  expect(await references(input)).toBeNull();
});

test("projects only the Sonarr series fields for a bounded HTTPS test read", async () => {
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify([
      { id: 21, title: "Test", year: 2024, monitored: false, extra: "private" },
    ]),
  );
  const read = createVerifiedArrFixtureCatalogue(f);
  expect(
    await read(input, {
      signal: AbortSignal.timeout(1000),
      canContinue: async () => true,
    }),
  ).toStrictEqual({
    kind: "sonarr",
    library: {
      series: [{ id: 21, title: "Test", year: 2024, monitored: false }],
    },
  });
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ method: "GET", path: "/arr/api/v3/series" }),
    256 * 1024,
    expect.any(AbortSignal),
  );
  expect(f.key.every((entry) => entry === 0)).toBe(true);
});

test("rejects a test catalogue on HTTP even if allowed for status", async () => {
  const f = fixture();
  const addressOnHttp = "http://sonarr.lan:9443/arr/";
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: input.instanceId,
      baseUrl: addressOnHttp,
      addresses: [address],
      allowPlainHttp: true,
    },
  ]);
  const read = createVerifiedArrFixtureCatalogue({ ...f, admit });
  expect(
    await read(
      { ...input, storedBaseUrl: addressOnHttp },
      {
        signal: AbortSignal.timeout(1000),
        canContinue: async () => true,
      },
    ),
  ).toBeNull();
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
});

test("an explicit production HTTP read still verifies the exact peer and live permission before key release", async () => {
  const baseUrl = "http://sonarr.lan:9443/arr/";
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: input.instanceId,
      baseUrl,
      addresses: [address],
      allowPlainHttp: true,
    },
  ]);
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify([
      { id: 21, title: "Synthetic", year: 2024, monitored: false },
    ]),
  );
  const plainPeer = vi.fn(() => ({ address, port: 9443 }));
  const connect = vi.fn(async () => ({
    peer: plainPeer,
    exchange: f.exchange,
    close: f.close,
  }));
  const read = createVerifiedArrFixtureCatalogue({
    ...f,
    admit,
    connect,
    productionPlainHttpRead: true,
  });
  const permission = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  expect(
    await read(
      { ...input, storedBaseUrl: baseUrl, addresses: [address, "8.8.8.8"] },
      permission,
    ),
  ).toBeNull();
  expect(connect).not.toHaveBeenCalled();
  plainPeer.mockReturnValueOnce({ address: "10.8.4.3", port: 9443 });
  expect(
    await read({ ...input, storedBaseUrl: baseUrl }, permission),
  ).toBeNull();
  expect(f.readKey).not.toHaveBeenCalled();
  expect(f.exchange).not.toHaveBeenCalled();
  expect(await read({ ...input, storedBaseUrl: baseUrl }, permission)).toEqual({
    kind: "sonarr",
    library: {
      series: [{ id: 21, title: "Synthetic", year: 2024, monitored: false }],
    },
  });
  expect(connect).toHaveBeenLastCalledWith(
    { address, port: 9443, identity: "sonarr.lan", secure: false },
    expect.any(AbortSignal),
  );
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ method: "GET", path: "/arr/api/v3/series" }),
    256 * 1024,
    expect.any(AbortSignal),
  );
  expect(f.key.every((entry) => entry === 0)).toBe(true);
});

test.each([1, 2, 3, 4])(
  "enforces the live test read permission at checkpoint %s",
  async (until) => {
    const f = fixture();
    const read = createVerifiedArrFixtureCatalogue(f);
    let checks = 0;
    expect(
      await read(input, {
        signal: AbortSignal.timeout(1000),
        canContinue: async () => ++checks < until,
      }),
    ).toBeNull();
    expect(f.connect).toHaveBeenCalledTimes(until > 1 ? 1 : 0);
    expect(f.readKey).toHaveBeenCalledTimes(until > 2 ? 1 : 0);
    expect(f.exchange).toHaveBeenCalledTimes(until > 3 ? 1 : 0);
    if (until > 2) expect(f.key.every((entry) => entry === 0)).toBe(true);
    expect(f.close).toHaveBeenCalledTimes(until > 1 ? 1 : 0);
  },
);

test("does not substitute any catalogue after Radarr refuses a read", async () => {
  const f = fixture();
  f.reply.status = 403;
  const read = createVerifiedArrFixtureCatalogue(f);
  expect(
    await read(
      { ...input, kind: "Radarr" },
      {
        signal: AbortSignal.timeout(1000),
        canContinue: async () => true,
      },
    ),
  ).toBeNull();
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ method: "GET", path: "/arr/api/v3/movie" }),
    256 * 1024,
    expect.any(AbortSignal),
  );
});

test("projects only known film fields from the Radarr fixture", async () => {
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify([
      {
        id: 21,
        title: "Test",
        year: 2024,
        monitored: true,
        hasFile: false,
        extra: "private",
      },
    ]),
  );
  expect(
    await createVerifiedArrFixtureCatalogue(f)(
      { ...input, kind: "Radarr" },
      {
        signal: AbortSignal.timeout(1000),
        canContinue: async () => true,
      },
    ),
  ).toStrictEqual({
    kind: "radarr",
    library: {
      movies: [
        { id: 21, title: "Test", year: 2024, monitored: true, hasFile: false },
      ],
    },
  });
});

test("rejects a cancelled, oversized or malformed catalogue without returning synthetic rows", async () => {
  const allowed = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  const stopped = fixture();
  expect(
    await createVerifiedArrFixtureCatalogue(stopped)(input, {
      ...allowed,
      signal: AbortSignal.abort(),
    }),
  ).toBeNull();
  expect(stopped.connect).not.toHaveBeenCalled();
  for (const payload of [
    Buffer.alloc(256 * 1024 + 1, 0x20),
    Buffer.from([0xff]),
    Buffer.from("{}"),
  ]) {
    const f = fixture();
    f.reply.body = payload;
    expect(
      await createVerifiedArrFixtureCatalogue(f)(input, allowed),
    ).toBeNull();
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.key.every((entry) => entry === 0)).toBe(true);
  }
});

test("test references distinguish observed empty roots from a refused profile read", async () => {
  const f = fixture();
  f.readKey.mockImplementation(async () => Buffer.from("fresh-test-key"));
  f.exchange.mockResolvedValueOnce({ ...f.reply, status: 403 });
  f.exchange.mockResolvedValueOnce({ ...f.reply, body: Buffer.from("[]") });
  const result = await createVerifiedArrFixtureReferences(f)(input, {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  });
  expect(result).toStrictEqual({
    profiles: { state: "unavailable" },
    folders: { state: "available", rows: [] },
  });
  expect(f.connect).toHaveBeenCalledTimes(2);
  expect(f.exchange.mock.calls).toHaveLength(2);
  expect(f.exchange).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ path: "/arr/api/v3/qualityprofile" }),
    256 * 1024,
    expect.any(AbortSignal),
  );
  expect(f.exchange).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ path: "/arr/api/v3/rootfolder" }),
    32 * 1024,
    expect.any(AbortSignal),
  );
});

test("quality profiles accept fuller native-shaped bodies but keep the fixed cap and narrow projection", async () => {
  const f = fixture();
  f.readKey.mockImplementation(async () => Buffer.from("fresh-test-key"));
  const body = (size: number) =>
    Buffer.from(
      JSON.stringify([
        {
          id: 11,
          name: "Test",
          items: [{ name: "private-fixture-" + "x".repeat(size) }],
        },
      ]),
    );
  const read = createVerifiedArrFixtureReferences(f);
  const allow = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  for (const [size, profile] of [
    [40 * 1024, { state: "available", rows: [{ id: 11, name: "Test" }] }],
    [256 * 1024, { state: "unavailable" }],
  ] as const) {
    f.exchange.mockResolvedValueOnce({ ...f.reply, body: body(size) });
    f.exchange.mockResolvedValueOnce({ ...f.reply, body: Buffer.from("[]") });
    expect(await read(input, allow)).toStrictEqual({
      profiles: profile,
      folders: { state: "available", rows: [] },
    });
  }
});
test("test references conceal already read data if the permit changes", async () => {
  const f = fixture();
  f.reply.body = Buffer.from('[{"id":11,"name":"Test","private":"omitted"}]');
  let checks = 0;
  const result = await createVerifiedArrFixtureReferences(f)(input, {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => ++checks < 6,
  });
  expect(result).toBeNull();
  expect(f.connect).toHaveBeenCalledOnce();
  expect(f.exchange).toHaveBeenCalledOnce();
});

test("test references fail closed on an uncertain permission check", async () => {
  const f = fixture();
  let checks = 0;
  expect(
    await createVerifiedArrFixtureReferences(f)(input, {
      signal: AbortSignal.timeout(1000),
      canContinue: async () => {
        if (++checks === 3) throw new Error("test access store unavailable");
        return true;
      },
    }),
  ).toBeNull();
  expect(f.connect).toHaveBeenCalledOnce();
  expect(f.readKey).not.toHaveBeenCalled();
  expect(f.exchange).not.toHaveBeenCalled();
});

test("fixture registration selects the fixed HTTPS path and the matching external ID", async () => {
  const permit = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  for (const [kind, path, canonicalId] of [
    ["Sonarr", "/arr/api/v3/series", 401],
    ["Radarr", "/arr/api/v3/movie", 402],
  ] as const) {
    const f = fixture();
    f.reply.body = Buffer.from(
      JSON.stringify([{ id: 21, tvdbId: 401, tmdbId: 402 }]),
    );
    const registration = createVerifiedArrFixtureRegistration(f);
    expect(await registration({ ...input, kind }, permit)).toEqual([
      { nativeId: 21, canonicalId },
    ]);
    expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ method: "GET", path }),
      256 * 1024,
      expect.any(AbortSignal),
    );
  }
  const rejected = fixture({
    tls: { ...fixturePeer().tls, authorized: false },
  });
  expect(
    await createVerifiedArrFixtureRegistration(rejected)(input, permit),
  ).toBeNull();
  expect(rejected.readKey).not.toHaveBeenCalled();
  expect(rejected.exchange).not.toHaveBeenCalled();
});

test.each(["Sonarr", "Radarr"] as const)(
  "reads a bounded larger private Web catalogue for %s without extending the MCP recipe",
  async (kind) => {
    const rows = Array.from({ length: 512 }, (_, i) => ({
      id: i + 1,
      title: "Private title " + i,
      year: i === 511 ? 0 : 2026,
      monitored: false,
      ...(kind === "Radarr" ? { hasFile: true } : {}),
    }));
    const permit = {
      signal: AbortSignal.timeout(1000),
      canContinue: async () => true,
    };
    for (const [response, expected] of [
      [rows.map((row) => ({ ...row, path: "/not-for-display" })), rows],
      [[...rows, { ...rows[0], id: 513 }], null],
      [[rows[0], rows[0]], null],
      [[{ ...rows[0], year: -1 }], null],
    ] as const) {
      const f = fixture();
      f.reply.body = Buffer.from(JSON.stringify(response));
      const result = await createVerifiedArrFixtureCatalogue(f, "private-web")(
        { ...input, kind },
        permit,
      );
      expect(result?.library ?? null).toEqual(
        expected === null
          ? null
          : kind === "Sonarr"
            ? { series: expected }
            : { movies: expected },
      );
      expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ method: "GET" }),
        1024 * 1024,
        expect.any(AbortSignal),
      );
    }
    const oversized = fixture();
    oversized.reply.body = Buffer.alloc(1024 * 1024 + 1);
    expect(
      await createVerifiedArrFixtureCatalogue(oversized, "private-web")(
        { ...input, kind },
        permit,
      ),
    ).toBeNull();
    const recipe = fixture();
    recipe.reply.body = Buffer.from(JSON.stringify(rows));
    expect(
      await createVerifiedArrFixtureCatalogue(recipe)(
        { ...input, kind },
        permit,
      ),
    ).toBeNull();
  },
);

test("projects only valid reported Sonarr file counts into the private Web catalogue", async () => {
  const cases = [
    { episodeFileCount: 0, path: "/not-for-display" },
    { episodeFileCount: 4, sizeOnDisk: 123 },
    { episodeFileCount: -1 },
    { episodeFileCount: "0" },
    { episodeCount: 14 },
    null,
    undefined,
  ];
  const rows = cases.map((statistics, i) => ({
    id: i + 1,
    title: "Private series " + i,
    year: 2026,
    monitored: i === 0,
    statistics,
  }));
  const body = Buffer.from(JSON.stringify(rows));
  for (const contract of ["private-web", "fixture"] as const) {
    const f = fixture();
    f.reply.body = body;
    const result = await createVerifiedArrFixtureCatalogue(f, contract)(input, {
      signal: AbortSignal.timeout(1000),
      canContinue: async () => true,
    });
    expect(result).toEqual({
      kind: "sonarr",
      library: {
        series: rows.map(({ id, title, year, monitored }, i) => ({
          id,
          title,
          year,
          monitored,
          ...(contract === "private-web" && i < 2
            ? { reportedEpisodeFiles: i === 0 ? 0 : 4 }
            : {}),
        })),
      },
    });
  }
});

test.each(["Sonarr", "Radarr"] as const)(
  "retains only service-specific identity evidence for a private %s observation",
  async (kind) => {
    const field = kind === "Sonarr" ? "tvdbId" : "tmdbId";
    const other = kind === "Sonarr" ? "tmdbId" : "tvdbId";
    const rows = [
      { [field]: 31, imdbId: "tt1234567" },
      { [field]: 0, imdbId: "not-an-id" },
      { [field]: "31", imdbId: null },
      { [field]: 2_147_483_648 },
      { [other]: 31 },
    ].map((evidence, index) => ({
      id: index + 1,
      title: "Same title",
      year: 2026,
      monitored: false,
      ...(kind === "Radarr" ? { hasFile: true } : {}),
      ...evidence,
      path: "/not-for-display",
    }));
    const f = fixture();
    f.reply.body = Buffer.from(JSON.stringify(rows));
    const result = await createVerifiedArrFixtureCatalogue(f, "private-web")(
      { ...input, kind },
      { signal: AbortSignal.timeout(1000), canContinue: async () => true },
    );
    const expected = rows.map(({ id, title, year, monitored }, index) => ({
      id,
      title,
      year,
      monitored,
      ...(kind === "Radarr" ? { hasFile: true } : {}),
      ...(index === 0 ? { canonicalId: 31, imdbId: "tt1234567" } : {}),
    }));
    expect(result?.library).toEqual(
      kind === "Sonarr" ? { series: expected } : { movies: expected },
    );
    expect(f.exchange).toHaveBeenCalledTimes(1);
  },
);

test("projects only observed file metrics from the matching embedded Radarr file", async () => {
  const film = {
    id: 11,
    title: "Film fictif",
    year: 2026,
    monitored: false,
    hasFile: true,
    movieFileId: 7,
  };
  const quality = { quality: { resolution: 2160, name: "Do not forward" } };
  const file = {
    id: 7,
    movieId: 11,
    size: 12800,
    quality,
    path: "/private",
    edition: "not for display",
  };
  const radarr = { ...input, kind: "Radarr" } as const;
  const permit = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  for (const [extra, expected] of [
    [
      { movieFile: file },
      { reportedResolution: 2160, reportedFileBytes: 12800 },
    ],
    [{ movieFile: { ...file, size: -1 } }, { reportedResolution: 2160 }],
    [
      { movieFile: { ...file, quality: { quality: { resolution: "2160" } } } },
      { reportedFileBytes: 12800 },
    ],
    [{ movieFile: { ...file, id: 8 } }, {}],
    [{ movieFile: { ...file, movieId: 12 } }, {}],
    [{ hasFile: false, movieFile: file }, {}],
    [{ qualityProfileId: 2160, sizeOnDisk: 12800 }, {}],
  ] as const) {
    const f = fixture();
    f.reply.body = Buffer.from(JSON.stringify([{ ...film, ...extra }]));
    const result = await createVerifiedArrFixtureCatalogue(f, "private-web")(
      radarr,
      permit,
    );
    expect(result?.library).toEqual({
      movies: [
        {
          id: 11,
          title: "Film fictif",
          year: 2026,
          monitored: false,
          hasFile: "hasFile" in extra ? extra.hasFile : true,
          ...expected,
        },
      ],
    });
    expect(f.exchange).toHaveBeenCalledTimes(1);
  }
});

test("keeps Radarr release dates as independent observed days without inferring file state", async () => {
  const film = {
    id: 11,
    title: "Film fictif",
    year: 2026,
    hasFile: false,
    monitored: false,
  };
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify([
      {
        ...film,
        inCinemas: "2026-03-29T23:59:59.1234567Z",
        digitalRelease: "2026-04-04",
        physicalRelease: "2026-05-01T00:00:00+00:00",
        minimumAvailability: "released",
      },
      {
        ...film,
        id: 12,
        inCinemas: "2026-02-29",
        digitalRelease: "2026-04-04T00:00:00+02:00",
        physicalRelease: { date: "2026-05-01" },
      },
      { ...film, id: 13, physicalRelease: "2026-05-01", digitalRelease: null },
    ]),
  );
  const result = await createVerifiedArrFixtureCatalogue(f, "private-web")(
    { ...input, kind: "Radarr" },
    { signal: AbortSignal.timeout(1000), canContinue: async () => true },
  );
  expect(result?.library).toEqual({
    movies: [
      {
        ...film,
        releaseDates: {
          theatricalOn: "2026-03-29",
          digitalOn: "2026-04-04",
          physicalOn: "2026-05-01",
        },
      },
      { ...film, id: 12 },
      { ...film, id: 13, releaseDates: { physicalOn: "2026-05-01" } },
    ],
  });
  expect(f.exchange).toHaveBeenCalledTimes(1);
});

test("uses one exact bounded calendar read without consulting other routes", async () => {
  const f = fixture();
  f.reply.body = Buffer.from("[]");
  const read = createVerifiedPrivateSonarrCalendarReader(f);
  const permit = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  const window = { from: "2026-03-29", to: "2026-03-29" };
  expect(await read({ ...input, kind: "Radarr" }, permit, window)).toBeNull();
  expect(await read(input, permit, { ...window, to: "2026-04-29" })).toBeNull();
  expect(
    await read(input, { ...permit, canContinue: async () => false }, window),
  ).toBeNull();
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
  expect(await read(input, permit, window)).toEqual([]);
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    {
      method: "GET",
      authority: "sonarr.lan:9443",
      path: "/arr/api/v3/calendar?start=2026-03-29T00%3A00%3A00.000Z&end=2026-03-29T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false",
      headers: {
        Accept: "application/json",
        "X-Api-Key": "synthetic-key-for-fixture",
      },
    },
    512 * 1024,
    expect.any(AbortSignal),
  );
  expect(f.key.every((octet) => octet === 0)).toBe(true);
});

test("discards the calendar result when read permission expires", async () => {
  const f = fixture();
  f.reply.body = Buffer.from("[]");
  const read = createVerifiedPrivateSonarrCalendarReader(f);
  const canContinue = vi.fn(async () => f.exchange.mock.calls.length === 0);
  expect(
    await read(
      input,
      { signal: AbortSignal.timeout(1000), canContinue },
      {
        from: "2026-03-29",
        to: "2026-03-29",
      },
    ),
  ).toBeNull();
  expect(f.exchange).toHaveBeenCalledTimes(1);
  expect(f.close).toHaveBeenCalledTimes(1);
  expect(f.key.every((octet) => octet === 0)).toBe(true);
});

test("an over-limit private response cannot expose a result after consent ends", async () => {
  for (const granted of [true, false]) {
    const f = fixture();
    let received = false;
    f.exchange.mockImplementationOnce(async () => {
      received = true;
      throw new ArrReadBodyLimit("application/json");
    });
    const result = await createVerifiedPrivateWebCatalogue(f)(input, {
      signal: AbortSignal.timeout(1000),
      canContinue: async () => !received || granted,
    });
    expect(result).toEqual(granted ? { state: "catalogue-too-large" } : null);
    expect(f.exchange).toHaveBeenCalledTimes(1);
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.key.every((byte) => byte === 0)).toBe(true);
  }
});

test("the 10,000-film load target is not an implicit partial catalogue", async () => {
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify(
      Array.from({ length: 10_000 }, (_, i) => ({
        id: i + 1,
        tmdbId: i + 20_001,
        title: "Film " + i,
        year: 2026,
        monitored: false,
        hasFile: true,
      })),
    ),
  );
  expect(f.reply.body.byteLength).toBeLessThan(1024 * 1024);
  const read = createVerifiedPrivateWebCatalogue(f);
  expect(
    await read(
      { ...input, kind: "Radarr" },
      { signal: AbortSignal.timeout(2000), canContinue: async () => true },
    ),
  ).toEqual({ state: "catalogue-too-large" });
  expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ method: "GET", path: "/arr/api/v3/movie" }),
    1024 * 1024,
    expect.any(AbortSignal),
  );
});

test("series detail accepts one bounded slice and does not widen to the 50,000-episode target", async () => {
  const permission = {
    signal: AbortSignal.timeout(2000),
    canContinue: async () => true,
  };
  for (const [length, expected] of [
    [500, 500],
    [1501, null],
  ] as const) {
    const f = fixture();
    f.reply.body = Buffer.from(
      JSON.stringify(
        Array.from({ length }, (_, i) => ({
          id: i + 1,
          seriesId: 7,
          seasonNumber: Math.floor(i / 100) + 1,
          episodeNumber: (i % 100) + 1,
          title: "Épisode " + i,
        })),
      ),
    );
    expect(f.reply.body.byteLength).toBeLessThan(1024 * 1024);
    const result = await createVerifiedPrivateSonarrEpisodeReader(f)(
      input,
      permission,
      7,
    );
    expect(result?.length ?? null).toBe(expected);
    expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        method: "GET",
        path: "/arr/api/v3/episode?seriesId=7",
      }),
      1024 * 1024,
      expect.any(AbortSignal),
    );
  }
});

test("50,000 synthetic episodes can be exercised as 100 independent requested series", async () => {
  const size = 500;
  const series = 100;
  let observed = 0;
  let exchanges = 0;
  let unknown = 0;
  for (let seriesId = 1; seriesId <= series; seriesId++) {
    const f = fixture();
    f.reply.body = Buffer.from(
      JSON.stringify(
        Array.from({ length: size }, (_, i) => ({
          id: (seriesId - 1) * size + i + 1,
          seriesId,
          seasonNumber: Math.floor(i / 100) + 1,
          episodeNumber: (i % 100) + 1,
          title: "Synthétique " + i,
          ...(i % 5 === 0 ? {} : { hasFile: i % 2 === 0 }),
        })),
      ),
    );
    const options = {
      signal: AbortSignal.timeout(2000),
      canContinue: async () => true,
    };
    const result = await createVerifiedPrivateSonarrEpisodeReader(f)(
      input,
      options,
      seriesId,
    );
    expect(result).toHaveLength(size);
    expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        method: "GET",
        path: "/arr/api/v3/episode?seriesId=" + seriesId,
      }),
      1024 * 1024,
      expect.any(AbortSignal),
    );
    expect(f.close).toHaveBeenCalledTimes(1);
    observed += result?.length ?? 0;
    unknown += result?.filter(({ hasFile }) => hasFile === null).length ?? 0;
    exchanges += f.exchange.mock.calls.length;
  }
  expect({ observed, unknown, exchanges }).toEqual({
    observed: 50_000,
    unknown: 10_000,
    exchanges: 100,
  });
});

test.each(["granted", "revoked", "aborted", "wrong-content"] as const)(
  "retains a streamed catalogue only after final admission: %s",
  async (mode) => {
    const f = fixture();
    const ctrl = new AbortController();
    let allowed = true;
    const read = createVerifiedRadarrStreamProbe({
      ...f,
      connect: async () => ({
        ...(await f.connect()),
        async exchangeMovieStream(request, actualSignal, accept) {
          expect(actualSignal.aborted).toBe(false);
          expect(request.path).toBe("/arr/api/v3/movie");
          const stream = (async function* () {
            yield Buffer.from(
              '[{"id":1,"title":"Fixture","year":2024,"monitored":true,"hasFile":false}',
            );
            if (mode === "revoked") allowed = false;
            if (mode === "aborted") ctrl.abort();
            yield Buffer.from("]");
          })();
          return accept(
            stream,
            mode === "wrong-content" ? "text/html" : "application/json",
          );
        },
      }),
    });
    const permit = { signal: ctrl.signal, canContinue: async () => allowed };
    expect(await read(input, permit)).toEqual({ state: "read-denied" });
    expect(f.connect).not.toHaveBeenCalled();
    const result = await read({ ...input, kind: "Radarr" }, permit);
    expect(result).toEqual(
      mode === "granted"
        ? {
            state: "movies-streamed",
            movies: [
              {
                id: 1,
                title: "Fixture",
                year: 2024,
                monitored: true,
                hasFile: false,
              },
            ],
          }
        : {
            state:
              mode === "aborted"
                ? "timeout"
                : mode === "revoked"
                  ? "read-denied"
                  : "unavailable",
          },
    );
    expect(f.exchange).not.toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.key.every((octet) => octet === 0)).toBe(true);
  },
);

test("scheduler native health and storage projections fail closed without leaking paths or messages", async () => {
  const { projectSchedulerHealth, projectSchedulerStorage } =
    await import("./verified-arr-status.js");
  const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
  expect(
    projectSchedulerHealth(bytes([{ type: "warning", message: "private" }])),
  ).toEqual({ state: "observed" });
  expect(
    projectSchedulerHealth(bytes([{ type: "error", message: "private" }])),
  ).toEqual({ state: "blocked" });
  expect(projectSchedulerHealth(bytes([{ type: "unknown" }]))).toEqual({
    state: "unavailable",
  });
  expect(
    projectSchedulerStorage(
      bytes([{ freeSpace: 6, totalSpace: 100, path: "private" }]),
    ),
  ).toEqual({ state: "observed" });
  expect(
    projectSchedulerStorage(bytes([{ freeSpace: 4, totalSpace: 100 }])),
  ).toEqual({ state: "blocked" });
  expect(
    projectSchedulerStorage(bytes([{ freeSpace: 101, totalSpace: 100 }])),
  ).toEqual({ state: "blocked" });
  expect(projectSchedulerStorage(bytes([]))).toEqual({ state: "unavailable" });
});

test("supervision redacts native details and distinguishes warning and critical evidence", () => {
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v));
  expect(
    projectSupervisionHealth(
      encode([{ type: "warning", message: "private indexer" }]),
    ),
  ).toEqual({ state: "warning" });
  expect(
    projectSupervisionHealth(
      encode([{ type: "error", message: "private host" }]),
    ),
  ).toEqual({ state: "critical" });
  expect(projectSupervisionHealth(encode([{ type: "unexpected" }]))).toEqual({
    state: "unavailable",
  });
  expect(
    projectSupervisionStorage(
      encode([{ freeSpace: 7, totalSpace: 100, path: "private" }]),
    ),
  ).toEqual({ state: "warning" });
  expect(
    projectSupervisionStorage(
      encode([{ freeSpace: 4, totalSpace: 100, path: "private" }]),
    ),
  ).toEqual({ state: "critical" });
  expect(
    projectSupervisionStorage(
      encode([{ freeSpace: 101, totalSpace: 100, path: "private" }]),
    ),
  ).toEqual({ state: "unavailable" });
});

test("version status observes configured branch and update GET requires valid secure source consent before a bounded request", async () => {
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify({
      appName: "Sonarr",
      version: "4.0.20.3014",
      branch: "main",
      startupPath: "private-fixture",
    }),
  );
  const permission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  expect(await createVerifiedArrVersionStatus(f)(input, permission)).toEqual({
    state: "reachable",
    version: "4.0.20.3014",
    branch: "main",
  });
  const u = fixture();
  u.reply.body = Buffer.from(
    JSON.stringify([
      {
        version: "4.0.21.1",
        branch: "main",
        latest: true,
        installed: false,
        installable: true,
        url: "https://fixture.invalid/private",
      },
    ]),
  );
  const updates = createVerifiedArrUpdates(u, "4.0.20.3014", "main");
  expect(await updates(input)).toEqual({ state: "read-denied" });
  expect(
    await updates(input, { ...permission, canContinue: async () => false }),
  ).toEqual({ state: "read-denied" });
  expect(u.connect).not.toHaveBeenCalled();
  expect(await updates(input, permission)).toEqual({
    state: "available",
    candidateVersion: "4.0.21.1",
  });
  expect(u.exchange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ method: "GET", path: "/arr/api/v3/update" }),
    256 * 1024,
    expect.any(AbortSignal),
  );
  expect(u.key.every((byte) => byte === 0)).toBe(true);
});

test("calendar observation uses one admitted exact GET for each native kind; revoked permission cannot reach the channel", async () => {
  for (const kind of ["Sonarr", "Radarr"] as const) {
    const f = fixture(),
      window = {
        kind: "near" as const,
        slot: 1,
        from: "2026-12-01",
        to: "2026-12-31",
      },
      target = { ...input, kind };
    f.reply.body = Buffer.from(
      JSON.stringify(
        kind === "Sonarr"
          ? [
              {
                id: 22,
                tvdbId: 999,
                seriesId: 3,
                seasonNumber: 1,
                episodeNumber: 2,
                series: { id: 3, title: "Fixture" },
                airDateUtc: "2026-12-10T00:00:00Z",
                hasFile: true,
                episodeFileId: 5,
              },
            ]
          : [
              {
                id: 22,
                tmdbId: 999,
                title: "Fixture",
                digitalRelease: "2026-12-10",
                hasFile: true,
                movieFileId: 5,
                path: "/dev/fixture",
              },
            ],
      ),
    );
    const read = createVerifiedNativeCalendarObservationReader(f),
      signal = new AbortController().signal;
    expect(
      await read(target, { signal, canContinue: async () => false }, window),
    ).toBeNull();
    expect(f.connect).not.toHaveBeenCalled();
    const rows = await read(
      target,
      { signal, canContinue: async () => true },
      window,
    );
    expect(rows).toMatchObject([
      {
        nativeId: 22,
        fileState: true,
        mediaKind: kind === "Sonarr" ? "episode" : "movie",
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("/dev/fixture");
    expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        method: "GET",
        path:
          kind === "Sonarr"
            ? "/arr/api/v3/calendar?start=2026-12-01T00%3A00%3A00.000Z&end=2026-12-31T23%3A59%3A59.999Z&includeSeries=true&unmonitored=true"
            : "/arr/api/v3/calendar?start=2026-12-01T00%3A00%3A00.000Z&end=2026-12-31T23%3A59%3A59.999Z&unmonitored=true",
      }),
      maxVerifiedArrReadBytes,
      expect.any(AbortSignal),
    );
    expect(f.key.every((b) => b === 0)).toBe(true);
  }
});

test("reconciliation observes only one exact native registration using two bounded GETs, never metadata or writes", async () => {
  for (const [rows, positive] of [
    [
      [{ id: 81, tmdbId: 420, title: "Fixture", year: 2025, hasFile: false }],
      true,
    ],
    [[{ id: 81, tmdbId: 421, title: "Fixture", year: 2025 }], false],
    [[], false],
    [
      [
        { id: 81, tmdbId: 420, title: "Fixture", year: 2025 },
        { id: 82, tmdbId: 420, title: "Duplicate", year: 2025 },
      ],
      false,
    ],
  ] as const) {
    const f = fixture();
    f.readKey.mockImplementation(async () =>
      Buffer.from("synthetic-key-for-fixture"),
    );
    f.exchange.mockResolvedValueOnce({
      ...f.reply,
      body: Buffer.from(
        JSON.stringify({ appName: "Radarr", version: "7.0.3.10918" }),
      ),
    });
    f.exchange.mockResolvedValueOnce({
      ...f.reply,
      body: Buffer.from(JSON.stringify(rows)),
    });
    const read = createVerifiedRadarrMovieRegistrationObservation(f);
    const permission = {
      signal: new AbortController().signal,
      canContinue: async () => true,
    };
    expect(await read(input, permission, 420)).toBeNull();
    const radarr = { ...input, kind: "Radarr" } as const;
    expect(await read(radarr, permission, 0)).toBeNull();
    expect(f.exchange).not.toHaveBeenCalled();
    const result = await read(radarr, permission, 420);
    if (positive)
      expect(result).toEqual({
        tmdbId: 420,
        nativeMovieId: 81,
        observedAtMs: expect.any(Number),
      });
    else expect(result).toBeNull();
    const requests = f.exchange.mock.calls as unknown as [
      { method: string; path: string },
    ][];
    expect(requests.map(([q]) => [q.method, q.path])).toEqual([
      ["GET", "/arr/api/v3/system/status"],
      ["GET", "/arr/api/v3/movie?tmdbId=420"],
    ]);
  }
});
test("series addition evidence reads exact registration first then known seasons and selected private references; monitored write plans fail closed", async () => {
  const source = "arr-11111111-2222-4333-8444-555555555555",
    activationId = "11111111-2222-4333-8444-555555555555",
    writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
  const request = { ...input, instanceId: source };
  const intent = {
    operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    source,
    activationId,
    writeEpoch,
    revision: "a".repeat(64),
    tvdbId: 420,
    selection: {
      profileId: 2,
      folderId: 3,
      tagIds: [4],
      seriesType: "standard",
      seasonFolder: true,
      mode: "unmonitored",
      seasonSelection: { kind: "none" },
      includeSpecials: false,
      futureSeasons: false,
    },
    evidenceDigest: "0".repeat(64),
    channel: "web",
  };
  const path = (x: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(x)),
  });
  const f = fixture();
  f.readKey.mockImplementation(async () =>
    Buffer.from("synthetic-key-for-fixture"),
  );
  const admission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  const read = createVerifiedSonarrSeriesAdditionEvidenceReader({
    ...f,
    admit: createArrPrivateTargetPolicy([
      {
        instanceId: source,
        baseUrl: request.storedBaseUrl,
        addresses: request.addresses,
      },
    ]),
  });
  expect(
    await read(request, admission, {
      ...intent,
      selection: { ...intent.selection, mode: "monitor-only" },
    }),
  ).toBeNull();
  expect(f.exchange).not.toHaveBeenCalled();
  f.exchange
    .mockResolvedValueOnce(path({ appName: "Sonarr", version: "4.0.20.3014" }))
    .mockResolvedValueOnce(path([{ id: 81, tvdbId: 420, title: "Existing" }]));
  expect(await read(request, admission, intent)).toBeNull();
  expect(f.exchange).toHaveBeenCalledTimes(2);
  f.exchange.mockClear();
  f.exchange
    .mockResolvedValueOnce(path({ appName: "Sonarr", version: "4.0.20.3014" }))
    .mockResolvedValueOnce(path([]))
    .mockResolvedValueOnce(
      path([
        {
          id: 0,
          tvdbId: 420,
          title: "Fixture series",
          year: 2025,
          seasons: [{ seasonNumber: 0 }, { seasonNumber: 1 }],
          seriesType: "standard",
        },
      ]),
    )
    .mockResolvedValueOnce(path([{ id: 2, name: "HD", cutoff: 7 }]))
    .mockResolvedValueOnce(path([{ id: 3, path: "/fixture/series" }]))
    .mockResolvedValueOnce(path([{ id: 4, label: "family" }]));
  expect(await read(request, admission, intent)).toMatchObject({
    source,
    activationId,
    writeEpoch,
    revision: intent.revision,
    tvdbId: 420,
    seasons: [0, 1],
    registration: "not-observed",
    profile: { id: 2, nativeDigest: expect.stringMatching(/^[0-9a-f]{64}$/) },
    folder: { id: 3, path: "/fixture/series" },
  });
  const calls = f.exchange.mock.calls as unknown as [
    { method: string; path: string },
  ][];
  expect(calls.map(([q]) => [q.method, q.path])).toEqual([
    ["GET", "/arr/api/v3/system/status"],
    ["GET", "/arr/api/v3/series?tvdbId=420"],
    ["GET", "/arr/api/v3/series/lookup?term=tvdb%3A420"],
    ["GET", "/arr/api/v3/qualityprofile"],
    ["GET", "/arr/api/v3/rootfolder"],
    ["GET", "/arr/api/v3/tag"],
  ]);
});

test("Sonarr positive receipt reconciliation reads only exact source status and TVDB registration", async () => {
  for (const [rows, positive] of [
    [[{ id: 81, tvdbId: 420, title: "Fixture", year: 2025 }], true],
    [[{ id: 81, tvdbId: 421, title: "Other" }], false],
    [[], false],
    [
      [
        { id: 81, tvdbId: 420, title: "Fixture" },
        { id: 82, tvdbId: 420, title: "Duplicate" },
      ],
      false,
    ],
  ] as const) {
    const f = fixture();
    f.readKey.mockImplementation(async () =>
      Buffer.from("synthetic-key-for-fixture"),
    );
    f.exchange.mockResolvedValueOnce(f.reply).mockResolvedValueOnce({
      ...f.reply,
      body: Buffer.from(JSON.stringify(rows)),
    });
    const read = createVerifiedSonarrSeriesRegistrationObservation(f);
    const permission = {
      signal: new AbortController().signal,
      canContinue: async () => true,
    };
    expect(
      await read({ ...input, kind: "Radarr" }, permission, 420),
    ).toBeNull();
    expect(await read(input, permission, 0)).toBeNull();
    expect(f.exchange).not.toHaveBeenCalled();
    const result = await read(input, permission, 420);
    if (positive)
      expect(result).toEqual({
        tvdbId: 420,
        nativeSeriesId: 81,
        observedAtMs: expect.any(Number),
      });
    else expect(result).toBeNull();
    const requests = f.exchange.mock.calls as unknown as [
      { method: string; path: string },
    ][];
    expect(requests.map(([q]) => [q.method, q.path])).toEqual([
      ["GET", "/arr/api/v3/system/status"],
      ["GET", "/arr/api/v3/series?tvdbId=420"],
    ]);
  }
  const f = fixture();
  const read = createVerifiedSonarrSeriesRegistrationObservation(f);
  const permission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  f.reply.body = Buffer.from(
    JSON.stringify({ appName: "Sonarr", version: "0.1.0" }),
  );
  expect(await read(input, permission, 420)).toBeNull();
  expect(f.exchange).toHaveBeenCalledOnce();
});

test("episode monitoring evidence requires exact pinned series and stable two-read configuration", async () => {
  const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
  const request = { ...input, instanceId: source };
  const raw = {
    source,
    activationId: "11111111-2222-4333-8444-555555555555",
    writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
    revision: "a".repeat(64),
    operationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    channel: "web",
    seriesId: 8,
    tvdbId: 420,
    operation: "add-only",
    includeSpecials: false,
    targets: [{ id: 12, tvdbId: 102, seasonNumber: 2, episodeNumber: 1 }],
    evidenceDigest: "0".repeat(64),
  };
  const series = {
    id: 8,
    tvdbId: 420,
    monitored: true,
    monitorNewItems: "none",
    qualityProfileId: 1,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/series",
    seasons: [{ seasonNumber: 2, monitored: false }],
    tags: [],
  };
  const episode = {
    id: 12,
    tvdbId: 102,
    seriesId: 8,
    seasonNumber: 2,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  };
  const permit = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  for (const [first, rows, last, positive] of [
    [series, [episode], series, true],
    [series, [episode], { ...series, monitored: false }, false],
    [{ ...series, tvdbId: 421 }, [episode], { ...series, tvdbId: 421 }, false],
    [series, [{ ...episode, seriesId: 9 }], series, false],
    [series, [], series, false],
    [series, [episode, episode], series, false],
  ] as const) {
    const f = fixture();
    const admit = createArrPrivateTargetPolicy([
      {
        instanceId: source,
        baseUrl: request.storedBaseUrl,
        addresses: [address],
      },
    ]);
    f.readKey.mockImplementation(async () =>
      Buffer.from("synthetic-key-for-fixture"),
    );
    const response = (body: unknown) => ({
      ...f.reply,
      body: Buffer.from(JSON.stringify(body)),
    });
    f.exchange
      .mockResolvedValueOnce(f.reply)
      .mockResolvedValueOnce(response(first))
      .mockResolvedValueOnce(response(rows))
      .mockResolvedValueOnce(response(last));
    const read = createVerifiedSonarrEpisodeMonitoringEvidenceReader({
      ...f,
      admit,
    });
    expect(await read({ ...request, kind: "Radarr" }, permit, raw)).toBeNull();
    expect(
      await read(request, permit, {
        ...raw,
        source: "arr-00000000-0000-0000-0000-000000000000",
      }),
    ).toBeNull();
    expect(await read(request, permit, { ...raw, seriesId: 0 })).toBeNull();
    expect(
      await read(request, { ...permit, canContinue: async () => false }, raw),
    ).toBeNull();
    expect(f.exchange).not.toHaveBeenCalled();
    const result = await read(request, permit, raw);
    if (positive)
      expect(result).toMatchObject({
        source,
        series: { id: 8, tvdbId: 420, monitored: true },
        episodes: [{ id: 12, monitored: false }],
      });
    else expect(result).toBeNull();
    const calls = f.exchange.mock.calls as unknown as [
      { method: string; path: string },
    ][];
    expect(calls.map(([q]) => [q.method, q.path])).toEqual([
      ["GET", "/arr/api/v3/system/status"],
      ["GET", "/arr/api/v3/series/8"],
      ["GET", "/arr/api/v3/episode?seriesId=8"],
      ["GET", "/arr/api/v3/series/8"],
    ]);
  }
  const f = fixture();
  const admit = createArrPrivateTargetPolicy([
    {
      instanceId: source,
      baseUrl: request.storedBaseUrl,
      addresses: [address],
    },
  ]);
  f.reply.body = Buffer.from(
    JSON.stringify({ appName: "Sonarr", version: "0.1.0" }),
  );
  expect(
    await createVerifiedSonarrEpisodeMonitoringEvidenceReader({ ...f, admit })(
      request,
      permit,
      raw,
    ),
  ).toBeNull();
  expect(f.exchange).toHaveBeenCalledOnce();
});

test("mode evidence preserves exact native UTC dates and rejects malformed or unrelated rows", async () => {
  const source = "arr-11111111-2222-4333-8444-555555555555";
  const request = { ...input, instanceId: source, kind: "Sonarr" } as const;
  const raw = {
    source,
    activationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
    revision: "a".repeat(64),
    seriesId: 8,
    tvdbId: 420,
  };
  const series = {
    id: 8,
    tvdbId: 420,
    monitored: true,
    monitorNewItems: "none",
    qualityProfileId: 1,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/series",
    seasons: [{ seasonNumber: 2, monitored: false }],
    tags: [],
  };
  const episode = {
    id: 12,
    tvdbId: 102,
    seriesId: 8,
    seasonNumber: 2,
    episodeNumber: 1,
    monitored: false,
    hasFile: false,
    episodeFileId: 0,
  };
  const permit = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  for (const [rows, last, expected] of [
    [
      [{ ...episode, airDateUtc: "2027-01-01T01:00:00+01:00" }],
      series,
      Date.parse("2027-01-01T00:00:00Z"),
    ],
    [[episode], series, null],
    [[{ ...episode, airDateUtc: "2027-01-01" }], series, undefined],
    [[{ ...episode, seriesId: 9 }], series, undefined],
    [[episode], { ...series, monitored: false }, undefined],
  ] as const) {
    const f = fixture();
    f.readKey.mockImplementation(async () =>
      Buffer.from("synthetic-key-for-fixture"),
    );
    const response = (body: unknown) => ({
      ...f.reply,
      body: Buffer.from(JSON.stringify(body)),
    });
    f.exchange
      .mockResolvedValueOnce(f.reply)
      .mockResolvedValueOnce(response(series))
      .mockResolvedValueOnce(response(rows))
      .mockResolvedValueOnce(response(last));
    const read = createVerifiedSonarrEpisodeModeEvidenceReader({
      ...f,
      admit: createArrPrivateTargetPolicy([
        {
          instanceId: source,
          baseUrl: request.storedBaseUrl,
          addresses: [address],
        },
      ]),
    });
    const result = await read(request, permit, raw);
    if (expected === undefined) expect(result).toBeNull();
    else
      expect(result).toMatchObject({
        snapshot: { series: { id: 8, tvdbId: 420 } },
        airDates: [
          { id: 12, seasonNumber: 2, episodeNumber: 1, airDateMs: expected },
        ],
      });
    const calls = f.exchange.mock.calls as unknown as [
      { method: string; path: string },
    ][];
    expect(calls.map(([q]) => [q.method, q.path])).toEqual([
      ["GET", "/arr/api/v3/system/status"],
      ["GET", "/arr/api/v3/series/8"],
      ["GET", "/arr/api/v3/episode?seriesId=8"],
      ["GET", "/arr/api/v3/series/8"],
    ]);
  }
});

test("known Radarr collections require the exact permitted source and only two bounded GETs", async () => {
  const source = "arr-11111111-2222-4333-8444-555555555555";
  const request = { ...input, instanceId: source, kind: "Radarr" } as const;
  const query = { source, selection: { mode: "tmdb", id: 777 } };
  const f = fixture();
  f.readKey.mockImplementation(async () =>
    Buffer.from("synthetic-key-for-fixture"),
  );
  const read = createVerifiedPrivateRadarrCollectionsReader({
    ...f,
    admit: createArrPrivateTargetPolicy([
      {
        instanceId: source,
        baseUrl: input.storedBaseUrl,
        addresses: [address],
      },
    ]),
  });
  const permission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  expect(
    await read({ ...request, kind: "Sonarr" }, permission, query),
  ).toBeNull();
  expect(
    await read(request, permission, {
      ...query,
      source: "arr-33333333-4444-4555-8666-777777777777",
    }),
  ).toBeNull();
  expect(
    await read(
      request,
      { ...permission, canContinue: async () => false },
      query,
    ),
  ).toBeNull();
  expect(f.connect).not.toHaveBeenCalled();
  f.exchange.mockResolvedValueOnce({
    ...f.reply,
    body: Buffer.from(
      JSON.stringify({ appName: "Radarr", version: "7.0.3.10918" }),
    ),
  });
  f.exchange.mockResolvedValueOnce({
    ...f.reply,
    body: Buffer.from(
      JSON.stringify([
        {
          id: 7,
          tmdbId: 777,
          title: "Fiction",
          monitored: false,
          searchOnAdd: false,
          movies: [],
        },
      ]),
    ),
  });
  expect(await read(request, permission, query)).toMatchObject({
    state: "detail",
    source,
    collection: {
      nativeId: 7,
      tmdbId: 777,
      metadataCompleteness: "not-established",
    },
  });
  const calls = f.exchange.mock.calls as unknown as [
    { method: string; path: string },
    number,
  ][];
  expect(calls.map(([q, max]) => [q.method, q.path, max])).toEqual([
    ["GET", "/arr/api/v3/system/status", 32 * 1024],
    ["GET", "/arr/api/v3/collection?tmdbId=777", 1024 * 1024],
  ]);
});

test("incompatible Radarr does not read a collection and revoked permission removes the observation", async () => {
  const source = "arr-11111111-2222-4333-8444-555555555555";
  const request = { ...input, instanceId: source, kind: "Radarr" } as const;
  const query = { source, selection: { mode: "known" } };
  for (const compatible of [false, true]) {
    const f = fixture();
    f.readKey.mockImplementation(async () =>
      Buffer.from("synthetic-key-for-fixture"),
    );
    f.exchange.mockResolvedValueOnce({
      ...f.reply,
      body: Buffer.from(
        JSON.stringify({
          appName: "Radarr",
          version: compatible ? "7.0.3.10918" : "6.0.0.0",
        }),
      ),
    });
    let enabled = true;
    f.exchange.mockImplementationOnce(async () => {
      enabled = false;
      return { ...f.reply, body: Buffer.from("[]") };
    });
    const read = createVerifiedPrivateRadarrCollectionsReader({
      ...f,
      admit: createArrPrivateTargetPolicy([
        {
          instanceId: source,
          baseUrl: input.storedBaseUrl,
          addresses: [address],
        },
      ]),
    });
    const result = await read(
      request,
      {
        signal: new AbortController().signal,
        canContinue: async () => enabled,
      },
      query,
    );
    if (compatible) {
      expect(result).toBeNull();
      expect(f.exchange).toHaveBeenCalledTimes(2);
    } else {
      expect(result).toEqual({ state: "incompatible", source });
      expect(f.exchange).toHaveBeenCalledTimes(1);
    }
  }
});

test("exact episode history is an admitted fixed GET and rejects missing or foreign scope before exposing evidence", async () => {
  const permission = {
    signal: new AbortController().signal,
    canContinue: async () => true,
  };
  const invalid = fixture(),
    readInvalid = createVerifiedPrivateHistoryReader(invalid);
  expect(
    await readInvalid(
      { ...input, kind: "Radarr" },
      permission,
      1,
      7,
      undefined,
      undefined,
      91,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await readInvalid(
      input,
      permission,
      1,
      undefined,
      undefined,
      undefined,
      91,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await readInvalid(input, permission, 1, 7, undefined, undefined, 0),
  ).toEqual({ state: "unavailable" });
  expect(invalid.connect).not.toHaveBeenCalled();
  const row = {
    id: 1,
    seriesId: 7,
    episodeId: 91,
    eventType: "grabbed",
    date: "2026-12-01T10:00:00Z",
  };
  const page = (records: unknown[]) => ({
    page: 1,
    pageSize: 25,
    totalRecords: records.length,
    records,
  });
  for (const records of [
    [{ ...row, episodeId: 92 }],
    [{ ...row, seriesId: 8 }],
    [{ ...row, episodeId: undefined }],
  ]) {
    const f = fixture(),
      observer = vi.fn();
    f.reply.body = Buffer.from(JSON.stringify(page(records)));
    expect(
      await createVerifiedPrivateHistoryReader(f)(
        input,
        permission,
        1,
        7,
        undefined,
        observer,
        91,
      ),
    ).toEqual({ state: "unavailable" });
    expect(observer).not.toHaveBeenCalled();
  }
  for (const records of [[], [row]]) {
    const f = fixture(),
      observer = vi.fn();
    const raw = page(records);
    f.reply.body = Buffer.from(JSON.stringify(raw));
    const result = await createVerifiedPrivateHistoryReader(f)(
      input,
      permission,
      1,
      7,
      undefined,
      observer,
      91,
    );
    expect(result).toMatchObject({
      state: "observed",
      totalRecords: records.length,
    });
    expect(observer).toHaveBeenCalledOnce();
    expect(observer).toHaveBeenCalledWith(raw, result);
    expect(f.exchange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        method: "GET",
        path: "/arr/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=7&episodeId=91",
      }),
      expect.any(Number),
      expect.any(AbortSignal),
    );
  }
});

test("an explicit private statistical read projects whitelisted genre and validated series bytes, default catalogue is unchanged", async () => {
  const f = fixture();
  f.reply.body = Buffer.from(
    JSON.stringify([
      {
        id: 1,
        title: "Private series",
        year: 2026,
        monitored: true,
        genres: ["Drama", "Sci-Fi", "/private/genre"],
        statistics: { episodeFileCount: 2, sizeOnDisk: 123, path: "PRIVATE" },
      },
      {
        id: 2,
        title: "Empty",
        year: 2025,
        monitored: false,
        genres: [],
        statistics: { episodeFileCount: 0, sizeOnDisk: 0 },
      },
      {
        id: 3,
        title: "Invalid",
        year: 2025,
        monitored: false,
        genres: [42],
        statistics: { episodeFileCount: 1, sizeOnDisk: 0 },
      },
    ]),
  );
  const fallbackFixture = fixture();
  fallbackFixture.reply.body = Buffer.from(f.reply.body);
  const permit = {
    signal: AbortSignal.timeout(1000),
    canContinue: async () => true,
  };
  const result = await createVerifiedPrivateWebCatalogue(f, true)(
    input,
    permit,
  );
  expect(result).toMatchObject({
    kind: "sonarr",
    library: {
      series: [
        {
          genreKeys: ["drama", "science-fiction", "other"],
          reportedSeriesBytes: 123,
        },
        { genreKeys: [], reportedSeriesBytes: 0 },
        { reportedEpisodeFiles: 1 },
      ],
    },
  });
  expect(JSON.stringify(result)).not.toContain("/private/genre");
  if (!result || !("kind" in result) || result.kind !== "sonarr")
    throw Error("Missing observation");
  expect(result.library.series[2]).not.toHaveProperty("genreKeys");
  expect(result.library.series[2]).not.toHaveProperty("reportedSeriesBytes");
  const fallback = await createVerifiedPrivateWebCatalogue(fallbackFixture)(
    input,
    { signal: AbortSignal.timeout(1000), canContinue: async () => true },
  );
  if (!fallback || !("kind" in fallback) || fallback.kind !== "sonarr")
    throw Error("Missing observation");
  expect(fallback.library.series[0]).not.toHaveProperty("genreKeys");
  expect(fallback.library.series[0]).not.toHaveProperty("reportedSeriesBytes");
});
