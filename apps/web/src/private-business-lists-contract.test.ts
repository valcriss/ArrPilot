import { expect, test } from "vitest";
import {
  parseListRead,
  parseListWrite,
} from "./private-business-lists-contract";
const id = "11111111-1111-4111-8111-111111111111";
const list = {
  id,
  name: "Fixture",
  kind: "custom",
  version: 2,
  createdAtMs: 1,
  updatedAtMs: 2,
  owned: true,
  canEdit: true,
  itemCount: 1,
  shared: false,
};
const item = {
  kind: "film",
  canonicalId: 42,
  title: "Movie",
  position: 1,
  addedAtMs: 2,
};
const raw = {
  state: "lists-read",
  result: {
    state: "visible",
    page: 1,
    total: 1,
    nextPage: null,
    list,
    items: [item],
    recipients: ["private-recipient"],
  },
};
test("list details exact owner, id, order and pagination; recipient fields not projected", () => {
  const q = { action: "read" as const, listId: id, page: 1 };
  expect(parseListRead(raw, q)).toMatchObject({
    state: "visible",
    list,
    items: [item],
  });
  expect(JSON.stringify(parseListRead(raw, q))).not.toContain(
    "private-recipient",
  );
  for (const result of [
    {
      ...raw.result,
      list: { ...list, id: "22222222-2222-4222-8222-222222222222" },
    },
    { ...raw.result, nextPage: 2 },
    { ...raw.result, items: [{ ...item, position: 2 }] },
    { ...raw.result, list: { ...list, owned: false } },
    { ...raw.result, items: [{ ...item, path: "private" }] },
  ])
    expect(parseListRead({ ...raw, result }, q)).toBeNull();
});
test("only exact list CAS receipt acknowledges a save", () => {
  const q = {
    action: "rename" as const,
    listId: id,
    expectedVersion: 2,
    name: "New",
  };
  const result = { state: "saved", list: { ...list, name: "New", version: 3 } };
  expect(parseListWrite({ state: "lists-save", result }, q)).toMatchObject(
    result,
  );
  expect(
    parseListWrite(
      {
        state: "lists-save",
        result: { ...result, list: { ...result.list, version: 4 } },
      },
      q,
    ),
  ).toBeNull();
  expect(
    parseListWrite({ state: "lists-save", result: { state: "conflict" } }, q),
  ).toEqual({ state: "conflict" });
});
