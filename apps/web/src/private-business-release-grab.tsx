import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Locale } from "./i18n";
import type { ReleasePage } from "./private-business-release-contract";
import {
  grabCandidate,
  parseReleaseGrabConfirmation,
  parseReleaseGrabOutcome,
  parseReleaseGrabPreparation,
  releaseGrabQuery,
  type GrabPreparation,
  type GrabConfirmation,
  type GrabOutcome,
} from "./private-business-release-grab-contract";
const copy = {
  fr: {
    heading: "Télécharger une release précise",
    note: "Cette action native peut lancer un téléchargement. Seul un média sans fichier déclaré et avec file et historique ciblés vides est admis ; aucun remplacement, contournement de profil ou relance automatique.",
    choose: "Release compatible exacte",
    prepare: "Revalider la release sélectionnée",
    confirm: "Enregistrer le choix (aucun téléchargement)",
    launch: "Demander le téléchargement à Arr",
    cancel: "Annuler la sélection",
    ready: "Identité de la release revérifiée",
    review: "Vérification de la file et de l’historique",
    clear:
      "Pages ciblées complètes et vides au moment de la vérification. La compatibilité et l’absence de doublon seront revérifiées avant l’envoi.",
    blocked:
      "Vérification insuffisante ou release non admissible. Aucun téléchargement autorisé.",
    error: "Action non disponible. Aucun nouveau lancement automatique.",
    stale: "Sélection expirée ou modifiée. Refaire une nouvelle recherche.",
    selectCompatible:
      "Utiliser le filtre Compatibles et sélectionner une release individuelle.",
    check: "Vérifier l’autorisation de téléchargement",
    enable: "Préparer l’autorisation de téléchargement",
    disable: "Préparer la révocation de téléchargement",
    acceptGrant: "Confirmer l’autorisation locale",
    grantNote:
      "Cette autorisation distincte ne déclenche aucun téléchargement. Révocation sans annulation d’un transfert en cours.",
    active: "Autorisation de téléchargement active",
    inactive: "Autorisation de téléchargement inactive",
    held: "Écritures suspendues",
    busy: "Vérification en cours…",
    ref: "Référence de l’opération",
    journal:
      "Consulter le journal personnel des commandes. Ne pas relancer un résultat incertain.",
    accepted: "Demande acceptée par Arr. Transfert et fichier non vérifiés.",
    notSubmitted: "Commande non soumise.",
    rejected: "Commande refusée par Arr.",
    unknown: "Résultat incertain ou déjà soumis ; ne pas relancer.",
    close: "Revenir à la sélection",
  },
  en: {
    heading: "Download one specific release",
    note: "This native action may start a download. This qualification only admits a missing file and empty target queue and history; no replacement, profile bypass or automatic retry.",
    choose: "Exact compatible release",
    prepare: "Revalidate the selected release",
    confirm: "Record selection (no download)",
    launch: "Request download from Arr",
    cancel: "Cancel selection",
    ready: "Release identity revalidated",
    review: "Queue and history review",
    clear:
      "Complete targeted pages were empty when checked. Compatibility and duplicate evidence are checked again before dispatch.",
    blocked:
      "Insufficient evidence or ineligible release. No download authorized.",
    error: "Action unavailable. No automatic repeat.",
    stale: "Selection expired or changed. Explicitly search again.",
    selectCompatible: "Use the Compatible filter and select a single release.",
    check: "Check release download authorization",
    enable: "Prepare release download grant",
    disable: "Prepare release download revocation",
    acceptGrant: "Confirm local authorization",
    grantNote:
      "This separate grant does not start a download. Revocation does not cancel an ongoing transfer.",
    active: "Release download authorization active",
    inactive: "Release download authorization inactive",
    held: "Writes held",
    busy: "Checking…",
    ref: "Operation reference",
    journal:
      "Consult your personal command journal. Never repeat an uncertain result.",
    accepted: "Request accepted by Arr. Transfer and file unverified.",
    notSubmitted: "Command not submitted.",
    rejected: "Command refused by Arr.",
    unknown: "Unknown or already submitted; do not retry.",
    close: "Return to selection",
  },
} as const;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);

