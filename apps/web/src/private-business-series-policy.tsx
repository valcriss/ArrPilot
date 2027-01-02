import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type {
  BusinessContext,
  BusinessSource,
} from "./private-business-context";
import type { Locale } from "./i18n";
import {
  policyRecord,
  policyUuid,
  policyPrefix,
  policyIdentity,
  policyEnabled,
  policyChange,
  parsePolicyInspection,
  parsePolicyReview,
  parsePolicyReceipt,
  type PolicyMode,
  type PolicyTarget,
  type PolicyFlags,
  type PolicyReview,
  type PolicyReceipt,
} from "./private-business-series-policy-contract";

export function BusinessSeriesPolicy({
  context,
  source,
  seriesId,
  tvdbId,
  title,
  locale,
  beginRead,
  onDenied,
}: {
  context: BusinessContext;
  source: BusinessSource;
  seriesId: number;
  tvdbId: number;
  title: string;
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
}) {
  const label = (fr: string, en: string) => (locale === "fr" ? fr : en);
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState<PolicyMode>("series"),
    [season, setSeason] = useState("1"),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState<{ enabled: boolean; held: boolean } | null>(
      null,
    ),
    [access, setAccess] = useState<{ enable: boolean; proof: string } | null>(
      null,
    ),
    [inspection, setInspection] = useState<PolicyFlags | null>(null),
    [review, setReview] = useState<PolicyReview | null>(null),
    [operation, setOperation] = useState<string | null>(null),
    [receipt, setReceipt] = useState<PolicyReceipt | null>(null),
    [history, setHistory] = useState<PolicyReceipt[]>([]),
    [error, setError] = useState(false),
    [unchanged, setUnchanged] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  const seasonNumber = /^(0|[1-9][0-9]{0,2})$/u.test(season)
    ? Number(season)
    : undefined;
  const target: PolicyTarget = {
    source: source.id,
    seriesId,
    tvdbId,
    mode,
    ...(mode === "season" && seasonNumber !== undefined
      ? { seasonNumber }
      : {}),
  };
  const prefix = policyPrefix(target),
    valid = mode !== "season" || seasonNumber !== undefined;
  const unresolved =
    operation !== null &&
    (!receipt ||
      ["reserved", "dispatching", "outcome-unknown"].includes(receipt.state));
  function clear() {
    setStatus(null);
    setAccess(null);
    setInspection(null);
    setReview(null);
    setOperation(null);
    setReceipt(null);
    setHistory([]);
    setError(false);
    setUnchanged(false);
  }
  async function request(
    action: string,
    params: Record<string, unknown>,
    apply: (raw: unknown) => boolean,
  ) {
    if (
      controller.current ||
      !valid ||
      !context.capabilities.nativePolicyMonitoring ||
      source.kind !== "sonarr"
    )
      return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(false);
    setUnchanged(false);
    const finish = beginRead();
    try {
      const response = await fetch("/api/v1/local/active-arr-connections", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: c.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": context.csrf,
        },
        body: JSON.stringify({
          action: prefix + "-" + action,
          draftId: source.id,
          ...params,
        }),
      });
      if (c.signal.aborted) return;
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (response.status === 403) {
        onDenied();
        return;
      }
      const raw: unknown = response.ok ? await response.json() : null;
      if (c.signal.aborted) return;
      if (policyRecord(raw) && raw.state === "denied") {
        onDenied();
        return;
      }
      if (!apply(raw)) setError(true);
    } catch {
      if (!c.signal.aborted) setError(true);
    } finally {
      finish();
      if (controller.current === c) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  function check() {
    setStatus(null);
    setAccess(null);
    setInspection(null);
    setReview(null);
    void request("access-status", {}, (raw) => {
      if (
        !policyRecord(raw) ||
        raw.state !== prefix + "-access-status" ||
        typeof raw.enabled !== "boolean" ||
        typeof raw.writeHeld !== "boolean" ||
        raw.nativeQualified !== true
      )
        return false;
      setStatus({ enabled: raw.enabled, held: raw.writeHeld });
      return true;
    });
  }
  function authorize(enable: boolean) {
    setAccess(null);
    setReview(null);
    setInspection(null);
    void request("access-prepare", { enable }, (raw) => {
      if (
        !policyRecord(raw) ||
        raw.state !== prefix + "-access-preview" ||
        raw.enable !== enable ||
        raw.expiresInMs !== 120000 ||
        !policyUuid(raw.proof) ||
        raw.effect !==
          (enable
            ? "allow-explicit-exact-" + prefix + "-only"
            : "revoke-" + prefix + "-no-native-change")
      )
        return false;
      setAccess({ enable, proof: raw.proof });
      return true;
    });
  }
  function confirmAccess() {
    if (!access) return;
    const a = access;
    setAccess(null);
    setStatus(null);
    void request(
      "access-confirm",
      a,
      (raw) =>
        policyRecord(raw) &&
        raw.state === prefix + "-access-changed" &&
        raw.enabled === a.enable,
    );
  }
  function inspect() {
    setInspection(null);
    setReview(null);
    void request(
      "inspect",
      {
        query: {
          ...policyIdentity(target),
          ...(mode === "season" ? { seasonNumber } : {}),
        },
      },
      (raw) => {
        const parsed = parsePolicyInspection(raw, target);
        setInspection(parsed);
        return parsed !== null;
      },
    );
  }
  function prepare(enabled: boolean) {
    if (!inspection || unresolved || review) return;
    const before = inspection,
      change = policyChange(target, enabled);
    if (!change) return;
    void request(
      "prepare",
      { query: { ...policyIdentity(target), change } },
      (raw) => {
        if (policyRecord(raw) && raw.state === "already-configured") {
          setInspection(null);
          setUnchanged(true);
          return true;
        }
        const next = parsePolicyReview(raw, target, enabled, before);
        setReview(next);
        return next !== null;
      },
    );
  }
  function confirm() {
    if (!review || unresolved) return;
    const selected = review;
    setReview(null);
    setOperation(selected.proof);
    setReceipt(null);
    setInspection(null);
    void request(
      selected.undoOf ? "undo-confirm" : "confirm",
      { query: { source: source.id, proof: selected.proof } },
      (raw) => {
        if (
          !policyRecord(raw) ||
          raw.state !== "journal-result" ||
          !policyRecord(raw.result)
        )
          return false;
        const result = parsePolicyReceipt(
          raw.result.receipt,
          target,
          selected.proof,
        );
        if (
          !result ||
          result.enabled !== policyEnabled(selected.after, target) ||
          result.beforeEnabled !== policyEnabled(selected.before, target)
        )
          return false;
        setReceipt(result);
        return true;
      },
    );
  }
  function observe(reconcile: boolean) {
    if (!operation) return;
    void request(
      reconcile ? "reconcile" : "receipt",
      { query: { source: source.id, operationId: operation } },
      (raw) => {
        const result =
          policyRecord(raw) && raw.state === prefix + "-receipt"
            ? parsePolicyReceipt(raw.receipt, target, operation)
            : null;
        if (!result) return false;
        setReceipt(result);
        return true;
      },
    );
  }
  function undo() {
    if (
      !receipt ||
      !["reported", "change-observed"].includes(receipt.state) ||
      review ||
      unresolved
    )
      return;
    const original = receipt;
    void request(
      "undo-prepare",
      { query: { source: source.id, operationId: original.operationId } },
      (raw) => {
        const result = parsePolicyReview(
          raw,
          target,
          original.beforeEnabled,
          undefined,
          original.operationId,
        );
        setReview(result);
        return result !== null;
      },
    );
  }
  function readHistory() {
    setHistory([]);
    void request(
      "history",
      { query: { source: source.id, limit: 20, before: null } },
      (raw) => {
        if (
          !policyRecord(raw) ||
          raw.state !== prefix + "-history" ||
          raw.source !== source.id ||
          !Array.isArray(raw.entries) ||
          raw.entries.length > 20
        )
          return false;
        setHistory(
          raw.entries.flatMap((row) => {
            const r = policyRecord(row)
              ? parsePolicyReceipt(row.receipt, target)
              : null;
            return r ? [r] : [];
          }),
        );
        return true;
      },
    );
  }
  const enabled = inspection ? policyEnabled(inspection, target) : null;
  const stateLabel = (r: PolicyReceipt) =>
    r.state === "reported"
      ? label("Changement signalé par Arr", "Change reported by Arr")
      : r.state === "change-observed"
        ? label(
            "Changement observé, sans preuve causale",
            "Change observed, not causal proof",
          )
        : r.state === "refused"
          ? label("Refusé", "Refused")
          : label("En attente ou incertain", "Pending or uncertain");
  const yn = (v: boolean) => (v ? label("Oui", "Yes") : label("Non", "No"));
  const flags = (v: PolicyFlags) => (
    <dl className="business-detail">
      <dt>{label("Série globale", "Global series")}</dt>
      <dd>{yn(v.seriesMonitored)}</dd>
      <dt>{label("Futures saisons", "Future seasons")}</dt>
      <dd>{yn(v.monitorNewItems === "all")}</dd>
      {mode === "season" && (
        <>
          <dt>
            {label(
              "Saison configurée / effective",
              "Season configured / effective",
            )}
          </dt>
          <dd>
            {yn(v.seasonConfigured === true)} / {yn(v.seasonEffective === true)}
          </dd>
        </>
      )}
      <dt>
        {label(
          "Épisodes configurés / effectifs / total",
          "Episodes configured / effective / total",
        )}
      </dt>
      <dd>
        {v.configuredEpisodes} / {v.effectiveEpisodes} / {v.totalEpisodes}
      </dd>
    </dl>
  );
  if (!context.capabilities.nativePolicyMonitoring || source.kind !== "sonarr")
    return null;
  return (
    <section
      className="business-native-monitor"
      aria-label={
        label("Politiques de surveillance", "Monitoring policies") +
        ": " +
        title
      }
    >
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        {label(
          "Série, saisons et futures saisons",
          "Series, seasons and future seasons",
        )}{" "}
        · {title}
      </Button>
      {open && (
        <div className="panel-content">
          <p>
            {label(
              "Modification d’un seul drapeau exact. Aucun changement des épisodes, recherche immédiate ou déplacement de fichier.",
              "Change only one exact flag. No episode flag changes, immediate searches or file moves.",
            )}
          </p>
          <label>
            {label("Périmètre", "Scope")}
            <select
              value={mode}
              disabled={busy || unresolved}
              onChange={(e) => {
                clear();
                setMode(e.target.value as PolicyMode);
              }}
            >
              <option value="series">
                {label("Série globale", "Global series")}
              </option>
              <option value="future-seasons">
                {label(
                  "Futures saisons (toutes ou aucune)",
                  "Future seasons (all or none)",
                )}
              </option>
              <option value="season">
                {label("Saison précise", "Exact season")}
              </option>
            </select>
          </label>
          {mode === "season" && (
            <label>
              {label(
                "Numéro de saison (0 = spéciaux)",
                "Season number (0 = specials)",
              )}
              <input
                type="number"
                min="0"
                max="999"
                step="1"
                value={season}
                disabled={busy || unresolved}
                onChange={(e) => {
                  clear();
                  setSeason(e.target.value);
                }}
              />
            </label>
          )}
          <div className="actions">
            <Button disabled={busy || !valid} onClick={check}>
              {label(
                "Vérifier l’autorisation indépendante",
                "Check independent authorization",
              )}
            </Button>
            {status && (
              <span role="status">
                {status.enabled
                  ? label("Autorisée", "Authorized")
                  : label("Non autorisée", "Not authorized")}
                {status.held
                  ? " · " + label("Écritures suspendues", "Writes held")
                  : ""}
              </span>
            )}
            {status && (
              <Button
                disabled={
                  busy || (!status.enabled && (status.held || unresolved))
                }
                onClick={() => authorize(!status.enabled)}
              >
                {status.enabled
                  ? label("Préparer le retrait", "Prepare revocation")
                  : label("Préparer l’autorisation", "Prepare authorization")}
              </Button>
            )}
            {access && (
              <>
                <p>
                  {label(
                    "Autorisation locale distincte, sans changement Arr.",
                    "Separate local permission, no Arr change.",
                  )}
                </p>
                <Button disabled={busy} onClick={confirmAccess}>
                  {label(
                    "Confirmer l’autorisation locale",
                    "Confirm local permission",
                  )}
                </Button>
                <Button disabled={busy} onClick={() => setAccess(null)}>
                  {label("Annuler", "Cancel")}
                </Button>
              </>
            )}
          </div>
          <Button
            disabled={busy || !valid || unresolved || review !== null}
            onClick={inspect}
          >
            {label("Inspecter l’état exact", "Inspect exact state")}
          </Button>
          {inspection && (
            <>
              {flags(inspection)}
              <Button
                disabled={busy || review !== null || unresolved}
                onClick={() => prepare(enabled !== true)}
              >
                {enabled
                  ? label("Préparer la désactivation", "Prepare disabling")
                  : label("Préparer l’activation", "Prepare enabling")}
              </Button>
            </>
          )}
          {review && (
            <div role="status">
              <strong>
                {label(
                  "Confirmation explicite requise",
                  "Explicit confirmation required",
                )}
              </strong>
              <p>{label("Avant", "Before")}</p>
              {flags(review.before)}
              <p>{label("Après", "After")}</p>
              {flags(review.after)}
              <p>
                {label(
                  "Aucune recherche immédiate. Arr peut effectuer ses futures recherches automatiques.",
                  "No immediate search. Arr may perform its future automatic searches.",
                )}
              </p>
              <Button disabled={busy} onClick={confirm}>
                {label(
                  "Confirmer la modification dans Arr",
                  "Confirm change in Arr",
                )}
              </Button>
              <Button disabled={busy} onClick={() => setReview(null)}>
                {label("Annuler", "Cancel")}
              </Button>
            </div>
          )}
          {operation && (
            <div>
              <p>
                {label("Référence de l’opération", "Operation reference")}:{" "}
                <code>{operation}</code>
              </p>
              {receipt && (
                <p role="status">
                  {stateLabel(receipt)} ·{" "}
                  {label("Aucun transfert vérifié", "No transfer verified")}
                </p>
              )}
              <Button disabled={busy} onClick={() => observe(false)}>
                {label("Consulter le reçu", "Read receipt")}
              </Button>
              <Button disabled={busy} onClick={() => observe(true)}>
                {label("Observer sans renvoyer", "Observe without resending")}
              </Button>
              {receipt &&
                ["reported", "change-observed"].includes(receipt.state) && (
                  <Button disabled={busy || review !== null} onClick={undo}>
                    {label(
                      "Préparer l’annulation du drapeau",
                      "Prepare flag undo",
                    )}
                  </Button>
                )}
              {receipt && receipt.state === "refused" && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    setOperation(null);
                    setReceipt(null);
                    setInspection(null);
                  }}
                >
                  {label(
                    "Reprendre après refus explicite",
                    "Start again after explicit refusal",
                  )}
                </Button>
              )}
            </div>
          )}
          <Button
            disabled={busy || !valid || unresolved || review !== null}
            onClick={readHistory}
          >
            {label(
              "Lire les 20 dernières opérations de la source",
              "Read last 20 source operations",
            )}
          </Button>
          {history.length > 0 && (
            <ul>
              {history.map((r) => (
                <li key={r.operationId}>
                  <span>
                    {new Date(r.createdAtMs).toLocaleString(locale)} ·{" "}
                    {stateLabel(r)}
                  </span>
                  <Button
                    disabled={busy || unresolved}
                    onClick={() => {
                      setOperation(r.operationId);
                      setReceipt(r);
                      setReview(null);
                      setInspection(null);
                    }}
                  >
                    {label("Consulter", "View")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {busy && (
            <p role="status">{label("Vérification en cours…", "Checking…")}</p>
          )}
          {unchanged && (
            <p role="status">
              {label(
                "Aucun changement nécessaire. Relisez l’état.",
                "No change needed. Read current state again.",
              )}
            </p>
          )}
          {error && (
            <p role="alert">
              {label(
                "Opération non vérifiée. Ne renvoyez pas une opération incertaine.",
                "Operation not verified. Do not resend an uncertain operation.",
              )}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
