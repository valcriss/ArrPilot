import { expect, test, vi } from "vitest";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";
import { createProductionQualityGoalReadAuthorization } from "./production-quality-goal-read.js";
const a = "arr-11111111-1111-4111-8111-111111111111",
  b = "arr-22222222-2222-4222-8222-222222222222",
  foreign = "arr-33333333-3333-4333-8333-333333333333";
const actor: AuthInfo = {
  token: "fixture-token",
  clientId: "client",
  resource: new URL("https://arrpilot.example.com/mcp"),
  expiresAt: 60,
  scopes: ["library:read", "preferences:read"],
  extra: { accountId: "owner", consentId: "grant" },
};
const grant: LocalFixtureReadConsent = {
  id: "grant",
  accountId: "owner",
  clientId: "client",
  sources: [a, b],
  preferencesRead: true,
};
function fixture() {
  let at = 1000;
  const clock = () => at,
    revalidate = vi.fn<() => Promise<AuthInfo | null>>(async () => actor),
    readConsent = vi.fn<() => Promise<LocalFixtureReadConsent | null>>(
      async () => grant,
    ),
    revisions = new Map([
      [a, "rev-a"],
      [b, "rev-b"],
    ]),
    readRevision = vi.fn(
      async (_actor: string, source: string) => revisions.get(source) ?? null,
    );
  const authorize = createProductionQualityGoalReadAuthorization({
    revalidate,
    readConsent,
    readRevision,
    clock,
  });
  return {
    authorize,
    revalidate,
    readConsent,
    readRevision,
    revisions,
    advance: (ms: number) => {
      at += ms;
    },
  };
}
test("same actor, approved selected sources, pinned revisions and read-only ephemeral guard", async () => {
  const f = fixture(),
    signal = new AbortController().signal;
  let retained:
    ((actor: string, source: string, revision: string) => boolean) | undefined;
  expect(
    await f.authorize(actor, [b, a], signal, async (owner, p, g) => {
      expect(owner).toBe("owner");
      expect(g.authorizeRead(owner, a, "rev-a")).toBe(true);
      expect(g.authorizeRead(owner, b, "rev-b")).toBe(true);
      expect(g.authorizeRead("other", a, "rev-a")).toBe(false);
      expect(g.authorizeRead(owner, foreign, "rev-a")).toBe(false);
      expect(g.authorizeRead(owner, a, "replaced")).toBe(false);
      expect(await p.readRestriction()).toEqual(new Set([b, a]));
      retained = g.authorizeRead;
      return { visible: true };
    }),
  ).toEqual({ visible: true });
  expect(retained?.("owner", a, "rev-a")).toBe(false);
  expect(f.readRevision).toHaveBeenCalledWith("owner", a);
});
test("no disclosure or DB read on invalid scope, actor, expired token or foreign, duplicate, oversized sources", async () => {
  const f = fixture(),
    signal = new AbortController().signal,
    read = vi.fn(async () => "secret");
  for (const [token, sources] of [
    [{ ...actor, scopes: ["library:read"] }, [a]],
    [
      {
        ...actor,
        scopes: ["library:read", "preferences:read", "preferences:write"],
      },
      [a],
    ],
    [{ ...actor, extra: { accountId: "other", consentId: "grant" } }, [a]],
    [{ ...actor, expiresAt: 1 }, [a]],
    [actor, [a, a]],
    [actor, [a, b, foreign]],
    [actor, [foreign]],
    [actor, []],
  ] as [AuthInfo, string[]][])
    expect(await f.authorize(token, sources, signal, read)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});
test("no disclosure if token, consent or source revision changes during read; fail closed for request", async () => {
  for (const change of [
    "token",
    "consent",
    "source",
    "revision",
    "actor",
    "expiry",
    "abort",
  ]) {
    const f = fixture(),
      controller = new AbortController();
    expect(
      await f.authorize(
        actor,
        [a, b],
        controller.signal,
        async (owner, p, g) => {
          expect(g.authorizeRead(owner, a, "rev-a")).toBe(true);
          if (change === "token") f.revalidate.mockResolvedValue(null);
          if (change === "consent") f.readConsent.mockResolvedValue(null);
          if (change === "source")
            f.readConsent.mockResolvedValue({ ...grant, sources: [a] });
          if (change === "revision") f.revisions.set(b, "new-revision");
          if (change === "actor")
            f.revalidate.mockResolvedValue({
              ...actor,
              extra: { accountId: "other", consentId: "grant" },
            });
          if (change === "expiry") f.advance(60000);
          if (change === "abort") controller.abort();
          expect(await p.stillSignedIn()).toBe(false);
          expect(g.authorizeRead(owner, a, "rev-a")).toBe(false);
          f.readConsent.mockResolvedValue(grant);
          f.revalidate.mockResolvedValue(actor);
          f.revisions.set(b, "rev-b");
          expect(await p.stillSignedIn()).toBe(false);
          return "must not disclose";
        },
      ),
    ).toBeNull();
  }
});
test("final post-read check catches revocation without an intermediate liveness call", async () => {
  const f = fixture();
  expect(
    await f.authorize(actor, [a], new AbortController().signal, async () => {
      f.revisions.set(a, "changed");
      return "private result";
    }),
  ).toBeNull();
});
test("selected subset does not authorize another approved source", async () => {
  const f = fixture();
  expect(
    await f.authorize(
      actor,
      [a],
      new AbortController().signal,
      async (owner, p, g) => {
        expect(g.authorizeRead(owner, b, "rev-b")).toBe(false);
        expect(await p.readRestriction()).toEqual(new Set([a]));
        return "ok";
      },
    ),
  ).toBe("ok");
  expect(f.readRevision.mock.calls.every(([, source]) => source === a)).toBe(
    true,
  );
});

test("custom owner quality projection requires the separately bound quality consent and invalidates role revision changes", async () => {
  const role = {
    roleKey: "custom:quality-reader",
    roleRevision: 1,
    assignmentRevision: 2,
    grantDigest: "a".repeat(64),
  };
  const customRead = {
    channel: "mcp",
    ...role,
    permissions: ["library:read", "preferences:read", "quality:read"],
    scopes: ["library:read", "preferences:read", "quality:read"],
  };
  const custom = {
    ...actor,
    extra: { ...actor.extra, customRole: role, customRead },
  };
  const f = fixture();
  f.revalidate.mockResolvedValue({
    ...actor,
    extra: { ...actor.extra, customRole: role },
  });
  const signal = new AbortController().signal;
  expect(
    await f.authorize(custom, [a], signal, async (owner, p, g) => {
      expect(p.customRead).toMatchObject(customRead);
      expect(g.customRead).toMatchObject(customRead);
      expect(g.authorizeRead(owner, a, "rev-a")).toBe(true);
      return "visible";
    }),
  ).toBe("visible");
  expect(f.readRevision).toHaveBeenCalledWith(
    "owner",
    a,
    expect.objectContaining({ roleRevision: 1 }),
  );
  expect(
    await f.authorize(
      {
        ...custom,
        extra: {
          ...custom.extra,
          customRead: {
            ...customRead,
            permissions: ["library:read", "preferences:read"],
          },
        },
      },
      [a],
      signal,
      async () => "hidden",
    ),
  ).toBeNull();
  expect(
    await f.authorize(custom, [a], signal, async () => {
      f.revalidate.mockResolvedValue({
        ...actor,
        extra: { ...actor.extra, customRole: { ...role, roleRevision: 2 } },
      });
      return "hidden";
    }),
  ).toBeNull();
});
