import { useEffect, useRef, useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import type { BusinessContext } from "./private-business-context";
import type { Locale } from "./i18n";
import {
  parseWantedPage,
  parseSearchReceipt,
  type WantedPage,
  type WantedQuery,
  type WantedTarget,
} from "./private-business-wanted-contract";

const copy = {
  fr: {
    heading: "Contenus manquants et qualité",
    note: "Observation déclarée par l’instance, sans vérification de fichier sur disque ni action native.",
    source: "Instance",
    mode: "Liste",
    missing: "Manquants",
    cutoff: "Qualité cible non atteinte",
    monitored: "Surveillés",
    unmonitored: "Non surveillés",
    load: "Consulter les contenus",
    previous: "Page précédente",
    next: "Page suivante",
    busy: "Vérification en cours…",
    error: "Observation ou autorisation indisponible.",
    none: "Aucun contenu signalé sur cette page.",
    observed: "Total déclaré",
    page: "Page",
    beyond:
      "D’autres résultats se trouvent au-delà des 100 pages consultables.",
    file: "Fichier déclaré",
    absent: "Absent",
    present: "Présent",
    profile: "Profil qualité",
    queue: "File de transfert",
    firstPage: "Première page observée",
    air: "Date de diffusion déclarée",
    last: "Dernière recherche déclarée",
    unknown: "Inconnu",
    check: "Vérifier l’autorisation de recherche",
    enable: "Préparer l’autorisation",
    disable: "Préparer le retrait de l’autorisation",
    grant: "Confirmer l’autorisation locale",
    cancel: "Annuler",
    enabled: "Autorisation active",
    notEnabled: "Autorisation non active",
    grantNotice:
      "Ce droit permet uniquement des recherches automatiques explicitement confirmées ; aucun lancement ici.",
    prepare: "Préparer la recherche automatique",
    review: "Plan de recherche automatique",
    confirm: "Confirmer le plan (aucun lancement)",
    launch: "Lancer la recherche automatique dans Arr",
    risk: "Cette commande peut déclencher un téléchargement via Arr. Aucune sélection de release, modification de surveillance ou garantie de transfert.",
    blocked: "Plan bloqué",
    changed: "Plan modifié ou expiré. Refaire une observation explicite.",
    target: "Cible exacte",
    queueChecked: "Identités de la file vérifiées",
    personalChecked: "Exclusions personnelles vérifiées",
    ref: "Référence de l’opération",
    journal:
      "Consultez « Mes reçus de commandes » pour le suivi. Ne relancez pas une commande incertaine.",
    accepted: "Commande acceptée par Arr, transfert non vérifié.",
    pending: "Issue incertaine ou en attente.",
    rejected: "Commande refusée par Arr.",
    notSubmitted: "Commande non soumise.",
    close: "Revenir à la liste",
    eligibility: {
      unmonitored: "Non surveillé",
      "quality-upgrade": "Amélioration de qualité",
      special: "Épisode spécial",
      future: "Diffusion future",
      "not-available": "Disponibilité non signalée",
      unknown: "Disponibilité inconnue",
      "eligible-metadata": "Candidat selon métadonnées",
    },
    relations: {
      "reported-exact": "Transfert exact signalé",
      "reported-series-only": "Transfert série seulement",
      "not-observed-first-page": "Non observé en première page",
      unavailable: "File indisponible",
    },
    reasons: {
      "not-visible": "Cible non visible",
      "not-monitored": "Non surveillé",
      "not-missing": "Non manquant",
      "not-eligible": "Métadonnées non admissibles",
      "quality-profile-unknown": "Profil inconnu",
      "queue-link": "Transfert déjà signalé",
      "queue-incomplete": "File incomplète",
      "recent-native-search": "Recherche native récente",
      "native-search-clock-conflict": "Horloge incohérente",
      "own-command-unresolved": "Commande précédente incertaine",
      "recent-local-search": "Recherche locale récente",
      "journal-unavailable": "Journal indisponible",
      "personal-excluded": "Exclusion personnelle",
      "personal-check-unavailable": "Préférences indisponibles",
    },
  },
  en: {
    heading: "Missing and quality wanted lists",
    note: "Source-reported observation, without verifying files on disk or native action.",
    source: "Instance",
    mode: "List",
    missing: "Missing",
    cutoff: "Cutoff unmet",
    monitored: "Monitored",
    unmonitored: "Unmonitored",
    load: "Review wanted media",
    previous: "Previous page",
    next: "Next page",
    busy: "Checking…",
    error: "Observation or authorization unavailable.",
    none: "No items reported on this page.",
    observed: "Reported total",
    page: "Page",
    beyond: "Additional results exceed the 100-page review limit.",
    file: "Reported file",
    absent: "Absent",
    present: "Present",
    profile: "Quality profile",
    queue: "Transfer queue",
    firstPage: "First page observed",
    air: "Reported air date",
    last: "Reported last search",
    unknown: "Unknown",
    check: "Check search authorization",
    enable: "Prepare authorization",
    disable: "Prepare authorization removal",
    grant: "Confirm local authorization",
    cancel: "Cancel",
    enabled: "Authorization active",
    notEnabled: "Authorization inactive",
    grantNotice:
      "This grant permits only explicitly confirmed automatic searches; nothing is launched here.",
    prepare: "Prepare automatic search",
    review: "Automatic search plan",
    confirm: "Confirm plan (no launch)",
    launch: "Launch automatic Arr search",
    risk: "This command may trigger a download through Arr. No release selection, monitoring change or transfer guarantee.",
    blocked: "Plan blocked",
    changed: "Plan changed or expired. Explicitly start a new observation.",
    target: "Exact target",
    queueChecked: "Queue identities checked",
    personalChecked: "Personal exclusions checked",
    ref: "Operation reference",
    journal:
      "Check “My command receipts” for status. Do not retry an uncertain command.",
    accepted: "Command accepted by Arr, transfer unverified.",
    pending: "Unknown or pending outcome.",
    rejected: "Command refused by Arr.",
    notSubmitted: "Command not submitted.",
    close: "Return to list",
    eligibility: {
      unmonitored: "Unmonitored",
      "quality-upgrade": "Quality upgrade",
      special: "Special episode",
      future: "Future airing",
      "not-available": "Availability not reported",
      unknown: "Availability unknown",
      "eligible-metadata": "Metadata candidate",
    },
    relations: {
      "reported-exact": "Exact transfer reported",
      "reported-series-only": "Series transfer only",
      "not-observed-first-page": "Not observed on first page",
      unavailable: "Queue unavailable",
    },
    reasons: {
      "not-visible": "Target not visible",
      "not-monitored": "Unmonitored",
      "not-missing": "Not missing",
      "not-eligible": "Metadata not eligible",
      "quality-profile-unknown": "Profile unknown",
      "queue-link": "Transfer already reported",
      "queue-incomplete": "Incomplete queue",
      "recent-native-search": "Recent native search",
      "native-search-clock-conflict": "Clock conflict",
      "own-command-unresolved": "Previous command unknown",
      "recent-local-search": "Recent local search",
      "journal-unavailable": "Journal unavailable",
      "personal-excluded": "Personal exclusion",
      "personal-check-unavailable": "Preferences unavailable",
    },
  },
} as const;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);

