import { expect, test, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { createActiveCalendarSubscriptions } from "./active-calendar-subscriptions.js";
import type {
  CalendarSubscriptionMetadata,
  CalendarSubscriptionResult,
} from "@arrpilot/database";

const sonarr = "arr-00000000-0000-0000-0000-000000000001",
  radarr = "arr-00000000-0000-0000-0000-000000000002";
const selection = {
  sonarr,
  radarr,
  horizon: 90,
  lifetimeDays: 10,
  includeUnmonitored: true,
};
const asOfMs = Date.parse("2027-01-03T00:00:00Z");
const session = randomBytes(32);
function fixture() {
  let stored: {
    owner: string;
    digest: string;
    subscription: CalendarSubscriptionMetadata;
  } | null = null;
  let approved = true;
  const calls: unknown[] = [];
  const runCalendarSubscription = vi.fn(
    async (
      actor: unknown,
      action: string,
      raw: unknown,
    ): Promise<CalendarSubscriptionResult> => {
      calls.push({ actor, action, raw });
      const input = raw as Record<string, unknown>;
      if (action === "create") {
        stored = {
          owner: actor as string,
          digest: input.digest as string,
          subscription: {
            id: input.id as string,
            sonarr: { source: sonarr, revision: "a".repeat(64) },
            radarr: { source: radarr, revision: "b".repeat(64) },
            horizon: 90,
            includeUnmonitored: true,
            filters: {
              ...(input.filters as CalendarSubscriptionMetadata["filters"]),
            },
            expiresAtMs: asOfMs + 864000000,
          },
        };
        return { state: "created", subscription: stored.subscription };
      }
      if (action === "list")
        return {
          state: "listed",
          subscriptions: stored?.owner === actor ? [stored!.subscription] : [],
        };
      if (
        action === "rotate" &&
        stored?.owner === actor &&
        stored?.subscription.id === input.id
      ) {
        stored!.digest = input.digest as string;
        return { state: "rotated", subscription: stored!.subscription };
      }
      if (
        action === "revoke" &&
        stored?.owner === actor &&
        stored?.subscription.id === input.id
      ) {
        stored = null;
        return { state: "revoked" };
      }
      if (action === "resolve" && input.digest === stored?.digest && stored)
        return {
          state: "resolved",
          owner: stored.owner,
          asOfMs,
          subscription: stored.subscription,
        };
      return { state: "denied" };
    },
  );
  const checkMixedAgendaSubscriptionAccess = vi.fn(async () => approved);
  const collectMixedAgendaSubscription = vi.fn(
    async () =>
      [] as NonNullable<
        Awaited<
          ReturnType<
            Parameters<
              typeof createActiveCalendarSubscriptions
            >[1]["collectMixedAgendaSubscription"]
          >
        >
      >,
  );
  const service = createActiveCalendarSubscriptions(
    { runCalendarSubscription },
    { checkMixedAgendaSubscriptionAccess, collectMixedAgendaSubscription },
  );
  return {
    service,
    calls,
    runCalendarSubscription,
    collectMixedAgendaSubscription,
    checkMixedAgendaSubscriptionAccess,
    setApproved: (v: boolean) => (approved = v),
    remove: () => (stored = null),
  };
}
test("only Web receives a newly generated bearer; store inputs and MCP/list results never contain the token", async () => {
  const f = fixture();
  const created = await f.service.issueMcp("owner", selection, () => session);
  expect(created).toMatchObject({
    requiresWebRotation: true,
    subscription: { sonarr, radarr, horizon: 90 },
  });
  expect(created).not.toHaveProperty("secret");
  const list = await f.service.list("owner", { sessionDigest: session });
  expect(list?.[0]).toEqual(created?.subscription);
  const rotated = await f.service.rotateWeb(
    "owner",
    created!.subscription.id,
    session,
  );
  expect(rotated?.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(JSON.stringify(f.calls)).not.toContain(rotated!.secret);
  expect(JSON.stringify(f.calls)).toContain(
    createHash("sha256").update(rotated!.secret, "ascii").digest("hex"),
  );
  expect(await f.service.render(rotated!.secret)).toMatch(/BEGIN:VCALENDAR/);
  expect(f.collectMixedAgendaSubscription.mock.calls.length).toBe(1);
  expect(
    await f.service.revoke("owner", created!.subscription.id, {
      sessionDigest: session,
    }),
  ).toBe(true);
  expect(await f.service.render(rotated!.secret)).toBeNull();
});
test("no calendar if revoked, inaccessible, cancelled, or malformed even after collection", async () => {
  const f = fixture();
  const issued = await f.service.issueWeb("owner", selection, session);
  expect(issued?.secret).toBeTruthy();
  f.setApproved(false);
  expect(await f.service.render(issued!.secret)).toBeNull();
  expect(f.collectMixedAgendaSubscription).not.toHaveBeenCalled();
  f.setApproved(true);
  const abort = new AbortController();
  abort.abort();
  expect(await f.service.render(issued!.secret, abort.signal)).toBeNull();
  expect(await f.service.render("malformed")).toBeNull();
  expect(f.collectMixedAgendaSubscription).not.toHaveBeenCalled();
  f.collectMixedAgendaSubscription.mockImplementationOnce(async () => {
    f.remove();
    return [];
  });
  expect(await f.service.render(issued!.secret)).toBeNull();
});
