import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Copy, Message } from "./i18n";

const path = "/api/v1/local/active-arr-connections";
const statuses = [
  "unknown",
  "to-watch",
  "in-progress",
  "watched",
  "abandoned",
  "rewatch",
] as const;
type Status = (typeof statuses)[number];
const labels: Record<Status, Message> = {
  unknown: "businessWatchUnknown",
  "to-watch": "businessWatchToWatch",
  "in-progress": "businessWatchInProgress",
  watched: "businessWatchWatched",
  abandoned: "businessWatchAbandoned",
  rewatch: "businessWatchRewatch",
};
type Target = { kind: "film" | "series"; canonicalId: number };
type Watch = { status: Status; version: number; canEdit: boolean };
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const statusValue = (v: unknown): v is Status =>
  typeof v === "string" && statuses.includes(v as Status);
export function parseBusinessWatch(
  raw: unknown,
  target: Target,
  write?: { status: Status; expectedVersion: number },
): Watch | "conflict" | null {
  if (
    !record(raw) ||
    !exact(raw, ["state", "result"]) ||
    raw.state !== (write ? "watch-save" : "watch-read") ||
    !record(raw.result)
  )
    return null;
  const r = raw.result;
  if (write && r.state === "conflict" && exact(r, ["state"])) return "conflict";
  if (
    !exact(r, ["state", "entry", "canEdit"]) ||
    r.state !== (write ? "saved" : "visible") ||
    typeof r.canEdit !== "boolean" ||
    !record(r.entry)
  )
    return null;
  const e = r.entry;
  if (
    !exact(e, ["target", "status", "version", "updatedAtMs"]) ||
    !record(e.target) ||
    !exact(e.target, ["kind", "canonicalId"]) ||
    e.target.kind !== target.kind ||
    e.target.canonicalId !== target.canonicalId ||
    !statusValue(e.status) ||
    typeof e.version !== "number" ||
    !Number.isSafeInteger(e.version) ||
    e.version < 0 ||
    e.version > 2147483647 ||
    (e.version === 0
      ? e.updatedAtMs !== null || e.status !== "unknown"
      : typeof e.updatedAtMs !== "number" ||
        !Number.isSafeInteger(e.updatedAtMs) ||
        e.updatedAtMs <= 0)
  )
    return null;
  if (
    write &&
    (!r.canEdit ||
      e.version !== write.expectedVersion + 1 ||
      e.status !== write.status)
  )
    return null;
  return { status: e.status, version: e.version, canEdit: r.canEdit };
}

/** A deliberate user action, not an effect-driven save: requests are never
 * replayed when role context refreshes. Conflicts and ambiguous failures require
 * a new read. No upstream media or monitoring state is changed. */
export function BusinessWatch({
  context,
  source,
  kind,
  canonicalId,
  title,
  t,
  onDenied,
  beginRead,
}: {
  context: BusinessContext;
  source: string;
  kind: Target["kind"];
  canonicalId: number;
  title: string;
  t: Copy;
  onDenied: () => void;
  beginRead: () => () => void;
}) {
  const [current, setCurrent] = useState<Watch | null>(null);
  const [selected, setSelected] = useState<Status>("unknown");
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  async function act(write?: { status: Status; expectedVersion: number }) {
    if (
      pending.current ||
      !context.capabilities.watch ||
      !context.items.some((s) => s.id === source)
    )
      return;
    const controller = new AbortController();
    pending.current = controller;
    const finish = beginRead();
    setBusy(true);
    setCurrent(null);
    setMessage(null);
    const target = { kind, canonicalId };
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
          action: write ? "watch-save" : "watch-read",
          draftId: source,
          target,
          ...(write ? { ...write, confirmedByUser: true } : {}),
        }),
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (response.status === 403 || response.status === 404) {
        setMessage("businessDenied");
        onDenied();
        return;
      }
      const raw: unknown = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      if (
        record(raw) &&
        (raw.state === "denied" || raw.state === "not-approved")
      ) {
        setMessage("businessDenied");
        onDenied();
        return;
      }
      const result = parseBusinessWatch(raw, target, write);
      if (result === "conflict") {
        setMessage("businessWatchConflict");
        return;
      }
      if (!result) {
        setMessage(write ? "businessWatchUnconfirmed" : "businessError");
        return;
      }
      setCurrent(result);
      setSelected(result.status);
      setMessage(write ? "businessWatchSaved" : null);
    } catch {
      if (!controller.signal.aborted)
        setMessage(write ? "businessWatchUnconfirmed" : "businessError");
    } finally {
      finish();
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div
      className="business-watch"
      aria-label={t("businessWatchFor", { title })}
      role="group"
    >
      <Button disabled={busy} onClick={() => void act()}>
        {t("businessWatchRead")}
      </Button>
      {busy && <small role="status">{t("businessLoading")}</small>}
      {message && <small role="status">{t(message)}</small>}
      {current && (
        <>
          <small>
            {t("businessWatchCurrent")}: {t(labels[current.status])}
          </small>
          {current.canEdit && current.version < 2147483647 && (
            <>
              <label>
                {t("businessWatchChoose")}
                <select
                  value={selected}
                  onChange={(e) => {
                    if (statusValue(e.target.value))
                      setSelected(e.target.value);
                  }}
                >
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {t(labels[s])}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                disabled={busy || selected === current.status}
                onClick={() => {
                  if (
                    window.confirm(
                      t("businessWatchConfirm", {
                        title,
                        status: t(labels[selected]),
                      }),
                    )
                  )
                    void act({
                      status: selected,
                      expectedVersion: current.version,
                    });
                }}
              >
                {t("businessWatchSave")}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}