export function BusinessWanted({
  context,
  locale,
  kind,
  onDenied,
  beginRead,
}: {
  context: BusinessContext;
  locale: Locale;
  kind: "film" | "series";
  onDenied: () => void;
  beginRead: () => () => void;
}) {
  const l = copy[locale],
    nativeKind = kind === "film" ? "radarr" : "sonarr",
    sources = context.items.filter((s) => s.kind === nativeKind),
    [sourceId, setSourceId] = useState(sources[0]?.id ?? ""),
    [mode, setMode] = useState<WantedQuery["mode"]>("missing"),
    [monitored, setMonitored] = useState(true),
    [page, setPage] = useState<WantedPage | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [selected, setSelected] = useState<WantedTarget | null>(null),
    [planQuery, setPlanQuery] = useState<WantedQuery | null>(null),
    [access, setAccess] = useState<{ enable: boolean; proof: string } | null>(
      null,
    ),
    [enabled, setEnabled] = useState<boolean | null>(null),
    [operation, setOperation] = useState<{ ref: string; state: string } | null>(
      null,
    );
  const controller = useRef<AbortController | null>(null),
    source = sources.find((s) => s.id === sourceId);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );
  function reset() {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setPage(null);
    setSelected(null);
    setPlanQuery(null);
    setAccess(null);
    setEnabled(null);
    setOperation(null);
    setError(false);
  }
  async function request(
    body: Record<string, unknown>,
    apply: (raw: unknown) => boolean,
    review = false,
  ) {
    if (controller.current || !source) return;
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
          body: JSON.stringify(body),
        },
      );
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
  function list(n = 1) {
    if (!source || operation) return;
    setSelected(null);
    setPlanQuery(null);
    setPage(null);
    const q: WantedQuery = {
      source: source.id,
      mode,
      monitored,
      page: n,
      triage: true,
    };
    void request(
      { action: "review", review: "wanted", draftId: source.id, query: q },
      (raw) => {
        const x = parseWantedPage(raw, q, nativeKind);
        setPage(x);
        return x !== null;
      },
      true,
    );
  }
  function checkAccess() {
    if (!source) return;
    setEnabled(null);
    setAccess(null);
    void request(
      { action: "targeted-access-status", draftId: source.id },
      (raw) => {
        if (
          !record(raw) ||
          raw.state !== "targeted-access-status" ||
          typeof raw.enabled !== "boolean"
        )
          return false;
        setEnabled(raw.enabled);
        return true;
      },
    );
  }
  function prepareAccess(enable: boolean) {
    if (!source) return;
    setAccess(null);
    void request(
      { action: "targeted-access-prepare", draftId: source.id, enable },
      (raw) => {
        if (
          !record(raw) ||
          raw.state !== "targeted-access-preview" ||
          raw.enable !== enable ||
          !uuid(raw.proof) ||
          raw.expiresInMs !== 120000 ||
          raw.effect !==
            (enable
              ? "allow-explicit-targeted-search-only"
              : "revoke-targeted-search-no-transfer-cancellation")
        )
          return false;
        setAccess({ enable, proof: raw.proof });
        return true;
      },
    );
  }
  function confirmAccess() {
    if (!source || !access) return;
    const a = access;
    setAccess(null);
    setEnabled(null);
    setSelected(null);
    setPlanQuery(null);
    setPage(null);
    void request(
      { action: "targeted-access-confirm", draftId: source.id, ...a },
      (raw) => {
        if (
          !record(raw) ||
          raw.state !== "targeted-access-changed" ||
          raw.enabled !== a.enable
        )
          return false;
        setEnabled(a.enable);
        return true;
      },
    );
  }
  function prepare(target: WantedTarget, confirmation?: string) {
    if (
      !source ||
      !page ||
      operation ||
      !context.capabilities.nativeTargetedSearch ||
      mode !== "missing" ||
      !monitored
    )
      return;
    const q: WantedQuery = {
      source: source.id,
      mode: "missing",
      monitored: true,
      page: page.page,
      triage: true,
      selection: [target],
      targetedSearch: confirmation
        ? { stage: "confirm", preparationRef: confirmation }
        : { stage: "prepare" },
    };
    setSelected(target);
    setPlanQuery(null);
    setPage(null);
    void request(
      { action: "review", review: "wanted", draftId: source.id, query: q },
      (raw) => {
        const x = parseWantedPage(raw, q, nativeKind);
        setPage(x);
        setPlanQuery(x ? q : null);
        return x !== null;
      },
      true,
    );
  }
  function launch() {
    if (
      !source ||
      operation ||
      !selected ||
      page?.plan?.kind !== "confirmed-preview" ||
      !page.plan.ref ||
      !planQuery ||
      planQuery.targetedSearch?.stage !== "confirm" ||
      planQuery.targetedSearch.preparationRef !== page.plan.ref
    )
      return;
    const ref = page.plan.ref,
      t = selected,
      q = planQuery;
    setOperation({ ref, state: "outcome-unknown" });
    setPage(null);
    setPlanQuery(null);
    void request(
      { action: "targeted-search-execute", draftId: source.id, query: q },
      (raw) => {
        const receipt = parseSearchReceipt(raw, source.id, t, ref);
        if (receipt) {
          setOperation({ ref, state: receipt.state });
          return true;
        }
        if (record(raw) && raw.state === "not-submitted") {
          setOperation({ ref, state: "not-submitted" });
          return true;
        }
        if (record(raw) && raw.state === "needs-reconciliation") return true;
        return false;
      },
    );
  }
  const date = (v: string | null) =>
    v
      ? new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(v))
      : l.unknown;
  return (
    <Panel title={l.heading} note={l.note}>
      <section className="business-wanted">
        <label>
          {l.source}
          <select
            value={sourceId}
            disabled={busy || !!operation}
            onChange={(e) => {
              reset();
              setSourceId(e.target.value);
            }}
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {l.mode}
          <select
            value={mode}
            disabled={busy || !!operation}
            onChange={(e) => {
              reset();
              setMode(e.target.value as WantedQuery["mode"]);
            }}
          >
            <option value="missing">{l.missing}</option>
            <option value="cutoff">{l.cutoff}</option>
          </select>
        </label>
        <label>
          <select
            aria-label={l.monitored}
            value={monitored ? "yes" : "no"}
            disabled={busy || !!operation}
            onChange={(e) => {
              reset();
              setMonitored(e.target.value === "yes");
            }}
          >
            <option value="yes">{l.monitored}</option>
            <option value="no">{l.unmonitored}</option>
          </select>
        </label>
        <Button
          disabled={!source || busy || !!operation}
          onClick={() => list()}
        >
          {l.load}
        </Button>
        {context.capabilities.nativeTargetedSearch &&
          context.capabilities.administrator && (
            <>
              <Button
                disabled={!source || busy || !!operation}
                onClick={checkAccess}
              >
                {l.check}
              </Button>
              {enabled !== null && (
                <>
                  <p>{enabled ? l.enabled : l.notEnabled}</p>
                  <Button
                    disabled={busy || !!operation}
                    onClick={() => prepareAccess(!enabled)}
                  >
                    {enabled ? l.disable : l.enable}
                  </Button>
                </>
              )}
              {access && (
                <>
                  <p>{l.grantNotice}</p>
                  <Button disabled={busy} onClick={confirmAccess}>
                    {l.grant}
                  </Button>
                  <Button disabled={busy} onClick={() => setAccess(null)}>
                    {l.cancel}
                  </Button>
                </>
              )}
            </>
          )}
        {busy && <p role="status">{l.busy}</p>}
        {error && <p role="alert">{l.error}</p>}
        {page && (
          <>
            <p role="status">
              {l.observed}: {page.total} · {l.page} {page.page} ·{" "}
              {date(page.observedAt)}
            </p>
            {page.beyondPageLimit && <p>{l.beyond}</p>}
            <p>
              {l.firstPage}: {page.queueObserved ?? l.unknown}/
              {page.queueTotal ?? l.unknown}
            </p>
            {page.rows.length === 0 ? (
              <p>{l.none}</p>
            ) : (
              <ul className="business-wanted-rows">
                {page.rows.map((row) => (
                  <li key={row.id}>
                    <strong>{row.title}</strong>
                    {row.subtitle && <p>{row.subtitle}</p>}
                    <dl>
                      <dt>{l.file}</dt>
                      <dd>{l[row.file]}</dd>
                      <dt>{l.profile}</dt>
                      <dd>{row.qualityProfileId ?? l.unknown}</dd>
                      <dt>{l.queue}</dt>
                      <dd>{l.relations[row.queueRelation]}</dd>
                      <dt>{l.mode}</dt>
                      <dd>{l.eligibility[row.eligibility]}</dd>
                      {kind === "series" && (
                        <>
                          <dt>{l.air}</dt>
                          <dd>{date(row.airAt)}</dd>
                        </>
                      )}
                      <dt>{l.last}</dt>
                      <dd>{date(row.lastSearchAt)}</dd>
                    </dl>
                    {context.capabilities.nativeTargetedSearch &&
                      mode === "missing" &&
                      monitored &&
                      row.target &&
                      row.eligibility === "eligible-metadata" &&
                      !page.plan && (
                        <Button
                          disabled={busy}
                          onClick={() => {
                            if (row.target) prepare(row.target);
                          }}
                        >
                          {l.prepare}
                        </Button>
                      )}
                  </li>
                ))}
              </ul>
            )}
            {page.plan && selected && (
              <section aria-label={l.review}>
                <h4>{l.review}</h4>
                <p>
                  {l.target}:{" "}
                  {page.rows.find(
                    (row) =>
                      row.id ===
                      (selected.kind === "film"
                        ? selected.movieId
                        : selected.episodeId),
                  )?.title ?? l.unknown}
                  {" · "}
                  {selected.kind === "film"
                    ? `#${selected.movieId} · TMDB #${selected.tmdbId}`
                    : `#${selected.seriesId} · S${selected.seasonNumber} E${selected.episodeNumber} · #${selected.episodeId}`}
                </p>
                {page.plan.queueCoverage === "complete-identities" && (
                  <p>{l.queueChecked}</p>
                )}
                {page.plan.personalExclusion === "none" &&
                  page.plan.queueCoverage === "complete-identities" &&
                  (page.plan.kind === "prepared" ||
                    page.plan.kind === "confirmed-preview") && (
                    <p>{l.personalChecked}</p>
                  )}
                <p>
                  {page.plan.command} · {l.risk}
                </p>
                {page.plan.kind === "blocked" ? (
                  <>
                    <p role="alert">{l.blocked}</p>
                    <ul>
                      {page.plan.reasons.map((r, i) => (
                        <li key={i}>{l.reasons[r]}</li>
                      ))}
                    </ul>
                  </>
                ) : page.plan.kind === "changed" ||
                  page.plan.kind === "expired" ? (
                  <p role="alert">{l.changed}</p>
                ) : page.plan.kind === "prepared" && page.plan.ref ? (
                  <Button
                    disabled={busy}
                    onClick={() => prepare(selected, page.plan!.ref!)}
                  >
                    {l.confirm}
                  </Button>
                ) : page.plan.kind === "confirmed-preview" ? (
                  <Button disabled={busy} onClick={launch}>
                    {l.launch}
                  </Button>
                ) : null}
                <Button disabled={busy} onClick={() => list(page.page)}>
                  {l.cancel}
                </Button>
              </section>
            )}
            {!page.plan && (
              <>
                {page.page > 1 && (
                  <Button disabled={busy} onClick={() => list(page.page - 1)}>
                    {l.previous}
                  </Button>
                )}
                {page.nextPage !== null && (
                  <Button disabled={busy} onClick={() => list(page.nextPage!)}>
                    {l.next}
                  </Button>
                )}
              </>
            )}
          </>
        )}
        {operation && (
          <section aria-label={l.ref}>
            <p>
              {l.ref}: <code>{operation.ref}</code>
            </p>
            <p role="status">
              {operation.state === "accepted"
                ? l.accepted
                : operation.state === "rejected"
                  ? l.rejected
                  : operation.state === "not-submitted" ||
                      operation.state === "cancelled-before-dispatch"
                    ? l.notSubmitted
                    : l.pending}
            </p>
            <p>{l.journal}</p>
            <Button
              disabled={busy}
              onClick={() => {
                setOperation(null);
                setSelected(null);
                setPlanQuery(null);
                setPage(null);
              }}
            >
              {l.close}
            </Button>
          </section>
        )}
      </section>
    </Panel>
  );
}
