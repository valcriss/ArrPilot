import { Panel, Button, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef, useState } from "react";
import type { Language } from "./read-only-app";
import { canonicalId, type LookupKind, type LookupState } from "./lookup-model";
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
    conflicting: "Correspondances contradictoires écartées",
    truncated:
      "Résultats bornés : d’autres réponses du fournisseur ne sont pas affichées.",
    empty:
      "Aucun résultat dans cette réponse. Cela ne prouve pas une absence globale.",
    details: "Consulter le détail",
    back: "Retour aux résultats",
    selection: "Détail consulté",
    unknown: "Non renseigné",
    originalTitle: "Titre original",
    year: "Année",
    runtime: "Durée",
    genres: "Genres",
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
      "Ni présence dans Arr, ni fichier, ni éligibilité à un téléchargement n’ont été vérifiés. Aucun ajout, aucune recherche de release et aucune requête de métadonnées supplémentaire ne sont déclenchés par cette vue. Les affiches externes ne sont pas chargées.",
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
    conflicting: "Conflicting matches excluded",
    truncated:
      "Bounded results: additional provider responses are not displayed.",
    empty: "No result in this response. This is not proof of global absence.",
    details: "View details",
    back: "Back to results",
    selection: "Viewed details",
    unknown: "Not provided",
    originalTitle: "Original title",
    year: "Year",
    runtime: "Runtime",
    genres: "Genres",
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
      "Arr registration, files and download eligibility are not verified. This view does not add media, search releases or perform additional metadata calls. External poster images are not loaded.",
  },
} as const;
export function LookupView({
  kind,
  state,
  language,
}: {
  kind: LookupKind;
  state: LookupState;
  language: Language;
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
    if (local.current) {
      local.current = false;
      (detail ? detailRef : listRef).current?.focus();
    }
  }, [detail]);
  const choose = (id: number | null) => {
    local.current = true;
    setPicked(id === null ? null : { version: state.version, id });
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
          {d.truncated && <p className="view-note">{t.truncated}</p>}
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
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <section aria-label={t.selection}>
              <h3 className="diagnostic-heading" ref={detailRef} tabIndex={-1}>
                {detail.title}
              </h3>
              <Button onClick={() => choose(null)}>{t.back}</Button>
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
