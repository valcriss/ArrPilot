import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import {
  activeArrInput,
  createActiveArrConnections,
} from "./active-arr-connection.js";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
const draftId = "arr-00000000-0000-0000-0000-000000000001";
const otherId = "arr-00000000-0000-0000-0000-000000000002";
const baseUrl = "https://arr.fixture.invalid/";
const address = "192.168.10.2";
const key = "fixture-not-real";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId, baseUrl, address, keySha256: "ab".repeat(32) }],
});
type Options = Parameters<typeof createActiveArrConnections>[0];
type Channel = Awaited<ReturnType<NonNullable<Options["connect"]>>>;
function fixture() {
  const store = {
    readPrivateArrDraftBinding: vi.fn(async () => ({
      id: draftId,
      kind: "sonarr",
      baseUrl,
      revision: "a".repeat(64),
    })),
    readApprovedArrDraftKey: vi.fn(async () => Buffer.from(key)),
    readActiveArrBinding: vi.fn<Options["store"]["readActiveArrBinding"]>(
      async () => null,
    ),
    runArrCommandLedger: vi.fn<Options["store"]["runArrCommandLedger"]>(
      async () => ({ state: "listed", next: null, receipts: [] }),
    ),
    readActiveArrKey: vi.fn(async () => null),
    activateArrConnection: vi.fn(async () => true),
    disableArrConnection: vi.fn(async () => true),
    listActiveArrSources: vi.fn<Options["store"]["listActiveArrSources"]>(
      async () => [],
    ),
  };
  let version = "4.0.20.3014",
    refsAvailable = true;
  const connect: Options["connect"] = vi.fn(async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: {
        approved: true,
        authorized: true,
        identity: "arr.fixture.invalid",
        protocol: "TLSv1.3",
      },
    }),
    close: () => undefined,
    async exchange(request: Parameters<Channel["exchange"]>[0]) {
      expect(request.method).toBe("GET");
      const content = request.path.endsWith("/status")
        ? { appName: "Sonarr", version }
        : request.path.endsWith("/qualityprofile")
          ? [{ id: 1, name: "HD" }]
          : [{ id: 1, path: "/fixture" }];
      return {
        status: refsAvailable ? 200 : 503,
        contentType: "application/json",
        body: Buffer.from(JSON.stringify(content)),
      };
    },
  }));
  const options = {
    approval,
    store: store as unknown as Options["store"],
    openEnvelope: () => null,
    connect,
  };
  const activation = createActiveArrConnections(options),
    token = createWebSessionToken();
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
  };
  const run = (input: unknown, scope = "browser-a", actor = "admin") =>
    activation(
      actor,
      token.token,
      scope,
      activeArrInput.parse(input),
      permission,
    );
  return {
    store,
    connect,
    run,
    activation,
    token,
    permission,
    changeVersion: () => {
      version = "4.0.21.123";
    },
    unavailable: () => {
      refsAvailable = false;
    },
  };
}
test("a one-use activation proof is scoped to the browser, source, actor and exact observed version", async () => {
  const f = fixture();
  expect(await f.run({ action: "list" })).toEqual({
    state: "listed",
    items: [],
    truncated: false,
  });
  f.store.listActiveArrSources.mockResolvedValueOnce(null);
  expect(await f.run({ action: "list" })).toEqual({ state: "unavailable" });
  expect(await f.run({ action: "test", draftId: otherId })).toEqual({
    state: "not-approved",
  });
  const tested = await f.run({ action: "test", draftId });
  if (tested.state !== "tested") throw Error("fixture test failed");
  const confirm = { action: "activate", draftId, proof: tested.proof };
  expect(f.connect).toHaveBeenCalledTimes(3);
  expect(await f.run(confirm, "browser-b")).toEqual({ state: "stale" });
  expect(await f.run(confirm, "browser-a", "other")).toEqual({
    state: "stale",
  });
  expect(f.connect).toHaveBeenCalledTimes(3);
  f.changeVersion();
  expect(await f.run(confirm)).toEqual({ state: "stale" });
  expect(f.store.activateArrConnection).not.toHaveBeenCalled();
  expect(await f.run(confirm)).toEqual({ state: "stale" });
  expect(f.connect).toHaveBeenCalledTimes(6);
  const fresh = await f.run({ action: "test", draftId });
  if (fresh.state !== "tested") throw Error("fixture test failed");
  expect(await f.run({ ...confirm, proof: fresh.proof })).toEqual({
    state: "activated",
    mode: "read-only",
  });
  expect(f.store.activateArrConnection).toHaveBeenCalledTimes(1);
  expect(await f.run({ ...confirm, proof: fresh.proof })).toEqual({
    state: "stale",
  });
  expect(await f.run({ action: "disable", draftId })).toEqual({
    state: "disabled",
  });
  expect(f.store.disableArrConnection).toHaveBeenCalledTimes(1);
  expect(await f.run({ action: "read", draftId })).toEqual({
    state: "draft-changed",
  });
  expect(f.store.readActiveArrBinding).toHaveBeenCalled();
});
test("invalid inputs, expiry and unavailable verification never activate or issue a proof", async () => {
  const f = fixture();
  expect(
    activeArrInput.safeParse({ action: "test", draftId, url: baseUrl }).success,
  ).toBe(false);
  expect(
    activeArrInput.safeParse({ action: "activate", draftId, proof: "forged" })
      .success,
  ).toBe(false);
  expect(
    await f.run({
      action: "activate",
      draftId,
      proof: "1111111111111." + "f".repeat(64),
    }),
  ).toEqual({ state: "stale" });
  expect(await f.run({ action: "test", draftId }, "")).toEqual({
    state: "denied",
  });
  expect(f.connect).not.toHaveBeenCalled();
  f.unavailable();
  expect(await f.run({ action: "test", draftId })).toEqual({
    state: "unavailable",
  });
  expect(f.store.activateArrConnection).not.toHaveBeenCalled();
});

test("active Web journal checks pinned binding and never contacts Arr", async () => {
  const f = fixture();
  const binding = {
    id: draftId,
    kind: "sonarr" as const,
    baseUrl,
    revision: "a".repeat(64),
  };
  expect(await f.run({ action: "journal", draftId })).toEqual({
    state: "denied",
  });
  expect(f.store.runArrCommandLedger).not.toHaveBeenCalled();
  f.store.readActiveArrBinding.mockResolvedValue(binding);
  expect(await f.run({ action: "journal", draftId })).toEqual({
    state: "journal",
    receipts: [],
    next: null,
  });
  expect(f.store.runArrCommandLedger).toHaveBeenCalledExactlyOnceWith(
    "admin",
    "list",
    { sourceId: draftId },
  );
  f.store.readActiveArrBinding
    .mockResolvedValueOnce(binding)
    .mockResolvedValueOnce({ ...binding, revision: "b".repeat(64) });
  expect(await f.run({ action: "journal", draftId })).toEqual({
    state: "denied",
  });
  expect(f.connect).not.toHaveBeenCalled();
});
