import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./i18n";
const endpoint = "/api/v1/private/account/recovery-codes";
function parseCount(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.hasOwn(value, "remaining")
  )
    return null;
  const n = (value as { remaining: unknown }).remaining;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10
    ? n
    : null;
}
function parseCodes(value: unknown): string[] | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !Object.hasOwn(value, "codes")
  )
    return null;
  const list = (value as { codes: unknown }).codes;
  if (
    !Array.isArray(list) ||
    list.length !== 10 ||
    list.some(
      (c) =>
        typeof c !== "string" || !/^arc1_[A-Za-z0-9_-]{21}[AQgw]$/u.test(c),
    ) ||
    new Set(list).size !== 10
  )
    return null;
  return list;
}
export function WebRecoveryCodesPanel({ locale }: { locale: Locale }) {
  const [remaining, setRemaining] = useState<number | null>(null),
    [status, setStatus] = useState<"loading" | "ready" | "error">("loading"),
    [editing, setEditing] = useState(false),
    [busy, setBusy] = useState(false),
    [codes, setCodes] = useState<string[] | null>(null),
    [error, setError] = useState(false),
    [revision, setRevision] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  useEffect(() => {
    const c = new AbortController();
    setRemaining(null);
    setStatus("loading");
    void (async () => {
      try {
        const response = await fetch(endpoint, {
          credentials: "same-origin",
          mode: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal: c.signal,
        });
        if (!response.ok) throw Error("Unavailable recovery code count");
        const count = parseCount(await response.json());
        if (count === null) throw Error("Unavailable recovery code count");
        if (!c.signal.aborted) {
          setRemaining(count);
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
    if (pending.current || codes) return;
    const form = event.currentTarget,
      fields = new FormData(form),
      password = fields.get("password"),
      code = fields.get("code"),
      confirmed = fields.get("confirmed") === "on";
    form.reset();
    setError(false);
    if (
      typeof password !== "string" ||
      typeof code !== "string" ||
      !confirmed
    ) {
      setError(true);
      return;
    }
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    try {
      const response = await fetch(endpoint + "/generate", {
        method: "POST",
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: c.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, code, confirmed: true }),
      });
      if (!response.ok) throw Error("Recovery codes unavailable");
      const created = parseCodes(await response.json());
      if (!created) throw Error("Recovery codes unavailable");
      if (!c.signal.aborted) {
        setCodes(created);
        setRemaining(created.length);
        setStatus("ready");
        setEditing(false);
      }
    } catch {
      if (!c.signal.aborted) {
        setError(true);
        setRevision((v) => v + 1);
      }
    } finally {
      if (pending.current === c) {
        pending.current = null;
        if (!c.signal.aborted) setBusy(false);
      }
    }
  }
  return (
    <section className="arr-panel" aria-labelledby="own-recovery-codes-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="own-recovery-codes-title">
            {copy("Mes codes de secours", "My recovery codes")}
          </h2>
          <p>
            {copy(
              "Utilise un code de secours à la place du TOTP après le mot de passe. Chaque code ne fonctionne qu’une fois.",
              "Use a recovery code instead of TOTP after password proof. Each code works only once.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          disabled={busy || codes !== null}
          onClick={() => setRevision((v) => v + 1)}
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
            "Nombre de codes indisponible.",
            "Recovery code count unavailable.",
          )}
        </p>
      )}
      {remaining !== null && (
        <p>
          {copy("Codes encore disponibles : ", "Codes remaining: ")}
          <strong>{remaining}</strong>
        </p>
      )}
      {!editing && !codes && (
        <button
          type="button"
          disabled={busy || status !== "ready"}
          onClick={() => {
            setEditing(true);
            setError(false);
          }}
        >
          {copy("Générer dix nouveaux codes", "Generate ten new codes")}
        </button>
      )}
      {editing && (
        <form onSubmit={(event) => void submit(event)}>
          <p>
            {copy(
              "Tous les anciens codes seront invalidés. Utilise ton mot de passe actuel et un code TOTP frais.",
              "All previous codes will become invalid. Use your current password and a fresh TOTP code.",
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
            <label>
              <input type="checkbox" name="confirmed" required />
              {copy(
                "Je comprends que les anciens codes seront inutilisables.",
                "I understand that the previous codes will no longer work.",
              )}
            </label>
            <button type="submit">
              {copy("Confirmer le renouvellement", "Confirm regeneration")}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError(false);
              }}
            >
              {copy("Annuler", "Cancel")}
            </button>
          </fieldset>
        </form>
      )}
      {busy && (
        <p role="status">{copy("Génération en cours…", "Generating…")}</p>
      )}
      {error && (
        <p role="alert">
          {copy(
            "Renouvellement non confirmé. Vérifie le nombre de codes ; si la réponse a été perdue, attends un nouveau TOTP avant de régénérer.",
            "Regeneration not confirmed. Check the code count; if the response was lost, wait for a fresh TOTP before regenerating.",
          )}
        </p>
      )}
      {codes && (
        <div
          role="region"
          aria-label={copy("Nouveaux codes de secours", "New recovery codes")}
        >
          <h3>{copy("À conserver en lieu sûr", "Store securely")}</h3>
          <p>
            {copy(
              "Ils ne seront plus affichés après fermeture. Ne les envoie à personne.",
              "They will not be displayed again after closing. Do not send them to anyone.",
            )}
          </p>
          <ol>
            {codes.map((c, i) => (
              <li key={i}>
                <code>{c}</code>
              </li>
            ))}
          </ol>
          <button type="button" onClick={() => setCodes(null)}>
            {copy(
              "J’ai conservé mes codes, masquer",
              "I have saved my codes, hide them",
            )}
          </button>
        </div>
      )}
    </section>
  );
}
