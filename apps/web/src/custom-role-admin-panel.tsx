import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "./i18n";
const endpoint = "/api/v1/private/admin/roles";
const catalogue = [
  ["library:read", "Bibliothèque", "Library"],
  ["calendar:read", "Calendrier", "Calendar"],
  ["statistics:read", "Statistiques", "Statistics"],
  ["downloads:read", "Téléchargements", "Downloads"],
  ["history:read", "Historique", "History"],
  ["health:read", "Santé", "Health"],
  ["diagnostics:read", "Diagnostics", "Diagnostics"],
  ["preferences:read", "Préférences (lecture)", "Preferences (read)"],
  ["media:search", "Recherche de médias", "Media search"],
  ["supervision:read", "Supervision (lecture)", "Supervision (read)"],
  ["quality:read", "Qualité", "Quality"],
  ["releases:search", "Recherche de releases", "Release search"],
  ["preferences:write", "Modifier les préférences", "Edit preferences"],
  ["media:add", "Ajouter des films", "Add movies"],
  ["series:add", "Ajouter des séries", "Add series"],
  ["series:monitor", "Surveiller des épisodes", "Monitor episodes"],
  ["movie:monitor", "Surveiller des films", "Monitor movies"],
  ["series:policy", "Politique de séries", "Series policy"],
  ["season:policy", "Politique de saisons", "Season policy"],
  ["release:grab", "Lancer un grab", "Grab release"],
  ["downloads:write", "Commander une recherche", "Request a search"],
  ["automation:write", "Automatisations", "Automations"],
] as const;
const permissions = new Set<string>(catalogue.map(([value]) => value));
type Role = {
  roleKey: string;
  revision: number;
  permissions: string[];
  inUse: number;
};
const nativeCatalogue = [
  ["targeted-search", "Recherche ciblée", "Targeted search"],
  ["release-grab", "Grab de release", "Release grab"],
  ["movie-addition", "Ajout de films", "Add movies"],
  ["series-addition", "Ajout de séries", "Add series"],
  ["episode-monitoring", "Surveillance des épisodes", "Monitor episodes"],
  ["movie-monitoring", "Surveillance des films", "Monitor movies"],
  ["series-policy", "Politique de séries", "Series policy"],
  ["season-policy", "Politique de saisons", "Season policy"],
] as const;
type NativeOperation = (typeof nativeCatalogue)[number][0];
const nativeOperation = (v: unknown): v is NativeOperation =>
  nativeCatalogue.some((x) => x[0] === v);
type NativeApproval = {
  sourceId: string;
  operation: NativeOperation;
  epoch: string | null;
  revision: string | null;
  writeHeld: boolean;
  valid: boolean;
};
type GrantLevel = "none" | "read" | "write";
type Source = {
  id: string;
  kind: "sonarr" | "radarr";
  name: string;
  revision: string;
  writeSupported: boolean;
};
type SourceGrant = {
  sourceId: string;
  level: GrantLevel;
  revision: string | null;
};
const sourceId = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z][a-z0-9-]{0,63}$/u.test(v);
const grantRev = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{32}$/u.test(v);
const grantLevel = (v: unknown): v is GrantLevel =>
  v === "none" || v === "read" || v === "write";
type Target = {
  email: string;
  roleKey: string;
  roleRevision: number | null;
  assignmentRevision: number;
  grants: SourceGrant[];
  nativeApprovals: NativeApproval[];
};
type Snapshot = {
  items: Role[];
  targets: Target[];
  sources: Source[];
  page: number;
  total: number;
};
type Command =
  | { action: "create"; roleKey: string; permissions: string[] }
  | {
      action: "update";
      roleKey: string;
      expectedRevision: number;
      permissions: string[];
    }
  | { action: "delete"; roleKey: string; expectedRevision: number }
  | {
      action: "assign";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number | null;
      expectedAssignmentRevision: number;
      roleKey: string;
      roleRevision: number | null;
    }
  | {
      action: "native-approval";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number;
      expectedAssignmentRevision: number;
      sourceId: string;
      sourceRevision: string;
      expectedGrantRevision: string;
      operation: NativeOperation;
      expectedEpoch: string | null;
      expectedApprovalRevision: string | null;
      enable: boolean;
    }
  | {
      action: "source-grant";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number | null;
      expectedAssignmentRevision: number;
      sourceId: string;
      sourceRevision: string;
      expectedLevel: GrantLevel;
      expectedGrantRevision: string | null;
      level: GrantLevel;
    }
  | {
      action: "disable";
      email: string;
      expectedRoleKey: string;
      expectedRoleRevision: number;
      expectedAssignmentRevision: number;
    };
