import assert from "node:assert/strict";
import { test } from "node:test";
import {
  productionOAuthReadScopes,
  productionOAuthGlobalSupervisionScopes,
  productionOAuthMcpStatisticsScopes,
  parseProductionOAuthMcpStatisticsScopes,
  parseProductionOAuthGlobalSupervisionScopes,
  parseProductionOAuthGrantScopes,
  productionOAuthGrantScopeSubset,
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

test("owner preference write is opt-in, explicit, dependent on read scopes, and never broadens consent", () => {
  const read = "library:read preferences:read";
  const write = read + " preferences:write";
  assert.equal(parseProductionOAuthReadScopes(write), null);
  assert.equal(parseProductionOAuthGrantScopes(write), null);
  assert.deepEqual(
    parseProductionOAuthGrantScopes(write, true),
    write.split(" "),
  );
  for (const invalid of [
    "library:read preferences:write",
    "preferences:read preferences:write",
    write + " preferences:write",
    write + " media:add",
    write + " downloads:write",
    write + " ",
  ])
    assert.equal(parseProductionOAuthGrantScopes(invalid, true), null);
  assert.equal(productionOAuthGrantScopeSubset(write, read, true), false);
  assert.equal(productionOAuthGrantScopeSubset(read, write, true), true);
  assert.equal(productionOAuthGrantScopeSubset(write, write), false);
  assert.equal(productionOAuthGrantScopeSubset(write, write, true), true);
});

test("native monitoring write is separately gated and cannot be inferred from preference or library consent", () => {
  const read = "library:read";
  const monitoring = read + " monitoring:write";
  const preferences = read + " preferences:read preferences:write";
  const combined = preferences + " monitoring:write";
  assert.equal(parseProductionOAuthReadScopes(monitoring), null);
  assert.equal(parseProductionOAuthGrantScopes(monitoring), null);
  assert.equal(parseProductionOAuthGrantScopes(monitoring, true), null);
  assert.deepEqual(
    parseProductionOAuthGrantScopes(monitoring, false, true),
    monitoring.split(" "),
  );
  assert.equal(parseProductionOAuthGrantScopes(combined, true, false), null);
  assert.equal(parseProductionOAuthGrantScopes(combined, false, true), null);
  assert.deepEqual(
    parseProductionOAuthGrantScopes(
      "monitoring:write preferences:write library:read preferences:read",
      true,
      true,
    ),
    combined.split(" "),
  );
  for (const invalid of [
    "monitoring:write",
    monitoring + " monitoring:write",
    monitoring + " series:monitor",
    monitoring + " downloads:write",
    monitoring + " preferences:write",
    monitoring + " ",
  ])
    assert.equal(parseProductionOAuthGrantScopes(invalid, true, true), null);
  assert.equal(
    productionOAuthGrantScopeSubset(monitoring, read, true, true),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(monitoring, preferences, true, true),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(preferences, monitoring, true, true),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(monitoring, combined, true, true),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(read, monitoring, false, true),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(monitoring, monitoring, true),
    false,
  );
});

test("explicit production movie and series addition consent is independent of monitoring and preference writes, and requires metadata read", () => {
  const read = "library:read media:search",
    movie = read + " media:add",
    series = read + " series:add",
    both = movie + " series:add";
  for (const scope of [movie, series, both]) {
    assert.equal(parseProductionOAuthReadScopes(scope), null);
    assert.equal(parseProductionOAuthGrantScopes(scope, true, true), null);
    assert.deepEqual(
      parseProductionOAuthGrantScopes(scope, false, false, true),
      scope.split(" "),
    );
  }
  assert.deepEqual(
    parseProductionOAuthGrantScopes(
      "series:add media:add media:search library:read",
      false,
      false,
      true,
    ),
    both.split(" "),
  );
  for (const invalid of [
    "library:read media:add",
    "library:read series:add",
    "media:search series:add",
    movie + " media:add",
    movie + " downloads:write",
    series + " monitoring:write",
  ])
    assert.equal(
      parseProductionOAuthGrantScopes(invalid, false, false, true),
      null,
    );
  assert.equal(
    productionOAuthGrantScopeSubset(movie, read, true, true, true),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(series, movie, true, true, true),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(movie, both, true, true, true),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(series, both, true, true, true),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(read, both, true, true, true),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(movie, movie, true, true),
    false,
  );
  const monitor = read + " monitoring:write";
  assert.equal(
    productionOAuthGrantScopeSubset(movie, monitor, true, true, true),
    false,
  );
});

test("production targeted search and release grab require separate opt-ins and read prerequisites", () => {
  const target =
    "library:read quality:read downloads:read releases:search preferences:read downloads:write";
  const release = "library:read releases:search release:grab";
  const combined = target + " release:grab";
  assert.equal(parseProductionOAuthReadScopes(target), null);
  assert.equal(parseProductionOAuthReadScopes(release), null);
  assert.equal(parseProductionOAuthGrantScopes(target, true, true, true), null);
  assert.equal(
    parseProductionOAuthGrantScopes(release, true, true, true),
    null,
  );
  assert.ok(
    parseProductionOAuthGrantScopes(target, false, false, false, true, false),
  );
  assert.ok(
    parseProductionOAuthGrantScopes(release, false, false, false, false, true),
  );
  assert.equal(
    parseProductionOAuthGrantScopes(target, false, false, false, false, true),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes(release, false, false, false, true, false),
    null,
  );
  for (const scope of [
    "quality:read",
    "downloads:read",
    "releases:search",
    "preferences:read",
  ])
    assert.equal(
      parseProductionOAuthGrantScopes(
        target.replace(" " + scope, ""),
        false,
        false,
        false,
        true,
        true,
      ),
      null,
    );
  assert.equal(
    parseProductionOAuthGrantScopes(
      "library:read release:grab",
      false,
      false,
      false,
      true,
      true,
    ),
    null,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      target,
      combined,
      false,
      false,
      false,
      true,
      true,
    ),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      release,
      combined,
      false,
      false,
      false,
      true,
      true,
    ),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      target,
      release,
      false,
      false,
      false,
      true,
      true,
    ),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      release,
      target,
      false,
      false,
      false,
      true,
      true,
    ),
    false,
  );
});

