import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type {
  BusinessContext,
  BusinessSource,
} from "./private-business-context";
import type { Locale } from "./i18n";
import {
  monitorQuery,
  parseMonitorInspection,
  parseGroupEpisodeReview,
  parseMonitorReceipt,
  parseMonitorReview,
  type MonitorIdentity,
  type Inspection,
  type MonitorReview,
  type MonitorReceipt,
  type Position,
} from "./private-business-monitor-contract";

const copy = {
  fr: {
    heading: "Surveillance exacte",
    note: "Modifier uniquement la surveillance sélectionnée. Aucun téléchargement, recherche immédiate ou modification des autres paramètres.",
    check: "Vérifier l’autorisation",
    enable: "Préparer l’autorisation",
    disable: "Préparer le retrait de l’autorisation",
    allow: "Confirmer l’autorisation locale",
    cancel: "Annuler",
    grantNotice:
      "Ce droit est indépendant et n’exécute aucun changement dans Arr.",
    enabled: "Autorisation active",
    notEnabled: "Autorisation non active",
    held: "Écritures suspendues",
    inspect: "Vérifier la surveillance actuelle",
    inspectError:
      "Observation ou autorisation indisponible. Demandez l’accès à l’administrateur si nécessaire.",
    configured: "Surveillance configurée",
    effective: "Surveillance effective",
    yes: "Oui",
    no: "Non",
    unknown: "Non vérifiée",
    series: "Surveillance globale de la série",
    seriesOff:
      "La série est désactivée : le suivi d’un épisode ne la réactivera pas.",
    seasonUnknown:
      "État de la saison non confirmé ; le drapeau configuré ne prouve pas une surveillance effective.",
    position: "Épisode exact",
    choose: "Sélectionner un épisode",
    group: "Sélection groupée d’épisodes",
    groupHint:
      "Sélectionnez 2 à 10 épisodes exacts de cette série. Les autres épisodes, la série globale et les saisons ne changent pas.",
    groupCount: "Épisodes sélectionnés",
    groupStart: "Préparer l’activation groupée",
    groupStop: "Préparer l’arrêt groupé",
    special: "Épisode spécial",
    start: "Préparer la mise sous surveillance",
    stop: "Préparer l’arrêt de la surveillance",
    review: "Confirmation requise",
    before: "Avant",
    after: "Après",
    future:
      "La surveillance peut permettre de futures recherches automatiques d’Arr ; aucune recherche immédiate.",
    submit: "Confirmer la modification dans Arr",
    busy: "Vérification en cours…",
    error: "Opération non vérifiée. Ne renvoyez pas une opération incertaine.",
    already: "Aucun changement nécessaire",
    receipt: "Consulter le reçu",
    observe: "Observer le changement sans renvoyer",
    ref: "Référence de l’opération",
    reported: "Changement signalé par Arr (pas de preuve de transfert)",
    observed: "Changement observé (pas de preuve causale)",
    pending: "Résultat en attente ou incertain",
    refused: "Modification refusée",
    fresh: "Reprendre après un refus explicite",
  },
  en: {
    heading: "Exact monitoring",
    note: "Change only the selected monitoring flag. No download, immediate search or other settings change.",
    check: "Check authorization",
    enable: "Prepare authorization",
    disable: "Prepare authorization removal",
    allow: "Confirm local authorization",
    cancel: "Cancel",
    grantNotice: "This independent permission does not change anything in Arr.",
    enabled: "Authorization active",
    notEnabled: "Authorization inactive",
    held: "Writes held",
    inspect: "Check current monitoring",
    inspectError:
      "Observation or authorization unavailable. Ask the administrator for access if necessary.",
    configured: "Configured monitoring",
    effective: "Effective monitoring",
    yes: "Yes",
    no: "No",
    unknown: "Unverified",
    series: "Global series monitoring",
    seriesOff:
      "The series is disabled: monitoring an episode will not reactivate it.",
    seasonUnknown:
      "Season status is not confirmed; the configured flag is not proof of effective monitoring.",
    position: "Exact episode",
    choose: "Select an episode",
    group: "Select multiple episodes",
    groupHint:
      "Select 2–10 exact episodes of this series. Other episodes, the series flag and seasons stay unchanged.",
    groupCount: "Selected episodes",
    groupStart: "Prepare group activation",
    groupStop: "Prepare group removal",
    special: "Special episode",
    start: "Prepare monitoring activation",
    stop: "Prepare monitoring removal",
    review: "Confirmation required",
    before: "Before",
    after: "After",
    future:
      "Monitoring may enable future automatic Arr searches; no immediate search.",
    submit: "Confirm the change in Arr",
    busy: "Checking…",
    error: "Operation not verified. Do not resend an uncertain operation.",
    already: "No change needed",
    receipt: "Read receipt",
    observe: "Observe the change without resending",
    ref: "Operation reference",
    reported: "Change reported by Arr (not proof of transfer)",
    observed: "Change observed (not causal proof)",
    pending: "Pending or uncertain outcome",
    refused: "Change refused",
    fresh: "Start again after explicit refusal",
  },
} as const;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const key = (p: Position) => p.seasonNumber + ":" + p.episodeNumber;
export function BusinessMonitor({
  context,
  source,
  kind,
  nativeId,
  canonicalId,
  title,
  locale,
  beginRead,
  onDenied,
}: {
  context: BusinessContext;
  source: BusinessSource;
  kind: "film" | "series";
  nativeId: number;
  canonicalId: number;
  title: string;
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
}) {
  const l = copy[locale],
    prefix = kind === "film" ? "movie" : "episode",
    i: MonitorIdentity = { source: source.id, kind, nativeId, canonicalId };
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState<{ enabled: boolean; held: boolean } | null>(
      null,
    ),
    [access, setAccess] = useState<{ enable: boolean; proof: string } | null>(
      null,
    ),
    [inspection, setInspection] = useState<Inspection | null>(null),
    [selected, setSelected] = useState(""),
    [groupOpen, setGroupOpen] = useState(false),
    [groupIds, setGroupIds] = useState<string[]>([]),
    [review, setReview] = useState<MonitorReview | null>(null),
    [operation, setOperation] = useState<MonitorReview | null>(null),
    [receipt, setReceipt] = useState<MonitorReceipt | null>(null),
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
  async function request(
    action: string,
    params: Record<string, unknown>,
    apply: (raw: unknown) => boolean,
  ) {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(false);
    setUnchanged(false);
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
          action: prefix + "-monitoring-" + action,
          draftId: source.id,
          ...params,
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
      if (c.signal.aborted) return;
      if (record(raw) && raw.state === "denied") {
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
        !record(raw) ||
        raw.state !== prefix + "-monitoring-access-status" ||
        typeof raw.enabled !== "boolean" ||
        typeof raw.writeHeld !== "boolean" ||
        raw.nativeQualified !== true
      )
        return false;
      setStatus({ enabled: raw.enabled, held: raw.writeHeld });
      return true;
    });
  }
  function prepareAccess(enable: boolean) {
    setAccess(null);
    setInspection(null);
    setReview(null);
    void request("access-prepare", { enable }, (raw) => {
      if (
        !record(raw) ||
        raw.state !== prefix + "-monitoring-access-preview" ||
        raw.enable !== enable ||
        raw.expiresInMs !== 120000 ||
        !uuid(raw.proof) ||
        raw.effect !==
          (enable
            ? "allow-explicit-exact-" + prefix + "-monitoring-only"
            : "revoke-" + prefix + "-monitoring-no-native-change")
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
        record(raw) &&
        raw.state === prefix + "-monitoring-access-changed" &&
        raw.enabled === a.enable,
    );
  }
  function inspect() {
    setInspection(null);
    setSelected("");
    setGroupIds([]);
    setGroupOpen(false);
    setReview(null);
    void request("inspect", { query: monitorQuery(i) }, (raw) => {
      const x = parseMonitorInspection(raw, i);
      if (!x) return false;
      setInspection(x);
      return true;
    });
  }
  const episode =
    inspection?.kind === "series"
      ? inspection.episodes.find((e) => key(e.position) === selected)
      : undefined;
  const before =
    inspection?.kind === "film" ? inspection.monitored : episode?.monitored;
  function prepare(after: boolean) {
    if (before === undefined || before === after || operation || !inspection)
      return;
    const p = episode?.position ?? null;
    setReview(null);
    const query =
      kind === "film"
        ? { ...monitorQuery(i), monitored: after }
        : p
          ? {
              ...monitorQuery(i),
              operation: after ? "add-only" : "remove-only",
              includeSpecials: p.seasonNumber === 0,
              positions: [p],
            }
          : null;
    if (!query) return;
    void request("prepare", { query }, (raw) => {
      if (record(raw) && raw.state === "already-configured") {
        setUnchanged(true);
        setInspection(null);
        return true;
      }
      const parsed = parseMonitorReview(raw, i, before, after, p);
      setReview(parsed);
      return parsed !== null;
    });
  }
  const selectedGroup =
    inspection?.kind === "series"
      ? inspection.episodes.filter((e) => groupIds.includes(key(e.position)))
      : [];
  function prepareGroup(after: boolean) {
    if (
      !context.capabilities.nativeGroupMonitoring ||
      operation ||
      review ||
      selectedGroup.length < 2 ||
      selectedGroup.length > 10 ||
      !selectedGroup.some((e) => e.monitored !== after)
    )
      return;
    void request(
      "prepare",
      {
        query: {
          ...monitorQuery(i),
          operation: after ? "add-only" : "remove-only",
          includeSpecials: selectedGroup.some(
            (e) => e.position.seasonNumber === 0,
          ),
          positions: selectedGroup.map((e) => e.position),
        },
      },
      (raw) => {
        if (record(raw) && raw.state === "already-configured") {
          setUnchanged(true);
          setInspection(null);
          return true;
        }
        const parsed = parseGroupEpisodeReview(raw, i, selectedGroup, after);
        setReview(parsed);
        return parsed !== null;
      },
    );
  }
  function confirm() {
    if (!review || operation) return;
    const r = review;
    setReview(null);
    setOperation(r);
    setReceipt(null);
    setInspection(null);
    void request(
      "confirm",
      { query: { source: source.id, proof: r.proof } },
      (raw) => {
        const parsed = parseMonitorReceipt(raw, i, r);
        if (parsed) {
          setReceipt(parsed);
          return true;
        }
        if (record(raw) && raw.state === "not-submitted") {
          setOperation(null);
          setError(true);
          return true;
        }
        return false;
      },
    );
  }
  function read(observe = false) {
    if (!operation) return;
    const r = operation;
    void request(
      observe ? "reconcile" : "receipt",
      { query: { source: source.id, operationId: r.proof } },
      (raw) => {
        const parsed = parseMonitorReceipt(raw, i, r);
        if (!parsed) return false;
        setReceipt(parsed);
        return true;
      },
    );
  }
  const both = (value: boolean) => (value ? l.yes : l.no);
  const done =
    receipt?.state === "reported" ||
    receipt?.state === "change-observed" ||
    receipt?.state === "refused";
  return (
    <section
      className="business-native-monitor"
      aria-label={l.heading + ": " + title}
    >
      <Button
        disabled={busy || (!!operation && !done)}
        onClick={() => setOpen(!open)}
      >
        {l.heading}
      </Button>
      {open && (
        <>
          <p>{l.note}</p>
          {context.capabilities.administrator && (
            <>
              <Button disabled={busy || !!operation} onClick={check}>
                {l.check}
              </Button>
              {status && (
                <>
                  <p role="status">
                    {status.held
                      ? l.held
                      : status.enabled
                        ? l.enabled
                        : l.notEnabled}
                  </p>
                  <Button
                    disabled={
                      busy || (!status.enabled && status.held) || !!operation
                    }
                    onClick={() => prepareAccess(!status.enabled)}
                  >
                    {status.enabled ? l.disable : l.enable}
                  </Button>
                </>
              )}
              {access && (
                <div>
                  <p>{l.grantNotice}</p>
                  <Button disabled={busy} onClick={confirmAccess}>
                    {l.allow}
                  </Button>
                  <Button disabled={busy} onClick={() => setAccess(null)}>
                    {l.cancel}
                  </Button>
                </div>
              )}
            </>
          )}
          <Button disabled={busy || !!operation} onClick={inspect}>
            {l.inspect}
          </Button>
          {inspection?.kind === "film" && (
            <p>
              {l.configured}: {both(inspection.monitored)} · {l.effective}:{" "}
              {both(inspection.monitored)}
            </p>
          )}
          {inspection?.kind === "series" && (
            <>
              <p>
                {l.series}: {both(inspection.seriesMonitored)}
              </p>
              {!inspection.seriesMonitored ? (
                <p className="notice">{l.seriesOff}</p>
              ) : (
                <p>{l.seasonUnknown}</p>
              )}
              {context.capabilities.nativeGroupMonitoring && (
                <Button
                  disabled={busy || !!review || !!operation}
                  onClick={() => {
                    setGroupOpen(!groupOpen);
                    setSelected("");
                    setGroupIds([]);
                  }}
                >
                  {l.group}
                </Button>
              )}
              {groupOpen ? (
                <fieldset
                  className="business-monitor-group-selection"
                  disabled={busy || !!review || !!operation}
                >
                  <legend>{l.group}</legend>
                  <p>{l.groupHint}</p>
                  <p role="status">
                    {l.groupCount}: {groupIds.length}/10
                  </p>
                  {inspection.episodes.map((e) => {
                    const id = key(e.position);
                    return (
                      <label key={id}>
                        <input
                          type="checkbox"
                          checked={groupIds.includes(id)}
                          disabled={
                            !groupIds.includes(id) && groupIds.length >= 10
                          }
                          onChange={() =>
                            setGroupIds((v) =>
                              v.includes(id)
                                ? v.filter((x) => x !== id)
                                : [...v, id],
                            )
                          }
                        />
                        {e.position.seasonNumber === 0
                          ? l.special
                          : "S" + e.position.seasonNumber + " E"}
                        {e.position.episodeNumber} · {l.configured}:{" "}
                        {both(e.monitored)}
                      </label>
                    );
                  })}
                  <Button
                    disabled={
                      selectedGroup.length < 2 ||
                      !selectedGroup.some((e) => !e.monitored)
                    }
                    onClick={() => prepareGroup(true)}
                  >
                    {l.groupStart}
                  </Button>
                  <Button
                    disabled={
                      selectedGroup.length < 2 ||
                      !selectedGroup.some((e) => e.monitored)
                    }
                    onClick={() => prepareGroup(false)}
                  >
                    {l.groupStop}
                  </Button>
                </fieldset>
              ) : (
                <label>
                  {l.position}
                  <select
                    value={selected}
                    disabled={busy || !!review}
                    onChange={(e) => {
                      setSelected(e.target.value);
                      setReview(null);
                    }}
                  >
                    <option value="">{l.choose}</option>
                    {inspection.episodes.map((e) => (
                      <option key={key(e.position)} value={key(e.position)}>
                        {e.position.seasonNumber === 0
                          ? l.special + " "
                          : "S" + e.position.seasonNumber + " E"}
                        {e.position.episodeNumber}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!groupOpen && episode && (
                <p>
                  {l.configured}: {both(episode.monitored)} · {l.effective}:{" "}
                  {!episode.monitored || !inspection.seriesMonitored
                    ? l.no
                    : l.unknown}
                </p>
              )}
            </>
          )}
          {!groupOpen && before !== undefined && !review && !operation && (
            <Button disabled={busy} onClick={() => prepare(!before)}>
              {before ? l.stop : l.start}
            </Button>
          )}
          {review && (
            <section aria-label={l.review}>
              <h5>{l.review}</h5>
              {review.position && (
                <p>
                  S{review.position.seasonNumber} E
                  {review.position.episodeNumber}
                </p>
              )}
              {review.episodes ? (
                <ul>
                  {review.episodes.map((e) => (
                    <li key={key(e.position)}>
                      S{e.position.seasonNumber} E{e.position.episodeNumber} ·{" "}
                      {l.before}: {both(e.monitored)} · {l.after}:{" "}
                      {both(review.after)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  {l.before}: {both(review.before)} · {l.after}:{" "}
                  {both(review.after)}
                </p>
              )}
              {review.after && <p>{l.future}</p>}
              <Button disabled={busy} onClick={confirm}>
                {l.submit}
              </Button>
              <Button disabled={busy} onClick={() => setReview(null)}>
                {l.cancel}
              </Button>
            </section>
          )}
          {busy && <p role="status">{l.busy}</p>}
          {unchanged && <p role="status">{l.already}</p>}
          {error && <p role="alert">{operation ? l.error : l.inspectError}</p>}
          {operation && (
            <>
              <p>
                {l.ref}: <code>{operation.proof}</code>
              </p>
              <p role="status">
                {receipt?.state === "reported"
                  ? l.reported
                  : receipt?.state === "change-observed"
                    ? l.observed
                    : receipt?.state === "refused"
                      ? l.refused
                      : l.pending}
              </p>
              <Button disabled={busy} onClick={() => read()}>
                {l.receipt}
              </Button>
              {(!receipt ||
                receipt.state === "reported" ||
                receipt.state === "outcome-unknown") && (
                <Button disabled={busy} onClick={() => read(true)}>
                  {l.observe}
                </Button>
              )}
              {done && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    setOperation(null);
                    setReceipt(null);
                    setReview(null);
                    setInspection(null);
                  }}
                >
                  {receipt?.state === "refused" ? l.fresh : l.inspect}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
