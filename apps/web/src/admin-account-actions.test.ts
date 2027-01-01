import { expect, test } from "vitest";
import {
  parseAdminInvitations,
  parseAdminMutation,
} from "./admin-account-actions";
const row = {
  email: "user@fixture.invalid",
  role: "user",
  invitationId: "a0000000-0000-4000-8000-000000000001",
  expiresAtMs: 1800000000000,
};
test("pending invitation view is bounded and does not accept secret or duplicate fields", () => {
  expect(parseAdminInvitations({ items: [row] })).toEqual([row]);
  expect(parseAdminInvitations({ items: [] })).toEqual([]);
  for (const value of [
    null,
    [],
    {},
    { items: null },
    { items: Array(201).fill(row) },
    { items: [row, row] },
    { items: [{ ...row, token: "never" }] },
    { items: [{ ...row, email: "bad@@example.invalid" }] },
    { items: [{ ...row, email: "A@example.invalid" }] },
    { items: [{ ...row, role: "custom" }] },
    { items: [{ ...row, invitationId: "bad" }] },
    { items: [{ ...row, expiresAtMs: 0 }] },
    { items: [{ ...row, expiresAtMs: "100" }] },
    { items: [{ ...row, expiresAtMs: 1.5 }] },
    {
      items: [
        row,
        { ...row, invitationId: "a0000000-0000-4000-8000-000000000002" },
      ],
    },
    { items: [row, { ...row, email: "other@fixture.invalid" }] },
  ])
    expect(parseAdminInvitations(value)).toBeNull();
});
test("strict result matches confirmed action and never exposes a token for another mutation", () => {
  const invite = {
    action: "invite" as const,
    email: row.email,
    role: "user" as const,
  };
  const issued = {
    kind: "issued",
    token: "ari1_" + "A".repeat(43),
    expiresAtMs: row.expiresAtMs,
  };
  expect(parseAdminMutation(issued, invite)).toEqual(issued);
  for (const v of [
    null,
    { ...issued, secret: "bad" },
    { ...issued, kind: "cancelled" },
    { ...issued, token: "bad" },
    { ...issued, expiresAtMs: "100" },
    { ...issued, expiresAtMs: 1.5 },
    { ...issued, expiresAtMs: 0 },
  ])
    expect(parseAdminMutation(v, invite)).toBeNull();
  const disable = {
    action: "disable" as const,
    email: row.email,
    role: "user" as const,
  };
  expect(parseAdminMutation({ kind: "disabled" }, disable)).toEqual({
    kind: "disabled",
  });
  expect(parseAdminMutation(issued, disable)).toBeNull();
  const cancel = {
    action: "cancel-invitation" as const,
    email: row.email,
    invitationId: row.invitationId,
  };
  expect(parseAdminMutation({ kind: "cancelled" }, cancel)).toEqual({
    kind: "cancelled",
  });
  expect(parseAdminMutation({ kind: "disabled" }, cancel)).toBeNull();
});
