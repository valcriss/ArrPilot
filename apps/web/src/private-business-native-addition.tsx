import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type {
  BusinessContext,
  BusinessSource,
} from "./private-business-context";
import type { Locale } from "./i18n";
import type {
  MetadataSelection,
  MetadataPreparation,
} from "./private-business-metadata-contract";

type Prepared = Extract<MetadataPreparation, { state: "prepared" }>;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
    v,
  );
const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
type Availability = {
  available: boolean;
  canManage: boolean;
  enabled: boolean;
  writeHeld: boolean;
};
type NativeReview = {
  proof: string;
  title: string;
  year: number | null;
  settings: Prepared["plan"];
};
type Receipt = {
  operationId: string;
  state: string;
  reason: string;
  searchRequested: boolean;
  nativeId: number | null;
};
export function parseNativeAdditionAvailability(
  raw: unknown,
  source: BusinessSource,
): Availability | null {
  if (
    !record(raw) ||
    raw.state !== "native-addition-availability" ||
    raw.source !== source.id ||
    raw.kind !== (source.kind === "radarr" ? "movie" : "series") ||
    typeof raw.available !== "boolean" ||
    typeof raw.canManage !== "boolean" ||
    typeof raw.enabled !== "boolean" ||
    typeof raw.writeHeld !== "boolean" ||
    (raw.available && (!raw.enabled || raw.writeHeld))
  )
    return null;
  return {
    available: raw.available,
    canManage: raw.canManage,
    enabled: raw.enabled,
    writeHeld: raw.writeHeld,
  };
}
const sameRef = (raw: unknown, expected: { id: number; label: string }) =>
  record(raw) &&
  Object.keys(raw).length === 2 &&
  raw.id === expected.id &&
  raw.label === expected.label;
