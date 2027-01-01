import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Copy, Message } from "./i18n";
import {
  parseListRead,
  parseListWrite,
  type ListRead,
  type ListWrite,
  type ListPage,
  type ListDetail,
  type ListKind,
  type ListReference,
  type ListSummary,
} from "./private-business-lists-contract";
const path = "/api/v1/local/active-arr-connections";
type Props = {
  context: BusinessContext;
  t: Copy;
  onDenied: () => void;
  beginRead: () => () => void;
};
function useListActions(
  { context, onDenied, beginRead }: Props,
  source: string,
) {
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState<Message | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  async function request(operation: ListRead | ListWrite, write: boolean) {
    if (
      pending.current ||
      !context.capabilities.lists ||
      !context.items.some((s) => s.id === source)
    )
      return null;
    const controller = new AbortController();
    pending.current = controller;
    const done = beginRead();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": context.csrf,
        },
        body: JSON.stringify({
          action: write ? "lists-save" : "lists-read",
          draftId: source,
          operation,
          ...(write ? { confirmedByUser: true } : {}),
        }),
      });
      if (controller.signal.aborted) return null;
      if (response.status === 401) {
        window.location.replace("/login");
        return null;
      }
      if (response.status === 403 || response.status === 404) {
        setMessage("businessDenied");
        onDenied();
        return null;
      }
      const raw: unknown = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return null;
      if (
        raw &&
        typeof raw === "object" &&
        "state" in raw &&
        (raw.state === "denied" || raw.state === "not-approved")
      ) {
        setMessage("businessDenied");
        onDenied();
        return null;
      }
      if (write) {
        const value = parseListWrite(raw, operation as ListWrite);
        if (!value || value.state === "invalid") {
          setMessage("businessListUnconfirmed");
          return null;
        }
        if (value.state === "conflict") {
          setMessage("businessListConflict");
          return null;
        }
        setMessage("businessListSaved");
        return value;
      }
      const value = parseListRead(raw, operation as ListRead);
      if (!value) setMessage("businessError");
      return value;
    } catch {
      if (!controller.signal.aborted)
        setMessage(write ? "businessListUnconfirmed" : "businessError");
      return null;
    } finally {
      done();
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  return {
    busy,
    message,
    read: (q: ListRead) =>
      request(q, false) as Promise<ListPage | ListDetail | null>,
    write: (q: ListWrite) => request(q, true),
  };
}
function Status({
  message,
  busy,
  t,
}: {
  message: Message | null;
  busy: boolean;
  t: Copy;
}) {
  return (
    <>
      {busy && <p role="status">{t("businessLoading")}</p>}
      {message && <p role="status">{t(message)}</p>}
    </>
  );
}
function Pagination({
  page,
  next,
  busy,
  read,
  t,
}: {
  page: number;
  next: number | null;
  busy: boolean;
  read: (p: number) => void;
  t: Copy;
}) {
  return (
    <div className="business-filters">
      {page > 1 && (
        <Button disabled={busy} onClick={() => read(page - 1)}>
          {t("businessPreviousPage")}
        </Button>
      )}
      {next !== null && (
        <Button disabled={busy} onClick={() => read(next)}>
          {t("businessNextPage")}
        </Button>
      )}
    </div>
  );
}
function ListWorkspace(props: Props & { source: string }) {
  const { source, t } = props;
  const api = useListActions(props, source);
  const [page, setPage] = useState<ListPage | null>(null),
    [detail, setDetail] = useState<ListDetail | null>(null),
    [name, setName] = useState(""),
    [kind, setKind] = useState<ListKind>("custom"),
    [rename, setRename] = useState("");
  async function readList(number = 1) {
    setPage(null);
    setDetail(null);
    const r = await api.read({ action: "list", page: number });
    if (r?.state === "listed") setPage(r);
  }
  async function readDetail(listId: string, number = 1) {
    setDetail(null);
    const r = await api.read({ action: "read", listId, page: number });
    if (r?.state === "visible") {
      setDetail(r);
      setRename(r.list.name);
    }
  }
  async function mutate(q: ListWrite) {
    if (api.busy || !window.confirm(t("businessListConfirm"))) return;
    setPage(null);
    setDetail(null);
    const r = await api.write(q);
    if (r?.state === "saved") {
      setName("");
      await readDetail(r.list.id);
    } else if (r?.state === "deleted") await readList();
  }
  const edit =
    detail && detail.list.canEdit && detail.list.version < 2147483647
      ? { listId: detail.list.id, expectedVersion: detail.list.version }
      : null;
  return (
    <>
      <Button disabled={api.busy} onClick={() => void readList()}>
        {t("businessListsRead")}
      </Button>
      <Status {...api} t={t} />
      {page && (
        <>
          {page.canCreate && (
            <form
              className="business-filters"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim())
                  void mutate({ action: "create", name: name.trim(), kind });
              }}
            >
              <label>
                {t("businessListName")}
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                  required
                />
              </label>
              <label>
                {t("businessListKind")}
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ListKind)}
                >
                  <option value="custom">{t("businessListCustom")}</option>
                  <option value="favorites">
                    {t("businessListFavorites")}
                  </option>
                  <option value="watch-later">{t("businessListLater")}</option>
                </select>
              </label>
              <Button type="submit" disabled={api.busy || !name.trim()}>
                {t("businessListCreate")}
              </Button>
            </form>
          )}
          {!page.lists.length && (
            <p className="empty">{t("businessListEmpty")}</p>
          )}
          <ul className="business-results">
            {page.lists.map((l) => (
              <li className="line" key={l.id}>
                <div>
                  <strong>{l.name}</strong>
                  <small>
                    {" "}
                    · {l.itemCount}
                    {!l.canEdit ? ` · ${t("businessListReadOnly")}` : ""}
                  </small>
                </div>
                <Button
                  disabled={api.busy}
                  onClick={() => void readDetail(l.id)}
                >
                  {t("businessListOpen")}: {l.name}
                </Button>
              </li>
            ))}
          </ul>
          <Pagination
            page={page.page}
            next={page.nextPage}
            busy={api.busy}
            read={(p) => void readList(p)}
            t={t}
          />
        </>
      )}
      {detail && (
        <>
          <h3>{detail.list.name}</h3>
          <Button disabled={api.busy} onClick={() => void readList()}>
            {t("businessListBack")}
          </Button>
          {!edit && <p>{t("businessListReadOnly")}</p>}
          {edit && (
            <form
              className="business-filters"
              onSubmit={(e) => {
                e.preventDefault();
                if (rename.trim())
                  void mutate({
                    action: "rename",
                    ...edit,
                    name: rename.trim(),
                  });
              }}
            >
              <label>
                {t("businessListName")}
                <input
                  value={rename}
                  maxLength={100}
                  required
                  onChange={(e) => setRename(e.target.value)}
                />
              </label>
              <Button
                type="submit"
                disabled={
                  api.busy ||
                  !rename.trim() ||
                  rename.trim() === detail.list.name
                }
              >
                {t("businessListRename")}
              </Button>
              <Button
                type="button"
                disabled={api.busy}
                onClick={() => void mutate({ action: "delete", ...edit })}
              >
                {t("businessListDelete")}
              </Button>
            </form>
          )}
          {!detail.items.length && (
            <p className="empty">{t("businessListEmpty")}</p>
          )}
          <ul className="business-results">
            {detail.items.map((item) => {
              const reference: ListReference = {
                kind: item.kind,
                canonicalId: item.canonicalId,
              };
              return (
                <li className="line" key={item.kind + ":" + item.canonicalId}>
                  <strong>
                    {item.position}.{" "}
                    {item.title ?? `${item.kind} #${item.canonicalId}`}
                  </strong>
                  {edit && (
                    <div className="business-filters">
                      <Button
                        disabled={api.busy || item.position === 1}
                        onClick={() =>
                          void mutate({
                            action: "move-item",
                            ...edit,
                            reference,
                            position: item.position - 1,
                          })
                        }
                      >
                        {t("businessListUp")}
                      </Button>
                      <Button
                        disabled={api.busy || item.position === detail.total}
                        onClick={() =>
                          void mutate({
                            action: "move-item",
                            ...edit,
                            reference,
                            position: item.position + 1,
                          })
                        }
                      >
                        {t("businessListDown")}
                      </Button>
                      <Button
                        disabled={api.busy}
                        onClick={() =>
                          void mutate({
                            action: "remove-item",
                            ...edit,
                            reference,
                          })
                        }
                      >
                        {t("businessListRemove")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination
            page={detail.page}
            next={detail.nextPage}
            busy={api.busy}
            read={(p) => void readDetail(detail.list.id, p)}
            t={t}
          />
        </>
      )}
    </>
  );
}
export function BusinessLists(props: Props) {
  const { context, t } = props;
  const [source, setSource] = useState(context.items[0]?.id ?? "");
  return (
    <Panel title={t("businessLists")} note={t("businessListsNote")}>
      <label>
        {t("instance")}
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          {context.items.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {context.items.some((s) => s.id === source) && (
        <ListWorkspace key={source} {...props} source={source} />
      )}
    </Panel>
  );
}
export function BusinessListAdd(
  props: Props & ListReference & { source: string; title: string },
) {
  const { source, kind, canonicalId, title, t } = props;
  const api = useListActions(props, source);
  const [page, setPage] = useState<ListPage | null>(null),
    [selected, setSelected] = useState("");
  async function read(p = 1) {
    setPage(null);
    setSelected("");
    const res = await api.read({ action: "list", page: p });
    if (res?.state === "listed") setPage(res);
  }
  async function add(list: ListSummary) {
    if (
      !list.canEdit ||
      list.version >= 2147483647 ||
      !window.confirm(t("businessListConfirm"))
    )
      return;
    setPage(null);
    setSelected("");
    await api.write({
      action: "add-item",
      listId: list.id,
      expectedVersion: list.version,
      reference: { kind, canonicalId },
      title,
    });
  }
  return (
    <div
      className="business-list-control"
      role="group"
      aria-label={`${t("businessListAdd")}: ${title}`}
    >
      <Button disabled={api.busy} onClick={() => void read()}>
        {t("businessListAdd")}
      </Button>
      <Status {...api} t={t} />
      {page && (
        <>
          {page.lists.some((l) => l.canEdit) ? (
            <form
              className="business-filters"
              onSubmit={(e) => {
                e.preventDefault();
                const list = page.lists.find((l) => l.id === selected);
                if (list) void add(list);
              }}
            >
              <label>
                {t("businessListChoose")}
                <select
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  <option value="">{t("businessListChoose")}</option>
                  {page.lists
                    .filter((l) => l.canEdit && l.version < 2147483647)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </label>
              <Button type="submit" disabled={!selected || api.busy}>
                {t("businessListAdd")}
              </Button>
            </form>
          ) : (
            <p>{t("businessListNoEditable")}</p>
          )}
          <Pagination
            page={page.page}
            next={page.nextPage}
            busy={api.busy}
            read={(p) => void read(p)}
            t={t}
          />
        </>
      )}
    </div>
  );
}