test("bulk qualifiers require explicit separately enabled scope and its exact singleton prerequisite", () => {
  const full = [
    ...productionOAuthReadScopes,
    "preferences:write",
    "monitoring:write",
    "media:add",
    "series:add",
    "downloads:write",
    "release:grab",
    "monitoring:bulk",
    "media:bulk",
    "series:bulk",
  ];
  const enabled = [true, true, true, true, true, true, true],
    wire = full.join(" "),
    old = full.slice(0, -3).join(" ");
  assert.equal(wire.length, 299);
  assert.equal(old.length, 260);
  assert.deepEqual(parseProductionOAuthGrantScopes(wire, ...enabled), full);
  assert.deepEqual(
    parseProductionOAuthGrantScopes([...full].reverse().join(" "), ...enabled),
    full,
  );
  assert.deepEqual(
    parseProductionOAuthGrantScopes(old, ...enabled.slice(0, 5)),
    full.slice(0, -3),
  );
  assert.equal(productionOAuthGrantScopeSubset(wire, old, ...enabled), false);
  assert.equal(productionOAuthGrantScopeSubset(old, wire, ...enabled), true);
  assert.equal(parseProductionOAuthReadScopes(wire), null);
  for (let i = 0; i < enabled.length; i++) {
    const flags = [...enabled];
    flags[i] = false;
    assert.equal(parseProductionOAuthGrantScopes(wire, ...flags), null);
  }
  for (const [bulk, singleton] of [
    ["monitoring:bulk", "monitoring:write"],
    ["media:bulk", "media:add"],
    ["series:bulk", "series:add"],
  ]) {
    assert.equal(
      parseProductionOAuthGrantScopes(
        full.filter((s) => s !== singleton).join(" "),
        ...enabled,
      ),
      null,
    );
    assert.equal(
      parseProductionOAuthGrantScopes("library:read " + bulk, ...enabled),
      null,
    );
    assert.equal(
      parseProductionOAuthGrantScopes(wire + " " + bulk, ...enabled),
      null,
    );
  }
  assert.equal(
    parseProductionOAuthGrantScopes(
      wire.replace("media:bulk", "media:fake"),
      ...enabled,
    ),
    null,
  );
});