export function parseNativeAdditionReview(
  raw: unknown,
  source: BusinessSource,
  prepared: Prepared,
  selection: MetadataSelection,
): NativeReview | null {
  const film = source.kind === "radarr",
    kind = film ? "movie" : "series";
  if (
    !record(raw) ||
    raw.state !== kind + "-addition-review" ||
    raw.source !== source.id ||
    raw[film ? "tmdbId" : "tvdbId"] !== prepared.id ||
    raw.authorization !== "confirmation-required" ||
    raw.expiresInMs !== 120000 ||
    !uuid(raw.proof) ||
    !record(raw.settings)
  )
    return null;
  const media = raw[kind],
    s = raw.settings,
    plan = prepared.plan;
  if (
    !record(media) ||
    media.title !== prepared.title ||
    media.year !== prepared.year ||
    !sameRef(s.profile, plan.profile) ||
    !sameRef(s.folder, plan.folder) ||
    !Array.isArray(s.tags) ||
    s.tags.length !== plan.tags.length ||
    !plan.tags.every(
      (tag) =>
        s.tags instanceof Array &&
        s.tags.filter((t) => sameRef(t, tag)).length === 1,
    ) ||
    s.mode !== plan.mode ||
    s.monitored !== plan.monitored ||
    s.searchRequested !== plan.search
  )
    return null;
  if (film) {
    if (
      !("minimumAvailability" in selection) ||
      s.minimumAvailability !== selection.minimumAvailability ||
      s.minimumAvailability !== plan.minimumAvailability
    )
      return null;
  } else {
    if (
      !("seriesType" in selection) ||
      selection.mode !== "unmonitored" ||
      selection.seasonSelection.kind !== "none" ||
      selection.includeSpecials ||
      selection.futureSeasons ||
      s.seriesType !== selection.seriesType ||
      s.seasonFolder !== selection.seasonFolder ||
      s.futureSeasons !== false ||
      s.monitored !== false ||
      s.searchRequested !== false ||
      !Array.isArray(s.seasons) ||
      !prepared.seasons ||
      s.seasons.length !== prepared.seasons.length ||
      !prepared.seasons.every(
        (n) =>
          s.seasons instanceof Array &&
          s.seasons.filter(
            (row) =>
              record(row) && row.seasonNumber === n && row.monitored === false,
          ).length === 1,
      )
    )
      return null;
  }
  return {
    proof: raw.proof,
    title: prepared.title,
    year: prepared.year,
    settings: plan,
  };
}
export function parseNativeAdditionReceipt(
  raw: unknown,
  source: BusinessSource,
  id: number,
  operationId: string,
): Receipt | null {
  if (!record(raw)) return null;
  const film = source.kind === "radarr",
    kind = film ? "movie" : "series";
  const receipt =
    raw.state === kind + "-addition-receipt"
      ? raw.receipt
      : raw.state === "journal-result" &&
          record(raw.result) &&
          ["recorded", "replayed"].includes(String(raw.result.state))
        ? raw.result.receipt
        : null;
  if (
    !record(receipt) ||
    receipt.operationId !== operationId ||
    receipt.source !== source.id ||
    receipt[film ? "tmdbId" : "tvdbId"] !== id ||
    receipt.download !== "not-verified" ||
    ![
      "reserved",
      "dispatching",
      "accepted",
      "outcome-unknown",
      "registration-observed",
      "refused",
    ].includes(String(receipt.state)) ||
    ![
      "confirmed",
      "claimed",
      "dispatch-admitted",
      "native-accepted",
      "transport-unknown",
      "restored-uncertain",
      "restart-uncertain",
      "authorization-changed",
      "registration-observed",
      "revoked-before-dispatch",
      "duplicate-before-dispatch",
      "preflight-refused",
    ].includes(String(receipt.reason)) ||
    typeof receipt.searchRequested !== "boolean"
  )
    return null;
  const nativeId = receipt[film ? "nativeMovieId" : "nativeSeriesId"];
  if (
    !(nativeId === null || positive(nativeId)) ||
    ["accepted", "registration-observed"].includes(String(receipt.state)) !==
      (nativeId !== null) ||
    (receipt.searchRequested && receipt.state !== "accepted") ||
    (!film && receipt.searchRequested)
  )
    return null;
  return {
    operationId,
    state: String(receipt.state),
    reason: String(receipt.reason),
    searchRequested: receipt.searchRequested,
    nativeId,
  };
}
const texts = {
  fr: {
    heading: "Ajout natif explicite",
    check: "Vérifier l’autorisation d’ajout",
    notEnabled: "Ajout non autorisé pour cette instance et ce compte.",
    blocked:
      "Cette version ne qualifie que l’ajout de séries sans surveillance, sans saisons futures ni recherche. Le plan actuel reste consultatif.",
    held: "Écritures suspendues : aucune opération possible.",
    accessReview: "Préparer l’autorisation d’ajout",
    revokeReview: "Préparer la révocation de l’autorisation",
    enableConfirm: "Confirmer l’autorisation locale",
    revokeConfirm: "Confirmer la révocation locale",
    accessWarning:
      "Ceci change uniquement le droit d’ajout dans ArrPilot, sans opération native. L’activation exige une connexion administrateur récente avec MFA.",
    prepare: "Préparer la confirmation d’ajout",
    confirm: "Confirmer l’ajout dans Arr",
    review: "Confirmation requise",
    expire:
      "Preuve valable deux minutes. Le choix reste exact et les droits seront relus.",
    cancel: "Annuler la préparation",
    error: "Opération non confirmée ou réponse indisponible.",
    unknown:
      "Résultat incertain : ne pas soumettre à nouveau. Consulter le reçu.",
    receipt: "Consulter le reçu",
    operationReference: "Référence de l’opération",
    fresh: "Reprendre avec une nouvelle préparation",
    reconcile: "Observer l’inscription (sans renvoyer)",
    accepted: "Ajout accepté par Arr",
    registered: "Inscription observée, causalité non prouvée",
    refused: "Ajout refusé",
    pending: "Commande réservée ou en cours",
    search: "Recherche demandée",
    notVerified: "Téléchargement et fichier physique non vérifiés.",
    yes: "Oui",
    no: "Non",
    profile: "Profil",
    folder: "Dossier",
    tags: "Tags",
    mode: "Mode",
    monitor: "Surveillance",
    future: "Surveillance future",
    availability: "Disponibilité minimale",
    seriesType: "Type de série",
    seasonFolder: "Dossiers par saison",
    seasons: "Saisons surveillées",
  },
  en: {
    heading: "Explicit native addition",
    check: "Check addition authorization",
    notEnabled: "Addition not authorized for this instance and account.",
    blocked:
      "This version qualifies only unmonitored series addition, with no future seasons or search. The current plan remains consultative.",
    held: "Writes held: no operation possible.",
    accessReview: "Prepare addition approval",
    revokeReview: "Prepare approval revocation",
    enableConfirm: "Confirm local approval",
    revokeConfirm: "Confirm local revocation",
    accessWarning:
      "This changes only the addition permission in ArrPilot, without a native operation. Enabling requires a recent administrator MFA sign-in.",
    prepare: "Prepare addition confirmation",
    confirm: "Confirm addition in Arr",
    review: "Confirmation required",
    expire:
      "Proof expires after two minutes. Exact selection and permissions will be checked again.",
    cancel: "Cancel preparation",
    error: "Operation not confirmed or response unavailable.",
    unknown: "Uncertain outcome: do not submit again. Read the receipt.",
    receipt: "Read receipt",
    operationReference: "Operation reference",
    fresh: "Start a fresh preparation",
    reconcile: "Observe registration (without resending)",
    accepted: "Addition accepted by Arr",
    registered: "Registration observed, causality unproven",
    refused: "Addition refused",
    pending: "Command reserved or dispatching",
    search: "Search requested",
    notVerified: "Download and physical file not verified.",
    yes: "Yes",
    no: "No",
    profile: "Profile",
    folder: "Folder",
    tags: "Tags",
    mode: "Mode",
    monitor: "Monitored",
    future: "Future monitoring",
    availability: "Minimum availability",
    seriesType: "Series type",
    seasonFolder: "Season folders",
    seasons: "Monitored seasons",
  },
} as const;
/** Deliberately imperative event-driven requests. The native confirmation is
 * never dispatched by a React effect, repeated automatically or retried on
 * transport failure. Aborting does not prove that a command was not sent. */