export function BusinessReleaseGrab({
  context,
  page,
  locale,
  beginRead,
  onDenied,
  disabled,
}: {
  context: BusinessContext;
  page: ReleasePage;
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
  disabled: boolean;
}) {
  const l = copy[locale],
    candidates =
      page.filter === "compatible" ? page.rows.filter(grabCandidate) : [];
  const [selected, setSelected] = useState(""),
    [prep, setPrep] = useState<GrabPreparation | null>(null),
    [confirmation, setConfirmation] = useState<GrabConfirmation | null>(null),
    [result, setResult] = useState<GrabOutcome | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [grant, setGrant] = useState<{ enabled: boolean; held: boolean } | null>(
      null,
    ),
    [grantReview, setGrantReview] = useState<{
      enable: boolean;
      proof: string;
    } | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  const candidate = candidates.find((r) => String(r.rank) === selected);
  function clearSelection() {
    setPrep(null);
    setConfirmation(null);
    setResult(null);
    setError(false);
  }
  async function call(
    input: Record<string, unknown>,
    apply: (v: unknown) => boolean,
    review = false,
  ) {
    if (controller.current || disabled) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(false);
    const finish = beginRead();
    try {
      const r = await fetch(
        review
          ? "/api/v1/local/active-arr-review"
          : "/api/v1/local/active-arr-connections",
        {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal: c.signal,
          headers: {
            "Content-Type": "application/json",
            "X-ArrPilot-Csrf": context.csrf,
          },
          body: JSON.stringify(input),
        },
      );
      if (c.signal.aborted) return;
      if (r.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (r.status === 403) {
        onDenied();
        return;
      }
      const raw: unknown = r.ok ? await r.json() : null;
      if (c.signal.aborted) return;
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
  function checkGrant() {
    setGrantReview(null);
    setGrant(null);
    clearSelection();
    void call(
      { action: "release-grab-access-status", draftId: page.source },
      (raw) => {
        if (
          !record(raw) ||
          raw.state !== "release-grab-access-status" ||
          typeof raw.enabled !== "boolean" ||
          typeof raw.writeHeld !== "boolean" ||
          raw.qualified !== true
        )
          return false;
        setGrant({ enabled: raw.enabled, held: raw.writeHeld });
        return true;
      },
    );
  }
  function prepareGrant(enable: boolean) {
    setGrantReview(null);
    clearSelection();
    void call(
      { action: "release-grab-access-prepare", draftId: page.source, enable },
      (raw) => {
        if (
          !record(raw) ||
          raw.state !== "release-grab-access-preview" ||
          raw.enable !== enable ||
          !uuid(raw.proof) ||
          raw.expiresInMs !== 120000 ||
          raw.effect !==
            (enable
              ? "allow-explicit-release-grab-only"
              : "revoke-release-grab-no-transfer-cancellation")
        )
          return false;
        setGrantReview({ enable, proof: raw.proof });
        return true;
      },
    );
  }
  function confirmGrant() {
    if (!grantReview) return;
    const g = grantReview;
    setGrantReview(null);
    clearSelection();
    setGrant(null);
    void call(
      { action: "release-grab-access-confirm", draftId: page.source, ...g },
      (raw) => {
        if (
          !record(raw) ||
          raw.state !== "release-grab-access-changed" ||
          raw.enabled !== g.enable
        )
          return false;
        setGrant({ enabled: g.enable, held: false });
        return true;
      },
    );
  }
  function prepare() {
    if (!candidate || result || prep) return;
    const q = releaseGrabQuery(page);
    setConfirmation(null);
    void call(
      {
        action: "review",
        review: "releases",
        draftId: page.source,
        query: { ...q, prepareRank: candidate.rank },
      },
      (raw) => {
        const parsed = parseReleaseGrabPreparation(raw, q, candidate);
        if (!parsed || parsed.state !== "prepared") return false;
        setPrep(parsed.value);
        return true;
      },
      true,
    );
  }
  function confirm() {
    if (
      !prep ||
      confirmation ||
      result ||
      Date.parse(prep.expiresAt) <= Date.now()
    ) {
      setError(true);
      return;
    }
    const p = prep,
      q = releaseGrabQuery(page);
    void call(
      {
        action: "review",
        review: "releases",
        draftId: page.source,
        query: { ...q, confirmPreparationRef: p.ref },
      },
      (raw) => {
        const parsed = parseReleaseGrabConfirmation(raw, q, p);
        if (!parsed) return false;
        setConfirmation(parsed);
        return true;
      },
      true,
    );
  }
  function launch() {
    if (
      !prep ||
      !confirmation?.clear ||
      result ||
      Date.parse(prep.expiresAt) <= Date.now()
    ) {
      setError(true);
      return;
    }
    const p = prep;
    setResult({ state: "needs-reconciliation", operationId: null });
    void call(
      {
        action: "release-grab-execute",
        draftId: page.source,
        query: {
          source: page.source,
          target: page.target,
          sessionId: page.sessionId,
          preparationRef: p.ref,
          confirmed: true,
        },
      },
      (raw) => {
        const parsed = parseReleaseGrabOutcome(raw);
        if (!parsed) return false;
        setResult(parsed);
        return true;
      },
    );
  }
  const unavailable = busy || disabled;
  return (
    <section className="business-release-grab" aria-label={l.heading}>
      <h4>{l.heading}</h4>
      <p>{l.note}</p>
      {context.capabilities.administrator && (
        <>
          <Button disabled={unavailable || !!result} onClick={checkGrant}>
            {l.check}
          </Button>
          {grant && (
            <>
              <p>
                {grant.enabled ? l.active : l.inactive}
                {grant.held ? " · " + l.held : ""}
              </p>
              <Button
                disabled={
                  unavailable || (!grant.enabled && grant.held) || !!result
                }
                onClick={() => prepareGrant(!grant.enabled)}
              >
                {grant.enabled ? l.disable : l.enable}
              </Button>
            </>
          )}
          {grantReview && (
            <>
              <p>{l.grantNote}</p>
              <Button disabled={unavailable} onClick={confirmGrant}>
                {l.acceptGrant}
              </Button>
              <Button
                disabled={unavailable}
                onClick={() => setGrantReview(null)}
              >
                {l.cancel}
              </Button>
            </>
          )}
        </>
      )}
      {candidates.length === 0 ? (
        <p>{l.selectCompatible}</p>
      ) : (
        <>
          <label>
            {l.choose}
            <select
              value={selected}
              disabled={unavailable || !!prep || !!result}
              onChange={(e) => {
                clearSelection();
                setSelected(e.target.value);
              }}
            >
              <option value="">—</option>
              {candidates.map((r) => (
                <option key={r.rank} value={r.rank}>
                  #{r.rank} {r.title ?? ""}
                </option>
              ))}
            </select>
          </label>
          {!prep && !result && (
            <Button
              disabled={
                unavailable ||
                !candidate ||
                (context.capabilities.administrator &&
                  (!grant?.enabled || grant.held))
              }
              onClick={prepare}
            >
              {l.prepare}
            </Button>
          )}
          {prep && !result && (
            <>
              <p>
                {l.ready}: #{prep.rank} {prep.candidate.title}
              </p>
              {!confirmation ? (
                <Button disabled={unavailable} onClick={confirm}>
                  {l.confirm}
                </Button>
              ) : (
                <>
                  <p>
                    {l.review}: {confirmation.clear ? l.clear : l.blocked}
                  </p>
                  {confirmation.clear && (
                    <Button disabled={unavailable} onClick={launch}>
                      {l.launch}
                    </Button>
                  )}
                </>
              )}
              <Button disabled={unavailable} onClick={clearSelection}>
                {l.cancel}
              </Button>
            </>
          )}
        </>
      )}
      {busy && <p role="status">{l.busy}</p>}
      {error && <p role="alert">{l.error}</p>}
      {result && (
        <section aria-label={l.ref}>
          {result.operationId && (
            <p>
              {l.ref}: <code>{result.operationId}</code>
            </p>
          )}
          <p role="status">
            {result.state === "accepted"
              ? l.accepted
              : result.state === "rejected"
                ? l.rejected
                : [
                      "not-qualified",
                      "not-submitted",
                      "cancelled-before-dispatch",
                    ].includes(result.state)
                  ? l.notSubmitted
                  : l.unknown}
          </p>
          <p>{l.journal}</p>
          <Button
            disabled={unavailable}
            onClick={() => {
              clearSelection();
              setSelected("");
            }}
          >
            {l.close}
          </Button>
        </section>
      )}
    </section>
  );
}