test("native policy scopes are separately opt-in, independent of episode monitoring and preserve earlier canonical bytes", () => {
  const series = "library:read series:policy",
    season = "library:read season:policy";
  const flags = [false, false, false, false, false, false, false, true];
  assert.equal(parseProductionOAuthGrantScopes(series), null);
  assert.deepEqual(parseProductionOAuthGrantScopes(series, ...flags), [
    "library:read",
    "series:policy",
  ]);
  assert.deepEqual(parseProductionOAuthGrantScopes(season, ...flags), [
    "library:read",
    "season:policy",
  ]);
  assert.equal(
    parseProductionOAuthGrantScopes("series:policy", ...flags),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes(
      "library:read monitoring:write series:policy",
      ...flags,
    ),
    null,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(series, "library:read", ...flags),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset("library:read", series, ...flags),
    true,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(season, series, ...flags),
    false,
  );
  const old = parseProductionOAuthGrantScopes(
    "library:read media:search media:add media:bulk",
    false,
    false,
    true,
    false,
    false,
    false,
    true,
  );
  const next = parseProductionOAuthGrantScopes(
    "library:read media:search media:add media:bulk series:policy",
    false,
    false,
    true,
    false,
    false,
    false,
    true,
    true,
  );
  assert.deepEqual(next, [...old, "series:policy"]);
});

test("monitoring mode scope is an independent opt-in qualifier, not a bulk or singleton escalation", () => {
  const flags = [false, true, false, false, false, false, false, false, true];
  const text = "library:read monitoring:write monitoring:mode";
  assert.deepEqual(parseProductionOAuthGrantScopes(text, ...flags), [
    "library:read",
    "monitoring:write",
    "monitoring:mode",
  ]);
  assert.equal(
    parseProductionOAuthGrantScopes(text, ...flags.slice(0, -1)),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes("library:read monitoring:mode", ...flags),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes(
      "library:read monitoring:write monitoring:mode monitoring:bulk",
      ...flags,
    ),
    null,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      text,
      "library:read monitoring:write",
      ...flags,
    ),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      "library:read monitoring:write",
      text,
      ...flags,
    ),
    true,
  );
});

test("targeted search bulk is explicitly qualified, never implied by singleton or release grab", () => {
  const flags = [
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    true,
  ];
  const singleton =
    "library:read quality:read downloads:read releases:search preferences:read downloads:write";
  const bulk = singleton + " downloads:bulk";
  const canonical = parseProductionOAuthGrantScopes(singleton, ...flags);
  assert.ok(canonical);
  assert.deepEqual(parseProductionOAuthGrantScopes(bulk, ...flags), [
    ...canonical,
    "downloads:bulk",
  ]);
  assert.equal(
    parseProductionOAuthGrantScopes(bulk, ...flags.slice(0, -1)),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes(
      "library:read releases:search release:grab downloads:bulk",
      ...flags,
    ),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes("library:read downloads:bulk", ...flags),
    null,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(bulk, singleton, ...flags),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(singleton, bulk, ...flags),
    true,
  );
});