export function NativeAddition({
  context,
  source,
  prepared,
  selection,
  locale,
  beginRead,
  onDenied,
}: {
  context: BusinessContext;
  source: BusinessSource;
  prepared: Prepared;
  selection: MetadataSelection;
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
}) {
  const l = texts[locale === "fr" ? "fr" : "en"],
    film = source.kind === "radarr",
    kind = film ? "movie" : "series";
  const qualified =
    film ||
    ("seriesType" in selection &&
      selection.mode === "unmonitored" &&
      selection.seasonSelection.kind === "none" &&
      !selection.includeSpecials &&
      !selection.futureSeasons);
  const [availability, setAvailability] = useState<Availability | null>(null),
    [access, setAccess] = useState<{ enable: boolean; proof: string } | null>(
      null,
    );
  const [review, setReview] = useState<NativeReview | null>(null),
    [operation, setOperation] = useState<string | null>(null),
    [receipt, setReceipt] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  async function request(
    action: string,
    params: Record<string, unknown>,
    apply: (raw: unknown) => boolean,
    mutation = false,
  ) {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    const finish = beginRead();
    setBusy(true);
    setError(false);
    try {
      const r = await fetch("/api/v1/local/active-arr-connections", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: abort.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": context.csrf,
        },
        body: JSON.stringify({
          action: kind + "-addition-" + action,
          draftId: source.id,
          ...params,
        }),
      });
      if (abort.signal.aborted) return;
      if (r.status === 401) {
        if (mutation) setUncertain(true);
        window.location.replace("/login");
        return;
      }
      if (r.status === 403 || r.status === 404) {
        if (mutation) setUncertain(true);
        else onDenied();
        return;
      }
      const raw: unknown = r.ok ? await r.json() : null;
      if (abort.signal.aborted) return;
      if (!apply(raw)) {
        setError(true);
        if (mutation) setUncertain(true);
      }
    } catch {
      if (!abort.signal.aborted) {
        setError(true);
        if (mutation) setUncertain(true);
      }
    } finally {
      if (controller.current === abort) controller.current = null;
      finish();
      if (!abort.signal.aborted) setBusy(false);
    }
  }
  function check() {
    setAccess(null);
    setReview(null);
    void request("availability", {}, (raw) => {
      const parsed = parseNativeAdditionAvailability(raw, source);
      setAvailability(parsed);
      return parsed !== null;
    });
  }
  function prepareAccess(enable: boolean) {
    setReview(null);
    setAccess(null);
    void request("access-prepare", { enable }, (raw) => {
      if (
        !record(raw) ||
        raw.state !== kind + "-addition-access-preview" ||
        raw.enable !== enable ||
        raw.expiresInMs !== 120000 ||
        !uuid(raw.proof) ||
        raw.effect !==
          (enable
            ? film
              ? "allow-explicit-movie-addition-only"
              : "allow-explicit-unmonitored-series-addition-only"
            : film
              ? "revoke-movie-addition-no-native-removal"
              : "revoke-series-addition-no-native-removal")
      )
        return false;
      setAccess({ enable, proof: raw.proof });
      return true;
    });
  }
  function confirmAccess() {
    if (!access || busy) return;
    const value = access;
    setAccess(null);
    setAvailability(null);
    void request(
      "access-confirm",
      value,
      (raw) =>
        record(raw) &&
        raw.state === kind + "-addition-access-changed" &&
        raw.enabled === value.enable,
    );
  }
  function prepare() {
    if (!qualified || !availability?.available || busy || operation) return;
    setReview(null);
    void request(
      "prepare",
      {
        query: {
          source: source.id,
          [film ? "tmdbId" : "tvdbId"]: prepared.id,
          selection,
        },
      },
      (raw) => {
        const parsed = parseNativeAdditionReview(
          raw,
          source,
          prepared,
          selection,
        );
        setReview(parsed);
        return parsed !== null;
      },
    );
  }
  function confirm() {
    if (!review || busy || operation) return;
    const proof = review.proof;
    setReview(null);
    setOperation(proof);
    setUncertain(false);
    void request(
      "confirm",
      { query: { source: source.id, proof } },
      (raw) => {
        const r = parseNativeAdditionReceipt(raw, source, prepared.id, proof);
        if (r) {
          setReceipt(r);
          setUncertain(
            r.state === "outcome-unknown" ||
              r.state === "dispatching" ||
              r.state === "reserved",
          );
          return true;
        }
        if (record(raw) && raw.state === "not-submitted") {
          setError(true);
          setOperation(null);
          return true;
        }
        return false;
      },
      true,
    );
  }
  function read(reconcile = false) {
    if (!operation || busy) return;
    const proof = operation;
    void request(
      reconcile ? "reconcile" : "receipt",
      { query: { source: source.id, operationId: proof } },
      (raw) => {
        const r = parseNativeAdditionReceipt(raw, source, prepared.id, proof);
        if (!r) return false;
        setReceipt(r);
        setUncertain(
          ["outcome-unknown", "dispatching", "reserved"].includes(r.state),
        );
        return true;
      },
    );
  }
  return (
    <section className="business-native-addition" aria-label={l.heading}>
      <h4>{l.heading}</h4>
      {!qualified && <p role="status">{l.blocked}</p>}
      {qualified && !operation && (
        <Button disabled={busy} onClick={check}>
          {l.check}
        </Button>
      )}
      {qualified && availability && !operation && (
        <>
          {availability.writeHeld ? (
            <p role="status">{l.held}</p>
          ) : !availability.available ? (
            <p role="status">{l.notEnabled}</p>
          ) : null}
          {availability.canManage && !availability.writeHeld && !review && (
            <Button
              disabled={busy}
              onClick={() => prepareAccess(!availability.enabled)}
            >
              {availability.enabled ? l.revokeReview : l.accessReview}
            </Button>
          )}
          {access && (
            <div role="status">
              <p>{l.accessWarning}</p>
              <Button disabled={busy} onClick={confirmAccess}>
                {access.enable ? l.enableConfirm : l.revokeConfirm}
              </Button>
              <Button disabled={busy} onClick={() => setAccess(null)}>
                {l.cancel}
              </Button>
            </div>
          )}
          {availability.available && !review && !access && (
            <Button disabled={busy} onClick={prepare}>
              {l.prepare}
            </Button>
          )}
        </>
      )}
      {review && (
        <div>
          <h4>
            {l.review}: {review.title} {review.year ?? ""}
          </h4>
          <p>
            {l.profile}: {review.settings.profile.label} · {l.folder}:{" "}
            {review.settings.folder.label} · {l.tags}:{" "}
            {review.settings.tags.map((t) => t.label).join(", ") || l.no}
          </p>
          <p>
            {l.mode}: {review.settings.mode} · {l.monitor}:{" "}
            {review.settings.monitored ? l.yes : l.no} · {l.search}:{" "}
            {review.settings.search ? l.yes : l.no} · {l.future}:{" "}
            {review.settings.future ? l.yes : l.no}
          </p>
          {review.settings.minimumAvailability !== undefined && (
            <p>
              {l.availability}: {review.settings.minimumAvailability}
            </p>
          )}
          {review.settings.seriesType !== undefined && (
            <p>
              {l.seriesType}: {review.settings.seriesType} · {l.seasonFolder}:{" "}
              {review.settings.seasonFolder ? l.yes : l.no} · {l.seasons}:{" "}
              {l.no}
            </p>
          )}
          <p>{l.expire}</p>
          <Button disabled={busy} onClick={confirm}>
            {l.confirm}
          </Button>
          <Button disabled={busy} onClick={() => setReview(null)}>
            {l.cancel}
          </Button>
        </div>
      )}
      {busy && <p role="status">…</p>}
      {error && <p role="alert">{l.error}</p>}
      {uncertain && <p role="alert">{l.unknown}</p>}
      {receipt && (
        <div role="status">
          <p>
            {receipt.state === "accepted"
              ? l.accepted
              : receipt.state === "registration-observed"
                ? l.registered
                : receipt.state === "refused"
                  ? l.refused
                  : receipt.state === "outcome-unknown"
                    ? l.unknown
                    : l.pending}{" "}
            · {receipt.nativeId ?? ""}
          </p>
          <p>
            {l.search}: {receipt.searchRequested ? l.yes : l.no} ·{" "}
            {l.notVerified}
          </p>
        </div>
      )}
      {operation && (
        <>
          <p>
            {l.operationReference}: <code>{operation}</code>
          </p>
          {receipt?.state === "refused" && (
            <Button
              disabled={busy}
              onClick={() => {
                setOperation(null);
                setReceipt(null);
                setUncertain(false);
                setReview(null);
              }}
            >
              {l.fresh}
            </Button>
          )}
          <Button disabled={busy} onClick={() => read()}>
            {l.receipt}
          </Button>
          {receipt?.state === "outcome-unknown" && (
            <Button disabled={busy} onClick={() => read(true)}>
              {l.reconcile}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
