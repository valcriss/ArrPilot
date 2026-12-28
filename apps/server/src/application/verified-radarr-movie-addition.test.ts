import {
  privateCatalogueObservationAvailable,
  privateCatalogueObservationEpoch,
  readPrivateCatalogueObservation,
  invalidatePrivateCatalogueObservations,
} from "./private-catalogue-observation-cache.js";
import { expect, test, vi } from "vitest";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import { createVerifiedRadarrMovieAdditionTransport } from "./verified-radarr-movie-addition.js";
import {
  bindMovieAdditionEvidence,
  type MovieAdditionIntent,
  type MovieAdditionEvidence,
} from "./radarr-addition-contract.js";
const source = {
    kind: "Radarr" as const,
    instanceId: "arr-11111111-2222-4333-8444-555555555555",
    storedBaseUrl: "https://films.lan:9443/arr/",
    addresses: ["10.8.4.2"],
  },
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const evidence: MovieAdditionEvidence = {
  source: source.instanceId,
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
  source: source.instanceId,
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
};
type Options = Parameters<typeof createVerifiedRadarrMovieAdditionTransport>[0];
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
    tls: { authorized: true, identity: "films.lan", protocol: "TLSv1.3" },
  }));
  const response = {
    status: 201,
    contentType: "application/json",
    body: Buffer.from(
      JSON.stringify({
        id: 81,
        tmdbId: 420,
        qualityProfileId: 2,
        rootFolderPath: "/fixture/movies",
        monitored: false,
        minimumAvailability: "announced",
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
    transport: createVerifiedRadarrMovieAdditionTransport({
      admit,
      connect,
      readKey,
    }),
  };
}
test("single pinned exact Radarr POST with verified peer and no replay", async () => {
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
    nativeMovieId: 81,
    tmdbId: 420,
    searchRequested: false,
    download: "not-verified",
  });
  expect(f.dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "/arr/api/v3/movie",
      authority: "films.lan:9443",
      command: {
        tmdbId: 420,
        title: "Synthetic movie",
        qualityProfileId: 2,
        rootFolderPath: "/fixture/movies",
        monitored: false,
        minimumAvailability: "announced",
        tags: [4],
        addOptions: { searchForMovie: false },
      },
    }),
    expect.any(AbortSignal),
  );
  expect(await bound(intent, evidence)).toEqual({ state: "unknown" });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(f.key.every((b) => b === 0)).toBe(true);
  expect(f.close).toHaveBeenCalled();
});
test("authorized native dispatch invalidates cached observations even on ambiguous outcome", async () => {
  invalidatePrivateCatalogueObservations();
  const scope = ["synthetic mutation cache test"];
  const page = {
    state: "observed" as const,
    kind: "radarr" as const,
    page: 1,
    totalMatches: 0,
    nextPage: null,
    rows: [],
  };
  const load = vi.fn(async () => page);
  expect(await readPrivateCatalogueObservation(scope, load)).toMatchObject({
    reuse: "fresh",
  });
  expect(await readPrivateCatalogueObservation(scope, load)).toMatchObject({
    reuse: "cached",
  });
  const epoch = privateCatalogueObservationEpoch();
  const f = fixture();
  f.dispatch.mockImplementationOnce(async () => {
    expect(privateCatalogueObservationAvailable()).toBe(false);
    expect(privateCatalogueObservationEpoch()).not.toBe(epoch);
    expect(await readPrivateCatalogueObservation(scope, load)).toBeNull();
    throw Error("Synthetic ambiguous response");
  });
  expect(await f.transport(source, f.permission)(intent, evidence)).toEqual({
    state: "unknown",
  });
  expect(privateCatalogueObservationAvailable()).toBe(true);
  expect(await readPrivateCatalogueObservation(scope, load)).toMatchObject({
    reuse: "fresh",
  });
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(2);
  invalidatePrivateCatalogueObservations();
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
    tls: { authorized: true, identity: "films.lan", protocol: "TLSv1.3" },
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
