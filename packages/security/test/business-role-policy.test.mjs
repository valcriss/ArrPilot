import assert from "node:assert/strict";
import { test } from "node:test";
import {
  businessPermissions,
  requiredBusinessPermissions,
  validateCustomBusinessRole,
  isBuiltinInstallationAdministrator,
  isKnownBuiltinBusinessRole,
  customBusinessOperationAllowed,
} from "../src/business-role-policy.mjs";

test("custom permissions must be known, unique, dependency-complete and cannot confer administration", () => {
  for (const key of [
    "administrator",
    "user",
    "observer",
    "custom:",
    "custom:UPPER",
    "custom:x/y",
    null,
  ]) {
    assert.equal(validateCustomBusinessRole(key, []), null);
  }
  for (const set of [
    ["admin:write"],
    ["installation:write"],
    ["library:read", "library:read"],
    ["calendar:read"],
    ["library:read", "media:add"],
    ["library:read", "downloads:write"],
    ["library:read", "preferences:write"],
    null,
    "library:read",
  ])
    assert.equal(validateCustomBusinessRole("custom:family", set), null);
  assert.deepEqual(validateCustomBusinessRole("custom:family", []), {
    key: "custom:family",
    permissions: [],
  });
  for (const permission of businessPermissions) {
    const required = requiredBusinessPermissions(permission);
    assert.ok(required?.includes(permission));
    assert.ok(validateCustomBusinessRole("custom:family", required));
  }
  assert.equal(requiredBusinessPermissions("admin:write"), null);
  const full = validateCustomBusinessRole(
    "custom:family",
    [...businessPermissions].reverse(),
  );
  assert.deepEqual(full.permissions, businessPermissions);
  assert.ok(Object.isFrozen(full) && Object.isFrozen(full.permissions));
});

test("only the exact built-in administrator can administer the installation", () => {
  for (const key of [
    "administrator",
    "user",
    "observer",
    "custom:administrator",
    null,
  ]) {
    for (const isBuiltin of [true, false, 1, 0, undefined]) {
      const role = { key, isBuiltin };
      assert.equal(
        isBuiltinInstallationAdministrator(role),
        key === "administrator" && isBuiltin === true,
      );
      assert.equal(
        isKnownBuiltinBusinessRole(role),
        ["administrator", "user", "observer"].includes(key) &&
          isBuiltin === true,
      );
    }
  }
  assert.equal(isBuiltinInstallationAdministrator(null), false);
  assert.equal(isKnownBuiltinBusinessRole(null), false);
});

test("per-operation matrix intersects live role, source and MCP scopes; no source-less authorization", () => {
  const write = new Set([
    "media:add",
    "series:add",
    "series:monitor",
    "movie:monitor",
    "series:policy",
    "season:policy",
    "release:grab",
    "downloads:write",
    "automation:write",
  ]);
  for (const permission of businessPermissions) {
    const required = requiredBusinessPermissions(permission);
    for (const channel of ["web", "mcp", "scheduled", "unknown"]) {
      for (const active of [true, false]) {
        for (const instanceLevel of ["none", "read", "write", null]) {
          const oauthRequired =
            permission === "release:grab"
              ? ["library:read", "release:grab"]
              : required;
          for (const scopes of [
            undefined,
            [],
            oauthRequired,
            oauthRequired.filter((p) => p !== permission),
          ]) {
            const actual = customBusinessOperationAllowed({
              role: {
                key: "custom:family",
                isBuiltin: false,
                permissions: required,
              },
              permission,
              active,
              instanceLevel,
              channel,
              scopes,
            });
            const expected =
              active &&
              channel !== "unknown" &&
              (channel !== "scheduled" ||
                (permission === "automation:write" &&
                  instanceLevel === "write")) &&
              (instanceLevel === "write" ||
                (instanceLevel === "read" && !write.has(permission))) &&
              (channel !== "mcp" ||
                (permission !== "automation:write" &&
                  scopes === oauthRequired));
            assert.equal(
              actual,
              expected,
              JSON.stringify({
                permission,
                channel,
                active,
                instanceLevel,
                scopes,
              }),
            );
          }
        }
      }
    }
  }
  const base = {
    role: {
      key: "custom:family",
      isBuiltin: false,
      permissions: ["library:read"],
    },
    permission: "library:read",
    active: true,
    instanceLevel: "write",
    channel: "web",
  };
  assert.equal(customBusinessOperationAllowed(base), true);
  assert.equal(
    customBusinessOperationAllowed({ ...base, permission: "calendar:read" }),
    false,
  );
  assert.equal(
    customBusinessOperationAllowed({
      ...base,
      permission: "installation:write",
    }),
    false,
  );
  assert.equal(
    customBusinessOperationAllowed({
      ...base,
      role: { ...base.role, isBuiltin: true },
    }),
    false,
  );
  assert.equal(
    customBusinessOperationAllowed({
      ...base,
      role: { ...base.role, key: "administrator" },
    }),
    false,
  );
  assert.equal(customBusinessOperationAllowed({ ...base, role: null }), false);
});
