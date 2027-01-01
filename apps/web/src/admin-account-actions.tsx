import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./i18n";
const endpoint = "/api/v1/private/admin/accounts";
const roles = ["administrator", "user", "observer"] as const;
type Role = (typeof roles)[number];
type Account = {
  email: string;
  role: string;
  builtinRole: boolean;
  active: boolean;
  self: boolean;
};
type Invitation = {
  email: string;
  role: Role;
  invitationId: string;
  expiresAtMs: number;
};
type Command =
  | { action: "invite"; email: string; role: Role }
  | { action: "cancel-invitation"; email: string; invitationId: string }
  | { action: "disable"; email: string; role: Role };
const roleOf = (v: unknown): v is Role => roles.includes(v as Role);
function object(v: unknown, keys: string[]): Record<string, unknown> | null {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(v, k))
  )
    return null;
  return v as Record<string, unknown>;
}
export function parseAdminInvitations(v: unknown): Invitation[] | null {
  const row = object(v, ["items"]);
  if (!row || !Array.isArray(row.items) || row.items.length > 200) return null;
  const invitations: Invitation[] = [];
  const ids = new Set<string>(),
    emails = new Set<string>();
  for (const item of row.items) {
    const r = object(item, ["email", "role", "invitationId", "expiresAtMs"]);
    if (
      !r ||
      typeof r.email !== "string" ||
      r.email.length > 254 ||
      r.email !== r.email.toLowerCase() ||
      /\p{C}/u.test(r.email) ||
      !/^[^\s@]+@[^\s@]+$/u.test(r.email) ||
      !roleOf(r.role) ||
      typeof r.invitationId !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(r.invitationId) ||
      typeof r.expiresAtMs !== "number" ||
      !Number.isSafeInteger(r.expiresAtMs) ||
      r.expiresAtMs <= 0 ||
      ids.has(r.invitationId) ||
      emails.has(r.email)
    )
      return null;
    ids.add(r.invitationId);
    emails.add(r.email);
    invitations.push({
      email: r.email,
      role: r.role,
      invitationId: r.invitationId,
      expiresAtMs: r.expiresAtMs,
    });
  }
  return invitations;
}
export function parseAdminMutation(
  v: unknown,
  command: Command,
):
  | { kind: "issued"; token: string; expiresAtMs: number }
  | { kind: "cancelled" | "disabled" }
  | null {
  if (command.action === "invite") {
    const r = object(v, ["kind", "token", "expiresAtMs"]);
    return r?.kind === "issued" &&
      typeof r.token === "string" &&
      /^ari1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(r.token) &&
      typeof r.expiresAtMs === "number" &&
      Number.isSafeInteger(r.expiresAtMs) &&
      r.expiresAtMs > 0
      ? { kind: "issued", token: r.token, expiresAtMs: r.expiresAtMs }
      : null;
  }
  const r = object(v, ["kind"]),
    kind = command.action === "disable" ? "disabled" : "cancelled";
  return r?.kind === kind ? { kind } : null;
}
export function AdminAccountActions({
  locale,
  accounts,
  onChanged,
}: {
  locale: Locale;
  accounts: Account[];
  onChanged: () => void;
}) {
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const [pending, setPending] = useState<Invitation[] | null>(null),
    [status, setStatus] = useState<"hidden" | "ready" | "error">("hidden"),
    [command, setCommand] = useState<Command | null>(null),
    [kind, setKind] = useState<Command["action"]>("invite"),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false),
    [issued, setIssued] = useState<{
      link: string;
      expiresAtMs: number;
    } | null>(null),
    [notice, setNotice] = useState<"cancelled" | "disabled" | null>(null);
  const readController = useRef<AbortController | null>(null),
    writeController = useRef<AbortController | null>(null);
  const safeAccounts = accounts.filter(
    (a) => a.active && !a.self && a.builtinRole && roleOf(a.role),
  );
  function clear() {
    setIssued(null);
    setCommand(null);
    setNotice(null);
    setError(false);
  }
  function hide() {
    clear();
    setPending(null);
    setStatus("hidden");
    onChanged();
  }
  function read() {
    readController.current?.abort();
    const c = new AbortController();
    readController.current = c;
    void (async () => {
      try {
        const res = await fetch(endpoint + "/invitations", {
          credentials: "same-origin",
          mode: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: c.signal,
        });
        if (c.signal.aborted) return;
        if ([401, 403, 404].includes(res.status)) {
          setStatus("hidden");
          setPending(null);
          setIssued(null);
          setCommand(null);
          return;
        }
        if (!res.ok) throw Error("Unavailable");
        const got = parseAdminInvitations(await res.json());
        if (!got) throw Error("Invalid");
        if (!c.signal.aborted) {
          setPending(got);
          setStatus("ready");
        }
      } catch {
        if (!c.signal.aborted) {
          setStatus("error");
          setPending(null);
          setIssued(null);
          setCommand(null);
        }
      }
    })();
  }
  useEffect(() => {
    read();
    const hidden = () => {
      if (document.visibilityState === "hidden") setIssued(null);
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      readController.current?.abort();
      writeController.current?.abort();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  const roleLabel = (role: Role) =>
    role === "administrator"
      ? copy("Administrateur", "Administrator")
      : role === "user"
        ? copy("Utilisateur", "User")
        : copy("Observateur", "Observer");
  function prepare(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    clear();
    if (busy || !pending) return;
    const data = new FormData(e.currentTarget);
    if (kind === "invite") {
      const email = data.get("email"),
        role = data.get("role");
      if (
        typeof email === "string" &&
        email.trim().length > 0 &&
        email.length <= 1024 &&
        roleOf(role)
      )
        setCommand({ action: "invite", email: email.trim(), role });
      else setError(true);
    } else if (kind === "disable") {
      const account = safeAccounts.find((a) => a.email === data.get("target"));
      if (account && roleOf(account.role))
        setCommand({
          action: "disable",
          email: account.email,
          role: account.role,
        });
      else setError(true);
    } else {
      const inv = pending.find((a) => a.invitationId === data.get("target"));
      if (inv)
        setCommand({
          action: "cancel-invitation",
          email: inv.email,
          invitationId: inv.invitationId,
        });
      else setError(true);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!command || writeController.current) return;
    const data = new FormData(e.currentTarget),
      password = data.get("password"),
      code = data.get("code"),
      confirmed = data.get("confirmed") === "on";
    e.currentTarget.reset();
    setError(false);
    setIssued(null);
    setNotice(null);
    if (
      typeof password !== "string" ||
      typeof code !== "string" ||
      !confirmed
    ) {
      setError(true);
      return;
    }
    const c = new AbortController();
    writeController.current = c;
    setBusy(true);
    try {
      const res = await fetch(endpoint + "/command", {
        method: "POST",
        mode: "same-origin",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: c.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command, password, code, confirmed: true }),
      });
      if (c.signal.aborted) return;
      if ([403, 404].includes(res.status)) {
        hide();
        return;
      }
      if (!res.ok) throw Error("Unavailable");
      const result = parseAdminMutation(await res.json(), command);
      if (!result) throw Error("Invalid");
      if (c.signal.aborted) return;
      setCommand(null);
      if (result.kind === "issued") {
        setIssued({
          link: window.location.origin + "/invitation#" + result.token,
          expiresAtMs: result.expiresAtMs,
        });
        read();
      } else if (result.kind === "disabled") {
        // Reload the authoritative directory after a destructive transition.
        onChanged();
      } else {
        setNotice("cancelled");
        read();
      }
    } catch {
      if (!c.signal.aborted) {
        setError(true);
        setCommand(null);
        read();
      }
    } finally {
      if (writeController.current === c) {
        writeController.current = null;
        setBusy(false);
      }
    }
  }
  if (status === "hidden") return null;
  if (status === "error")
    return (
      <p role="status">
        {copy(
          "Gestion Web momentanément indisponible.",
          "Web administration temporarily unavailable.",
        )}
      </p>
    );
  return (
    <section
      aria-label={copy("Actions administrateur", "Administrator actions")}
    >
      <h3>{copy("Gérer les accès", "Manage access")}</h3>
      <p>
        {copy(
          "Invitations privées, utilisables une fois sous 48 heures. Aucun e-mail n’est envoyé automatiquement.",
          "Private invitations, usable once within 48 hours. No email is sent automatically.",
        )}
      </p>
      <form onSubmit={prepare}>
        <label>
          {copy("Action sur les comptes", "Account action")}
          <select
            disabled={busy}
            value={kind}
            onChange={(e) => {
              clear();
              setKind(e.currentTarget.value as Command["action"]);
            }}
          >
            <option value="invite">
              {copy("Inviter un utilisateur", "Invite a user")}
            </option>
            <option value="cancel-invitation">
              {copy("Annuler une invitation", "Cancel an invitation")}
            </option>
            <option value="disable">
              {copy("Désactiver un compte", "Disable an account")}
            </option>
          </select>
        </label>
        {kind === "invite" ? (
          <>
            <label>
              {copy("Adresse e-mail à inviter", "Email to invite")}
              <input
                name="email"
                type="text"
                inputMode="email"
                required
                maxLength={1024}
                disabled={busy}
              />
            </label>
            <label>
              {copy("Rôle à attribuer", "Role to assign")}
              <select name="role" defaultValue="user" disabled={busy}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : kind === "disable" ? (
          <label>
            {copy("Compte à désactiver", "Account to disable")}
            <select name="target" disabled={busy} required defaultValue="">
              <option value="">
                {copy("Choisir un compte", "Choose an account")}
              </option>
              {safeAccounts.map((a) => (
                <option key={a.email} value={a.email}>
                  {a.email}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            {copy("Invitation à annuler", "Invitation to cancel")}
            <select name="target" disabled={busy} required defaultValue="">
              <option value="">
                {copy("Choisir une invitation", "Choose an invitation")}
              </option>
              {pending?.map((a) => (
                <option key={a.invitationId} value={a.invitationId}>
                  {a.email} · {roleLabel(a.role)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" disabled={busy}>
          {copy("Préparer l’action", "Review action")}
        </button>
      </form>
      {command && (
        <form onSubmit={(e) => void submit(e)}>
          <p role="status">
            {command.action === "invite"
              ? copy("Inviter", "Invite")
              : command.action === "disable"
                ? copy("Désactiver", "Disable")
                : copy("Annuler l’invitation", "Cancel invitation")}
            : <strong>{command.email}</strong>
            {command.action !== "cancel-invitation"
              ? " · " + roleLabel(command.role)
              : ""}
          </p>
          {command.action === "disable" && (
            <p>
              {copy(
                "Le compte perdra immédiatement ses sessions et ses autorisations.",
                "The account will immediately lose its sessions and grants.",
              )}
            </p>
          )}
          <label>
            {copy("Mot de passe administrateur", "Administrator password")}
            <input
              name="password"
              type="password"
              required
              maxLength={256}
              autoComplete="current-password"
              disabled={busy}
            />
          </label>
          <label>
            {copy("Code MFA actuel", "Current MFA code")}
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoComplete="one-time-code"
              disabled={busy}
            />
          </label>
          <label>
            <input name="confirmed" type="checkbox" required disabled={busy} />
            {copy(
              "Je confirme cette action précise.",
              "I confirm this exact action.",
            )}
          </label>
          <button disabled={busy} type="submit">
            {copy("Confirmer l’action", "Confirm action")}
          </button>
          <button
            disabled={busy}
            type="button"
            onClick={() => setCommand(null)}
          >
            {copy("Annuler", "Cancel")}
          </button>
        </form>
      )}
      {error && (
        <p role="alert">
          {copy(
            "Action non confirmée. Vérifiez vos droits, le code et l’état du compte avant de réessayer.",
            "Action not confirmed. Check your access, code and account state before trying again.",
          )}
        </p>
      )}
      {notice === "cancelled" && (
        <p role="status">
          {copy("Invitation annulée.", "Invitation cancelled.")}
        </p>
      )}
      {issued && (
        <div role="status">
          <p>
            {copy(
              "Lien privé à transmettre au destinataire. Affiché une seule fois.",
              "Private link to share with the recipient. Shown only once.",
            )}
          </p>
          <label>
            {copy("Lien d’invitation", "Invitation link")}
            <textarea readOnly value={issued.link} />
          </label>
          <p>
            {copy("Expire le", "Expires")}{" "}
            {new Date(issued.expiresAtMs).toLocaleString(
              locale === "fr" ? "fr-FR" : "en-GB",
            )}
          </p>
          <button type="button" onClick={() => setIssued(null)}>
            {copy("Masquer le lien", "Hide link")}
          </button>
        </div>
      )}
    </section>
  );
}
