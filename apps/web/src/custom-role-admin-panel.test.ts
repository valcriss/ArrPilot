import { test, expect } from "vitest";
import { parseCustomRoleSnapshot } from "./custom-role-admin-panel";
const role = {
  roleKey: "custom:family",
  revision: 2,
  permissions: ["library:read", "calendar:read"],
  inUse: 1,
};
const account = {
  email: "family@fixture.invalid",
  roleKey: "custom:family",
  roleRevision: 2,
  assignmentRevision: 3,
  grants: [],
  nativeApprovals: [],
};
const snapshot = {
  items: [role],
  targets: [account],
  sources: [],
  page: 1,
  total: 1,
};
test("custom roles and exact target revisions are parsed without accepting administrative targets", () => {
  expect(parseCustomRoleSnapshot(snapshot, 1)).toEqual(snapshot);
  expect(
    parseCustomRoleSnapshot(
      { ...snapshot, items: [{ ...role, permissions: ["admin:write"] }] },
      1,
    ),
  ).toBeNull();
  expect(
    parseCustomRoleSnapshot(
      {
        ...snapshot,
        items: [{ ...role, permissions: ["library:read", "library:read"] }],
      },
      1,
    ),
  ).toBeNull();
  expect(
    parseCustomRoleSnapshot(
      {
        ...snapshot,
        targets: [{ ...account, roleKey: "administrator", roleRevision: null }],
      },
      1,
    ),
  ).toBeNull();
  expect(
    parseCustomRoleSnapshot(
      { ...snapshot, targets: [{ ...account, roleRevision: 1 }] },
      1,
    ),
  ).toBeNull();
  expect(
    parseCustomRoleSnapshot(
      { ...snapshot, targets: [{ ...account, assignmentRevision: 0 }] },
      1,
    ),
  ).toBeNull();
  expect(parseCustomRoleSnapshot(snapshot, 2)).toBeNull();
});

test("strict directory rejects truncated, duplicate or structurally impossible role data; builtin targets have null revision", () => {
  const validBuiltin = {
    ...account,
    email: "observer@fixture.invalid",
    roleKey: "observer",
    roleRevision: null,
  };
  expect(
    parseCustomRoleSnapshot(
      { ...snapshot, items: [], targets: [validBuiltin] },
      1,
    )?.targets,
  ).toEqual([validBuiltin]);
  for (const malformed of [
    null,
    [],
    {},
    { ...snapshot, unexpected: true },
    { ...snapshot, total: -1 },
    { ...snapshot, total: 2 },
    { ...snapshot, items: null },
    { ...snapshot, targets: null },
    { ...snapshot, items: [role, role] },
    { ...snapshot, items: [{ ...role, revision: 0 }] },
    { ...snapshot, items: [{ ...role, inUse: -1 }] },
    { ...snapshot, items: [{ ...role, roleKey: "administrator" }] },
    { ...snapshot, targets: [{ ...account, email: "not-an-email" }] },
    { ...snapshot, total: 2, targets: [account, account] },
    { ...snapshot, targets: [{ ...validBuiltin, roleRevision: 1 }] },
    { ...snapshot, targets: [{ ...account, roleKey: "custom:missing" }] },
    { ...snapshot, targets: [{ ...account, unknown: "hidden" }] },
  ])
    expect(parseCustomRoleSnapshot(malformed, 1)).toBeNull();
});

test("source grants require complete unique source references and exact revisions", () => {
  const source = {
    id: "arr-1",
    name: "Test Radarr",
    kind: "radarr",
    revision: "a".repeat(64),
    writeSupported: true,
  };
  const grant = {
    sourceId: source.id,
    level: "read",
    revision: "b".repeat(32),
  };
  const good = {
    ...snapshot,
    sources: [source],
    targets: [{ ...account, grants: [grant] }],
  };
  expect(parseCustomRoleSnapshot(good, 1)).toEqual(good);
  for (const g of [
    { ...grant, level: "administrator" },
    { ...grant, revision: null },
    { ...grant, sourceId: "another" },
    { ...grant, revision: "invalid" },
  ])
    expect(
      parseCustomRoleSnapshot(
        { ...good, targets: [{ ...account, grants: [g] }] },
        1,
      ),
    ).toBeNull();
  expect(
    parseCustomRoleSnapshot({ ...good, sources: [source, source] }, 1),
  ).toBeNull();
  expect(
    parseCustomRoleSnapshot({ ...good, targets: [account] }, 1),
  ).toBeNull();
  expect(
    parseCustomRoleSnapshot(
      {
        ...good,
        targets: [
          { ...account, grants: [{ ...grant, level: "none", revision: null }] },
        ],
      },
      1,
    ),
  ).not.toBeNull();
});

test("native approval review is tied to one current write grant and a known operation", () => {
  const source = {
    id: "arr-1",
    name: "Test Radarr",
    kind: "radarr",
    revision: "a".repeat(64),
    writeSupported: true,
  };
  const grant = {
    sourceId: source.id,
    level: "write",
    revision: "b".repeat(32),
  };
  const native = {
    sourceId: source.id,
    operation: "movie-addition",
    epoch: "a0000000-0000-4000-8000-000000000001",
    revision: "c".repeat(32),
    valid: true,
    writeHeld: false,
  };
  const good = {
    ...snapshot,
    sources: [source],
    targets: [{ ...account, grants: [grant], nativeApprovals: [native] }],
  };
  expect(parseCustomRoleSnapshot(good, 1)).toEqual(good);
  for (const a of [
    { ...native, operation: "unknown" },
    { ...native, sourceId: "arr-other" },
    { ...native, epoch: null },
    { ...native, revision: null },
    { ...native, valid: "yes" },
    { ...native, epoch: "bad" },
  ])
    expect(
      parseCustomRoleSnapshot(
        {
          ...good,
          targets: [{ ...account, grants: [grant], nativeApprovals: [a] }],
        },
        1,
      ),
    ).toBeNull();
  expect(
    parseCustomRoleSnapshot(
      {
        ...good,
        targets: [
          {
            ...account,
            grants: [{ ...grant, level: "read" }],
            nativeApprovals: [native],
          },
        ],
      },
      1,
    ),
  ).toBeNull();
});
