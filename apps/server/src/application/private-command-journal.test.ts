import { expect, test, vi } from "vitest";
import {
  createPrivateCommandJournal,
  privateCommandJournalInput,
} from "./private-command-journal.js";
const source = "arr-00000000-0000-0000-0000-000000000001";
const operationId = "12345678-1234-4234-8234-123456789abc";
const at = "2026-12-22T00:00:00.000Z";
const row = {
  operationId,
  sourceId: source,
  operation: "targeted-search",
  channel: "web",
  target: {
    kind: "episode",
    seriesId: 12,
    episodeId: 13,
    seasonNumber: 1,
    episodeNumber: 2,
  },
  state: "accepted",
  reason: "adapter-accepted",
  createdAt: at,
  updatedAt: at,
  dispatchAdmittedAt: at,
  nativeCommandId: 14,
  transfer: "not-checked",
  file: "not-checked",
  events: [
    {
      sequence: 1,
      state: "reserved",
      reason: "confirmed-intent",
      origin: "actor",
      observedAt: at,
    },
    {
      sequence: 2,
      state: "dispatching",
      reason: "dispatch-intent",
      origin: "actor",
      observedAt: at,
    },
    {
      sequence: 3,
      state: "accepted",
      reason: "adapter-accepted",
      origin: "adapter",
      observedAt: at,
    },
  ],
};
const permission = {
  signal: new AbortController().signal,
  stillSignedIn: async () => true,
};
function fixture(value: unknown) {
  type Store = Parameters<typeof createPrivateCommandJournal>[0];
  const runArrCommandLedger = vi.fn(async () => value);
  return {
    runArrCommandLedger,
    read: createPrivateCommandJournal({
      runArrCommandLedger,
    } as unknown as Store),
  };
}
test("a local command receipt never declares a transfer or file; no operation other than list", async () => {
  const f = fixture({ state: "listed", next: null, receipts: [row] });
  expect(await f.read("admin", { source }, permission)).toEqual({
    state: "listed",
    next: null,
    receipts: [row],
  });
  expect(f.runArrCommandLedger).toHaveBeenCalledExactlyOnceWith(
    "admin",
    "list",
    { sourceId: source },
  );
  const cursor = { operationId, createdAtMs: Date.parse(at) - 1 };
  expect(
    await f.read("admin", { source, after: cursor }, permission),
  ).not.toBeNull();
  expect(f.runArrCommandLedger).toHaveBeenLastCalledWith("admin", "list", {
    sourceId: source,
    after: cursor,
  });
});
test("refuse forged output, incorrect source, cursor and access loss", async () => {
  for (const bad of [
    { ...row, sourceId: "arr-00000000-0000-0000-0000-000000000002" },
    { ...row, file: "present" },
    { ...row, claimId: "secret" },
    { ...row, reason: "raw adapter error" },
  ]) {
    const f = fixture({ state: "listed", next: null, receipts: [bad] });
    expect(await f.read("admin", { source }, permission)).toBeNull();
  }
  const f = fixture({ state: "listed", next: null, receipts: [row] });
  const revoked = vi
    .fn()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false);
  expect(
    await f.read(
      "admin",
      { source },
      { ...permission, stillSignedIn: revoked },
    ),
  ).toBeNull();
  expect(
    await f.read(
      "admin",
      { source, after: { createdAtMs: Date.parse(at), operationId } },
      permission,
    ),
  ).toBeNull();
  expect(
    privateCommandJournalInput.safeParse({ source, actor: "another" }).success,
  ).toBe(false);
  expect(
    await f.read(
      "admin",
      { source },
      { ...permission, signal: AbortSignal.abort() },
    ),
  ).toBeNull();
});

test("explicit command cohort stats match the operation and window, reject forged counts or extra records", async () => {
  const counts = {
    total: 1,
    dispatchAdmitted: 1,
    states: {
      reserved: 0,
      dispatching: 0,
      accepted: 1,
      rejected: 0,
      "outcome-unknown": 0,
      "cancelled-before-dispatch": 0,
    },
    sourceBindings: { unknown: 1, changed: 0, "current-activation": 0 },
  };
  const summary = {
    scope: "owned-source-intents-created-in-window",
    operation: "targeted-search",
    days: 7,
    from: "2026-12-15T00:00:00.000Z",
    through: at,
    grouping: "day",
    ...counts,
    buckets: [{ period: "2026-12-22", ...counts }],
    transfer: "not-checked",
    file: "not-checked",
  };
  const query = { source, operation: "targeted-search", summaryDays: 7 };
  const f = fixture({ state: "listed", next: null, receipts: [row], summary });
  expect(await f.read("admin", query, permission)).toMatchObject({ summary });
  expect(f.runArrCommandLedger).toHaveBeenCalledWith("admin", "list", {
    sourceId: source,
    operation: "targeted-search",
    summaryDays: 7,
  });
  expect(await f.read("admin", { source }, permission)).toBeNull();
  expect(
    await f.read("admin", { ...query, summaryDays: 30 }, permission),
  ).toBeNull();
  expect(
    await f.read("admin", { ...query, operation: "release-grab" }, permission),
  ).toBeNull();
  for (const malformed of [
    { ...summary, total: 2 },
    { ...summary, dispatchAdmitted: 3 },
    { ...summary, grouping: "month" },
    { ...summary, buckets: [{ period: "2026-12-14", ...counts }] },
    {
      ...summary,
      buckets: [{ period: "2026-12-22", ...counts, dispatchAdmitted: 0 }],
    },
    { ...summary, transfer: "successful" },
  ])
    expect(
      await fixture({
        state: "listed",
        next: null,
        receipts: [row],
        summary: malformed,
      }).read("admin", query, permission),
    ).toBeNull();
  expect(
    await fixture({
      state: "listed",
      next: null,
      receipts: [{ ...row, operation: "release-grab" }],
      summary,
    }).read("admin", query, permission),
  ).toBeNull();
  expect(
    privateCommandJournalInput.safeParse({ source, summaryDays: 366 }).success,
  ).toBe(false);
});

test("production owner receipt reads never fall back to the legacy ledger or expose old activation", async () => {
  type Store = Parameters<typeof createPrivateCommandJournal>[0];
  const digest = Buffer.alloc(32, 7),
    legacy = vi.fn(async () => ({
      state: "listed",
      next: null,
      receipts: [row],
    }));
  const readOwnedCommandJournal = vi.fn(async () => ({
    state: "listed",
    next: null,
    receipts: [{ ...row, sourceBinding: "current-activation" }],
  }));
  const handler = createPrivateCommandJournal({
    runArrCommandLedger: legacy,
    readOwnedCommandJournal,
  } as unknown as Store);
  expect(
    await handler("owner", { source }, permission, { digest }),
  ).toMatchObject({
    state: "listed",
    receipts: [{ sourceBinding: "current-activation" }],
  });
  expect(readOwnedCommandJournal).toHaveBeenCalledExactlyOnceWith(
    "owner",
    { sourceId: source },
    digest,
    undefined,
  );
  readOwnedCommandJournal.mockResolvedValueOnce({
    state: "listed",
    next: null,
    receipts: [{ ...row, sourceBinding: "changed" }],
  });
  expect(await handler("owner", { source }, permission, { digest })).toBeNull();
  const unavailable = createPrivateCommandJournal({
    runArrCommandLedger: legacy,
  } as unknown as Store);
  expect(
    await unavailable("owner", { source }, permission, { digest }),
  ).toBeNull();
  expect(legacy).not.toHaveBeenCalled();
});
