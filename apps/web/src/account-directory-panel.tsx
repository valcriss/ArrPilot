import { useEffect, useRef, useState } from "react";
import { AdminAccountActions } from "./admin-account-actions";
import type { Locale } from "./i18n";
type Item = {
  email: string;
  role: string;
  builtinRole: boolean;
  active: boolean;
  mfa: "confirmed" | "pending" | "missing";
  self: boolean;
};
type Directory = { page: number; total: number; items: Item[] };
function record(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    throw Error("Invalid account directory");
  return value as Record<string, unknown>;
}
export function parseAccountDirectory(
  value: unknown,
  requestedPage: number,
): Directory {
  const row = record(value, ["page", "total", "items"]);
  if (
    row.page !== requestedPage ||
    !Number.isInteger(row.page) ||
    typeof row.page !== "number" ||
    row.page < 1 ||
    row.page > 9999 ||
    typeof row.total !== "number" ||
    !Number.isSafeInteger(row.total) ||
    row.total < 1 ||
    !Array.isArray(row.items) ||
    row.items.length !==
      Math.min(50, Math.max(0, row.total - (row.page - 1) * 50))
  )
    throw Error("Invalid account directory");
  const seen = new Set<string>();
  let own = 0;
  const items = row.items.map((v: unknown) => {
    const item = record(v, [
      "email",
      "role",
      "builtinRole",
      "active",
      "mfa",
      "self",
    ]);
    if (
      typeof item.email !== "string" ||
      item.email.length > 254 ||
      item.email !== item.email.toLowerCase() ||
      /\p{C}/u.test(item.email) ||
      !/^[^\s@]+@[^\s@]+$/u.test(item.email) ||
      seen.has(item.email) ||
      typeof item.role !== "string" ||
      !/^[a-zA-Z0-9._:-]{1,64}$/u.test(item.role) ||
      typeof item.builtinRole !== "boolean" ||
      typeof item.active !== "boolean" ||
      (item.mfa !== "confirmed" &&
        item.mfa !== "pending" &&
        item.mfa !== "missing") ||
      typeof item.self !== "boolean"
    )
      throw Error("Invalid account directory entry");
    seen.add(item.email);
    if (item.self && ++own > 1)
      throw Error("Invalid account directory identity");
    return {
      email: item.email,
      role: item.role,
      builtinRole: item.builtinRole,
      active: item.active,
      mfa: item.mfa,
      self: item.self,
    } as Item;
  });
  return { page: row.page, total: row.total, items };
}
export function AccountDirectoryPanel({ locale }: { locale: Locale }) {
  const [directory, setDirectory] = useState<Directory | null>(null),
    [stage, setStage] = useState<"hidden" | "loading" | "ready" | "error">(
      "hidden",
    );
  const current = useRef<AbortController | null>(null);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  function read(page: number, visible = false) {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setDirectory(null);
    setStage(visible ? "loading" : "hidden");
    void (async () => {
      try {
        const response = await fetch(
          "/api/v1/admin/accounts?page=" + String(page),
          {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (controller.signal.aborted || current.current !== controller) return;
        if (
          response.status === 401 ||
          response.status === 403 ||
          response.status === 404
        ) {
          setStage("hidden");
          return;
        }
        if (!response.ok) throw Error("Directory unavailable");
        const next = parseAccountDirectory(await response.json(), page);
        if (controller.signal.aborted || current.current !== controller) return;
        setDirectory(next);
        setStage("ready");
      } catch {
        if (!controller.signal.aborted && current.current === controller)
          setStage("error");
      }
    })();
  }
  useEffect(() => {
    read(1);
    return () => {
      current.current?.abort();
    };
  }, []);
  if (stage === "hidden") return null;
  function displayRole(item: Item) {
    if (!item.builtinRole) return item.role;
    if (item.role === "administrator")
      return copy("Administrateur", "Administrator");
    if (item.role === "user") return copy("Utilisateur", "User");
    if (item.role === "observer") return copy("Observateur", "Observer");
    return item.role;
  }
  return (
    <section
      className="arr-panel"
      aria-label={copy("Comptes utilisateurs", "User accounts")}
    >
      <div className="arr-panel-head">
        <div>
          <h2>{copy("Comptes utilisateurs", "User accounts")}</h2>
          <p>
            {copy(
              "Annuaire administrateur. Les actions disponibles dépendent du mode d’installation.",
              "Administrator directory. Available actions depend on the installation mode.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          onClick={() => read(directory?.page ?? 1, true)}
          disabled={stage === "loading"}
        >
          {copy("Actualiser les comptes", "Refresh accounts")}
        </button>
      </div>
      {stage === "loading" && (
        <p role="status">{copy("Chargement…", "Loading…")}</p>
      )}
      {stage === "error" && (
        <p role="status">
          {copy(
            "Annuaire des comptes indisponible.",
            "Account directory unavailable.",
          )}
        </p>
      )}
      {stage === "ready" && directory && (
        <>
          <p role="status">
            {directory.total} {copy("compte(s)", "account(s)")} ·{" "}
            {copy("Page", "Page")} {directory.page}
          </p>
          <ul
            className="list"
            aria-label={copy("Liste des comptes", "Account list")}
          >
            {directory.items.map((item) => (
              <li key={item.email} className="notice">
                <strong>
                  {item.email}
                  {item.self ? copy(" (vous)", " (you)") : ""}
                </strong>
                <p>
                  {displayRole(item)} ·{" "}
                  {item.active
                    ? copy("Actif", "Active")
                    : copy("Désactivé", "Disabled")}{" "}
                  ·{" "}
                  {item.mfa === "confirmed"
                    ? copy("MFA confirmé", "MFA confirmed")
                    : item.mfa === "pending"
                      ? copy("MFA en attente", "MFA pending")
                      : copy("MFA absent", "MFA missing")}
                </p>
              </li>
            ))}
          </ul>
          <AdminAccountActions
            locale={locale}
            accounts={directory.items}
            onChanged={() => read(directory.page, true)}
          />
          <div>
            <button
              type="button"
              disabled={directory.page === 1}
              onClick={() => read(directory.page - 1, true)}
            >
              {copy("Page précédente", "Previous page")}
            </button>{" "}
            <button
              type="button"
              disabled={
                directory.page * 50 >= directory.total ||
                directory.page === 9999
              }
              onClick={() => read(directory.page + 1, true)}
            >
              {copy("Page suivante", "Next page")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
