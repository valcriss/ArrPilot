import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Locale } from "./i18n";
import {
  parseMovieGroupReview,
  parseMovieGroupOutcome,
  parseMovieGroupReceipts,
  type MovieGroupPlan,
  type MovieGroupReview,
  type MovieGroupOutcome,
} from "./private-business-movie-monitor-group-contract";
type Row = {
  source: string;
  nativeId: number;
  canonicalId: number | null;
  title: string;
  monitored: boolean;
};
const copy = {
  fr: {
    heading: "Surveillance groupée des films",
    note: "Sélectionnez 2 à 10 films de cette page, sur cette instance. Le droit natif de surveillance exacte doit être actif. Aucun téléchargement, recherche immédiate ou modification des autres paramètres.",
    select: "Films sélectionnés",
    yes: "Oui",
    no: "Non",
    before: "Avant",
    after: "Après",
    enable: "Préparer la surveillance des films sélectionnés",
    disable: "Préparer l’arrêt des films sélectionnés",
    review: "Vérifier le plan groupé",
    confirm: "Confirmer les changements dans Arr",
    cancel: "Annuler le plan",
    future:
      "La surveillance peut permettre de futures recherches automatiques d’Arr. Les éléments refusés sont exclus ; un résultat incertain arrête la suite.",
    busy: "Vérification en cours…",
    error: "Opération non vérifiée. Ne renvoyez pas une opération incertaine.",
    result: "Résultat par film",
    receipt: "Consulter les reçus",
    unknown: "Résultat incertain : consulter les reçus, sans relancer.",
    done: "Quitter ce résultat",
    outcomes: {
      ready: "Prêt",
      "already-configured": "Déjà configuré",
      refused: "Refusé",
      "not-attempted": "Non tenté",
      "change-observed": "Changement observé",
      reported: "Signalé par Arr",
      "error-before-dispatch": "Erreur avant envoi",
      "outcome-unknown": "Résultat incertain",
      "not-visible": "Reçu non visible",
      reserved: "Réservé",
      dispatching: "En cours",
    },
  },
  en: {
    heading: "Group movie monitoring",
    note: "Select 2–10 movies on this page and instance. Exact native monitoring authorization must be active. No download, immediate search or other settings change.",
    select: "Selected movies",
    yes: "Yes",
    no: "No",
    before: "Before",
    after: "After",
    enable: "Prepare monitoring selected movies",
    disable: "Prepare removing selected movie monitoring",
    review: "Review group plan",
    confirm: "Confirm changes in Arr",
    cancel: "Cancel plan",
    future:
      "Monitoring may enable future automatic Arr searches. Refused items are excluded; an uncertain result stops the remaining items.",
    busy: "Checking…",
    error: "Operation unverified. Do not repeat an uncertain operation.",
    result: "Per-movie result",
    receipt: "Read receipts",
    unknown: "Uncertain outcome: read receipts without repeating.",
    done: "Close result",
    outcomes: {
      ready: "Ready",
      "already-configured": "Already configured",
      refused: "Refused",
      "not-attempted": "Not attempted",
      "change-observed": "Change observed",
      reported: "Reported by Arr",
      "error-before-dispatch": "Error before dispatch",
      "outcome-unknown": "Uncertain outcome",
      "not-visible": "Receipt not visible",
      reserved: "Reserved",
      dispatching: "Dispatching",
    },
  },
} as const;
const rec = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function BusinessMovieMonitorGroup({
  context,
  source,
  rows,
  locale,
  beginRead,
  onDenied,
}: {
  context: BusinessContext;
  source: string;
  rows: Row[];
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
}) {
  const l = copy[locale],
    [open, setOpen] = useState(false),
    [selected, setSelected] = useState<number[]>([]),
    [plan, setPlan] = useState<MovieGroupPlan | null>(null),
    [review, setReview] = useState<MovieGroupReview | null>(null),
    [submitted, setSubmitted] = useState(false),
    [outcomes, setOutcomes] = useState<MovieGroupOutcome[] | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  const eligible = rows.filter(
    (r) => r.source === source && r.canonicalId !== null,
  );
  const name = (id: number) =>
    eligible.find((r) => r.nativeId === id)?.title ?? String(id);
  const value = (v: boolean) => (v ? l.yes : l.no);
  const label = (v: string) =>
    l.outcomes[v as keyof typeof l.outcomes] ?? l.unknown;
  async function call(
    action: string,
    query: unknown,
    apply: (raw: unknown) => boolean,
  ) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(false);
    const finish = beginRead();
    try {
      const r = await fetch("/api/v1/local/active-arr-connections", {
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
          action: "movie-monitoring-batch-" + action,
          draftId: source,
          query,
        }),
      });
      if (c.signal.aborted) return;
      if (r.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (r.status === 403 || r.status === 404) {
        onDenied();
        return;
      }
      const raw: unknown = r.ok ? await r.json() : null;
      if (!c.signal.aborted && !apply(raw)) setError(true);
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
  function prepare(monitored: boolean) {
    if (submitted || review || selected.length < 2 || selected.length > 10)
      return;
    const chosen = eligible.filter((r) => selected.includes(r.nativeId));
    if (
      chosen.length !== selected.length ||
      chosen.some((r) => r.canonicalId === null)
    )
      return;
    const p = {
      items: chosen.map((r) => ({
        source,
        nativeMovieId: r.nativeId,
        tmdbId: r.canonicalId!,
        monitored,
      })),
    };
    setPlan(p);
    void call("prepare", p, (raw) => {
      const parsed = parseMovieGroupReview(raw, p);
      if (!parsed) return false;
      setReview(parsed);
      return true;
    });
  }
  const ref = review
    ? { batchRef: review.batchRef, planDigest: review.planDigest }
    : null;
  function cancel() {
    if (!ref || submitted) return;
    const reset = () => {
      setReview(null);
      setPlan(null);
      return true;
    };
    if (review?.confirmable)
      void call("cancel", ref, (raw) =>
        rec(raw) &&
        raw.state === "batch-cancelled" &&
        raw.batchRef === ref.batchRef
          ? reset()
          : false,
      );
    else reset();
  }
  function confirm() {
    if (!plan || !review?.confirmable || !ref || submitted || busy) return;
    const p = plan;
    setSubmitted(true);
    void call("confirm", ref, (raw) => {
      const result = parseMovieGroupOutcome(raw, p, ref);
      if (result) {
        setOutcomes(result);
        return true;
      }
      if (rec(raw) && raw.state === "not-submitted") {
        setSubmitted(false);
        setReview(null);
        setPlan(null);
        return false;
      }
      return false;
    });
  }
  function receipts() {
    if (!plan || !ref || !submitted) return;
    const p = plan;
    void call("receipts", { batchRef: ref.batchRef, plan: p }, (raw) => {
      const result = parseMovieGroupReceipts(raw, p, ref, outcomes);
      if (!result) return false;
      setOutcomes(result);
      return true;
    });
  }
  if (eligible.length < 2) return null;
  return (
    <section className="business-native-monitor" aria-label={l.heading}>
      <Button
        disabled={busy || submitted || !!review}
        onClick={() => setOpen(!open)}
      >
        {l.heading}
      </Button>
      {open && (
        <>
          <p>{l.note}</p>
          <fieldset
            className="business-monitor-group-selection"
            disabled={busy || !!review || submitted}
          >
            <legend>
              {l.select}: {selected.length}/10
            </legend>
            {eligible.map((r) => (
              <label key={r.nativeId}>
                <input
                  type="checkbox"
                  checked={selected.includes(r.nativeId)}
                  disabled={
                    !selected.includes(r.nativeId) && selected.length >= 10
                  }
                  onChange={() =>
                    setSelected((v) =>
                      v.includes(r.nativeId)
                        ? v.filter((id) => id !== r.nativeId)
                        : [...v, r.nativeId],
                    )
                  }
                />
                {r.title} · {value(r.monitored)}
              </label>
            ))}
            <Button
              disabled={selected.length < 2}
              onClick={() => prepare(true)}
            >
              {l.enable}
            </Button>
            <Button
              disabled={selected.length < 2}
              onClick={() => prepare(false)}
            >
              {l.disable}
            </Button>
          </fieldset>
          {review && !submitted && (
            <section aria-label={l.review}>
              <h4>{l.review}</h4>
              <ul>
                {review.entries.map((e) => (
                  <li key={e.nativeMovieId}>
                    {name(e.nativeMovieId)} · {label(e.outcome)}
                    {e.outcome === "ready" && typeof e.before === "boolean" && (
                      <span>
                        {" "}
                        · {l.before}: {value(e.before)} · {l.after}:{" "}
                        {value(e.monitored)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p>{l.future}</p>
              <Button disabled={busy || !review.confirmable} onClick={confirm}>
                {l.confirm}
              </Button>
              <Button disabled={busy} onClick={cancel}>
                {l.cancel}
              </Button>
            </section>
          )}
          {busy && <p role="status">{l.busy}</p>}
          {error && <p role="alert">{l.error}</p>}
          {submitted && (
            <section aria-label={l.result}>
              <h4>{l.result}</h4>
              {outcomes ? (
                <ul>
                  {outcomes.map((e) => (
                    <li key={e.operationId}>
                      {name(e.nativeMovieId)} · {label(e.outcome)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p role="status">{l.unknown}</p>
              )}
              <Button disabled={busy} onClick={receipts}>
                {l.receipt}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setSubmitted(false);
                  setReview(null);
                  setPlan(null);
                  setOutcomes(null);
                  setSelected([]);
                  setError(false);
                }}
              >
                {l.done}
              </Button>
            </section>
          )}
        </>
      )}
    </section>
  );
}
