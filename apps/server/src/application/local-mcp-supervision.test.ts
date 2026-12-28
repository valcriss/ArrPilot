import { expect, test, vi } from "vitest";
import { createLocalMcpPrivateConsent } from "./local-mcp-private-consent.js";
import { createLocalMcpSupervisionReader } from "./local-mcp-supervision.js";
import type { createPrivateSystemHealth } from "./private-system-health.js";
import type { AuthInfo } from "@modelcontextprotocol/server";
const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
test("system scope explicitly owns session digest and denies ordinary library token, mismatches and revoked consent", async () => {
  let live = true,
    revision = "v1";
  const consent = createLocalMcpPrivateConsent({
    readBinding: async (_actor, id) => ({ id, revision }),
  });
  const grant = {
    id: "grant",
    accountId: "admin",
    clientId: "sdk",
    sources: [source],
    stillSignedIn: async () => live,
  };
  expect(await consent.activate({ ...grant, supervisionRead: true })).toBe(
    false,
  );
  expect(
    await consent.activate({
      ...grant,
      supervisionRead: true,
      preferencesRead: true,
      sessionDigest: () => new Uint8Array(32),
    }),
  ).toBe(false);
  expect(
    await consent.activate({
      ...grant,
      supervisionRead: true,
      sessionDigest: () => new Uint8Array(32).fill(7),
    }),
  ).toBe(true);
  const auth: AuthInfo = {
    token: "fixture-token",
    resource: new URL("http://127.0.0.1:30801/mcp"),
    clientId: "sdk",
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    scopes: ["library:read", "supervision:read"],
    extra: { accountId: "admin", consentId: "grant" },
  };
  let current: AuthInfo | null = auth;
  const readWithDigest = vi.fn(
    async (
      _actor: string,
      digest: Uint8Array,
      p: { stillSignedIn: () => Promise<boolean> },
    ) => {
      expect([...digest]).toEqual(Array(32).fill(7));
      return (await p.stillSignedIn()) ? { test: "observed" } : null;
    },
  );
  const reader = createLocalMcpSupervisionReader({
    consent,
    revalidate: async () => current,
    system: { readWithDigest } as unknown as ReturnType<
      typeof createPrivateSystemHealth
    >,
  });
  const signal = new AbortController().signal;
  expect(
    await reader({ ...auth, scopes: ["library:read"] }, signal),
  ).toBeNull();
  expect(await reader({ ...auth, clientId: "other" }, signal)).toBeNull();
  expect(
    await reader(
      { ...auth, scopes: [...auth.scopes, "preferences:read"] },
      signal,
    ),
  ).toBeNull();
  expect(readWithDigest).not.toHaveBeenCalled();
  expect(await reader(auth, signal)).toEqual({ test: "observed" });
  current = null;
  expect(await reader(auth, signal)).toBeNull();
  current = auth;
  live = false;
  expect(await reader(auth, signal)).toBeNull();
  live = true;
  revision = "changed";
  expect(await reader(auth, signal)).toBeNull();
  revision = "v1";
  expect(await reader(auth, signal)).toBeNull();
  consent.close();
});