const roleKey = (value: unknown): value is string =>
  typeof value === "string" && /^custom:[a-z0-9][a-z0-9-]{0,47}$/u.test(value);
const rev = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= 2147483647;
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const record = (v: unknown, keys: string[]) => {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(v, k))
  )
    return null;
  return v as Record<string, unknown>;
};
const permissionSet = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length <= catalogue.length &&
  new Set(v).size === v.length &&
  v.every((p) => typeof p === "string" && permissions.has(p));
export function parseCustomRoleSnapshot(
  v: unknown,
  page: number,
): Snapshot | null {
  const r = record(v, ["items", "targets", "sources", "page", "total"]);
  if (
    !r ||
    r.page !== page ||
    !count(r.total) ||
    !Array.isArray(r.items) ||
    r.items.length > 100 ||
    !Array.isArray(r.sources) ||
    r.sources.length > 100 ||
    !Array.isArray(r.targets) ||
    r.targets.length !== Math.min(50, Math.max(0, r.total - (page - 1) * 50))
  )
    return null;
  const items: Role[] = [],
    targets: Target[] = [],
    sources: Source[] = [];
  for (const raw of r.sources) {
    const row = record(raw, [
      "id",
      "name",
      "kind",
      "revision",
      "writeSupported",
    ]);
    if (
      !row ||
      !sourceId(row.id) ||
      typeof row.name !== "string" ||
      row.name.length < 1 ||
      row.name.length > 120 ||
      (row.kind !== "sonarr" && row.kind !== "radarr") ||
      typeof row.revision !== "string" ||
      !/^[0-9a-f]{64}$/u.test(row.revision) ||
      typeof row.writeSupported !== "boolean" ||
      sources.some((x) => x.id === row.id)
    )
      return null;
    sources.push({
      id: row.id,
      name: row.name,
      kind: row.kind,
      revision: row.revision,
      writeSupported: row.writeSupported,
    });
  }
  for (const raw of r.items) {
    const row = record(raw, ["roleKey", "revision", "permissions", "inUse"]);
    if (
      !row ||
      !roleKey(row.roleKey) ||
      !rev(row.revision) ||
      !permissionSet(row.permissions) ||
      !count(row.inUse) ||
      items.some((x) => x.roleKey === row.roleKey)
    )
      return null;
    items.push({
      roleKey: row.roleKey,
      revision: row.revision,
      permissions: row.permissions,
      inUse: row.inUse,
    });
  }
  for (const raw of r.targets) {
    const row = record(raw, [
      "email",
      "roleKey",
      "roleRevision",
      "assignmentRevision",
      "grants",
      "nativeApprovals",
    ]);
    if (
      !row ||
      typeof row.email !== "string" ||
      row.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+$/u.test(row.email) ||
      targets.some((x) => x.email === row.email) ||
      typeof row.roleKey !== "string" ||
      !rev(row.assignmentRevision)
    )
      return null;
    if (
      roleKey(row.roleKey)
        ? !rev(row.roleRevision) ||
          !items.some(
            (x) => x.roleKey === row.roleKey && x.revision === row.roleRevision,
          )
        : !(
            ["user", "observer"].includes(row.roleKey) &&
            row.roleRevision === null
          )
    )
      return null;
    if (!Array.isArray(row.grants) || row.grants.length !== sources.length)
      return null;
    const grants: SourceGrant[] = [];
    for (const raw of row.grants) {
      const g = record(raw, ["sourceId", "level", "revision"]);
      if (
        !g ||
        !sourceId(g.sourceId) ||
        !sources.some((x) => x.id === g.sourceId) ||
        grants.some((x) => x.sourceId === g.sourceId) ||
        !grantLevel(g.level) ||
        (!grantRev(g.revision) && !(g.level === "none" && g.revision === null))
      )
        return null;
      grants.push({
        sourceId: g.sourceId,
        level: g.level,
        revision: g.revision as string | null,
      });
    }
    if (!Array.isArray(row.nativeApprovals) || row.nativeApprovals.length > 800)
      return null;
    const nativeApprovals: NativeApproval[] = [];
    for (const raw of row.nativeApprovals) {
      const n = record(raw, [
        "sourceId",
        "operation",
        "epoch",
        "revision",
        "writeHeld",
        "valid",
      ]);
      if (
        !n ||
        !sourceId(n.sourceId) ||
        !grants.some((g) => g.sourceId === n.sourceId && g.level === "write") ||
        !nativeOperation(n.operation) ||
        (n.epoch !== null &&
          (typeof n.epoch !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(
              n.epoch,
            ))) ||
        (n.revision !== null && !grantRev(n.revision)) ||
        typeof n.writeHeld !== "boolean" ||
        typeof n.valid !== "boolean" ||
        (n.valid && (n.epoch === null || n.revision === null)) ||
        nativeApprovals.some(
          (x) => x.sourceId === n.sourceId && x.operation === n.operation,
        )
      )
        return null;
      nativeApprovals.push({
        sourceId: n.sourceId,
        operation: n.operation,
        epoch: n.epoch as string | null,
        revision: n.revision as string | null,
        writeHeld: n.writeHeld,
        valid: n.valid,
      });
    }
    targets.push({
      grants,
      nativeApprovals,
      email: row.email,
      roleKey: row.roleKey,
      roleRevision: row.roleRevision as number | null,
      assignmentRevision: row.assignmentRevision,
    });
  }
  return { items, targets, sources, page, total: r.total };
}
function completePermissions(selected: string[]) {
  const set = new Set(selected);
  if (selected.length && !set.has("library:read")) return false;
  for (const p of selected) {
    if ((p === "media:add" || p === "series:add") && !set.has("media:search"))
      return false;
    if (
      (p === "preferences:write" || p === "downloads:write") &&
      !set.has("preferences:read")
    )
      return false;
    if (
      (p === "release:grab" || p === "downloads:write") &&
      !set.has("releases:search")
    )
      return false;
  }
  return true;
}
export function CustomRoleAdminPanel({
  locale,
  onChanged,
}: {
  locale: Locale;
  onChanged?: () => void;
}) {
  const copy = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [status, setStatus] = useState<"hidden" | "loading" | "ready" | "error">(
      "hidden",
    );
  const [editor, setEditor] = useState<{
      role: Role | null;
      slug: string;
      selected: string[];
    } | null>(null),
    [command, setCommand] = useState<Command | null>(null),
    [error, setError] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(false);
  const [grantAccount, setGrantAccount] = useState(""),
    [grantSourceId, setGrantSourceId] = useState("");
  const reader = useRef<AbortController | null>(null),
    writer = useRef<AbortController | null>(null);
  function load(page = 1) {
    reader.current?.abort();
    const c = new AbortController();
    reader.current = c;
    void (async () => {
      try {
        const response = await fetch(endpoint + "?page=" + page, {
          credentials: "same-origin",
          mode: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: c.signal,
        });
        if (c.signal.aborted) return;
        if ([401, 403, 404].includes(response.status)) {
          setStatus("hidden");
          setSnapshot(null);
          setCommand(null);
          setEditor(null);
          return;
        }
        if (!response.ok) throw Error("Unavailable");
        const result = parseCustomRoleSnapshot(await response.json(), page);
        if (!result) throw Error("Invalid");
        if (!c.signal.aborted) {
          setSnapshot(result);
          setStatus("ready");
        }
      } catch {
        if (!c.signal.aborted) {
          setStatus("error");
          setSnapshot(null);
          setCommand(null);
          setEditor(null);
        }
      }
    })();
  }
  useEffect(() => {
    load();
    return () => {
      reader.current?.abort();
      writer.current?.abort();
    };
  }, []);
  function prepare(value: Command) {
    setEditor(null);
    setCommand(value);
    setError(false);
    setNotice(false);
  }
  function prepareEditor(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor) return;
    const k = editor.role?.roleKey ?? "custom:" + editor.slug.trim();
    if (!roleKey(k) || !completePermissions(editor.selected)) {
      setError(true);
      return;
    }
    prepare(
      editor.role
        ? {
            action: "update",
            roleKey: k,
            expectedRevision: editor.role.revision,
            permissions: editor.selected,
          }
        : { action: "create", roleKey: k, permissions: editor.selected },
    );
  }
  function prepareAssignment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!snapshot) return;
    const d = new FormData(e.currentTarget),
      a = snapshot.targets.find((x) => x.email === d.get("account")),
      role = d.get("role"),
      r = snapshot.items.find((x) => x.roleKey === role);
    if (
      !a ||
      typeof role !== "string" ||
      !(r || role === "user" || role === "observer") ||
      role === a.roleKey ||
      (!roleKey(role) && !roleKey(a.roleKey))
    ) {
      setError(true);
      return;
    }
    prepare({
      action: "assign",
      email: a.email,
      expectedRoleKey: a.roleKey,
      expectedRoleRevision: a.roleRevision,
      expectedAssignmentRevision: a.assignmentRevision,
      roleKey: role,
      roleRevision: r?.revision ?? null,
    });
  }
  function prepareSourceGrant(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const a = snapshot?.targets.find((x) => x.email === grantAccount),
      source = snapshot?.sources.find((x) => x.id === grantSourceId),
      grant = a?.grants.find((x) => x.sourceId === grantSourceId),
      level = new FormData(e.currentTarget).get("grant-level");
    if (
      !a ||
      !roleKey(a.roleKey) ||
      !source ||
      !grant ||
      !grantLevel(level) ||
      level === grant.level ||
      (level === "write" && (!source.writeSupported || !roleKey(a.roleKey)))
    ) {
      setError(true);
      return;
    }
    prepare({
      action: "source-grant",
      email: a.email,
      expectedRoleKey: a.roleKey,
      expectedRoleRevision: a.roleRevision,
      expectedAssignmentRevision: a.assignmentRevision,
      sourceId: source.id,
      sourceRevision: source.revision,
      expectedLevel: grant.level,
      expectedGrantRevision: grant.revision,
      level,
    });
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!command || writer.current) return;
    const data = new FormData(e.currentTarget),
      password = data.get("password"),
      code = data.get("code"),
      confirmed = data.get("confirmed") === "on";
    e.currentTarget.reset();
    if (
      typeof password !== "string" ||
      typeof code !== "string" ||
      !confirmed
    ) {
      setError(true);
      return;
    }
    const c = new AbortController();
    writer.current = c;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(endpoint + "/command", {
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
      if ([403, 404].includes(response.status)) {
        setStatus("hidden");
        setSnapshot(null);
        setCommand(null);
        return;
      }
      if (!response.ok) throw Error("Denied");
      const result = record(await response.json(), ["kind"]),
        expected = {
          create: "created",
          update: "updated",
          delete: "deleted",
          assign: "assigned",
          "source-grant": "source-grant-changed",
          "native-approval": "native-approval-changed",
          disable: "disabled",
        }[command.action];
      if (result?.kind !== expected) throw Error("Invalid");
      setCommand(null);
      setNotice(true);
      load(snapshot?.page ?? 1);
      onChanged?.();
    } catch {
      if (!c.signal.aborted) {
        setError(true);
        setCommand(null);
        load(snapshot?.page ?? 1);
      }
    } finally {
      if (writer.current === c) {
        writer.current = null;
        setBusy(false);
      }
    }
  }
  if (status === "hidden") return null;
  if (status === "error")
    return (
      <p role="status">
        {copy(
          "Rôles personnalisés indisponibles.",
          "Custom roles unavailable.",
        )}
      </p>
    );
  if (!snapshot) return null;
  const label = (r: string) =>
    r === "user"
      ? copy("Utilisateur", "User")
      : r === "observer"
        ? copy("Observateur", "Observer")
        : r;
  const selectedAccount = snapshot.targets.find(
      (x) => x.email === grantAccount,
    ),
    selectedSource = snapshot.sources.find((x) => x.id === grantSourceId),
    selectedGrant = selectedAccount?.grants.find(
      (x) => x.sourceId === grantSourceId,
    );
  const nativeLabel = (op: NativeOperation) => {
    const entry = nativeCatalogue.find((x) => x[0] === op)!;
    return copy(entry[1], entry[2]);
  };
  const grantLabel = (l: GrantLevel) =>
    l === "none"
      ? copy("Aucun accès", "No access")
      : l === "read"
        ? copy("Lecture", "Read")
        : copy("Lecture et écriture", "Read and write");
  return (
    <section
      className="arr-panel"
      aria-label={copy("Rôles personnalisés", "Custom roles")}
    >
      <h2>{copy("Rôles personnalisés", "Custom roles")}</h2>
      <p>
        {copy(
          "Les permissions métier ne donnent jamais accès à l’administration. Les droits par instance restent nécessaires.",
          "Business permissions never grant administrative access. Instance grants are still required.",
        )}
      </p>
      <p className="notice">
        {copy(
          "Les permissions définissent un plafond d’autorisation, pas la disponibilité d’une fonction. Dans l’espace Web métier, seuls le catalogue, les statistiques, la file, l’agenda, les statuts et préférences personnels, les listes, les objectifs qualité de films, l’historique et les diagnostics en lecture seule qualifiés sont proposés. Les opérations natives nécessitent encore leur propre validation ; les accès MCP restent limités aux scopes effectivement ouverts.",
          "Permissions set an authorization ceiling, not feature availability. The business Web workspace exposes only the qualified catalogue, statistics, queue, calendar, personal watch status and preferences, lists, film quality goals, history and read-only diagnostics. Native operations still need separate qualification; MCP access remains limited to the scopes actually enabled.",
        )}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setEditor({ role: null, slug: "", selected: [] });
          setCommand(null);
          setError(false);
        }}
      >
        {copy("Créer un rôle", "Create role")}
      </button>
      <ul className="list">
        {snapshot.items.map((r) => (
          <li className="notice" key={r.roleKey}>
            <strong>{r.roleKey}</strong>
            <p>
              {r.inUse} {copy("compte(s)", "account(s)")} ·{" "}
              {r.permissions
                .map((p) => {
                  const x = catalogue.find((z) => z[0] === p);
                  return x ? copy(x[1], x[2]) : p;
                })
                .join(", ")}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditor({
                  role: r,
                  slug: r.roleKey.slice(7),
                  selected: [...r.permissions],
                });
                setCommand(null);
                setError(false);
              }}
            >
              {copy("Modifier", "Edit")} {r.roleKey}
            </button>{" "}
            <button
              type="button"
              disabled={busy || r.inUse > 0}
              onClick={() =>
                prepare({
                  action: "delete",
                  roleKey: r.roleKey,
                  expectedRevision: r.revision,
                })
              }
            >
              {copy("Supprimer", "Delete")} {r.roleKey}
            </button>
          </li>
        ))}
      </ul>
      {editor && (
        <form onSubmit={prepareEditor}>
          <label>
            {copy(
              "Identifiant du rôle (sans espace)",
              "Role identifier (no spaces)",
            )}
            <input
              value={editor.slug}
              required
              maxLength={48}
              pattern="[a-z0-9][a-z0-9-]{0,47}"
              disabled={!!editor.role || busy}
              onChange={(e) =>
                setEditor({ ...editor, slug: e.currentTarget.value })
              }
            />
          </label>
          <fieldset disabled={busy}>
            <legend>
              {copy("Permissions métier", "Business permissions")}
            </legend>
            {catalogue.map(([p, fr, en]) => (
              <label key={p}>
                <input
                  type="checkbox"
                  checked={editor.selected.includes(p)}
                  onChange={(e) =>
                    setEditor({
                      ...editor,
                      selected: e.currentTarget.checked
                        ? [...editor.selected, p]
                        : editor.selected.filter((x) => x !== p),
                    })
                  }
                />
                {copy(fr, en)}
              </label>
            ))}
          </fieldset>
          <p>
            {copy(
              "Toute permission nécessite Bibliothèque ; les écritures exigent leurs lectures associées.",
              "Every permission needs Library; write permissions require their associated reads.",
            )}
          </p>
          <button type="submit">
            {copy("Préparer le rôle", "Review role")}
          </button>{" "}
          <button type="button" onClick={() => setEditor(null)}>
            {copy("Annuler", "Cancel")}
          </button>
        </form>
      )}
      <form onSubmit={prepareAssignment}>
        <label>
          {copy("Compte à affecter", "Account to assign")}
          <select name="account" required defaultValue="" disabled={busy}>
            <option value="">{copy("Choisir", "Choose")}</option>
            {snapshot.targets.map((a) => (
              <option key={a.email} value={a.email}>
                {a.email} · {label(a.roleKey)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {copy("Nouveau rôle", "New role")}
          <select name="role" required defaultValue="" disabled={busy}>
            <option value="">{copy("Choisir", "Choose")}</option>
            <option value="user">{label("user")}</option>
            <option value="observer">{label("observer")}</option>
            {snapshot.items.map((r) => (
              <option key={r.roleKey} value={r.roleKey}>
                {r.roleKey}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy || !snapshot.targets.length}>
          {copy("Préparer l’affectation", "Review assignment")}
        </button>
      </form>
      {snapshot.sources.length > 0 && (
        <form onSubmit={prepareSourceGrant}>
          <h3>{copy("Droits par instance", "Instance grants")}</h3>
          <label>
            {copy("Compte concerné", "Target account")}
            <select
              required
              value={grantAccount}
              disabled={busy}
              onChange={(e) => {
                setGrantAccount(e.currentTarget.value);
                setCommand(null);
              }}
            >
              <option value="">{copy("Choisir", "Choose")}</option>
              {snapshot.targets
                .filter((a) => roleKey(a.roleKey))
                .map((a) => (
                  <option key={a.email} value={a.email}>
                    {a.email}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {copy("Instance concernée", "Target instance")}
            <select
              required
              value={grantSourceId}
              disabled={busy}
              onChange={(e) => {
                setGrantSourceId(e.currentTarget.value);
                setCommand(null);
              }}
            >
              <option value="">{copy("Choisir", "Choose")}</option>
              {snapshot.sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name} ({source.kind})
                </option>
              ))}
            </select>
          </label>
          {selectedGrant &&
            selectedSource &&
            selectedAccount &&
            roleKey(selectedAccount.roleKey) && (
              <>
                <p>
                  {copy("Accès actuel : ", "Current access: ")}
                  {grantLabel(selectedGrant.level)}
                </p>
                <label>
                  {copy("Nouvel accès", "New access")}
                  <select
                    name="grant-level"
                    required
                    key={selectedGrant.revision ?? selectedGrant.sourceId}
                    defaultValue=""
                    disabled={busy}
                  >
                    <option value="">{copy("Choisir", "Choose")}</option>
                    {(["none", "read", "write"] as const)
                      .filter(
                        (l) =>
                          l !== selectedGrant.level &&
                          (l !== "write" ||
                            (selectedSource.writeSupported &&
                              roleKey(selectedAccount.roleKey))),
                      )
                      .map((l) => (
                        <option key={l} value={l}>
                          {grantLabel(l)}
                        </option>
                      ))}
                  </select>
                </label>
                <p>
                  {copy(
                    "L’écriture ne donne pas une approbation native automatique.",
                    "Write access does not automatically grant native operation approval.",
                  )}
                </p>
                <button disabled={busy} type="submit">
                  {copy(
                    "Préparer le changement d’accès",
                    "Review access change",
                  )}
                </button>
              </>
            )}
        </form>
      )}
      {selectedAccount &&
        selectedSource &&
        selectedGrant?.level === "write" &&
        selectedGrant.revision &&
        selectedAccount.roleRevision !== null &&
        roleKey(selectedAccount.roleKey) && (
          <section
            aria-label={copy("Approbations natives", "Native approvals")}
          >
            <h3>
              {copy(
                "Approbations natives distinctes",
                "Separate native approvals",
              )}
            </h3>
            <p>
              {copy(
                "Une approbation ne lance pas une opération et ne rend pas disponible une fonction encore bloquée en production.",
                "Approval neither runs an operation nor enables a feature still blocked in production.",
              )}
            </p>
            {selectedAccount.nativeApprovals
              .filter((n) => n.sourceId === selectedSource.id)
              .map((n) => (
                <p key={n.operation}>
                  {nativeLabel(n.operation)} ·{" "}
                  {n.epoch
                    ? n.valid
                      ? copy("Approuvé", "Approved")
                      : copy("Invalidé", "Invalidated")
                    : copy("Non approuvé", "Not approved")}{" "}
                  <button
                    type="button"
                    disabled={busy || (!n.epoch && n.writeHeld)}
                    onClick={() =>
                      prepare({
                        action: "native-approval",
                        email: selectedAccount.email,
                        expectedRoleKey: selectedAccount.roleKey,
                        expectedRoleRevision: selectedAccount.roleRevision!,
                        expectedAssignmentRevision:
                          selectedAccount.assignmentRevision,
                        sourceId: selectedSource.id,
                        sourceRevision: selectedSource.revision,
                        expectedGrantRevision: selectedGrant.revision!,
                        operation: n.operation,
                        expectedEpoch: n.epoch,
                        expectedApprovalRevision: n.revision,
                        enable: n.epoch === null,
                      })
                    }
                  >
                    {n.epoch
                      ? copy("Révoquer", "Revoke")
                      : copy("Préparer l’approbation", "Review approval")}
                  </button>
                </p>
              ))}
          </section>
        )}
      {snapshot.targets
        .filter((a) => roleKey(a.roleKey) && a.roleRevision !== null)
        .map((a) => (
          <button
            type="button"
            key={a.email}
            disabled={busy}
            onClick={() =>
              prepare({
                action: "disable",
                email: a.email,
                expectedRoleKey: a.roleKey,
                expectedRoleRevision: a.roleRevision!,
                expectedAssignmentRevision: a.assignmentRevision,
              })
            }
          >
            {copy("Désactiver", "Disable")} {a.email}
          </button>
        ))}
      <p>
        {copy("Page", "Page")} {snapshot.page} · {snapshot.total}{" "}
        {copy("comptes", "accounts")}
      </p>
      <button
        type="button"
        disabled={busy || snapshot.page === 1}
        onClick={() => {
          setCommand(null);
          load(snapshot.page - 1);
        }}
      >
        {copy("Précédente", "Previous")}
      </button>{" "}
      <button
        type="button"
        disabled={
          busy || snapshot.page * 50 >= snapshot.total || snapshot.page === 9999
        }
        onClick={() => {
          setCommand(null);
          load(snapshot.page + 1);
        }}
      >
        {copy("Suivante", "Next")}
      </button>
      {command && (
        <form onSubmit={submit}>
          <h3>
            {copy("Confirmation administrateur", "Administrator confirmation")}
          </h3>
          <p>
            {command.action === "assign"
              ? copy("Affecter ", "Assign ") +
                command.email +
                " : " +
                label(command.expectedRoleKey) +
                " → " +
                label(command.roleKey)
              : command.action === "native-approval"
                ? command.email +
                  " · " +
                  (snapshot.sources.find((x) => x.id === command.sourceId)
                    ?.name ?? command.sourceId) +
                  " · " +
                  nativeLabel(command.operation) +
                  " : " +
                  (command.enable
                    ? copy("approbation", "approval")
                    : copy("révocation", "revocation"))
                : command.action === "source-grant"
                  ? command.email +
                    " · " +
                    (snapshot.sources.find((x) => x.id === command.sourceId)
                      ?.name ?? command.sourceId) +
                    " : " +
                    grantLabel(command.expectedLevel) +
                    " → " +
                    grantLabel(command.level)
                  : command.action === "disable"
                    ? copy("Désactiver ", "Disable ") + command.email
                    : copy("Rôle : ", "Role: ") +
                      command.roleKey +
                      " · " +
                      copy(
                        command.action === "create"
                          ? "création"
                          : command.action === "update"
                            ? "modification"
                            : "suppression",
                        command.action,
                      )}
          </p>
          {"permissions" in command && <p>{command.permissions.join(", ")}</p>}
          <p>
            {copy(
              command.action === "native-approval"
                ? "Cette action modifie seulement cette approbation native, sans lancer d’opération."
                : command.action === "source-grant"
                  ? "Les consentements et approbations de cette instance seront révoqués pour ce compte."
                  : "Les changements d’accès révoquent les sessions, consentements et autorisations d’exécution concernés.",
              command.action === "native-approval"
                ? "This changes only this native approval, without dispatching an operation."
                : command.action === "source-grant"
                  ? "This account’s consents and approvals for this instance will be revoked."
                  : "Access changes revoke affected sessions, consents and execution approvals.",
            )}
          </p>
          <label>
            {copy("Mot de passe actuel", "Current password")}
            <input
              name="password"
              type="password"
              required
              maxLength={128}
              autoComplete="current-password"
              disabled={busy}
            />
          </label>
          <label>
            {copy("Code TOTP", "TOTP code")}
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
            {copy("Je confirme cette action", "I confirm this action")}
          </label>
          <button type="submit" disabled={busy}>
            {copy("Confirmer", "Confirm")}
          </button>{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() => setCommand(null)}
          >
            {copy("Annuler", "Cancel")}
          </button>
        </form>
      )}
      {notice && (
        <p role="status">{copy("Rôle mis à jour.", "Role updated.")}</p>
      )}
      {error && (
        <p role="alert">
          {copy(
            "Action non effectuée : vérifiez les permissions, le rôle et la preuve MFA.",
            "Action not completed: check permissions, role and MFA proof.",
          )}
        </p>
      )}
    </section>
  );
}
