import { expect, test, vi } from "vitest";
import type { DurableOAuthReadConsent } from "@arrpilot/database";
import { createDurableOAuthFixtureReadConsent } from "./durable-oauth-fixture-read-consent.js";

const issuer = "https://arrpilot.example.test:8443",
  clientId = "fixture-client",
  accountId = "owner";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
function fixture() {
  let ready = true;
  const store: DurableOAuthReadConsent = {
    issuer,
    clientId,
    activate: vi.fn<DurableOAuthReadConsent["activate"]>(async () => true),
    read: vi.fn<DurableOAuthReadConsent["read"]>(async () => ({
      id: "grant",
      accountId,
      clientId,
      sources: [source],
    })),
    revokeSource: vi.fn(async () => true),
    revokeGrant: vi.fn(async () => true),
    close: vi.fn(),
  };
  const make = () =>
    createDurableOAuthFixtureReadConsent({
      store,
      issuer,
      accountId,
      clientId,
      sources: [source],
      administratorReady: async () => ready,
    });
  return {
    store,
    make,
    setReady(value: boolean) {
      ready = value;
    },
  };
}
function input() {
  const digest = new Uint8Array(32).fill(8);
  return {
    digest,
    id: "grant",
    accountId,
    clientId,
    sources: [source],
    stillSignedIn: async () => true,
    sessionDigest: () => digest,
  };
}

test("durable fixture approval requires exact actor/client, subset, read scope and originating session digest", async () => {
  const { store, make } = fixture();
  const approvals = make();
  for (const item of [
    { ...input(), accountId: "foreign" },
    { ...input(), clientId: "foreign" },
    { ...input(), sources: [source, foreign] },
    { ...input(), preferencesRead: true as const },
    { ...input(), mediaAdd: true as const },
    { ...input(), sessionDigest: () => null },
    { ...input(), stillSignedIn: async () => false },
  ])
    expect(await approvals.activate(item)).toBe(false);
  expect(store.activate).not.toHaveBeenCalled();
  const accepted = input();
  expect(await approvals.activate(accepted)).toBe(true);
  expect(store.activate).toHaveBeenCalledOnce();
  expect(accepted.digest).toEqual(new Uint8Array(32));
});

test("approval revoked if session or readiness changes after the mutation", async () => {
  const { store, make, setReady } = fixture();
  vi.mocked(store.activate).mockImplementationOnce(async () => {
    setReady(false);
    return true;
  });
  expect(await make().activate(input())).toBe(false);
  expect(store.revokeGrant).toHaveBeenCalledWith(accountId, "grant");
});

test("stored identity and source subset are rechecked; close and current readiness deny access", async () => {
  const { store, make, setReady } = fixture();
  const c = make();
  expect(await c.read("grant")).toMatchObject({ sources: [source] });
  for (const value of [
    { id: "wrong", accountId, clientId, sources: [source] },
    { id: "grant", accountId: "other", clientId, sources: [source] },
    { id: "grant", accountId, clientId: "wrong", sources: [source] },
    { id: "grant", accountId, clientId, sources: [foreign] },
  ]) {
    vi.mocked(store.read).mockResolvedValueOnce(value);
    expect(await c.read("grant")).toBeNull();
  }
  expect(await c.revokeSource("foreign", "grant", source)).toBe(false);
  expect(await c.revokeSource(accountId, "grant", foreign)).toBe(false);
  expect(await c.revokeSource(accountId, "grant", source)).toBe(true);
  setReady(false);
  expect(await c.read("grant")).toBeNull();
  setReady(true);
  c.close();
  expect(store.close).toHaveBeenCalledOnce();
  expect(await c.read("grant")).toBeNull();
  expect(await c.activate(input())).toBe(false);
  expect(() =>
    createDurableOAuthFixtureReadConsent({
      store,
      issuer: "https://other.example.test:8443",
      accountId,
      clientId,
      sources: [source],
      administratorReady: async () => true,
    }),
  ).toThrow("Invalid durable OAuth fixture consent");
});