test("release group qualifier requires distinct grab opt-in and cannot inherit targeted batch scope", () => {
  const flags = [
    false,
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    true,
  ];
  const singleton = "library:read releases:search release:grab",
    bulk = singleton + " release:bulk";
  const granted = parseProductionOAuthGrantScopes(singleton, ...flags);
  assert.ok(granted);
  assert.deepEqual(parseProductionOAuthGrantScopes(bulk, ...flags), [
    ...granted,
    "release:bulk",
  ]);
  assert.equal(
    parseProductionOAuthGrantScopes(bulk, ...flags.slice(0, -1)),
    null,
  );
  assert.equal(
    parseProductionOAuthGrantScopes(
      bulk,
      ...flags.map((v, i) => (i === 4 ? false : v)),
    ),
    null,
  );
  for (const wrong of [
    "library:read release:bulk",
    "library:read releases:search release:bulk",
    "library:read release:grab release:bulk",
    "library:read releases:search release:grab release:bulk release:bulk",
    "library:read releases:search release:grab downloads:bulk",
    "library:read releases:search release:grab release:bulk unknown:scope",
  ])
    assert.equal(parseProductionOAuthGrantScopes(wrong, ...flags), null);
  assert.equal(
    productionOAuthGrantScopeSubset(bulk, singleton, ...flags),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(singleton, bulk, ...flags),
    true,
  );
  assert.equal(parseProductionOAuthReadScopes(bulk), null);
  const all = [
    ...productionOAuthReadScopes,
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
  assert.deepEqual(
    parseProductionOAuthGrantScopes(
      [...all].reverse().join(" "),
      ...Array(11).fill(true),
    ),
    all,
  );
  assert.deepEqual(
    parseProductionOAuthGrantScopes(
      all.slice(0, -1).join(" "),
      ...Array(10).fill(true),
    ),
    all.slice(0, -1),
  );
});

test("global administrative supervision requires an independent exact narrow scope", () => {
  const scopes = productionOAuthGlobalSupervisionScopes;
  const canonical = scopes.join(" ");
  assert.equal(Object.isFrozen(scopes), true);
  assert.equal(parseProductionOAuthGlobalSupervisionScopes(canonical), scopes);
  assert.equal(
    parseProductionOAuthGlobalSupervisionScopes(
      [...scopes].reverse().join(" "),
    ),
    scopes,
  );
  for (const invalid of [
    undefined,
    null,
    [],
    {},
    0,
    "",
    "library:read supervision:read",
    "library:read supervision:global",
    "supervision:read supervision:global",
    "supervision:global supervision:global library:read",
    canonical + " media:add",
    canonical + " calendar:read",
    canonical + " supervision:global",
    canonical.replace(" ", "  "),
    canonical + "\n",
    " " + canonical,
    canonical.replace("global", "GLOBAL"),
  ])
    assert.equal(parseProductionOAuthGlobalSupervisionScopes(invalid), null);
  // No existing explicit read, write or subset consent gains global access.
  assert.equal(parseProductionOAuthReadScopes(canonical), null);
  assert.equal(
    parseProductionOAuthGrantScopes(canonical, ...Array(11).fill(true)),
    null,
  );
  assert.equal(
    productionOAuthReadScopeSubset(canonical, "library:read supervision:read"),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      canonical,
      "library:read supervision:read",
      ...Array(11).fill(true),
    ),
    false,
  );
});

test("global supervision can only enter the capability parser when independently enabled", () => {
  const full = productionOAuthGlobalSupervisionScopes.join(" ");
  const old = "library:read supervision:read";
  const flags = [...Array(11).fill(false), true];
  assert.deepEqual(
    parseProductionOAuthGrantScopes(full, ...flags),
    productionOAuthGlobalSupervisionScopes,
  );
  assert.equal(
    parseProductionOAuthGrantScopes(full + " history:read", ...flags),
    null,
  );
  assert.equal(productionOAuthGrantScopeSubset(full, old, ...flags), false);
  assert.equal(productionOAuthGrantScopeSubset(old, full, ...flags), true);
  assert.equal(productionOAuthGrantScopeSubset(full, full, ...flags), true);
  assert.equal(
    productionOAuthGrantScopeSubset(
      "library:read history:read",
      full,
      ...flags,
    ),
    false,
  );
});

