import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { Language } from "./read-only-app";
import type { WantedAction, WantedState } from "./wanted-model";
const eligibilityLabels = {
  unmonitored: ["Non surveillé", "Unmonitored"],
  "quality-upgrade": ["Amélioration de qualité", "Quality upgrade"],
  special: ["Épisode spécial", "Special episode"],
  future: ["Date future", "Future date"],
  "not-available": ["Déclaré indisponible", "Reported unavailable"],
  unknown: ["Disponibilité inconnue", "Unknown availability"],
  "eligible-metadata": [
    "À examiner (métadonnées seules)",
    "Review candidate (metadata only)",
  ],
} as const;
const queueLabels = {
  "reported-exact": ["Correspondance déclarée exacte", "Exact reported match"],
  "reported-series-only": [
    "Correspondance série seulement",
    "Series-only match",
  ],
  "not-observed-first-page": [
    "Non observé sur la première page",
    "Not observed on first page",
  ],
  unavailable: ["File indisponible", "Queue unavailable"],
} as const;
const availabilityLabels = {
  "reported-available": ["Déclaré disponible", "Reported available"],
  "reported-not-available": ["Déclaré indisponible", "Reported unavailable"],
  unknown: ["Inconnu", "Unknown"],
  aired: ["Date de diffusion déclarée passée", "Reported past air date"],
  future: ["Date de diffusion future", "Future air date"],
} as const;
const text = {
  fr: {
    title: "Médias manquants et qualité",
    subtitle: "Une source sélectionnée · lecture seule",
    awaiting: "En attente de la sélection…",
    loading: "Lecture de la liste autorisée…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    fallback:
      "Utilise la réponse de la conversation si la vue ou la navigation est indisponible.",
    refresh: "Relire",
    previous: "Page précédente",
    next: "Page suivante",
    source: "Source sélectionnée",
    page: "Page",
    at: "Observé le",
    missing: "Fichiers déclarés manquants",
    cutoff: "Seuil de qualité natif non atteint",
    monitored: "Surveillés",
    unmonitored: "Non surveillés",
    total: "Entrées de la liste native",
    shown: "Entrées sur cette page",
    empty: "Aucune entrée observée sur cette page.",
    unknown: "Inconnu",
    limit: "La liste dépasse la limite de 100 pages.",
    quality: "Profil qualité (ID natif)",
    airDate: "Date de diffusion déclarée",
    digital: "Sortie numérique déclarée",
    physical: "Sortie physique déclarée",
    queuePage: "Entrées observées sur la première page de file",
    lastSearch: "Dernière recherche déclarée",
    availability: "Disponibilité",
    present: "Fichier déclaré présent",
    absent: "Fichier déclaré absent",
    triage: "Tri consultatif",
    queue: "File native",
    days: "Jours depuis la date de diffusion déclarée",
    buckets: "Comptes natifs séparément observés",
    partial: "Couverture partielle",
    observed: "Observé",
    disclaimer:
      "Les listes et dates sont déclarées par Arr. L’absence de correspondance sur la première page de la file ne prouve pas l’absence de transfert. Aucun fichier physique vérifié, aucune preuve d’éligibilité au téléchargement, recherche, exécution ou écriture.",
  },
  en: {
    title: "Wanted media",
    subtitle: "One selected source · read only",
    awaiting: "Waiting for selection…",
    loading: "Reading the authorized list…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    fallback:
      "Use the conversational response if the view or navigation is unavailable.",
    refresh: "Refresh",
    previous: "Previous page",
    next: "Next page",
    source: "Selected source",
    page: "Page",
    at: "Observed at",
    missing: "Declared missing files",
    cutoff: "Native quality cutoff unmet",
    monitored: "Monitored",
    unmonitored: "Unmonitored",
    total: "Native list entries",
    shown: "Entries on this page",
    empty: "No entries observed on this page.",
    unknown: "Unknown",
    limit: "The list exceeds the 100-page limit.",
    quality: "Quality profile (native ID)",
    airDate: "Reported air date",
    digital: "Reported digital release",
    physical: "Reported physical release",
    queuePage: "Entries observed on the first queue page",
    lastSearch: "Reported last search",
    availability: "Availability",
    present: "File declared present",
    absent: "File declared absent",
    triage: "Advisory triage",
    queue: "Native queue",
    days: "Days since reported air date",
    buckets: "Separately observed native counts",
    partial: "Partial coverage",
    observed: "Observed",
    disclaimer:
      "Lists and dates are reported by Arr. An absent match on the first queue page does not prove no transfer. No physical file check, proof of download eligibility, search, execution, or write.",
  },
} as const;
export function WantedView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: WantedState;
  language: Language;
  canNavigate: boolean;
  action: (action: WantedAction) => boolean;
}) {
  const t = text[language],
    lang = language === "fr" ? 0 : 1,
    n = new Intl.NumberFormat(language);
  const formatTime = (value: string) =>
    new Date(value).toLocaleString(language);
  const number = (value: number | null) =>
    value === null ? t.unknown : n.format(value);
  const data = state.data,
    q = state.selection;
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const navigate = (a: WantedAction) => {
    local.current = state.version + 1;
    if (!action(a)) local.current = null;
  };
  useLayoutEffect(() => {
    if (local.current === state.version) {
      local.current = null;
      statusRef.current?.focus();
    } else if (local.current !== null && local.current < state.version)
      local.current = null;
  }, [state.version]);
  return (
    <main className="library-view" aria-label={t.title}>
      <h1>{t.title}</h1>
      <p className="view-note">{t.subtitle}</p>
      <p
        className="view-status"
        role="status"
        aria-live="polite"
        tabIndex={-1}
        ref={statusRef}
      >
        {state.status === "awaiting"
          ? t.awaiting
          : state.status === "loading"
            ? t.loading
            : state.status === "unavailable"
              ? t.unavailable
              : data
                ? `${t.shown}: ${n.format(data.rows.length)}`
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {q &&
        canNavigate &&
        (state.status === "ready" || state.status === "unavailable") && (
          <Button onClick={() => navigate("refresh")}>{t.refresh}</Button>
        )}
      {data && q && (
        <Panel title={t.source} note={q.source}>
          <div className="work">
            <p>
              {data.kind === "sonarr" ? "Sonarr" : "Radarr"} · {t[data.mode]} ·{" "}
              {data.monitored ? t.monitored : t.unmonitored} · {t.page}{" "}
              {number(data.page)}
            </p>
            <p>
              {t.at}:{" "}
              <time dateTime={data.observedAt}>
                {formatTime(data.observedAt)}
              </time>
            </p>
            <p>
              {t.total}: {number(data.totalRecords)}
            </p>
            {data.beyondPageLimit && <p className="view-note">{t.limit}</p>}
            {data.triage && (
              <p className="view-note">
                {t.queuePage}: {number(data.triage.queueRowsObserved)} /{" "}
                {number(data.triage.queueTotalRecords)}{" "}
                {data.triage.queueObservedAt && (
                  <>
                    ·{" "}
                    <time dateTime={data.triage.queueObservedAt}>
                      {formatTime(data.triage.queueObservedAt)}
                    </time>
                  </>
                )}
              </p>
            )}
            {data.sourceSummary && (
              <section aria-label={t.buckets}>
                <h3>{t.buckets}</h3>
                <p className="view-note">
                  {data.sourceSummary.state === "observed"
                    ? t.observed
                    : t.partial}
                </p>
                <ul className="copies-list">
                  {data.sourceSummary.buckets.map((b) => (
                    <li key={b.mode + ":" + b.monitored}>
                      <p>
                        {t[b.mode]} ·{" "}
                        {b.monitored ? t.monitored : t.unmonitored}:{" "}
                        {number(b.totalRecords)}
                      </p>
                      {b.observedAt && (
                        <p>
                          {t.at}:{" "}
                          <time dateTime={b.observedAt}>
                            {formatTime(b.observedAt)}
                          </time>
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.rows.length === 0 ? (
              <p>{t.empty}</p>
            ) : (
              <ul className="copies-list">
                {data.rows.map((r, i) => {
                  const m = r.media,
                    tr = data.triage?.rows[i];
                  return (
                    <li key={m.kind === "movie" ? m.movieId : m.episodeId}>
                      <div className="work-head">
                        <h3 className="diagnostic-heading">
                          {m.kind === "movie"
                            ? m.title
                            : m.seriesTitle +
                              " · S" +
                              m.seasonNumber +
                              "E" +
                              m.episodeNumber +
                              " · " +
                              m.episodeTitle}
                        </h3>
                        <StatusBadge
                          tone={r.declaredFile === "absent" ? "warn" : ""}
                        >
                          {t[r.declaredFile]}
                        </StatusBadge>
                      </div>
                      <p>
                        {t.availability}:{" "}
                        {
                          availabilityLabels[
                            m.kind === "movie" ? m.availability : m.airing
                          ][lang]
                        }
                      </p>
                      <p>
                        {t.quality}: {number(m.qualityProfileId)}
                      </p>
                      {m.kind === "episode" ? (
                        <p>
                          {t.airDate}:{" "}
                          {m.airAt === null ? (
                            t.unknown
                          ) : (
                            <time dateTime={m.airAt}>
                              {formatTime(m.airAt)}
                            </time>
                          )}
                        </p>
                      ) : (
                        <>
                          <p>
                            {t.digital}:{" "}
                            {m.digitalReleaseAt === null ? (
                              t.unknown
                            ) : (
                              <time dateTime={m.digitalReleaseAt}>
                                {formatTime(m.digitalReleaseAt)}
                              </time>
                            )}
                          </p>
                          <p>
                            {t.physical}:{" "}
                            {m.physicalReleaseAt === null ? (
                              t.unknown
                            ) : (
                              <time dateTime={m.physicalReleaseAt}>
                                {formatTime(m.physicalReleaseAt)}
                              </time>
                            )}
                          </p>
                        </>
                      )}
                      <p>
                        {t.lastSearch}:{" "}
                        {r.lastSearchAt === null ? (
                          t.unknown
                        ) : (
                          <time dateTime={r.lastSearchAt}>
                            {formatTime(r.lastSearchAt)}
                          </time>
                        )}
                      </p>
                      {tr && (
                        <>
                          <p>
                            {t.triage}:{" "}
                            {eligibilityLabels[tr.eligibility][lang]}
                          </p>
                          <p>
                            {t.queue}: {queueLabels[tr.queueRelation][lang]}
                          </p>
                          {tr.daysSinceAir !== null && (
                            <p>
                              {t.days}: {number(tr.daysSinceAir)}
                            </p>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {canNavigate && (
              <div className="work-head">
                <Button
                  disabled={data.page <= 1}
                  onClick={() => navigate("previous")}
                >
                  {t.previous}
                </Button>
                <Button
                  disabled={data.nextPage === null}
                  onClick={() => navigate("next")}
                >
                  {t.next}
                </Button>
              </div>
            )}
          </div>
        </Panel>
      )}
      <p className="view-note">{t.disclaimer}</p>
    </main>
  );
}
