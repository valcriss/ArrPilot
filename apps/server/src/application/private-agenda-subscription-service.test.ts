import { expect, test, vi } from "vitest";
import { createPrivateAgendaSubscriptionService } from "./private-agenda-subscription-service.js";

const requested = {
  sonarr: "arr-00000000-0000-0000-0000-000000000001",
  radarr: "arr-00000000-0000-0000-0000-000000000002",
  horizon: 90,
  lifetimeDays: 2,
};
function fixture() {
  let now = Date.UTC(2026, 11, 21);
  const ownerAllowed = vi.fn(async () => true);
  const readCalendar = vi.fn(async () => "fictional calendar");
  const service = createPrivateAgendaSubscriptionService({
    ownerAllowed,
    readCalendar,
    clock: () => now,
  });
  return {
    service,
    ownerAllowed,
    readCalendar,
    setTime: (t: number) => {
      now = t;
    },
  };
}

test("restricts management to owner and never lists the credential", async () => {
  const { service, readCalendar } = fixture();
  const issued = (await service.issue("owner", requested))!;
  expect(issued).not.toBeNull();
  expect(await service.list("other")).toEqual([]);
  expect(await service.rotate("other", issued.id)).toBeNull();
  expect(service.revoke("other", issued.id)).toBe(false);
  expect(await service.list("owner")).toEqual([
    { id: issued.id, selection: issued.selection, expiresAt: issued.expiresAt },
  ]);
  expect(await service.render(issued.secret)).toBe("fictional calendar");
  expect(readCalendar).toHaveBeenCalledTimes(1);
});

test("rotation and expiry invalidate old credentials, even when the clock rolls back", async () => {
  const { service, setTime } = fixture();
  const first = (await service.issue("owner", requested))!;
  const second = (await service.rotate("owner", first.id))!;
  expect(second.expiresAt).toBe(first.expiresAt);
  expect(await service.render(first.secret)).toBeNull();
  expect(await service.render(second.secret)).toBe("fictional calendar");
  setTime(second.expiresAt);
  expect(await service.render(second.secret)).toBeNull();
  setTime(second.expiresAt - 1000);
  expect(await service.render(second.secret)).toBeNull();
});

test("refuses a credential with lost rights before or after collection", async () => {
  const { service, ownerAllowed, readCalendar } = fixture();
  const issued = (await service.issue("owner", requested))!;
  ownerAllowed.mockResolvedValueOnce(false);
  expect(await service.render(issued.secret)).toBeNull();
  expect(readCalendar).not.toHaveBeenCalled();
  ownerAllowed.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await service.render(issued.secret)).toBeNull();
  expect(readCalendar).toHaveBeenCalledTimes(1);
});

test("revocation aborts an in-flight collection and suppresses its result", async () => {
  let started!: () => void;
  let finish!: (value: string) => void;
  let lifecycle: AbortSignal | undefined;
  const reading = new Promise<void>((resolve) => {
    started = resolve;
  });
  const calendar = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const service = createPrivateAgendaSubscriptionService({
    ownerAllowed: async () => true,
    readCalendar: (_owner, _selection, signal) => {
      lifecycle = signal;
      started();
      return calendar;
    },
  });
  const issued = (await service.issue("owner", requested))!;
  const pending = service.render(issued.secret);
  await reading;
  expect(service.revoke("owner", issued.id)).toBe(true);
  expect(lifecycle?.aborted).toBe(true);
  finish("late result");
  expect(await pending).toBeNull();
  expect(await service.render(issued.secret)).toBeNull();
});

test("rejects malformed configuration and bounds account capacity", async () => {
  const { service } = fixture();
  expect(
    await service.issue("owner", { ...requested, radarr: requested.sonarr }),
  ).toBeNull();
  expect(
    await service.issue("owner", { ...requested, horizon: 91 }),
  ).toBeNull();
  for (let i = 0; i < 5; i++)
    expect(await service.issue("owner", requested)).not.toBeNull();
  expect(await service.issue("owner", requested)).toBeNull();
  expect(await service.issue("other", requested)).not.toBeNull();
});
