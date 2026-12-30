import { expect, test, vi } from "vitest";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { createProductionMcpInstanceList } from "./production-mcp-instance-list.js";

const approved = "arr-11111111-1111-4111-8111-111111111111";
const other = "arr-22222222-2222-4222-8222-222222222222";
const auth: AuthInfo = {
  token: "opaque-fixture-token",
  clientId: "fixture-client",
  scopes: ["library:read"],
  expiresAt: 12345,
  resource: new URL("https://arrpilot.example.com/mcp"),
  extra: { accountId: "actor", consentId: "consent" },
};
function fixture() {
  const consent = vi.fn(async () => ({
    id: "consent",
    accountId: "actor",
    clientId: "fixture-client",
    sources: [approved],
  }));
  const revalidate = vi.fn(async () => auth as AuthInfo | null);
  const list = vi.fn(async () => [
    {
      id: approved,
      kind: "radarr" as const,
      name: "Visible",
      version: "7.0.3.10918",
      baseUrl: "private-not-for-output",
      apiKey: "not-for-output",
    },
    {
      id: other,
      kind: "sonarr" as const,
      name: "Hidden",
      version: "4.0.20.3014",
      baseUrl: "other-private",
    },
  ]);
  const revision = vi.fn(async (actor: string, source: string) =>
    actor && source ? ("revision-1" as string | null) : null,
  );
  const read = createProductionMcpInstanceList({
    oauth: { readConsent: consent, revalidate },
    list,
    revision,
  });
  return { consent, revalidate, list, revision, read };
}

test("lists only currently approved visible sources and strips credentials and write capability", async () => {
  const f = fixture();
  expect(await f.read(auth, AbortSignal.timeout(1000))).toEqual({
    items: [
      {
        id: approved,
        kind: "radarr",
        name: "Visible",
        version: "7.0.3.10918",
        permission: "read",
      },
    ],
  });
  expect(f.revision.mock.calls).toEqual([
    ["actor", approved],
    ["actor", approved],
  ]);
  expect(f.consent).toHaveBeenCalledTimes(3);
  expect(f.list).toHaveBeenCalledTimes(2);
});

test("revoked or changed grant, revision, or visible name cannot publish a stale list", async () => {
  let f = fixture();
  f.revalidate.mockResolvedValueOnce(auth).mockResolvedValueOnce(null);
  expect(await f.read(auth, AbortSignal.timeout(1000))).toBeNull();
  f = fixture();
  f.consent
    .mockResolvedValueOnce({
      id: "consent",
      accountId: "actor",
      clientId: "fixture-client",
      sources: [approved],
    })
    .mockResolvedValueOnce({
      id: "consent",
      accountId: "actor",
      clientId: "fixture-client",
      sources: [other],
    });
  expect(await f.read(auth, AbortSignal.timeout(1000))).toBeNull();
  f = fixture();
  f.revision.mockResolvedValueOnce("one").mockResolvedValueOnce("two");
  expect(await f.read(auth, AbortSignal.timeout(1000))).toBeNull();
  f = fixture();
  const original = await f.list();
  f.list
    .mockResolvedValueOnce(original)
    .mockResolvedValueOnce(
      original.map((row) => ({ ...row, name: "Changed" })),
    );
  expect(await f.read(auth, AbortSignal.timeout(1000))).toBeNull();
});

test("missing operator pin is never emitted and extra scopes or aborted calls are refused", async () => {
  const f = fixture();
  f.revision.mockResolvedValue(null);
  expect(await f.read(auth, AbortSignal.timeout(1000))).toEqual({ items: [] });
  expect(
    await f.read(
      { ...auth, scopes: ["library:read", "downloads:write"] },
      AbortSignal.timeout(1000),
    ),
  ).toBeNull();
  const stop = new AbortController();
  stop.abort();
  expect(await f.read(auth, stop.signal)).toBeNull();
});
