export type ListKind = "favorites" | "watch-later" | "custom";
export type ListReference = { kind: "film" | "series"; canonicalId: number };
export type ListItem = ListReference & {
  title: string | null;
  position: number;
  addedAtMs: number;
};
export type ListSummary = {
  id: string;
  name: string;
  kind: ListKind;
  version: number;
  createdAtMs: number;
  updatedAtMs: number;
  owned: boolean;
  canEdit: boolean;
  itemCount: number;
  shared: boolean;
};
export type ListRead =
  | { action: "list"; page: number }
  | { action: "read"; listId: string; page: number };
type Edit = { listId: string; expectedVersion: number };
export type ListWrite =
  | { action: "create"; name: string; kind: ListKind }
  | (Edit &
      (
        | { action: "rename"; name: string }
        | { action: "delete" }
        | { action: "add-item"; reference: ListReference; title: string | null }
        | { action: "remove-item"; reference: ListReference }
        | { action: "move-item"; reference: ListReference; position: number }
      ));
export type ListPage = {
  state: "listed";
  page: number;
  total: number;
  nextPage: number | null;
  lists: ListSummary[];
  canCreate: boolean;
};
export type ListDetail = {
  state: "visible";
  page: number;
  total: number;
  nextPage: number | null;
  list: ListSummary;
  items: ListItem[];
};
export type ListReceipt =
  | { state: "saved"; list: ListSummary }
  | { state: "deleted"; listId: string }
  | { state: "conflict" | "invalid" };
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const id = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
    v,
  );
const string = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= max &&
  v === v.trim() &&
  !/[\p{Cc}\p{Cf}]/u.test(v);
const kind = (v: unknown): v is ListKind =>
  v === "favorites" || v === "watch-later" || v === "custom";
function summary(v: unknown): ListSummary | null {
  if (
    !record(v) ||
    !exact(v, [
      "id",
      "name",
      "kind",
      "version",
      "createdAtMs",
      "updatedAtMs",
      "owned",
      "canEdit",
      "itemCount",
      "shared",
    ]) ||
    !id(v.id) ||
    !string(v.name, 100) ||
    !kind(v.kind) ||
    !integer(v.version, 1, 2147483647) ||
    !integer(v.createdAtMs, 1, 8640000000000000) ||
    !integer(v.updatedAtMs, v.createdAtMs, 8640000000000000) ||
    typeof v.owned !== "boolean" ||
    typeof v.canEdit !== "boolean" ||
    (v.canEdit && !v.owned) ||
    !integer(v.itemCount, 0, 1000) ||
    typeof v.shared !== "boolean"
  )
    return null;
  return {
    id: v.id,
    name: v.name,
    kind: v.kind,
    version: v.version,
    createdAtMs: v.createdAtMs,
    updatedAtMs: v.updatedAtMs,
    owned: v.owned,
    canEdit: v.canEdit,
    itemCount: v.itemCount,
    shared: v.shared,
  };
}
function pagination(v: Record<string, unknown>, page: number, length: number) {
  return (
    integer(v.total, 0, 20000) &&
    v.page === page &&
    integer(page, 1, 1000) &&
    length === Math.max(0, Math.min(20, v.total - (page - 1) * 20)) &&
    v.nextPage === (page * 20 < v.total ? page + 1 : null)
  );
}
export function parseListRead(
  raw: unknown,
  q: ListRead,
): ListPage | ListDetail | null {
  if (
    !record(raw) ||
    !exact(raw, ["state", "result"]) ||
    raw.state !== "lists-read" ||
    !record(raw.result)
  )
    return null;
  const r = raw.result;
  if (q.action === "list") {
    if (
      !exact(r, ["state", "page", "total", "nextPage", "lists", "canCreate"]) ||
      r.state !== "listed" ||
      !Array.isArray(r.lists) ||
      !pagination(r, q.page, r.lists.length) ||
      typeof r.canCreate !== "boolean"
    )
      return null;
    const lists = r.lists.map(summary);
    if (
      lists.some((l) => !l) ||
      new Set(lists.map((l) => l?.id)).size !== lists.length
    )
      return null;
    return {
      state: "listed",
      page: q.page,
      total: r.total as number,
      nextPage: r.nextPage as number | null,
      lists: lists as ListSummary[],
      canCreate: r.canCreate,
    };
  }
  if (
    !exact(r, [
      "state",
      "page",
      "total",
      "nextPage",
      "list",
      "items",
      "recipients",
    ]) ||
    r.state !== "visible" ||
    !Array.isArray(r.items) ||
    !pagination(r, q.page, r.items.length) ||
    !Array.isArray(r.recipients) ||
    r.recipients.length > 20 ||
    !r.recipients.every((x) => string(x, 128)) ||
    new Set(r.recipients).size !== r.recipients.length
  )
    return null;
  const list = summary(r.list);
  if (
    !list ||
    list.id !== q.listId ||
    list.itemCount !== r.total ||
    (!list.owned && r.recipients.length)
  )
    return null;
  const items: ListItem[] = [];
  for (const row of r.items) {
    if (
      !record(row) ||
      !exact(row, ["kind", "canonicalId", "title", "position", "addedAtMs"]) ||
      (row.kind !== "film" && row.kind !== "series") ||
      !integer(row.canonicalId, 1, 2147483647) ||
      !(row.title === null || string(row.title, 160)) ||
      row.position !== (q.page - 1) * 20 + items.length + 1 ||
      !integer(row.addedAtMs, 1, 8640000000000000) ||
      items.some(
        (i) => i.kind === row.kind && i.canonicalId === row.canonicalId,
      )
    )
      return null;
    items.push({
      kind: row.kind,
      canonicalId: row.canonicalId,
      title: row.title,
      position: row.position as number,
      addedAtMs: row.addedAtMs,
    });
  }
  return {
    state: "visible",
    page: q.page,
    total: r.total as number,
    nextPage: r.nextPage as number | null,
    list,
    items,
  };
}
export function parseListWrite(raw: unknown, q: ListWrite): ListReceipt | null {
  if (
    !record(raw) ||
    !exact(raw, ["state", "result"]) ||
    raw.state !== "lists-save" ||
    !record(raw.result)
  )
    return null;
  const r = raw.result;
  if ((r.state === "conflict" || r.state === "invalid") && exact(r, ["state"]))
    return { state: r.state };
  if (q.action === "delete")
    return exact(r, ["state", "listId"]) &&
      r.state === "deleted" &&
      r.listId === q.listId
      ? { state: "deleted", listId: q.listId }
      : null;
  if (!exact(r, ["state", "list"]) || r.state !== "saved") return null;
  const list = summary(r.list);
  if (!list || !list.owned || !list.canEdit) return null;
  if (
    q.action === "create"
      ? list.version !== 1 ||
        list.kind !== q.kind ||
        list.name !== q.name ||
        list.itemCount !== 0
      : list.id !== q.listId ||
        list.version !== q.expectedVersion + 1 ||
        (q.action === "rename" && list.name !== q.name)
  )
    return null;
  return { state: "saved", list };
}
