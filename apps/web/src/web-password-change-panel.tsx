import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./i18n";
export function WebPasswordChangePanel({
  locale,
  passwordOnly = false,
}: {
  locale: Locale;
  passwordOnly?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "pending" | "error">("idle");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const form = event.currentTarget,
      data = new FormData(form);
    const current = data.get("current"),
      next = data.get("next"),
      repeat = data.get("repeat"),
      code = data.get("code");
    form.reset();
    if (
      typeof current !== "string" ||
      typeof next !== "string" ||
      next !== repeat ||
      (!passwordOnly && typeof code !== "string") ||
      current === next
    ) {
      setStatus("error");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setStatus("pending");
    try {
      const response = await fetch(
        passwordOnly
          ? "/api/v1/private/account/mfa/password"
          : "/api/v1/private/account/password",
        {
          method: "POST",
          credentials: "same-origin",
          mode: "same-origin",
          redirect: "error",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            passwordOnly
              ? { current, next, repeat }
              : { current, next, repeat, code },
          ),
          signal: controller.signal,
        },
      );
      if (response.status !== 204) throw Error("Password change unavailable");
      if (!controller.signal.aborted) window.location.assign("/login");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <section className="arr-panel" aria-labelledby="own-password-title">
      <div className="arr-panel-head">
        <div>
          <h2 id="own-password-title">
            {copy("Changer mon mot de passe", "Change my password")}
          </h2>
          <p>
            {passwordOnly
              ? copy(
                  "Ton mot de passe actuel est nécessaire. Le changement ferme tes sessions Web et autorisations MCP.",
                  "Your current password is required. Changing it revokes your Web sessions and MCP grants.",
                )
              : copy(
                  "Une preuve récente du mot de passe et de ton authentificateur est nécessaire. Le changement ferme tes sessions Web et autorisations MCP, sans modifier tes droits Arr.",
                  "Your current password and authenticator are required. Changing the password revokes your Web sessions and MCP grants without changing your Arr permissions.",
                )}
          </p>
        </div>
      </div>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={status === "pending"}>
          <label>
            {copy("Mot de passe actuel", "Current password")}
            <input
              name="current"
              type="password"
              autoComplete="current-password"
              required
              maxLength={256}
            />
          </label>
          <label>
            {copy(
              "Nouveau mot de passe (12 à 128 caractères)",
              "New password (12–128 characters)",
            )}
            <input
              name="next"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={256}
            />
          </label>
          <label>
            {copy("Confirmer le nouveau mot de passe", "Confirm new password")}
            <input
              name="repeat"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={256}
            />
          </label>
          {!passwordOnly && (
            <label>
              {copy("Code de ton authentificateur", "Authenticator code")}
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </label>
          )}
          <button type="submit">
            {copy("Changer et me déconnecter", "Change and sign out")}
          </button>
        </fieldset>
      </form>
      {status === "pending" && (
        <p role="status">{copy("Vérification en cours…", "Verifying…")}</p>
      )}
      {status === "error" && (
        <p role="alert">
          {copy(
            "Le changement n’a pas pu être confirmé. Vérifie ton état de connexion et tes identifiants avant de réessayer.",
            "The change could not be confirmed. Check your sign-in state and credentials before trying again.",
          )}
        </p>
      )}
    </section>
  );
}
