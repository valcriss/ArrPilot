import assert from "node:assert/strict";
import { test } from "node:test";
import {
  productionOAuthReadScopes,
  parseProductionOAuthReadScopes,
  productionOAuthReadScopeSubset,
} from "../src/index.mjs";

test("explicit production consent is canonical, duplicate-free and never expands existing library-only authority", () => {
  assert.deepEqual(parseProductionOAuthReadScopes("library:read"), [
    "library:read",
  ]);
  assert.deepEqual(
    parseProductionOAuthReadScopes(
      "diagnostics:read library:read calendar:read",
    ),
    ["library:read", "calendar:read", "diagnostics:read"],
  );
  assert.deepEqual(
    parseProductionOAuthReadScopes(productionOAuthReadScopes.join(" ")),
    productionOAuthReadScopes,
  );
  assert.equal(
    Object.isFrozen(parseProductionOAuthReadScopes("library:read")),
    true,
  );
  for (const scope of [
    undefined,
    null,
    [],
    "",
    " calendar:read library:read",
    "library:read ",
    "library:read  calendar:read",
    "library:read\tcalendar:read",
    "library:read library:read",
    "calendar:read",
    "library:read downloads:write",
    "library:read releases:search downloads:write",
    "library:read release:grab",
    "releases:search",
    "library:read preferences:write",
    "preferences:read",
    "library:read media:add",
    "supervision:read",
    "library:read LIBRARY:READ",
    "library:read " + "a".repeat(300),
  ])
    assert.equal(parseProductionOAuthReadScopes(scope), null);
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read calendar:read",
      "library:read",
    ),
    false,
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read",
      "library:read calendar:read",
    ),
    true,
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read calendar:read",
      "downloads:read library:read calendar:read",
    ),
    true,
  );
  assert.equal(productionOAuthReadScopeSubset("library:read", null), false);
  assert.deepEqual(
    parseProductionOAuthReadScopes("quality:read library:read"),
    ["library:read", "quality:read"],
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read quality:read",
      "library:read statistics:read",
    ),
    false,
  );
  assert.deepEqual(
    parseProductionOAuthReadScopes("supervision:read library:read"),
    ["library:read", "supervision:read"],
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read supervision:read",
      "library:read diagnostics:read",
    ),
    false,
  );
  assert.deepEqual(
    parseProductionOAuthReadScopes("media:search library:read"),
    ["library:read", "media:search"],
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read media:search",
      "library:read preferences:read",
    ),
    false,
  );
  assert.deepEqual(
    parseProductionOAuthReadScopes("preferences:read library:read"),
    ["library:read", "preferences:read"],
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read preferences:read",
      "library:read",
    ),
    false,
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read",
      "library:read preferences:read",
    ),
    true,
  );
  assert.deepEqual(
    parseProductionOAuthReadScopes("releases:search library:read"),
    ["library:read", "releases:search"],
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read releases:search",
      "library:read media:search",
    ),
    false,
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read releases:search",
      "library:read",
    ),
    false,
  );
  assert.equal(
    productionOAuthReadScopeSubset(
      "library:read",
      "library:read releases:search",
    ),
    true,
  );
});
