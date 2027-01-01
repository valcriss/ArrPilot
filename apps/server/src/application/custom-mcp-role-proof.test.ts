import { expect, test } from "vitest";
import {
  customMcpReadFromFreshToken,
  customMcpReadFromBoundAuth,
  customMcpReadFromGrant,
} from "./custom-mcp-role-proof.js";
const role = {
  roleKey: "custom:family",
  roleRevision: 1,
  assignmentRevision: 1,
  grantDigest: "a".repeat(64),
};
const auth = {
  token: "fixture",
  clientId: "fixture-client",
  scopes: ["library:read", "calendar:read"],
  extra: { customRole: role },
};
test("custom proof is derived from the verified scope, not from an unverified requested expansion", () => {
  expect(
    customMcpReadFromFreshToken(auth, ["library:read", "calendar:read"]),
  ).toMatchObject({
    channel: "mcp",
    ...role,
    permissions: ["library:read", "calendar:read"],
  });
  expect(
    customMcpReadFromFreshToken(auth, ["library:read", "downloads:read"]),
  ).toBeNull();
  const proof = customMcpReadFromFreshToken(auth, ["library:read"]);
  expect(
    customMcpReadFromBoundAuth({ ...auth, extra: { customRead: proof } }),
  ).toEqual(proof);
  expect(
    customMcpReadFromBoundAuth({
      ...auth,
      extra: { customRead: { ...proof, permissions: ["downloads:read"] } },
    }),
  ).toBeUndefined();
  expect(
    customMcpReadFromGrant({
      id: "grant",
      accountId: "family",
      clientId: "client",
      scope: "library:read",
      sources: ["arr-fake"],
      expiresAtMs: 1,
      customRole: role,
    }),
  ).toMatchObject({
    channel: "mcp",
    permissions: ["library:read"],
    scopes: ["library:read"],
  });
});

test("missing or malformed role proof fails closed, an ordinary builtin token carries none", () => {
  for (const bad of [
    null,
    {},
    [],
    { ...role, roleKey: "administrator" },
    { ...role, roleRevision: 0 },
    { ...role, assignmentRevision: 0 },
    { ...role, grantDigest: "x" },
    { ...role, roleRevision: 2147483648 },
  ]) {
    expect(
      customMcpReadFromFreshToken({ ...auth, extra: { customRole: bad } }, [
        "library:read",
      ]),
    ).toBeNull();
  }
  expect(customMcpReadFromFreshToken(auth, [])).toBeNull();
  expect(
    customMcpReadFromFreshToken(
      { ...auth, scopes: ["library:read", "unknown:scope"] },
      ["library:read"],
    ),
  ).toBeNull();
  for (const bad of [
    null,
    {},
    [],
    { ...role, channel: "web" },
    { ...role, channel: "mcp", permissions: [], scopes: ["library:read"] },
    { ...role, channel: "mcp", permissions: ["library:read"], scopes: null },
  ]) {
    expect(
      customMcpReadFromBoundAuth({ ...auth, extra: { customRead: bad } }),
    ).toBeUndefined();
  }
});
