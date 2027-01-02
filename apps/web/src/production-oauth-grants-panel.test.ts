import { expect, test } from "vitest";
import { parseProductionOAuthGrantView } from "./production-oauth-grants-panel";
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
