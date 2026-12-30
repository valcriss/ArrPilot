import { Panel, Button, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef, useState } from "react";
import type { Language } from "./read-only-app";
import {
  canonicalId,
  type LookupKind,
  type LookupState,
  type LookupAction,
} from "./lookup-model";
const labels = {
  fr: {
    radarr: "Recherche de films",
    sonarr: "Recherche de séries",
    subtitle:
      "Métadonnées signalées par le fournisseur · consultation uniquement",
    awaiting: "En attente de la recherche explicite…",
    loading: "Lecture des métadonnées…",
    unavailable:
      "Recherche indisponible ou non autorisée. Aucun ancien résultat n’est réutilisé.",
    source: "Source sélectionnée",
    query: "Recherche",
    observed: "Observé le",
    results: "Résultats affichés",
    page: "Page",
    total: "Résultats observés",
    previous: "Page précédente",
    next: "Page suivante",
    cached: "Pages de la même observation, sans nouvel appel au fournisseur.",
    conflicting: "Correspondances contradictoires écartées",
    truncated:
      "Résultats bornés : d’autres réponses du fournisseur ne sont pas affichées.",
    empty:
      "Aucun résultat dans cette réponse. Cela ne prouve pas une absence globale.",
    checkPresence: "Vérifier la présence locale",
    registered: "Inscription observée dans la source",
    notObserved: "Inscription non observée dans cette source",
    presenceUnavailable: "Vérification indisponible",
    profile: "Profil déclaré",
    file: "Fichier déclaré par Radarr",
    fileReported: "Présent (signalé)",
    fileNone: "Absent (signalé)",
    quality: "Qualité signalée",
    presenceLimit:
      "Vérification de la source uniquement, pas du disque ni d’un téléchargement.",
    details: "Consulter le détail",
    back: "Retour aux résultats",
    selection: "Détail consulté",
    unknown: "Non renseigné",
    originalTitle: "Titre original",
    year: "Année",
    runtime: "Durée",
    genres: "Genres",
    rating: "Note signalée",
    tmdbRating: "TMDB",
    sonarrRating: "Sonarr (source signalée)",
    votes: "votes",
    collection: "Collection signalée",
    movieStatus: "Statut fournisseur (pas disponibilité de fichier)",
    tba: "À confirmer",
    announced: "Annoncé",
    inCinemas: "Au cinéma",
    released: "Sorti",
    overview: "Synopsis",
    excluded: "Signalé exclu",
    exclusionUnknown: "Exclusion non renseignée",
    seasons: "Saisons signalées",
    specials: "Spéciales (0)",
    type: "Type",
    status: "Statut",
    continuing: "En cours",
    ended: "Terminée",
    upcoming: "À venir",
    deleted: "Supprimée selon le fournisseur",
    standard: "Standard",
    anime: "Anime",
    daily: "Quotidienne",
    nextAiring: "Prochaine diffusion signalée",
    disclaimer:
      "Sans vérification explicite, la présence dans Arr reste inconnue. Aucun fichier sur disque ni téléchargement n’est vérifié. Aucun ajout, recherche de release ou appel de métadonnées supplémentaire n’est déclenché par cette vue. Les affiches externes ne sont pas chargées.",
  },
  en: {
    radarr: "Movie search",
    sonarr: "Series search",
    subtitle: "Provider-reported metadata · read only",
    awaiting: "Waiting for explicit search…",
    loading: "Reading metadata…",
    unavailable:
      "Search unavailable or not authorized. Older results are not reused.",
    source: "Selected source",
    query: "Search",
    observed: "Observed at",
    results: "Displayed results",
    page: "Page",
    total: "Observed results",
    previous: "Previous page",
    next: "Next page",
    cached: "Pages of the same observation, no additional provider call.",
    conflicting: "Conflicting matches excluded",
    truncated:
      "Bounded results: additional provider responses are not displayed.",
    empty: "No result in this response. This is not proof of global absence.",
    checkPresence: "Check local registration",
    registered: "Registration observed in this source",
    notObserved: "Registration not observed in this source",
    presenceUnavailable: "Verification unavailable",
    profile: "Reported profile",
    file: "File reported by Radarr",
    fileReported: "Present (reported)",
    fileNone: "Absent (reported)",
    quality: "Reported quality",
    presenceLimit:
      "Source verification only, not disk or download verification.",
    details: "View details",
    back: "Back to results",
    selection: "Viewed details",
    unknown: "Not provided",
    originalTitle: "Original title",
    year: "Year",
    runtime: "Runtime",
    genres: "Genres",
    rating: "Reported rating",
    tmdbRating: "TMDB",
    sonarrRating: "Sonarr (reported source)",
    votes: "votes",
    collection: "Reported collection",
    movieStatus: "Provider status (not file availability)",
    tba: "To be announced",
    announced: "Announced",
    inCinemas: "In cinemas",
    released: "Released",
    overview: "Overview",
    excluded: "Reported excluded",
    exclusionUnknown: "Exclusion not reported",
    seasons: "Reported seasons",
    specials: "Specials (0)",
    type: "Type",
    status: "Status",
    continuing: "Continuing",
    ended: "Ended",
    upcoming: "Upcoming",
    deleted: "Provider reports deleted",
    standard: "Standard",
    anime: "Anime",
    daily: "Daily",
    nextAiring: "Reported next airing",
    disclaimer:
      "Without an explicit check, Arr registration remains unknown. No disk file or download is verified. This view does not add media, search releases or perform additional metadata calls. External poster images are not loaded.",
  },
} as const;
export function LookupView({
  kind,
  state,
  language,
  canNavigate,
  pageAction,
}: {
  kind: LookupKind;
  state: LookupState;
  language: Language;
  canNavigate: boolean;
  pageAction: (action: LookupAction) => boolean;
}) {
  const t = labels[language],
    d = state.data,
    q = state.selection;
  const n = new Intl.NumberFormat(language);
  const [picked, setPicked] = useState<{ version: number; id: number } | null>(
    null,
  );
  const detail =
    d && picked?.version === state.version
      ? d.candidates.find((c) => canonicalId(c) === picked.id)
      : null;
  const detailRef = useRef<HTMLHeadingElement>(null),
    local = useRef(false),
    listRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (local.current && state.status === "ready") {
      local.current = false;
      (detail ? detailRef : listRef).current?.focus();
    }
  }, [detail, state.status, state.version]);
  const choose = (id: number | null) => {
    local.current = true;
    setPicked(id === null ? null : { version: state.version, id });
  };
  const presence = (id: number) => {
    const check = d?.presenceCheck?.candidateId === id ? d.presenceCheck : null;
    return d?.pagination ? (
      <>
        <Button
          disabled={!canNavigate}
          onClick={() => {
            if (pageAction({ verifyPresenceId: id })) local.current = true;
          }}
        >
          {t.checkPresence}
        </Button>
        {check && (
          <div role="status">
            <p>
              {check.state === "registered"
                ? t.registered
                : check.state === "not-observed"
                  ? t.notObserved
                  : t.presenceUnavailable}
            </p>
            {check.state !== "unavailable" && (
              <p>
                {t.observed}:{" "}
                <time dateTime={new Date(check.observedAtMs).toISOString()}>
                  {new Date(check.observedAtMs).toLocaleString(language)}
                </time>
              </p>
            )}
            {check.state === "registered" && (
              <p>
                {t.profile}: {check.profileId ?? t.unknown}
                {kind === "radarr" && (
                  <>
                    {" "}
                    · {t.file}:{" "}
                    {check.fileState === "reported"
                      ? t.fileReported
                      : check.fileState === "none"
                        ? t.fileNone
                        : t.unknown}{" "}
                    · {t.quality}: {check.quality ?? t.unknown}
                  </>
                )}
              </p>
            )}
            <p className="view-note">{t.presenceLimit}</p>
          </div>
        )}
      </>
    ) : null;
  };
  return (
    <main className="library-view" aria-label={t[kind]}>
      <h1>{t[kind]}</h1>
      <p className="view-note">{t.subtitle}</p>
      <p className="view-status" role="status" aria-live="polite">
        {state.status === "awaiting"
          ? t.awaiting
          : state.status === "loading"
            ? t.loading
            : state.status === "unavailable"
              ? t.unavailable
              : d
                ? t.results + ": " + n.format(d.candidates.length)
                : ""}
      </p>
      {q && d && (
        <Panel title={t.source} note={q.source}>
          <p>
            {t.query}:{" "}
            {q.query.mode === "title"
              ? q.query.title +
                (q.query.year === undefined ? "" : " (" + q.query.year + ")")
              : q.query.mode.toUpperCase() + " " + q.query.id}
          </p>
          <p>
            {t.observed}:{" "}
            <time dateTime={new Date(d.observedAtMs).toISOString()}>
              {new Date(d.observedAtMs).toLocaleString(language)}
            </time>
          </p>
          {d.conflicting > 0 && (
            <p>
              {t.conflicting}: {n.format(d.conflicting)}
            </p>
          )}
          {d.truncated && !d.pagination && (
            <p className="view-note">{t.truncated}</p>
          )}
          {!detail ? (
            <>
              <h3 ref={listRef} tabIndex={-1}>
                {t.results}
              </h3>
              {d.candidates.length === 0 ? (
                <p>{t.empty}</p>
              ) : (
                <ul className="copies-list">
                  {d.candidates.map((c) => (
                    <li key={canonicalId(c)}>
                      <div className="work-head">
                        <h4 className="diagnostic-heading">
                          {c.title}
                          {c.year === null ? "" : " (" + c.year + ")"}
                        </h4>
                        <StatusBadge>
                          {(kind === "radarr" ? "TMDB" : "TVDB") +
                            " " +
                            canonicalId(c)}
                        </StatusBadge>
                      </div>
                      <Button
                        aria-label={
                          t.details +
                          ": " +
                          c.title +
                          " (" +
                          canonicalId(c) +
                          ")"
                        }
                        onClick={() => choose(canonicalId(c))}
                      >
                        {t.details}
                      </Button>
                      {presence(canonicalId(c))}
                    </li>
                  ))}
                </ul>
              )}
              {d.pagination && (
                <nav aria-label={t.page}>
                  <p>
                    {t.page} {n.format(d.pagination.page)} · {t.total}:{" "}
                    {n.format(d.pagination.total)}
                  </p>
                  <p className="view-note">{t.cached}</p>
                  <Button
                    disabled={!canNavigate || d.pagination.page === 1}
                    onClick={() => {
                      if (pageAction("previous")) local.current = true;
                    }}
                  >
                    {t.previous}
                  </Button>{" "}
                  <Button
                    disabled={!canNavigate || d.pagination.nextPage === null}
                    onClick={() => {
                      if (pageAction("next")) local.current = true;
                    }}
                  >
                    {t.next}
                  </Button>
                </nav>
              )}
            </>
          ) : (
            <section aria-label={t.selection}>
              <h3 className="diagnostic-heading" ref={detailRef} tabIndex={-1}>
                {detail.title}
              </h3>
              <Button onClick={() => choose(null)}>{t.back}</Button>
              {presence(canonicalId(detail))}
              <p>
                {kind === "radarr" ? "TMDB" : "TVDB"} {canonicalId(detail)}
                {detail.imdbId ? " · IMDb " + detail.imdbId : ""}
              </p>
              <p>
                {t.year}: {detail.year ?? t.unknown} · {t.runtime}:{" "}
                {detail.runtime === null ? t.unknown : detail.runtime + " min"}
              </p>
              {detail.originalTitle && (
                <p>
                  {t.originalTitle}: {detail.originalTitle}
                </p>
              )}
              <p>
                {t.genres}:{" "}
                {detail.genres === null
                  ? t.unknown
                  : detail.genres.join(", ") || t.unknown}
              </p>
              <p>
                {t.rating}:{" "}
                {detail.rating === null
                  ? t.unknown
                  : `${n.format(detail.rating.tenths / 10)}/10 · ${detail.rating.provider === "tmdb" ? t.tmdbRating : t.sonarrRating} · ${n.format(detail.rating.votes)} ${t.votes}`}
              </p>
              {"reportedStatus" in detail && (
                <>
                  <p>
                    {t.movieStatus}:{" "}
                    {detail.reportedStatus === null
                      ? t.unknown
                      : t[detail.reportedStatus]}
                  </p>
                  <p>
                    {t.collection}:{" "}
                    {detail.collection === null
                      ? t.unknown
                      : `${detail.collection.title} (TMDB ${n.format(detail.collection.tmdbId)})`}
                  </p>
                </>
              )}
              <h4>{t.overview}</h4>
              <p className="diagnostic-heading">
                {detail.overview ?? t.unknown}
              </p>
              {"excluded" in detail &&
                (detail.excluded === true ? (
                  <StatusBadge tone="warn">{t.excluded}</StatusBadge>
                ) : detail.excluded === null ? (
                  <p>{t.exclusionUnknown}</p>
                ) : null)}
              {"seasons" in detail && (
                <>
                  <p>
                    {t.status}:{" "}
                    {detail.status === null ? t.unknown : t[detail.status]} ·{" "}
                    {t.type}:{" "}
                    {detail.seriesType === null
                      ? t.unknown
                      : t[detail.seriesType]}
                  </p>
                  <p>
                    {t.seasons}:{" "}
                    {detail.seasons === null
                      ? t.unknown
                      : detail.seasons
                          .map((s) => (s === 0 ? t.specials : n.format(s)))
                          .join(", ") || t.unknown}
                  </p>
                  <p>
                    {t.nextAiring}:{" "}
                    {detail.nextAiring === null ? (
                      t.unknown
                    ) : (
                      <time dateTime={detail.nextAiring}>
                        {detail.nextAiring}
                      </time>
                    )}
                  </p>
                </>
              )}
            </section>
          )}
        </Panel>
      )}
      <p className="view-note">{t.disclaimer}</p>
    </main>
  );
}
