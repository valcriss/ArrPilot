import { expect, test } from "vitest";
import {
  parseBusinessReceipts,
  parseScopedNotifications,
} from "./private-business-receipts-contract";
const source = "arr-11111111-1111-4111-8111-111111111111",
  foreign = "arr-22222222-2222-4222-8222-222222222222",
  id = "a1111111-1111-4111-8111-111111111111",
  now = Date.now();
const receipt = {
  operationId: id,
  sourceId: source,
  sourceBinding: "current-activation",
  operation: "release-grab",
  state: "reserved",
  channel: "mcp",
  createdAt: new Date(now - 1000).toISOString(),
  target: { kind: "film", movieId: 5, tmdbId: 6 },
  transfer: "not-checked",
  file: "not-checked",
  privatePath: "ignored",
};
const summary = {
  scope: "owned-source-intents-created-in-window",
  days: 30,
  operation: "all",
  transfer: "not-checked",
  file: "not-checked",
  total: 1,
  states: {
    reserved: 1,
    dispatching: 0,
    accepted: 0,
    rejected: 0,
    "outcome-unknown": 0,
    "cancelled-before-dispatch": 0,
  },
  sourceBindings: { "current-activation": 1, changed: 0, unknown: 0 },
};
const raw = { state: "journal", receipts: [receipt], next: null, summary };
test("receipt projection accepts only own requested current activation receipt evidence, no inferred transfer or file", () => {
  expect(parseBusinessReceipts(raw, source, null, null)).toMatchObject({
    total: 1,
    rows: [
      {
        operationId: id,
        target: "#5 · TMDB 6",
        state: "reserved",
        channel: "mcp",
      },
    ],
  });
  expect(
    JSON.stringify(parseBusinessReceipts(raw, source, null, null)),
  ).not.toContain("privatePath");
  for (const wrong of [
    { ...receipt, sourceId: foreign },
    { ...receipt, sourceBinding: "changed" },
    { ...receipt, transfer: "completed" },
    { ...receipt, file: "present" },
    {
      ...receipt,
      reconciliation: {
        status: "completed",
        evidence: "current-activation-terminal-native-command",
      },
    },
  ])
    expect(
      parseBusinessReceipts({ ...raw, receipts: [wrong] }, source, null, null),
    ).toBeNull();
  expect(
    parseBusinessReceipts(raw, source, "targeted-search", null),
  ).toBeNull();
  expect(
    parseBusinessReceipts(
      { ...raw, next: { createdAtMs: now, operationId: id } },
      source,
      null,
      null,
    ),
  ).toBeNull();
  expect(
    parseBusinessReceipts(raw, source, null, {
      createdAtMs: now,
      operationId: id,
    }),
  ).toBeNull();
  expect(
    parseBusinessReceipts(
      {
        ...raw,
        summary: {
          ...summary,
          sourceBindings: { "current-activation": 0, changed: 1, unknown: 0 },
        },
      },
      source,
      null,
      null,
    ),
  ).toBeNull();
});
const event = {
  id,
  source,
  category: "health",
  code: "native-health-warning",
  transition: "opened",
  severity: "warning",
  observedAtMs: now - 1000,
  candidateVersion: null,
  readAtMs: null,
  secret: "ignored",
};
const inbox = {
  source,
  category: "health",
  days: 7,
  page: 1,
  observedAtMs: now,
  unread: 1,
  items: [event],
  nextPage: null,
  truncated: false,
};
test("notification projection rejects cross-source/category, system events, malformed paging and future observations", () => {
  const read = (result: unknown) =>
    parseScopedNotifications(
      { state: "source-notification-inbox", result },
      source,
      "health",
      7,
      1,
    );
  expect(read(inbox)).toMatchObject({
    unread: 1,
    rows: [{ code: "native-health-warning", unread: true }],
  });
  expect(JSON.stringify(read(inbox))).not.toContain("secret");
  for (const wrong of [
    { ...event, source: foreign },
    { ...event, category: "system" },
    { ...event, code: "backup-failed" },
    { ...event, observedAtMs: now + 1 },
    { ...event, readAtMs: now - 1001 },
    { ...event, calendarDetail: { label: "other" } },
  ])
    expect(read({ ...inbox, items: [wrong] })).toBeNull();
  for (const wrong of [
    { ...inbox, source: foreign },
    { ...inbox, category: "download" },
    { ...inbox, nextPage: 2 },
    { ...inbox, truncated: true },
    { ...inbox, unread: 0 },
  ])
    expect(read(wrong)).toBeNull();
});