test("production statistics consent is separate from historical and global health consent", () => {
  const full = productionOAuthMcpStatisticsScopes.join(" ");
  const global = productionOAuthGlobalSupervisionScopes.join(" ");
  const base = "library:read supervision:read";
  const flags = [...Array(11).fill(false), true, true];
  assert.equal(
    parseProductionOAuthMcpStatisticsScopes(
      [...productionOAuthMcpStatisticsScopes].reverse().join(" "),
    ),
    productionOAuthMcpStatisticsScopes,
  );
  for (const invalid of [
    base,
    global,
    full + " supervision:global",
    full + " calendar:read",
    "supervision:read supervision:statistics",
    "library:read supervision:statistics supervision:statistics",
    full + " ",
    null,
  ])
    assert.equal(parseProductionOAuthMcpStatisticsScopes(invalid), null);
  assert.equal(parseProductionOAuthReadScopes(full), null);
  assert.equal(
    parseProductionOAuthGrantScopes(full, ...flags.slice(0, -1)),
    null,
  );
  assert.deepEqual(
    parseProductionOAuthGrantScopes(full, ...flags),
    productionOAuthMcpStatisticsScopes,
  );
  assert.equal(productionOAuthGrantScopeSubset(full, base, ...flags), false);
  assert.equal(productionOAuthGrantScopeSubset(full, global, ...flags), false);
  assert.equal(productionOAuthGrantScopeSubset(global, full, ...flags), false);
  assert.equal(productionOAuthGrantScopeSubset(base, full, ...flags), true);
});

test("owner quality-goal write is an exclusive opt-in, never inherited from other write grants", () => {
  const grant =
    "library:read preferences:read quality:read quality:goals:write";
  const flags = [...Array(13).fill(false), true];
  assert.equal(parseProductionOAuthGrantScopes(grant), null);
  assert.deepEqual(
    parseProductionOAuthGrantScopes(grant, ...flags),
    grant.split(" "),
  );
  assert.equal(
    parseProductionOAuthGrantScopes(
      "quality:goals:write library:read quality:read preferences:read",
      ...flags,
    )?.join(" "),
    grant,
  );
  for (const scope of [
    "library:read quality:goals:write",
    "library:read preferences:read quality:goals:write",
    grant + " preferences:write",
    grant + " monitoring:write",
    grant + " supervision:global",
    grant + " quality:goals:write",
  ]) {
    assert.equal(
      parseProductionOAuthGrantScopes(scope, ...Array(14).fill(true)),
      null,
    );
  }
  assert.equal(
    productionOAuthGrantScopeSubset(
      grant,
      "library:read preferences:read quality:read",
      ...flags,
    ),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      "library:read preferences:read quality:read",
      grant,
      ...flags,
    ),
    true,
  );
});

test("disabled quality upgrade draft has its own exclusive, default-off scope and no immediate command authority", () => {
  const draft =
    "library:read quality:read supervision:read quality:rules:write";
  const flags = [...Array(14).fill(false), true];
  assert.equal(parseProductionOAuthGrantScopes(draft), null);
  assert.deepEqual(
    parseProductionOAuthGrantScopes(draft, ...flags),
    draft.split(" "),
  );
  for (const scope of [
    draft + " quality:goals:write",
    draft + " downloads:write",
    draft + " preferences:write",
    draft + " release:grab",
    "library:read quality:read quality:rules:write",
  ])
    assert.equal(
      parseProductionOAuthGrantScopes(scope, ...Array(15).fill(true)),
      null,
    );
  assert.equal(
    productionOAuthGrantScopeSubset(
      draft,
      "library:read quality:read supervision:read",
      ...flags,
    ),
    false,
  );
  assert.equal(
    productionOAuthGrantScopeSubset(
      "library:read quality:read supervision:read",
      draft,
      ...flags,
    ),
    true,
  );
});
