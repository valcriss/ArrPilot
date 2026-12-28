import { expect, test, vi } from "vitest";
import { createReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import { createArrPrivateTargetPolicy } from "../network/arr-private-target.js";
import {
  withTransientNativeReleaseGrab,
  consumeTransientNativeReleaseGrab,
  fingerprintTransientNativeReleaseGrab,
  completeEmptyNativeDuplicateEvidence,
} from "./private-release-grab-material.js";
import {
  createVerifiedReleaseGrabTransport,
  projectReleaseGrabAcceptance,
} from "./verified-release-grab-transport.js";
const source = {
  kind: "Radarr" as const,
  instanceId: "arr-11111111-2222-4333-8444-555555555555",
  storedBaseUrl: "https://films.fixture.invalid:9443/arr/",
  addresses: ["10.8.4.2"],
};
const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const id = {
  sourceId: source.instanceId,
  operationId: "11111111-2222-4333-8444-555555555555",
  target,
};
const request = {
  ...id,
  operation: "release-grab" as const,
  channel: "mcp" as const,
};
const material = {
  guid: "https://fixture.invalid/opaque?token=fictitious",
  indexerId: 12,
};
function fixture() {
  const key = Buffer.from("fictional-key"),
    body = Buffer.from(
      JSON.stringify({ ...material, downloadUrl: "https://no-fetch.invalid/" }),
    );
  const response = { status: 200, contentType: "application/json", body };
  const dispatch = vi.fn<
      Awaited<
        ReturnType<
          NonNullable<
            Parameters<typeof createVerifiedReleaseGrabTransport>[0]["connect"]
          >
        >
      >["dispatch"]
    >(async () => response),
    close = vi.fn();
  const connect = vi.fn(async () => ({
    peer: () => ({
      address: source.addresses[0]!,
      port: 9443,
      tls: {
        authorized: true,
        identity: "films.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    dispatch,
    close,
  }));
  const canContinue = vi.fn(async () => true);
  const permission = { signal: new AbortController().signal, canContinue };
  const transport = createVerifiedReleaseGrabTransport({
    admit: createArrPrivateTargetPolicy([
      {
        instanceId: source.instanceId,
        baseUrl: source.storedBaseUrl,
        addresses: source.addresses,
      },
    ]),
    connect,
    readKey: async () => Buffer.from(key),
  });
  return {
    transport,
    permission,
    response,
    dispatch,
    close,
    canContinue,
    connect,
  };
}
test("native acknowledgment is only an exact cache-key echo and never a transfer", () => {
  expect(
    projectReleaseGrabAcceptance(material, {
      ...material,
      downloadUrl: "private",
    }),
  ).toEqual({ status: "accepted" });
  for (const r of [
    { ...material, guid: "other" },
    { ...material, indexerId: 13 },
    { ...material, shouldOverride: true },
    null,
    {},
  ])
    expect(projectReleaseGrabAcceptance(material, r)).toEqual({
      status: "unknown",
    });
});
test("transient payload is not serialized and can be consumed only for matching exact admitted operation", async () => {
  const f = fixture();
  const result = await withTransientNativeReleaseGrab(
    id,
    material,
    async (cap) => {
      expect(JSON.stringify(cap)).not.toContain("fictitious");
      expect(
        await f.transport(source, f.permission, { ...cap })(request),
      ).toEqual({ status: "unknown" });
      const send = f.transport(source, f.permission, cap);
      expect(await send({ ...request, guid: "user-provided" })).toEqual({
        status: "unknown",
      });
      expect(await send(request)).toEqual({ status: "accepted" });
      expect(await send(request)).toEqual({ status: "unknown" });
      return true;
    },
  );
  expect(result).toBe(true);
  expect(f.dispatch).toHaveBeenCalledTimes(1);
  expect(f.dispatch.mock.calls[0]?.[0]).toMatchObject({
    path: "/arr/api/v3/release",
    authority: "films.fixture.invalid:9443",
    release: material,
  });
  expect([...f.response.body].every((x) => x === 0)).toBe(true);
  expect(f.close).toHaveBeenCalled();
});
test("refuses wrong source, target, revoked permission, ambiguous echo and mismatched or unavailable duplicate evidence", async () => {
  const f = fixture();
  await withTransientNativeReleaseGrab(id, material, async (cap) => {
    const send = f.transport(source, f.permission, cap);
    expect(
      await send({
        ...request,
        sourceId: "arr-22222222-2222-4333-8444-555555555555",
      }),
    ).toEqual({ status: "unknown" });
    expect(
      await send({ ...request, target: { ...target, movieId: 7 } }),
    ).toEqual({ status: "unknown" });
    expect(f.dispatch).not.toHaveBeenCalled();
    return true;
  });
  await withTransientNativeReleaseGrab(id, material, async (cap) => {
    f.canContinue.mockResolvedValue(false);
    expect(await f.transport(source, f.permission, cap)(request)).toEqual({
      status: "unknown",
    });
    expect(f.dispatch).not.toHaveBeenCalled();
    return true;
  });
  await withTransientNativeReleaseGrab(id, material, async (cap) => {
    f.canContinue.mockResolvedValue(true);
    f.response.status = 409;
    expect(await f.transport(source, f.permission, cap)(request)).toEqual({
      status: "unknown",
    });
    expect(f.dispatch).toHaveBeenCalledTimes(1);
    return true;
  });
  expect(
    await withTransientNativeReleaseGrab(
      id,
      { ...material, shouldOverride: true },
      async () => true,
    ),
  ).toBeNull();
  expect(
    await withTransientNativeReleaseGrab(id, material, async (cap) =>
      consumeTransientNativeReleaseGrab(cap, {
        ...id,
        operationId: "22222222-2222-4333-8444-555555555555",
      }),
    ),
  ).toBeNull();
  const t = Date.now();
  const page = {
    state: "observed",
    observedAt: new Date(t).toISOString(),
    totalRecords: 0,
    examined: 0,
    more: false,
    matches: [],
  };
  const e = {
    scope: "first-queue-and-history-pages",
    nativeFilter: "movie",
    queue: page,
    history: page,
    result: "not-proven",
  };
  expect(completeEmptyNativeDuplicateEvidence(e, target, t, t)).toBe(true);
  expect(
    completeEmptyNativeDuplicateEvidence(
      { ...e, queue: { ...page, totalRecords: 1, examined: 1 } },
      target,
      t,
      t,
    ),
  ).toBe(false);
  expect(completeEmptyNativeDuplicateEvidence(e, target, t, t + 31000)).toBe(
    false,
  );
});

test("only the live exact grab capability can derive a receipt fingerprint, with no raw identity on its surface", async () => {
  const fingerprints = createReleaseEvidenceFingerprints(Buffer.alloc(32, 7));
  const scope = {
    actor: "owner",
    source: id.sourceId,
    activationId: "22222222-3333-4444-8555-666666666666",
    operationId: id.operationId,
    target,
  };
  const evidence = {
    guid: material.guid,
    indexer: "Fixture",
    protocol: "usenet",
  };
  let retained:
    Parameters<typeof fingerprintTransientNativeReleaseGrab>[0] | undefined;
  await withTransientNativeReleaseGrab(
    id,
    material,
    async (cap) => {
      retained = cap;
      expect(
        fingerprintTransientNativeReleaseGrab({ ...cap }, scope, fingerprints),
      ).toBeNull();
      expect(
        fingerprintTransientNativeReleaseGrab(
          cap,
          { ...scope, operationId: "33333333-4444-4555-8666-777777777777" },
          fingerprints,
        ),
      ).toBeNull();
      const proof = fingerprintTransientNativeReleaseGrab(
        cap,
        scope,
        fingerprints,
      )!;
      expect(fingerprints.compare(proof, scope, evidence)).toEqual({
        state: "match",
        basis: "reported-reference",
      });
      expect(JSON.stringify(proof)).not.toContain(material.guid);
      expect(consumeTransientNativeReleaseGrab(cap, id)).toEqual(material);
      expect(
        fingerprintTransientNativeReleaseGrab(cap, scope, fingerprints),
      ).toBeNull();
      return true;
    },
    evidence,
  );
  expect(
    retained &&
      fingerprintTransientNativeReleaseGrab(retained, scope, fingerprints),
  ).toBeNull();
  await withTransientNativeReleaseGrab(
    id,
    material,
    async (cap) => {
      expect(
        fingerprintTransientNativeReleaseGrab(cap, scope, fingerprints),
      ).toBeNull();
      return true;
    },
    { ...evidence, guid: "different" },
  );
});
