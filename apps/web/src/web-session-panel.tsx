import { useEffect, useRef, useState } from "react";
import type { Locale } from "./i18n";

type Item = {
  id: string;
  createdAtMs: number;
  lastActivityAtMs: number;
  absoluteExpiresAtMs: number;
  current: boolean;
};
type Page = { page: number; total: number; items: Item[] };
type Target = { id: string } | { all: true };
const endpoint = "/api/v1/private/web-sessions";
const pageSize = 30;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const time = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= 8640000000000000;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Session evidence unavailable");
  return value as Record<string, unknown>;
}
function parsePage(value: unknown, requested: number): Page {
  const r = record(value);
  if (
    r.page !== requested ||
    typeof r.total !== "number" ||
    !Number.isSafeInteger(r.total) ||
    r.total < 1 ||
    !Array.isArray(r.items) ||
    r.items.length !==
      Math.min(pageSize, Math.max(0, r.total - (requested - 1) * pageSize))
  )
    throw Error("Session evidence unavailable");
  const seen = new Set<string>();
  const items = r.items.map((row: unknown) => {
    const v = record(row);
    if (
      typeof v.id !== "string" ||
      v.id.length !== 36 ||
      !uuid.test(v.id) ||
      seen.has(v.id) ||
      !time(v.createdAtMs) ||
      !time(v.lastActivityAtMs) ||
      !time(v.absoluteExpiresAtMs) ||
      v.lastActivityAtMs < v.createdAtMs ||
      v.absoluteExpiresAtMs <= v.lastActivityAtMs ||
      typeof v.current !== "boolean"
    )
      throw Error("Session evidence unavailable");
    seen.add(v.id);
    return {
      id: v.id,
      createdAtMs: v.createdAtMs,
      lastActivityAtMs: v.lastActivityAtMs,
      absoluteExpiresAtMs: v.absoluteExpiresAtMs,
      current: v.current,
    };
  });
  if (
    items.filter((i) => i.current).length !== (requested === 1 ? 1 : 0) ||
    (requested === 1 && items[0]?.current !== true)
  )
    throw Error("Session evidence unavailable");
  return { page: requested, total: r.total, items };
}
export function WebSessionPanel({ locale }: { locale: Locale }) {
  const [detail, setDetail] = useState<Page | null>(null),
    [page, setPage] = useState(1),
    [stage, setStage] = useState<"loading" | "ready" | "error">("loading"),
    [target, setTarget] = useState<Target | null>(null),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [message, setMessage] = useState<"success" | "error" | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const date = (ms: number) =>
    new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(ms);
  useEffect(() => {
    const controller = new AbortController();
    setStage("loading");
    setDetail(null);
    void (async () => {
      try {
        const response = await fetch(endpoint + "?page=" + page, {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          mode: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok) throw Error("Session evidence unavailable");
        const next = parsePage(await response.json(), page);
        if (!controller.signal.aborted) {
          if (page > 1 && next.items.length === 0) {
            setPage(Math.max(1, Math.ceil(next.total / pageSize)));
            return;
          }
          setDetail(next);
          setStage("ready");
        }
      } catch {
        if (!controller.signal.aborted) setStage("error");
      }
    })();
    return () => controller.abort();
  }, [page, revision]);
  useEffect(() => () => mutation.current?.abort(), []);
  async function revoke() {
    if (!target || mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(endpoint + "/revoke", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        mode: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
        signal: controller.signal,
      });
      if (!response.ok) throw Error("Session revocation unavailable");
      const r = record(await response.json());
      if (
        typeof r.current !== "boolean" ||
        typeof r.changed !== "number" ||
        !Number.isSafeInteger(r.changed) ||
        r.changed < 0 ||
        ("all" in target && (!r.current || r.changed < 1)) ||
        ("id" in target && r.changed > 1)
      )
        throw Error("Session revocation unavailable");
      if (controller.signal.aborted) return;
      if (r.current) {
        window.location.assign("/login");
        return;
      }
      setTarget(null);
      setMessage("success");
      setRevision((v) => v + 1);
    } catch {
      if (!controller.signal.aborted) setMessage("error");
    } finally {
      if (mutation.current === controller) {
        mutation.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  return (
    <section className="arr-panel" aria-labelledby="web-session-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="web-session-title">
            {copy("Mes sessions Web", "My Web sessions")}
          </h2>
          <p>
            {copy(
              "Consulter et fermer les sessions de ce compte. Les autorisations MCP ne sont pas modifiées.",
              "View and revoke sessions belonging to this account. MCP grants are not changed.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          disabled={stage === "loading" || busy}
          onClick={() => {
            setTarget(null);
            setMessage(null);
            setRevision((v) => v + 1);
          }}
        >
          {copy("Actualiser", "Refresh")}
        </button>
      </div>
      {stage === "loading" && (
        <p role="status">{copy("Chargement…", "Loading…")}</p>
      )}
      {stage === "error" && (
        <p role="alert">
          {copy(
            "Impossible de consulter les sessions.",
            "Unable to view sessions.",
          )}
        </p>
      )}
      {detail && (
        <>
          <p>
            {detail.total} {copy("session(s) active(s)", "active session(s)")}
          </p>
          <ul>
            {detail.items.map((item) => (
              <li key={item.id}>
                <strong>
                  {item.current
                    ? copy("Session actuelle", "Current session")
                    : copy("Autre session", "Other session")}
                </strong>
                <p>
                  {copy("Création", "Created")}: {date(item.createdAtMs)} ·{" "}
                  {copy(
                    "Dernière activité enregistrée",
                    "Last recorded activity",
                  )}
                  : {date(item.lastActivityAtMs)} ·{" "}
                  {copy("Expiration", "Expires")}:{" "}
                  {date(item.absoluteExpiresAtMs)}
                </p>
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() => {
                    setTarget({ id: item.id });
                    setMessage(null);
                  }}
                >
                  {item.current
                    ? copy("Me déconnecter ici", "Sign out here")
                    : copy("Fermer cette session", "Revoke this session")}
                </button>
              </li>
            ))}
          </ul>
          <div>
            <button
              type="button"
              className="link"
              disabled={page <= 1 || busy}
              onClick={() => {
                setTarget(null);
                setPage((v) => v - 1);
              }}
            >
              {copy("Précédent", "Previous")}
            </button>{" "}
            <span>
              {copy("Page", "Page")} {page}
            </span>{" "}
            <button
              type="button"
              className="link"
              disabled={page >= 9999 || page * pageSize >= detail.total || busy}
              onClick={() => {
                setTarget(null);
                setPage((v) => v + 1);
              }}
            >
              {copy("Suivant", "Next")}
            </button>
          </div>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => {
              setTarget({ all: true });
              setMessage(null);
            }}
          >
            {copy("Fermer toutes mes sessions", "Revoke all my sessions")}
          </button>
        </>
      )}
      {target && (
        <div
          role="group"
          aria-label={copy("Confirmer la déconnexion", "Confirm sign-out")}
        >
          <p>
            {"all" in target
              ? copy(
                  "Toutes tes sessions Web seront fermées, y compris celle-ci.",
                  "All your Web sessions will end, including this one.",
                )
              : copy(
                  "Confirmer la fermeture de cette session Web ?",
                  "Confirm revoking this Web session?",
                )}
          </p>
          <button type="button" disabled={busy} onClick={() => void revoke()}>
            {copy("Confirmer", "Confirm")}
          </button>
          <button type="button" disabled={busy} onClick={() => setTarget(null)}>
            {copy("Annuler", "Cancel")}
          </button>
        </div>
      )}
      {message === "success" && (
        <p role="status">
          {copy(
            "Session fermée ou déjà inactive.",
            "Session revoked or already inactive.",
          )}
        </p>
      )}
      {message === "error" && (
        <p role="alert">
          {copy(
            "La fermeture n’a pas pu être confirmée. Actualise avant de réessayer.",
            "Revocation could not be confirmed. Refresh before trying again.",
          )}
        </p>
      )}
    </section>
  );
}
