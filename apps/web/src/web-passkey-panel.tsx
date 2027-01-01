import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  browserSupportsWebAuthn,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import type { Locale } from "./i18n";
const endpoint = "/api/v1/private/account/passkeys";
type Item = {
  id: string;
  createdAtMs: number;
  lastUsedAtMs: number | null;
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
  transports: string[];
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Passkey evidence unavailable");
  return value as Record<string, unknown>;
}
const time = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isSafeInteger(v) &&
  v > 0 &&
  v <= 8640000000000000;
function parseList(value: unknown): Item[] {
  const r = record(value);
  if (!Array.isArray(r.items) || r.items.length > 16)
    throw Error("Passkey evidence unavailable");
  const seen = new Set<string>();
  return r.items.map((row: unknown) => {
    const v = record(row);
    if (
      typeof v.id !== "string" ||
      v.id.length !== 36 ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v.id) ||
      !time(v.createdAtMs) ||
      (v.lastUsedAtMs !== null &&
        (!time(v.lastUsedAtMs) || v.lastUsedAtMs < v.createdAtMs)) ||
      (v.deviceType !== "singleDevice" && v.deviceType !== "multiDevice") ||
      typeof v.backedUp !== "boolean" ||
      !Array.isArray(v.transports) ||
      v.transports.length > 6 ||
      v.transports.some(
        (t) =>
          typeof t !== "string" ||
          !["usb", "nfc", "ble", "internal", "hybrid", "smart-card"].includes(
            t,
          ),
      )
    )
      throw Error("Passkey evidence unavailable");
    if (seen.has(v.id)) throw Error("Passkey evidence unavailable");
    seen.add(v.id);
    return {
      id: v.id,
      createdAtMs: v.createdAtMs,
      lastUsedAtMs: v.lastUsedAtMs,
      deviceType: v.deviceType,
      backedUp: v.backedUp,
      transports: v.transports,
    };
  });
}
function post(path: string, body: unknown, signal: AbortSignal) {
  return fetch(endpoint + path, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}
export function WebPasskeyPanel({ locale }: { locale: Locale }) {
  const [items, setItems] = useState<Item[] | null>(null),
    [status, setStatus] = useState<"loading" | "ready" | "error">("loading"),
    [action, setAction] = useState<"register" | Item | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [revision, setRevision] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const date = (ms: number) =>
    new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(ms);
  useEffect(() => {
    const c = new AbortController();
    setStatus("loading");
    setItems(null);
    void (async () => {
      try {
        const response = await fetch(endpoint, {
          credentials: "same-origin",
          mode: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: c.signal,
        });
        if (!response.ok) throw Error("Unavailable passkeys");
        const list = parseList(await response.json());
        if (!c.signal.aborted) {
          setItems(list);
          setStatus("ready");
        }
      } catch {
        if (!c.signal.aborted) setStatus("error");
      }
    })();
    return () => c.abort();
  }, [revision]);
  useEffect(() => () => pending.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || pending.current) return;
    const form = event.currentTarget,
      data = new FormData(form),
      password = data.get("password"),
      code = data.get("code");
    form.reset();
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    setError(false);
    let registerToken: string | null = null;
    try {
      if (typeof password !== "string" || typeof code !== "string")
        throw Error("Unavailable proof");
      if (action === "register") {
        const response = await post("/begin", { password, code }, c.signal);
        if (!response.ok) throw Error("Unavailable proof");
        const result = record(await response.json());
        if (
          typeof result.token !== "string" ||
          !/^pk1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(result.token) ||
          !result.options ||
          typeof result.options !== "object"
        )
          throw Error("Unavailable passkey options");
        registerToken = result.token;
        const credential = await startRegistration({
          optionsJSON: result.options as PublicKeyCredentialCreationOptionsJSON,
        });
        if (c.signal.aborted) throw Error("Cancelled");
        const accepted = await post(
          "/complete",
          { token: registerToken, response: credential },
          c.signal,
        );
        if (accepted.status !== 204) throw Error("Registration unavailable");
      } else {
        const response = await post(
          "/revoke",
          { id: action.id, password, code },
          c.signal,
        );
        if (response.status !== 204) throw Error("Revocation unavailable");
      }
      if (!c.signal.aborted) window.location.assign("/login");
    } catch {
      if (registerToken && !c.signal.aborted)
        try {
          await post("/cancel", { token: registerToken }, c.signal);
        } catch {
          /* Server's bounded ceremony expiry handles lost cancellation. */
        }
      if (!c.signal.aborted) setError(true);
    } finally {
      if (pending.current === c) {
        pending.current = null;
        if (!c.signal.aborted) setBusy(false);
      }
    }
  }
  return (
    <section className="arr-panel" aria-labelledby="own-passkeys-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="own-passkeys-title">
            {copy("Mes clés d’accès", "My passkeys")}
          </h2>
          <p>
            {copy(
              "Ajoute un authentificateur WebAuthn, y compris une clé matérielle. Le mot de passe reste nécessaire et ton TOTP reste actif.",
              "Add a WebAuthn authenticator, including a hardware security key. Your password is still required and TOTP remains active.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          disabled={busy || status === "loading"}
          onClick={() => {
            setAction(null);
            setError(false);
            setRevision((v) => v + 1);
          }}
        >
          {copy("Actualiser", "Refresh")}
        </button>
      </div>
      {status === "loading" && (
        <p role="status">{copy("Chargement…", "Loading…")}</p>
      )}
      {status === "error" && (
        <p role="alert">
          {copy(
            "Impossible de consulter tes clés.",
            "Unable to view passkeys.",
          )}
        </p>
      )}
      {items && (
        <>
          <ul>
            {items.map((item, i) => (
              <li key={item.id}>
                <strong>
                  {copy("Clé d’accès", "Passkey")} {i + 1}
                </strong>
                <p>
                  {copy("Créée le", "Created")} {date(item.createdAtMs)} ·{" "}
                  {item.lastUsedAtMs
                    ? copy("Utilisée le", "Last used") +
                      " " +
                      date(item.lastUsedAtMs)
                    : copy("Jamais utilisée", "Never used")}{" "}
                  ·{" "}
                  {item.deviceType === "multiDevice"
                    ? copy("Synchronisable", "Multi-device")
                    : copy("Appareil unique", "Single-device")}
                </p>
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() => {
                    setAction(item);
                    setError(false);
                  }}
                >
                  {copy("Révoquer cette clé", "Revoke this passkey")}
                </button>
              </li>
            ))}
          </ul>
          {items.length === 0 && (
            <p>{copy("Aucune clé enregistrée.", "No registered passkeys.")}</p>
          )}
          <button
            type="button"
            disabled={busy || items.length >= 16 || !browserSupportsWebAuthn()}
            onClick={() => {
              setAction("register");
              setError(false);
            }}
          >
            {copy("Ajouter une clé d’accès", "Add a passkey")}
          </button>
          {!browserSupportsWebAuthn() && (
            <p>
              {copy(
                "WebAuthn indisponible sur ce navigateur.",
                "WebAuthn unavailable in this browser.",
              )}
            </p>
          )}
        </>
      )}
      {action && (
        <form onSubmit={(event) => void submit(event)}>
          <p>
            {copy(
              "Une preuve récente du mot de passe et du TOTP est requise. Après réussite tu seras déconnecté et les autorisations MCP de ton compte seront révoquées.",
              "Current password and fresh TOTP are required. Success signs you out and revokes your account's MCP grants.",
            )}
          </p>
          <fieldset disabled={busy}>
            <label>
              {copy("Mot de passe actuel", "Current password")}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                maxLength={256}
                required
              />
            </label>
            <label>
              {copy("Code authentificateur", "Authenticator code")}
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </label>
            <button type="submit">
              {action === "register"
                ? copy("Enregistrer la clé", "Register passkey")
                : copy("Confirmer la révocation", "Confirm revocation")}
            </button>
            <button
              type="button"
              onClick={() => {
                setAction(null);
                setError(false);
              }}
            >
              {copy("Annuler", "Cancel")}
            </button>
          </fieldset>
        </form>
      )}
      {busy && (
        <p role="status">{copy("Vérification en cours…", "Verifying…")}</p>
      )}
      {error && (
        <p role="alert">
          {copy(
            "Opération non confirmée. Vérifie ton compte avant de recommencer.",
            "Operation not confirmed. Check your account before retrying.",
          )}
        </p>
      )}
    </section>
  );
}
