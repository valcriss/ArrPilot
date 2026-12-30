import { expect, test } from "vitest";
import {
  acceptLists,
  emptyListsState,
  listsSelectionMeta,
  nextListsSelection,
  rejectLists,
  selectLists,
} from "./lists-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
const listId = "10000000-0000-4000-8000-000000000001";
const sharedId = "10000000-0000-4000-8000-000000000002";
const summary = {
  id: listId,
  name: "My fixture list",
  kind: "favorites",
  version: 2,
  createdAtMs: 1,
  updatedAtMs: 2,
  owned: true,
  canEdit: false,
  itemCount: 21,
  shared: true,
};
const query = { source, operation: { action: "list", page: 1 } };
const listed = {
  state: "listed",
  page: 1,
  total: 2,
  nextPage: null,
  canCreate: false,
  lists: [
    summary,
    {
      ...summary,
      id: sharedId,
      name: "Shared fixture",
      owned: false,
      shared: true,
    },
  ],
};
const detailQ = { source, operation: { action: "read", listId, page: 1 } };
const items = Array.from({ length: 20 }, (_, i) => ({
  kind: "film",
  canonicalId: i + 1,
  title: i === 0 ? "<img src=x onerror=alert(1)>" : null,
  position: i + 1,
  addedAtMs: 1,
}));
const visible = {
  state: "visible",
  page: 1,
  total: 21,
  nextPage: 2,
  list: summary,
  items,
  recipients: ["private-recipient-fixture"],
};
const envelope = (data: unknown = listed, selection: unknown = query) => ({
  structuredContent: data,
  _meta: { [listsSelectionMeta]: selection },
});
test("personal lists App reads a visible list and exact page via the same source, no mutation", () => {
  const ready = acceptLists(selectLists(emptyListsState(), query), envelope());
  expect(ready.status).toBe("ready");
  expect(nextListsSelection(ready, { kind: "select", listId })).toEqual(
    detailQ,
  );
  expect(
    nextListsSelection(ready, {
      kind: "select",
      listId: "10000000-0000-4000-8000-000000000009",
    }),
  ).toBeNull();
  const next = selectLists(ready, detailQ);
  expect(next.data).toBeNull();
  expect(acceptLists(next, envelope(), ready.version)).toBe(next);
  const detail = acceptLists(next, envelope(visible, detailQ));
  expect(detail.status).toBe("ready");
  expect(nextListsSelection(detail, "next")).toEqual({
    ...detailQ,
    operation: { ...detailQ.operation, page: 2 },
  });
  expect(nextListsSelection(detail, "back")).toEqual(query);
  expect(nextListsSelection(detail, "previous")).toBeNull();
  expect(nextListsSelection(rejectLists(detail), "next")).toBeNull();
  expect(nextListsSelection(rejectLists(detail), "refresh")).toEqual(detailQ);
});
test("rejects foreign, missing or tampered selection and unsupported write operations", () => {
  const pending = selectLists(emptyListsState(), query);
  for (const bad of [
    { structuredContent: listed },
    envelope(listed, { ...query, source: foreign }),
    envelope(listed, { ...query, operation: { ...query.operation, page: 2 } }),
    { ...envelope(), isError: true },
    envelope({ ...listed, lists: [summary, summary] }),
    envelope({ ...listed, nextPage: 2 }),
    envelope({
      ...listed,
      lists: [
        summary,
        { ...summary, id: sharedId, owned: false, canEdit: true },
      ],
    }),
    envelope({ ...listed, total: 3 }),
  ])
    expect(acceptLists(pending, bad).status).toBe("unavailable");
  expect(
    selectLists(pending, { source, operation: { action: "delete", listId } })
      .selection,
  ).toBeNull();
});
test("refuses foreign detail, duplicated references, position mismatches and recipient leak for shared list", () => {
  const pending = selectLists(emptyListsState(), detailQ);
  for (const bad of [
    { ...visible, list: { ...summary, id: sharedId } },
    {
      ...visible,
      items: [items[0], { ...items[0], position: 2 }, ...items.slice(2)],
    },
    { ...visible, items: [{ ...items[0], position: 2 }, ...items.slice(1)] },
    { ...visible, list: { ...summary, owned: false } },
    { ...visible, total: 22 },
  ])
    expect(acceptLists(pending, envelope(bad, detailQ)).status).toBe(
      "unavailable",
    );
  const valid = acceptLists(
    pending,
    envelope(
      { ...visible, list: { ...summary, owned: false }, recipients: [] },
      detailQ,
    ),
  );
  expect(valid.status).toBe("ready");
  expect(valid.data?.state).toBe("visible");
});
test("last page and empty page are explicit; stale data cannot repopulate after select", () => {
  const page2 = { ...detailQ, operation: { ...detailQ.operation, page: 2 } };
  const loading = selectLists(emptyListsState(), page2);
  const ready = acceptLists(
    loading,
    envelope(
      {
        ...visible,
        page: 2,
        nextPage: null,
        items: [{ ...items[0], canonicalId: 21, position: 21 }],
      },
      page2,
    ),
  );
  expect(ready.status).toBe("ready");
  expect(nextListsSelection(ready, "next")).toBeNull();
  expect(nextListsSelection(ready, "previous")).toEqual(detailQ);
  expect(
    acceptLists(
      selectLists(ready, query),
      envelope(visible, detailQ),
      ready.version,
    ).data,
  ).toBeNull();
  const empty = acceptLists(
    selectLists(emptyListsState(), query),
    envelope({ ...listed, total: 0, lists: [] }),
  );
  expect(empty.status).toBe("ready");
});
