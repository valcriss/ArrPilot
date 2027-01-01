import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./i18n";
const endpoint = "/api/v1/private/account/mfa";
type View = {
  factor: "missing" | "pending" | "confirmed";
  assurance: "password-only" | "mfa";
  policy: "all" | "administrator" | "optional";
  canEnroll: boolean;
  canRemove: boolean;
};
export function useOwnMfaView(enabled: boolean) {
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const c = new AbortController();
    void (async () => {
      try {
        const r = await fetch(endpoint, {
          credentials: "same-origin",
          mode: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: c.signal,
        });
        if (!r.ok) return;
        const v = (await r.json()) as Partial<View>;
        if (
          !["missing", "pending", "confirmed"].includes(String(v.factor)) ||
          !["password-only", "mfa"].includes(String(v.assurance)) ||
          !["all", "administrator", "optional"].includes(String(v.policy)) ||
          typeof v.canEnroll !== "boolean" ||
          typeof v.canRemove !== "boolean"
        )
          return;
        if (!c.signal.aborted) setView(v as View);
      } catch {
        /* no guessed authority */
      }
    })();
    return () => c.abort();
  }, [enabled]);
  return view;
}
type Ceremony = { token: string; setupUri: string };
export function OwnMfaPanel({ locale, view }: { locale: Locale; view: View }) {
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const [ceremony, setCeremony] = useState<Ceremony | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const pending = useRef<AbortController | null>(null),
    active = useRef<string | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      active.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!ceremony) return;
    const timer = window.setTimeout(() => {
      active.current = null;
      setCeremony(null);
      setError(true);
    }, 120000);
    return () => window.clearTimeout(timer);
  }, [ceremony]);
  const mutate = (
    path: string,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ) =>
    fetch(endpoint + path, {
      method: "POST",
      credentials: "same-origin",
      mode: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  async function submit(
    event: FormEvent<HTMLFormElement>,
    action: "begin" | "confirm" | "remove",
  ) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget,
      data = new FormData(form);
    form.reset();
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    setError(false);
    try {
      const payload =
        action === "begin"
          ? { password: data.get("password") }
          : action === "confirm"
            ? { token: active.current, code: data.get("code") }
            : {
                password: data.get("password"),
                code: data.get("code"),
                confirmed: data.get("confirmed") === "on",
              };
      if (action === "confirm") {
        active.current = null;
        setCeremony(null);
      }
      const r = await mutate("/" + action, payload, c.signal);
      if (action === "begin") {
        if (!r.ok) throw Error("MFA unavailable");
        const response = (await r.json()) as Partial<Ceremony>;
        if (
          typeof response.token !== "string" ||
          !/^tf1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(response.token) ||
          typeof response.setupUri !== "string" ||
          !response.setupUri.startsWith("otpauth://totp/") ||
          response.setupUri.length > 1024
        )
          throw Error("MFA unavailable");
        if (!c.signal.aborted) {
          active.current = response.token;
          setCeremony({ token: response.token, setupUri: response.setupUri });
        }
      } else {
        if (r.status !== 204) throw Error("MFA unavailable");
        if (!c.signal.aborted) window.location.assign("/login");
      }
    } catch {
      if (!c.signal.aborted) setError(true);
    } finally {
      if (pending.current === c) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  async function cancel() {
    if (pending.current || !active.current) return;
    const token = active.current;
    active.current = null;
    setCeremony(null);
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    setError(false);
    try {
      const r = await mutate("/cancel", { token }, c.signal);
      if (r.status !== 204) throw Error("MFA unavailable");
    } catch {
      if (!c.signal.aborted) setError(true);
    } finally {
      if (pending.current === c) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className="arr-panel" aria-labelledby="own-mfa-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="own-mfa-title">
            {copy("Sécurité de mon compte", "My account security")}
          </h2>
          <p>
            {view.assurance === "mfa"
              ? copy("Second facteur actif.", "Second factor active.")
              : copy(
                  "Tu es connecté avec ton mot de passe seul, conformément à la politique actuelle.",
                  "You are signed in with password only, as allowed by the current policy.",
                )}
          </p>
        </div>
      </div>
      {view.canEnroll && !ceremony && (
        <form onSubmit={(e) => void submit(e, "begin")}>
          <label>
            {copy("Mot de passe actuel", "Current password")}
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
              disabled={busy}
            />
          </label>
          <button type="submit" disabled={busy}>
            {copy(
              "Activer la double authentification",
              "Enable two-factor authentication",
            )}
          </button>
        </form>
      )}
      {view.canEnroll && ceremony && (
        <form onSubmit={(e) => void submit(e, "confirm")}>
          <p>
            {copy(
              "Copie cette adresse dans ton application d’authentification. Elle est affichée uniquement ici et expire sous deux minutes.",
              "Copy this address into your authenticator. It is shown only here and expires within two minutes.",
            )}
          </p>
          <code className="setup-secret">{ceremony.setupUri}</code>
          <label>
            {copy("Nouveau code d’authentification", "New authenticator code")}
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              disabled={busy}
            />
          </label>
          <button type="submit" disabled={busy}>
            {copy("Confirmer et me reconnecter", "Confirm and sign in again")}
          </button>
          <button type="button" disabled={busy} onClick={() => void cancel()}>
            {copy("Annuler", "Cancel")}
          </button>
        </form>
      )}
      {view.canRemove && (
        <form onSubmit={(e) => void submit(e, "remove")}>
          <p>
            {copy(
              "Retirer tous les facteurs supprime aussi les clés d’accès, les codes de secours et les autorisations existantes. Reconnexion nécessaire.",
              "Removing all second factors also removes passkeys, recovery codes and existing authorizations. Sign-in is required again.",
            )}
          </p>
          <label>
            {copy("Mot de passe actuel", "Current password")}
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
              disabled={busy}
            />
          </label>
          <label>
            {copy("Code de l’authentificateur", "Authenticator code")}
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              disabled={busy}
            />
          </label>
          <label>
            <input name="confirmed" type="checkbox" required disabled={busy} />
            {copy(
              "Je confirme le retrait de tous mes seconds facteurs",
              "I confirm removal of all my second factors",
            )}
          </label>
          <button type="submit" disabled={busy}>
            {copy(
              "Retirer ma double authentification",
              "Remove my two-factor authentication",
            )}
          </button>
        </form>
      )}
      {error && (
        <p role="alert">
          {copy(
            "Action refusée ou expirée. Réessaie avec une nouvelle preuve.",
            "Action rejected or expired. Try again with fresh proof.",
          )}
        </p>
      )}
    </section>
  );
}
