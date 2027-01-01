import { useEffect, useRef, useState } from "react";
import type { Locale } from "./i18n";

const labels = {
  "mfa-removed": [
    "Seconds facteurs retirés ; accès révoqués",
    "Second factors removed; access revoked",
  ],
  "mfa-enrolled": ["Second facteur activé", "Second factor enrolled"],
  "arr-read-grant-activated": [
    "Droit de lecture Arr activé",
    "Arr read grant activated",
  ],
  "arr-write-grant-activated": [
    "Droit d’écriture Arr activé",
    "Arr write grant activated",
  ],
  "arr-write-grant-revoked": [
    "Droit d’écriture Arr retiré",
    "Arr write grant revoked",
  ],
  "oauth-refresh-replay": [
    "Réutilisation d’un jeton MCP détectée ; autorisation révoquée",
    "MCP refresh token replay detected; grant revoked",
  ],
  "password-reset-local": [
    "Mot de passe réinitialisé localement ; sessions et autorisations MCP révoquées",
    "Password reset locally; sessions and MCP grants revoked",
  ],
  "password-reset-link": [
    "Mot de passe réinitialisé par lien sécurisé ; sessions et autorisations MCP révoquées",
    "Password reset by secure link; sessions and MCP grants revoked",
  ],
  "recovery-codes-generated": [
    "Codes de secours renouvelés",
    "Recovery codes regenerated",
  ],
  "passkey-enrolled": ["Clé d’accès ajoutée", "Passkey enrolled"],
  "passkey-revoked": ["Clé d’accès révoquée", "Passkey revoked"],
  "passkey-used": [
    "Connexion avec une clé d’accès",
    "Signed in with a passkey",
  ],
  "password-changed-web": [
    "Mot de passe modifié ; sessions et autorisations MCP révoquées",
    "Password changed; sessions and MCP grants revoked",
  ],
  "recovery-code-used": [
    "Connexion avec un code de secours à usage unique",
    "Signed in with a single-use recovery code",
  ],
  "arr-source-grant-revoked": [
    "Droit d’accès Arr retiré",
    "Arr source grant revoked",
  ],
} as const;

type Item = { id: string; code: keyof typeof labels; observedAtMs: number };
type History = { count: number; truncated: boolean; items: Item[] };
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid account security history");
  return value as Record<string, unknown>;
}
function parse(value: unknown): History {
  const v = record(value);
  if (
    typeof v.count !== "number" ||
    !Number.isSafeInteger(v.count) ||
    v.count < 0 ||
    v.count > 256 ||
    typeof v.truncated !== "boolean" ||
    !Array.isArray(v.items) ||
    v.items.length > 30 ||
    v.count < v.items.length ||
    v.truncated !== v.count > v.items.length
  )
    throw Error("Invalid security history");
  const seen = new Set<string>();
  const items = v.items.map((row: unknown) => {
    const r = record(row);
    if (
      typeof r.id !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(r.id) ||
      seen.has(r.id) ||
      typeof r.code !== "string" ||
      !Object.hasOwn(labels, r.code) ||
      typeof r.observedAtMs !== "number" ||
      !Number.isSafeInteger(r.observedAtMs) ||
      r.observedAtMs <= 0 ||
      r.observedAtMs > 8640000000000000
    )
      throw Error("Invalid security event");
    seen.add(r.id);
    return {
      id: r.id,
      code: r.code as Item["code"],
      observedAtMs: r.observedAtMs,
    };
  });
  return { count: v.count, truncated: v.truncated, items };
}

export function AccountSecurityPanel({ locale }: { locale: Locale }) {
  const [history, setHistory] = useState<History | null>(null),
    [stage, setStage] = useState<"loading" | "ready" | "error">("loading");
  const active = useRef<AbortController | null>(null);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  function refresh() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setHistory(null);
    setStage("loading");
    void (async () => {
      try {
        const response = await fetch("/api/v1/private/account-security", {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          mode: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok) throw Error("Unavailable security history");
        const value = parse(await response.json());
        if (!controller.signal.aborted) {
          setHistory(value);
          setStage("ready");
        }
      } catch {
        if (!controller.signal.aborted) setStage("error");
      } finally {
        if (active.current === controller) active.current = null;
      }
    })();
  }
  useEffect(() => {
    refresh();
    return () => active.current?.abort();
  }, []);
  return (
    <section className="arr-panel" aria-labelledby="account-security-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="account-security-title">
            {copy("Sécurité de mon compte", "My account security")}
          </h2>
          <p>
            {copy(
              "Événements enregistrés pour ton compte, sur les 30 derniers jours. Aucun envoi externe.",
              "Recorded events belonging to your account over the last 30 days. No external delivery.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          onClick={refresh}
          disabled={stage === "loading"}
        >
          {copy("Actualiser", "Refresh")}
        </button>
      </div>
      {stage === "loading" && (
        <p role="status">{copy("Lecture…", "Loading…")}</p>
      )}
      {stage === "error" && (
        <p role="alert">
          {copy(
            "Historique de sécurité indisponible.",
            "Security history unavailable.",
          )}
        </p>
      )}
      {history &&
        (history.items.length === 0 ? (
          <p>
            {copy(
              "Aucun événement enregistré dans cette période.",
              "No recorded event in this period.",
            )}
          </p>
        ) : (
          <>
            <ul>
              {history.items.map((item) => (
                <li key={item.id}>
                  <strong>{labels[item.code][locale === "fr" ? 0 : 1]}</strong>
                  {" · "}
                  <time dateTime={new Date(item.observedAtMs).toISOString()}>
                    {new Date(item.observedAtMs).toLocaleString(
                      locale === "fr" ? "fr-FR" : "en-GB",
                    )}
                  </time>
                </li>
              ))}
            </ul>
            {history.truncated && (
              <p>
                {copy(
                  "Affichage des 30 événements les plus récents.",
                  "Showing the 30 most recent events.",
                )}
              </p>
            )}
          </>
        ))}
    </section>
  );
}
