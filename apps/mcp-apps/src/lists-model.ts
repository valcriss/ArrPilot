import { z } from "zod";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const id = z.uuidv4();
const page = z.int().min(1).max(1000);
const label = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => v === v.trim() && !/[\p{Cc}\p{Cf}]/u.test(v));
const kind = z.literal(["favorites", "watch-later", "custom"]);
const version = z.int().min(1).max(2147483647);
const query = z.strictObject({
  source,
  operation: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("list"), page }),
    z.strictObject({ action: z.literal("read"), listId: id, page }),
  ]),
});
type Query = z.infer<typeof query>;
const summary = z
  .strictObject({
    id,
    name: label(100),
    kind,
    version,
    createdAtMs: z.int().positive(),
    updatedAtMs: z.int().positive(),
    owned: z.boolean(),
    canEdit: z.boolean(),
    itemCount: z.int().min(0).max(1000),
    shared: z.boolean(),
  })
  .refine((v) => v.updatedAtMs >= v.createdAtMs && (!v.canEdit || v.owned));
const item = z.strictObject({
  kind: z.literal(["film", "series"]),
  canonicalId: z.int().min(1).max(2147483647),
  title: label(160).nullable(),
  position: z.int().min(1).max(1000),
  addedAtMs: z.int().positive(),
});
const pagination = {
  page,
  total: z.int().min(0).max(20000),
  nextPage: page.nullable(),
};
const result = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("listed"),
    ...pagination,
    lists: z.array(summary).max(20),
    canCreate: z.boolean(),
  }),
  z.strictObject({
    state: z.literal("visible"),
    ...pagination,
    list: summary,
    items: z.array(item).max(20),
    recipients: z.array(label(128)).max(20),
  }),
]);
type Result = z.infer<typeof result>;
export const listsSelectionMeta = "arrpilot/listsSelection";
function matches(data: Result, q: Query) {
  const operation = q.operation;
  const length =
    data.state === "listed" ? data.lists.length : data.items.length;
  if (
    data.page !== operation.page ||
    length !== Math.max(0, Math.min(20, data.total - (data.page - 1) * 20)) ||
    data.nextPage !== (data.page * 20 < data.total ? data.page + 1 : null)
  )
    return false;
  if (data.state === "listed")
    return (
      operation.action === "list" &&
      new Set(data.lists.map((l) => l.id)).size === length
    );
  return (
    operation.action === "read" &&
    operation.listId === data.list.id &&
    data.list.itemCount === data.total &&
    data.items.every((v, i) => v.position === (data.page - 1) * 20 + i + 1) &&
    new Set(data.items.map((v) => v.kind + ":" + v.canonicalId)).size ===
      length &&
    (data.list.owned || data.recipients.length === 0) &&
    new Set(data.recipients).size === data.recipients.length
  );
}
export type ListsState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyListsState = (): ListsState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectLists(state: ListsState, raw: unknown): ListsState {
  const q = query.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectLists(
  state: ListsState,
  version = state.version,
): ListsState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptLists(
  state: ListsState,
  raw: unknown,
  version = state.version,
): ListsState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    !("_meta" in raw) ||
    !raw._meta ||
    typeof raw._meta !== "object" ||
    !(listsSelectionMeta in raw._meta) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectLists(state);
  const selected = query.safeParse(raw._meta[listsSelectionMeta]);
  const data = result.safeParse(raw.structuredContent);
  return selected.success &&
    selected.data.source === state.selection.source &&
    JSON.stringify(selected.data.operation) ===
      JSON.stringify(state.selection.operation) &&
    data.success &&
    matches(data.data, state.selection)
    ? { ...state, data: data.data, status: "ready" }
    : rejectLists(state);
}
export type ListsAction =
  "refresh" | "back" | "next" | "previous" | { kind: "select"; listId: string };
export function nextListsSelection(
  state: ListsState,
  action: ListsAction,
): Query | null {
  const q = state.selection;
  if (!q || state.status === "loading" || state.status === "awaiting")
    return null;
  if (action === "refresh") return { ...q };
  if (action === "back")
    return q.operation.action === "read"
      ? { source: q.source, operation: { action: "list", page: 1 } }
      : null;
  if (state.status !== "ready" || !state.data) return null;
  if (action === "next" || action === "previous") {
    const target =
      action === "next" ? state.data.nextPage : q.operation.page - 1;
    return target && target > 0
      ? { source: q.source, operation: { ...q.operation, page: target } }
      : null;
  }
  if (
    action.kind !== "select" ||
    state.data.state !== "listed" ||
    !state.data.lists.some((l) => l.id === action.listId)
  )
    return null;
  return {
    source: q.source,
    operation: { action: "read", listId: action.listId, page: 1 },
  };
}
