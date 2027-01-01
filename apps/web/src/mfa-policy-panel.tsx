import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./i18n";
const endpoint = "/api/v1/private/admin/mfa-policy";
const modes = ["administrator", "all", "optional"] as const;
type Mode = (typeof modes)[number];
type Policy = { mode: Mode; revision: number; updatedAtMs: number | null };
function parsePolicy(value: unknown): Policy | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  return modes.includes(r.mode as Mode) &&
    typeof r.revision === "number" &&
    Number.isInteger(r.revision) &&
    r.revision >= 1 &&
    r.revision <= 2147483647 &&
    (r.updatedAtMs === null ||
      (typeof r.updatedAtMs === "number" &&
        Number.isSafeInteger(r.updatedAtMs) &&
        r.updatedAtMs > 0))
    ? {
        mode: r.mode as Mode,
        revision: r.revision,
        updatedAtMs: r.updatedAtMs as number | null,
      }
    : null;
}
export function MfaPolicyPanel({ locale }: { locale: Locale }) {
  const [policy, setPolicy] = useState<Policy | null>(null),
    [status, setStatus] = useState<"loading" | "ready" | "hidden" | "error">(
      "loading",
    ),
    [next, setNext] = useState<Mode | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [revision, setRevision] = useState(0),
    [result, setResult] = useState<{ sessions: number; grants: number } | null>(
      null,
    );
  const pending = useRef<AbortController | null>(null);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const label = (mode: Mode) =>
    mode === "all"
      ? copy("Obligatoire pour tous", "Required for everyone")
      : mode === "administrator"
        ? copy(
            "Obligatoire pour les administrateurs",
            "Required for administrators",
          )
        : copy("Facultative", "Optional");
  useEffect(() => {
    const c = new AbortController();
    setStatus("loading");
    setPolicy(null);
    void (async () => {
      try {
        const response = await fetch(endpoint, {
          credentials: "same-origin",
          mode: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: c.signal,
        });
        if (response.status === 401 || response.status === 403) {
          if (!c.signal.aborted) setStatus("hidden");
          return;
        }
        if (!response.ok) throw Error("Policy unavailable");
        const got = parsePolicy(await response.json());
        if (!got) throw Error("Policy unavailable");
        if (!c.signal.aborted) {
          setPolicy(got);
          setNext(got.mode);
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
    if (!policy || !next || next === policy.mode || pending.current) return;
    const form = event.currentTarget,
      data = new FormData(form),
      password = data.get("password"),
      code = data.get("code"),
      confirmed = data.get("confirmed") === "on";
    form.reset();
    setError(false);
    setResult(null);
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
      const response = await fetch(endpoint + "/change", {
        method: "POST",
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: c.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          next,
          revision: policy.revision,
          password,
          code,
          confirmed: true,
        }),
      });
      if (!response.ok) throw Error("Policy change unavailable");
      const value = (await response.json()) as Record<string, unknown>,
        got = parsePolicy(value);
      if (
        !got ||
        typeof value.revokedSessions !== "number" ||
        typeof value.revokedGrants !== "number" ||
        !Number.isSafeInteger(value.revokedSessions) ||
        !Number.isSafeInteger(value.revokedGrants) ||
        value.revokedSessions < 0 ||
        value.revokedGrants < 0
      )
        throw Error("Policy change unavailable");
      if (!c.signal.aborted) {
        setPolicy(got);
        setNext(got.mode);
        setResult({
          sessions: value.revokedSessions,
          grants: value.revokedGrants,
        });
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
  if (status === "hidden") return null;
  return (
    <section className="arr-panel" aria-labelledby="admin-mfa-policy-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="admin-mfa-policy-title">
            {copy(
              "Politique d’authentification multifacteur",
              "Multi-factor authentication policy",
            )}
          </h2>
          <p>
            {copy(
              "Un facteur déjà inscrit reste exigé. L’administration et la modification des moyens de sécurité requièrent une preuve forte.",
              "An enrolled factor remains required. Administration and security-factor changes require strong proof.",
            )}
          </p>
        </div>
        <button
          type="button"
          className="link"
          disabled={busy}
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
          {copy("Politique indisponible.", "Policy unavailable.")}
        </p>
      )}
      {policy && next && (
        <form onSubmit={(event) => void submit(event)}>
          <p>
            {copy("Politique active : ", "Active policy: ")}
            <strong>{label(policy.mode)}</strong>
          </p>
          <fieldset disabled={busy}>
            <label>
              {copy("Politique souhaitée", "Desired policy")}
              <select
                value={next}
                onChange={(event) => setNext(event.currentTarget.value as Mode)}
              >
                {modes.map((m) => (
                  <option key={m} value={m}>
                    {label(m)}
                  </option>
                ))}
              </select>
            </label>
            {next !== policy.mode && (
              <>
                <p>
                  {copy(
                    "Un durcissement révoque immédiatement les accès non conformes. Les comptes déjà protégés ne perdent pas leur facteur.",
                    "Tightening revokes non-compliant access immediately. Protected accounts do not lose their factors.",
                  )}
                </p>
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
                  <input name="confirmed" type="checkbox" required />
                  {copy(
                    "Je confirme ce changement de politique pour l’installation.",
                    "I confirm this installation-wide policy change.",
                  )}
                </label>
                <button type="submit">
                  {copy("Appliquer la politique", "Apply policy")}
                </button>
              </>
            )}
          </fieldset>
        </form>
      )}
      {busy && (
        <p role="status">{copy("Modification en cours…", "Applying…")}</p>
      )}
      {error && (
        <p role="alert">
          {copy(
            "Modification non confirmée. Vérifie la politique actuelle avant de réessayer.",
            "Change not confirmed. Check the current policy before retrying.",
          )}
        </p>
      )}
      {result && (
        <p role="status">
          {copy(
            "Politique appliquée. Sessions révoquées : ",
            "Policy applied. Sessions revoked: ",
          )}
          {result.sessions} ·{" "}
          {copy("Autorisations MCP révoquées : ", "MCP grants revoked: ")}
          {result.grants}
        </p>
      )}
    </section>
  );
}
