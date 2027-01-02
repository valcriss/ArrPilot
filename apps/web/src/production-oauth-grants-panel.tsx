import { useEffect, useRef, useState } from "react";
import type { Locale } from "./i18n";
type Grant = {
  id: string;
  clientKind: "chatgpt-metadata" | "registered-client" | "manual-client";
  scope: "library:read";
  additionalScopes?: readonly string[];
  createdAtMs: number;
  refreshedAtMs: number;
  expiresAtMs: number;
  sources: readonly string[];
};
type GrantsView = { items: readonly Grant[]; truncated: boolean; csrf: string };
export function parseProductionOAuthGrantView(raw: unknown): GrantsView {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Invalid grants");
  const value = raw as Record<string, unknown>;
  if (
    !Array.isArray(value.items) ||
    value.items.length > 100 ||
    typeof value.truncated !== "boolean" ||
    typeof value.csrf !== "string" ||
    !/^[a-f0-9]{64}$/u.test(value.csrf)
  )
    throw Error("Invalid grants");
  const items = value.items.map((row: unknown) => {
    if (!row || typeof row !== "object" || Array.isArray(row))
      throw Error("Invalid grant");
    const item = row as Record<string, unknown>;
    const additionalScopes = item.additionalScopes;
    if (
      typeof item.id !== "string" ||
      !/^[a-f0-9]{64}$/u.test(item.id) ||
      !["chatgpt-metadata", "registered-client", "manual-client"].includes(
        String(item.clientKind),
      ) ||
      item.scope !== "library:read" ||
      (additionalScopes !== undefined &&
        (!Array.isArray(additionalScopes) ||
          additionalScopes.length < 1 ||
          additionalScopes.length > 25 ||
          new Set(additionalScopes).size !== additionalScopes.length ||
          !additionalScopes.every((scope) =>
            [
              "calendar:read",
              "statistics:read",
              "downloads:read",
              "history:read",
              "health:read",
              "diagnostics:read",
              "preferences:read",
              "media:search",
              "supervision:read",
              "supervision:global",
              "supervision:statistics",
              "quality:read",
              "quality:goals:write",
              "quality:rules:write",
              "releases:search",
              "preferences:write",
              "monitoring:write",
              "media:add",
              "series:add",
              "downloads:write",
              "release:grab",
              "monitoring:bulk",
              "media:bulk",
              "series:bulk",
              "series:policy",
              "season:policy",
              "monitoring:mode",
              "downloads:bulk",
              "release:bulk",
            ].includes(scope),
          ) ||
          ((additionalScopes.includes("supervision:global") ||
            additionalScopes.includes("supervision:statistics")) &&
            (additionalScopes.length !== 2 ||
              !additionalScopes.includes("supervision:read"))) ||
          (additionalScopes.includes("quality:rules:write") &&
            (additionalScopes.length !== 3 ||
              !additionalScopes.includes("quality:read") ||
              !additionalScopes.includes("supervision:read"))) ||
          (additionalScopes.includes("quality:goals:write") &&
            (additionalScopes.length !== 3 ||
              !additionalScopes.includes("quality:read") ||
              !additionalScopes.includes("preferences:read"))) ||
          (additionalScopes.includes("preferences:write") &&
            !additionalScopes.includes("preferences:read")) ||
          ((additionalScopes.includes("media:add") ||
            additionalScopes.includes("series:add")) &&
            !additionalScopes.includes("media:search")) ||
          (additionalScopes.includes("downloads:write") &&
            ![
              "quality:read",
              "downloads:read",
              "releases:search",
              "preferences:read",
            ].every((scope) => additionalScopes.includes(scope))) ||
          (additionalScopes.includes("release:grab") &&
            !additionalScopes.includes("releases:search")) ||
          (additionalScopes.includes("release:bulk") &&
            !additionalScopes.includes("release:grab")) ||
          (additionalScopes.includes("downloads:bulk") &&
            !additionalScopes.includes("downloads:write")) ||
          (additionalScopes.includes("monitoring:mode") &&
            !additionalScopes.includes("monitoring:write")) ||
          (additionalScopes.includes("monitoring:bulk") &&
            !additionalScopes.includes("monitoring:write")) ||
          (additionalScopes.includes("media:bulk") &&
            !additionalScopes.includes("media:add")) ||
          (additionalScopes.includes("series:bulk") &&
            !additionalScopes.includes("series:add")))) ||
      ![item.createdAtMs, item.refreshedAtMs, item.expiresAtMs].every(
        (time) =>
          typeof time === "number" &&
          Number.isSafeInteger(time) &&
          time > 0 &&
          time <= 253370764800000,
      ) ||
      !Array.isArray(item.sources) ||
      item.sources.length < 1 ||
      item.sources.length > 2 ||
      !item.sources.every(
        (id) =>
          typeof id === "string" &&
          /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id),
      )
    )
      throw Error("Invalid grant");
    return item as Grant;
  });
  if (new Set(items.map((item) => item.id)).size !== items.length)
    throw Error("Invalid grant duplicates");
  return { items, truncated: value.truncated, csrf: value.csrf };
}
const productionWriteScopeLabels = new Set([
  "quality:rules:write",
  "quality:goals:write",
  "preferences:write",
  "monitoring:write",
  "media:add",
  "series:add",
  "downloads:write",
  "release:grab",
  "monitoring:bulk",
  "media:bulk",
  "series:bulk",
  "series:policy",
  "season:policy",
  "monitoring:mode",
  "downloads:bulk",
  "release:bulk",
]);
export function productionGrantHasLimitedWrite(
  item: Pick<Grant, "additionalScopes">,
) {
  return (
    item.additionalScopes?.some((scope) =>
      productionWriteScopeLabels.has(scope),
    ) ?? false
  );
}
const labels = {
  "chatgpt-metadata": ["Document client ChatGPT", "ChatGPT client metadata"],
  "registered-client": ["Client enregistré", "Registered client"],
  "manual-client": ["Client configuré", "Configured client"],
} as const;
export function ProductionOAuthGrantsPanel({ locale }: { locale: Locale }) {
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const [view, setView] = useState<GrantsView | null>(null),
    [stage, setStage] = useState<"loading" | "ready" | "error">("loading"),
    [confirm, setConfirm] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  async function refresh() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setStage("loading");
    setConfirm(null);
    try {
      const response = await fetch("/api/v1/session/oauth-grants", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw Error("Unavailable");
      const next = parseProductionOAuthGrantView(await response.json());
      if (!controller.signal.aborted) {
        setView(next);
        setStage("ready");
      }
    } catch {
      if (!controller.signal.aborted) {
        setView(null);
        setStage("error");
      }
    }
  }
  useEffect(() => {
    void refresh();
    return () => active.current?.abort();
  }, []);
  async function revoke(id: string) {
    if (!view || busy || confirm !== id) return;
    setBusy(true);
    try {
      const response = await fetch("/api/v1/session/oauth-grants/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, csrf: view.csrf }),
      });
      if (!response.ok) throw Error("Unavailable");
      await refresh();
    } catch {
      setStage("error");
      setView(null);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }
  return (
    <section
      className="arr-panel"
      aria-labelledby="production-oauth-grants-title"
    >
      <div className="arr-panel-head">
        <div>
          <h2 id="production-oauth-grants-title">
            {copy("Mes autorisations MCP", "My MCP permissions")}
          </h2>
          <p>
            {copy(
              "Les autorisations sont indépendantes de chaque client. La révocation coupe son accès même avant expiration du jeton.",
              "Each client grant is independent. Revoking it stops access even before the token expires.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          disabled={busy || stage === "loading"}
          onClick={() => void refresh()}
        >
          {copy("Actualiser", "Refresh")}
        </button>
      </div>
      {stage === "loading" && (
        <p role="status">{copy("Chargement…", "Loading…")}</p>
      )}
      {stage === "error" && (
        <p role="alert">
          {copy("Autorisations indisponibles.", "Grants unavailable.")}
        </p>
      )}
      {stage === "ready" &&
        view &&
        (view.items.length === 0 ? (
          <p>{copy("Aucune autorisation active.", "No active grants.")}</p>
        ) : (
          <ul>
            {view.items.map((item) => (
              <li key={item.id}>
                <strong>
                  {labels[item.clientKind][locale === "fr" ? 0 : 1]}
                </strong>{" "}
                ·{" "}
                {item.additionalScopes?.includes("supervision:statistics")
                  ? copy(
                      "Statistiques MCP globales en lecture seule",
                      "Global MCP statistics, read only",
                    )
                  : item.additionalScopes?.includes("supervision:global")
                    ? copy(
                        "Supervision globale en lecture seule",
                        "Global supervision, read only",
                      )
                    : productionGrantHasLimitedWrite(item)
                      ? copy("Écritures limitées", "Limited write")
                      : copy("Lecture seule", "Read only")}{" "}
                · {item.sources.length} {copy("source(s)", "source(s)")} ·{" "}
                {[item.scope, ...(item.additionalScopes ?? [])].join(", ")} ·{" "}
                {copy("Expire le", "Expires")}{" "}
                <time dateTime={new Date(item.expiresAtMs).toISOString()}>
                  {new Date(item.expiresAtMs).toLocaleDateString(locale)}
                </time>
                {confirm === item.id ? (
                  <>
                    <p>
                      {copy(
                        "Révoquer cette autorisation ?",
                        "Revoke this grant?",
                      )}
                    </p>
                    <button
                      disabled={busy}
                      type="button"
                      onClick={() => void revoke(item.id)}
                    >
                      {copy("Confirmer", "Confirm")}
                    </button>{" "}
                    <button
                      disabled={busy}
                      type="button"
                      onClick={() => setConfirm(null)}
                    >
                      {copy("Annuler", "Cancel")}
                    </button>
                  </>
                ) : (
                  <button
                    className="link"
                    disabled={busy}
                    type="button"
                    onClick={() => setConfirm(item.id)}
                  >
                    {copy("Révoquer", "Revoke")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ))}
      {view?.truncated && (
        <p>
          {copy(
            "100 autorisations maximum affichées.",
            "Showing at most 100 grants.",
          )}
        </p>
      )}
    </section>
  );
}
