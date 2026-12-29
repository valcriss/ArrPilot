import { expect, test, vi } from "vitest";
import {
  projectNotificationOverview,
  notificationOverviewInput,
  notificationOverviewOutput,
  matchesNotificationOverview,
  createPrivateNotificationOverview,
} from "./private-notification-overview.js";
import { randomUUID } from "node:crypto";
const now = 1800000000000;
const sources = [
  "arr-00000000-0000-0000-0000-000000000001",
  "arr-00000000-0000-0000-0000-000000000002",
];
const input = { sources, days: 7 as const };
function event(source: string, at: number) {
  return {
    id: randomUUID(),
    source,
    category: "health",
    code: "native-health-warning",
    transition: "opened",
    severity: "warning",
    observedAtMs: at,
    candidateVersion: null,
    readAtMs: null,
  };
}
function fixture() {
  const inboxes = sources.map((source, index) => ({
    source,
    observedAtMs: now,
    items: [event(source, now - index - 10)],
    unread: 1,
    page: 1,
    nextPage: null as number | null,
    preferences: { health: "individual", version: "none" },
  }));
  const goals = {
    state: "notices",
    page: 1,
    total: 1,
    unread: 1,
    notices: [
      {
        id: randomUUID(),
        goalId: randomUUID(),
        definitionVersion: 1,
        code: "goal-met",
        observedAtMs: now - 8 * 86400000,
        readAtMs: null,
      },
    ],
  };
  return { state: "overview", observedAtMs: now, inboxes, goals };
}
test("private overview keeps source and goal horizons separate, sorts bounded recent items, and binds exact requested sources", () => {
  const raw = fixture();
  const out = projectNotificationOverview(raw, input, now);
  expect(out).toMatchObject({
    state: "overview",
    sourceDays: 7,
    sources: sources.map((source) => ({ source, unread: 1, more: false })),
    goals: { retentionDays: 366, total: 1, unread: 1 },
    items: [
      { kind: "source", event: { source: sources[0] } },
      { kind: "source", event: { source: sources[1] } },
      { kind: "goal", notice: { id: raw.goals.notices[0]!.id } },
    ],
    truncated: false,
  });
  expect(out && matchesNotificationOverview(out, input)).toBe(true);
  expect(
    out &&
      matchesNotificationOverview(out, {
        ...input,
        sources: [...sources].reverse(),
      }),
  ).toBe(false);
  expect(
    notificationOverviewInput.safeParse({
      sources: [sources[0], sources[0]],
      days: 7,
    }).success,
  ).toBe(false);
  expect(
    notificationOverviewInput.safeParse({ sources, days: 2 }).success,
  ).toBe(false);
  expect(
    notificationOverviewInput.safeParse({ sources, days: 7, global: true })
      .success,
  ).toBe(false);
});
test("rejects malformed, unauthorized, stale and partial snapshots rather than showing an empty inbox", () => {
  for (const modify of [
    (r: ReturnType<typeof fixture>) => {
      r.inboxes.reverse();
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes.pop();
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.items[0]!.source = sources[1]!;
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.items[0]!.category = "system";
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.items[0]!.code = "backup-failed";
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.items[0]!.code = "web-password-throttled";
    },

    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.items[0]!.observedAtMs = now + 1;
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.items[0]!.observedAtMs = now - 8 * 86400000;
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.unread = 0;
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[0]!.nextPage = 3;
    },
    (r: ReturnType<typeof fixture>) => {
      r.inboxes[1]!.items[0]!.id = r.inboxes[0]!.items[0]!.id;
    },
    (r: ReturnType<typeof fixture>) => {
      r.goals.unread = 2;
    },
    (r: ReturnType<typeof fixture>) => {
      r.goals.notices[0]!.observedAtMs = now - 367 * 86400000;
    },
  ]) {
    const raw = fixture();
    modify(raw);
    expect(projectNotificationOverview(raw, input, now)).toBeNull();
  }
  expect(projectNotificationOverview(null, input, now)).toBeNull();
});
test("reports prefix truncation without conflating unread counters across periods", () => {
  const raw = fixture();
  raw.inboxes[0]!.items = Array.from({ length: 30 }, (_, i) =>
    event(sources[0]!, now - i - 100),
  );
  raw.inboxes[0]!.nextPage = 2;
  raw.inboxes[0]!.unread = 33;
  const out = projectNotificationOverview(raw, input, now);
  expect(out?.items).toHaveLength(20);
  expect(out).toMatchObject({
    truncated: true,
    sources: [
      { unread: 33, more: true },
      { unread: 1, more: false },
    ],
    goals: { total: 1, unread: 1 },
  });
  expect(
    notificationOverviewOutput.safeParse({
      ...out,
      items: [...out!.items].reverse(),
    }).success,
  ).toBe(false);
});
test("store is not called without live permission, and revocation suppresses even a successful read", async () => {
  const readNotificationOverview = vi.fn().mockResolvedValue(fixture());
  const read = createPrivateNotificationOverview({ readNotificationOverview });
  const auth = { authorizeRead: () => true };
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn().mockResolvedValue(false),
  };
  expect(await read("owner", input, permission, auth)).toBeNull();
  expect(readNotificationOverview).not.toHaveBeenCalled();
  permission.stillSignedIn
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  expect(await read("owner", input, permission, auth)).toBeNull();
  expect(readNotificationOverview).toHaveBeenCalledWith("owner", input, auth);
  permission.stillSignedIn.mockResolvedValue(true);
  readNotificationOverview.mockResolvedValueOnce({ state: "not-visible" });
  expect(await read("owner", input, permission, auth)).toBeNull();
  readNotificationOverview.mockRejectedValueOnce(Error("fixture"));
  expect(await read("owner", input, permission, auth)).toBeNull();
});

test("live service returns only a valid bounded snapshot, including empty authorized sources", async () => {
  const raw = fixture();
  const readNotificationOverview = vi.fn().mockResolvedValue(raw);
  const read = createPrivateNotificationOverview({ readNotificationOverview });
  const auth = { authorizeRead: () => true };
  const ctrl = new AbortController();
  const permission = {
    signal: ctrl.signal,
    stillSignedIn: vi.fn().mockResolvedValue(true),
  };
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    expect(await read("owner", input, permission, auth)).toMatchObject({
      state: "overview",
      goals: { total: 1 },
    });
    expect(
      await read("owner", { sources: [], days: 7 }, permission, auth),
    ).toBeNull();
    const empty = fixture();
    for (const i of empty.inboxes) {
      i.items = [];
      i.unread = 0;
    }
    empty.goals.notices = [];
    empty.goals.total = empty.goals.unread = 0;
    readNotificationOverview.mockResolvedValueOnce(empty);
    expect(await read("owner", input, permission, auth)).toMatchObject({
      items: [],
      truncated: false,
      sources: sources.map((source) => ({ source, unread: 0 })),
      goals: { total: 0, unread: 0 },
    });
    ctrl.abort();
    expect(await read("owner", input, permission, auth)).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
