import { expect, test } from "vitest";
import {
  parseProductionOAuthGrantView,
  productionGrantHasLimitedWrite,
} from "./production-oauth-grants-panel";
const item = {
  id: "a".repeat(64),
  clientKind: "manual-client",
  scope: "library:read",
  createdAtMs: 1,
  refreshedAtMs: 2,
  expiresAtMs: 3,
  sources: ["arr-11111111-1111-4111-8111-111111111111"],
};
const view = { items: [item], truncated: false, csrf: "b".repeat(64) };
test("account grant panel only accepts bounded redacted grant references, scopes, dates and source IDs", () => {
  expect(parseProductionOAuthGrantView(view)).toEqual(view);
  const expanded = {
    ...view,
    items: [
      {
        ...item,
        additionalScopes: [
          "calendar:read",
          "history:read",
          "preferences:read",
          "media:search",
          "supervision:read",
          "quality:read",
          "releases:search",
          "preferences:write",
          "downloads:read",
          "downloads:write",
          "release:grab",
          "monitoring:write",
          "media:add",
          "series:add",
        ],
      },
    ],
  };
  expect(parseProductionOAuthGrantView(expanded)).toEqual(expanded);
  for (const malformed of [
    null,
    [],
    {},
    { ...view, items: Array(101).fill(item) },
    { ...view, truncated: 0 },
    { ...view, csrf: "bad" },
    { ...view, items: [null] },
    { ...view, items: [item, item] },
    ...[
      { id: "raw-client-id" },
      { clientKind: "Claude" },
      { scope: "library:write" },
      { additionalScopes: [] },
      { additionalScopes: ["library:read"] },
      { additionalScopes: ["calendar:read", "calendar:read"] },
      { additionalScopes: ["movie:add"] },
      { additionalScopes: ["preferences:write"] },
      { additionalScopes: ["downloads:write", "downloads:read"] },
      { additionalScopes: ["release:grab"] },
      { additionalScopes: ["media:add"] },
      { additionalScopes: ["preferences:read", "preferences:read"] },
      { createdAtMs: 0 },
      { refreshedAtMs: 1.2 },
      { expiresAtMs: Infinity },
      { sources: [] },
      { sources: ["bad"] },
      { sources: Array(3).fill(item.sources[0]) },
    ].map((change) => ({ ...view, items: [{ ...item, ...change }] })),
  ])
    expect(() => parseProductionOAuthGrantView(malformed)).toThrow();
});

test("group grants require their exact singleton scopes and never present write consent as read only", () => {
  const full = [
    "calendar:read",
    "statistics:read",
    "downloads:read",
    "history:read",
    "health:read",
    "diagnostics:read",
    "preferences:read",
    "media:search",
    "supervision:read",
    "quality:read",
    "releases:search",
    "preferences:write",
    "monitoring:write",
    "media:add",
    "series:add",
    "downloads:write",
    "release:grab",
    "monitoring:bulk",
    "media:bulk",
    "series:bulk",
    "series:policy",
    "season:policy",
    "monitoring:mode",
    "downloads:bulk",
    "release:bulk",
  ];
  const parsed = (scopes: string[]) =>
    parseProductionOAuthGrantView({
      ...view,
      items: [{ ...item, additionalScopes: scopes }],
    }).items[0]!;
  expect(productionGrantHasLimitedWrite({})).toBe(false);
  expect(
    productionGrantHasLimitedWrite(parsed(["calendar:read", "downloads:read"])),
  ).toBe(false);
  expect(
    productionGrantHasLimitedWrite(parsed(["media:search", "media:add"])),
  ).toBe(true);
  expect(productionGrantHasLimitedWrite(parsed(full))).toBe(true);
  for (const [bulk, singleton] of [
    ["monitoring:bulk", "monitoring:write"],
    ["monitoring:mode", "monitoring:write"],
    ["downloads:bulk", "downloads:write"],
    ["release:bulk", "release:grab"],
    ["media:bulk", "media:add"],
    ["series:bulk", "series:add"],
  ] as const) {
    expect(() => parsed([bulk])).toThrow();
    expect(() => parsed(full.filter((s) => s !== singleton))).toThrow();
    expect(() => parsed([...full, bulk])).toThrow();
  }
});

test("global administrative consent is displayed as read-only and requires the exact pair", () => {
  const full = {
    ...view,
    items: [
      { ...item, additionalScopes: ["supervision:read", "supervision:global"] },
    ],
  };
  expect(parseProductionOAuthGrantView(full)).toEqual(full);
  expect(
    productionGrantHasLimitedWrite(
      parseProductionOAuthGrantView(full).items[0]!,
    ),
  ).toBe(false);
  for (const extra of [
    ["supervision:global"],
    ["supervision:read", "supervision:global", "calendar:read"],
    ["supervision:read", "supervision:global", "preferences:write"],
  ])
    expect(() =>
      parseProductionOAuthGrantView({
        ...view,
        items: [{ ...item, additionalScopes: extra }],
      }),
    ).toThrow();
});

test("production MCP statistics is an individual read-only administrative consent", () => {
  const exact = {
    ...view,
    items: [
      {
        ...item,
        additionalScopes: ["supervision:read", "supervision:statistics"],
      },
    ],
  };
  expect(parseProductionOAuthGrantView(exact)).toEqual(exact);
  expect(
    productionGrantHasLimitedWrite(
      parseProductionOAuthGrantView(exact).items[0]!,
    ),
  ).toBe(false);
  for (const scopes of [
    ["supervision:statistics"],
    ["supervision:global", "supervision:read", "supervision:statistics"],
    ["supervision:read", "supervision:statistics", "monitoring:write"],
  ])
    expect(() =>
      parseProductionOAuthGrantView({
        ...view,
        items: [{ ...item, additionalScopes: scopes }],
      }),
    ).toThrow();
});

test("owner goal write consent is visible and revocable, with only its exact scopes", () => {
  const valid = ["preferences:read", "quality:read", "quality:goals:write"];
  const parse = (additionalScopes: string[]) =>
    parseProductionOAuthGrantView({
      ...view,
      items: [{ ...item, additionalScopes }],
    }).items[0]!;
  expect(productionGrantHasLimitedWrite(parse(valid))).toBe(true);
  for (const invalid of [
    ["quality:goals:write"],
    ["quality:read", "quality:goals:write"],
    [...valid, "preferences:write"],
    [...valid, "supervision:read"],
  ])
    expect(() => parse(invalid)).toThrow();
});

test("upgrade draft grant is visible as limited local write and cannot be combined with immediate command scopes", () => {
  const parse = (additionalScopes: string[]) =>
    parseProductionOAuthGrantView({
      ...view,
      items: [{ ...item, additionalScopes }],
    }).items[0]!;
  const scopes = ["quality:read", "supervision:read", "quality:rules:write"];
  expect(productionGrantHasLimitedWrite(parse(scopes))).toBe(true);
  for (const invalid of [
    ["quality:rules:write"],
    [...scopes, "quality:goals:write"],
    [...scopes, "downloads:write"],
    [...scopes, "preferences:write"],
  ])
    expect(() => parse(invalid)).toThrow();
});
