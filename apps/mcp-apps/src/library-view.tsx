import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { Language } from "./read-only-app";
import type { LibraryState, LocalAction } from "./library-model";

const copy = {
  fr: {
    title: "Bibliothèque ArrPilot",
    subtitle:
      "Consultation du catalogue déclaré · aucune action sur Sonarr ou Radarr",
    waiting: "En attente de la sélection du catalogue…",
    loading: "Lecture des sources autorisées…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune donnée ancienne n’est réutilisée.",
    refresh: "Relire",
    partial: "Couverture partielle",
    complete: "Sources observées",
    sources: "Sources",
    unknown: "Source indisponible",
    copies: "Copies déclarées",
    metricsLabel: "Synthèse déclarée",
    works: "Œuvres identifiées",
    unknownIds: "Copies sans identité connue",
    multi: "Œuvres sur plusieurs sources",
    catalogue: "Œuvres de la page",
    none: "Aucune œuvre identifiée pour cette page et ce filtre.",
    all: "Toutes",
    film: "Films",
    series: "Séries",
    filter: "Type d’œuvre",
    previous: "Précédent",
    next: "Suivant",
    page: "Page",
    total: "résultats",
    reported: "Fichiers déclarés",
    absent: "Absence déclarée",
    unknownFiles: "Fichier inconnu",
    monitoring: "Surveillés",
    unmonitored: "Non surveillés",
    fileNotice:
      "Les copies et fichiers sont déclarés par les sources ; aucun contrôle disque ni doublon physique n’est établi.",
    fallback:
      "Utilise les outils de la conversation si l’hôte ne permet pas la navigation.",
    asOf: "Observation UTC",
    also: "autres variantes",
  },
  en: {
    title: "ArrPilot library",
    subtitle: "Read-only declared catalogue · no actions on Sonarr or Radarr",
    waiting: "Waiting for the catalogue selection…",
    loading: "Reading approved sources…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    refresh: "Refresh",
    partial: "Partial coverage",
    complete: "Observed sources",
    sources: "Sources",
    unknown: "Source unavailable",
    copies: "Declared copies",
    metricsLabel: "Declared summary",
    works: "Identified works",
    unknownIds: "Copies without known identity",
    multi: "Works on multiple sources",
    catalogue: "Works on this page",
    none: "No identified works for this page and filter.",
    all: "All",
    film: "Movies",
    series: "Series",
    filter: "Work type",
    previous: "Previous",
    next: "Next",
    page: "Page",
    total: "results",
    reported: "Reported files",
    absent: "Declared absent",
    unknownFiles: "Unknown file state",
    monitoring: "Monitored",
    unmonitored: "Unmonitored",
    fileNotice:
      "Copies and files are source declarations; no disk check or physical duplicate is established.",
    fallback:
      "Use the conversational tools if this host does not support navigation.",
    asOf: "UTC observation",
    also: "other variants",
  },
} as const;
export function LibraryView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: LibraryState;
  language: Language;
  canNavigate: boolean;
  action: (action: LocalAction) => boolean;
}) {
  const t = copy[language],
    d = state.data,
    fmt = new Intl.NumberFormat(language),
    n = (v: number) => fmt.format(v);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const localNavigation = useRef<number | null>(null);
  const requestAction = (next: LocalAction) => {
    localNavigation.current = state.version + 1;
    if (!action(next)) localNavigation.current = null;
  };
  // The protected data is removed during each read. A keyboard user would
  // otherwise lose focus when their paging/filter button is unmounted.
  // Only a locally initiated accepted read may move focus; unsolicited host
  // updates, cancellation or another selection never initiate a focus move.
  useLayoutEffect(() => {
    if (localNavigation.current === state.version) {
      localNavigation.current = null;
      statusRef.current?.focus();
    } else if (
      localNavigation.current !== null &&
      localNavigation.current < state.version
    ) {
      localNavigation.current = null;
    }
  }, [state.version]);
  const label = (id: string) => {
    const index = d?.sources.findIndex((s) => s.source === id) ?? -1;
    const s = d?.sources[index];
    return s?.state === "observed"
      ? `${index + 1} · ${s.kind === "radarr" ? "Radarr" : "Sonarr"}`
      : `${t.sources} ${index + 1}`;
  };
  return (
    <main className="library-view" aria-label={t.title}>
      <header className="view-header">
        <div>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        {d && (
          <StatusBadge tone={d.partial ? "warn" : "ok"}>
            {d.partial ? t.partial : t.complete}
          </StatusBadge>
        )}
      </header>
      <p
        className="view-status"
        role="status"
        aria-live="polite"
        tabIndex={-1}
        ref={statusRef}
      >
        {state.status === "awaiting"
          ? t.waiting
          : state.status === "loading"
            ? t.loading
            : state.status === "unavailable"
              ? t.unavailable
              : d
                ? `${t.page} ${n(d.page)} · ${n(d.total)} ${t.total}`
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {state.status === "unavailable" && state.selection && canNavigate && (
        <Button onClick={() => requestAction("refresh")}>{t.refresh}</Button>
      )}
      {d && (
        <>
          <div className="metrics" role="group" aria-label={t.metricsLabel}>
            <div>
              <span>{t.copies}</span>
              <strong>{n(d.observedCopies)}</strong>
            </div>
            <div>
              <span>{t.works}</span>
              <strong>{n(d.knownDistinctWorks)}</strong>
            </div>
            <div>
              <span>{t.unknownIds}</span>
              <strong>{n(d.unknownIdentityCopies)}</strong>
            </div>
            <div>
              <span>{t.multi}</span>
              <strong>{n(d.multiSourceDuplicateWorks)}</strong>
            </div>
          </div>
          <Panel title={t.sources} note={`${t.asOf}: ${d.observedAt}`}>
            <ul className="source-list">
              {d.sources.map((s, i) => (
                <li key={s.source}>
                  <div>
                    <strong>
                      {i + 1} ·{" "}
                      {s.state === "observed"
                        ? s.kind === "radarr"
                          ? "Radarr"
                          : "Sonarr"
                        : t.unknown}
                    </strong>
                    <span className="source-id">{s.source}</span>
                  </div>
                  {s.state === "observed" ? (
                    <StatusBadge tone="ok">{`${n(s.copies)} · ${n(s.unknownIdentityCopies)} ${t.unknownIds}`}</StatusBadge>
                  ) : (
                    <StatusBadge tone="warn">{t.unknown}</StatusBadge>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel
            title={t.catalogue}
            note={`${t.page} ${n(d.page)} · ${n(d.total)} ${t.total}`}
            action={
              canNavigate ? (
                <Button onClick={() => requestAction("refresh")}>
                  {t.refresh}
                </Button>
              ) : undefined
            }
          >
            <div className="view-controls">
              <label>
                {t.filter}
                <select
                  aria-label={t.filter}
                  value={d.filterKind}
                  disabled={!canNavigate}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    if (v === "all" || v === "film" || v === "series")
                      requestAction(v);
                  }}
                >
                  <option value="all">{t.all}</option>
                  <option value="film">{t.film}</option>
                  <option value="series">{t.series}</option>
                </select>
              </label>
            </div>
            {d.rows.length === 0 ? (
              <p className="empty">{t.none}</p>
            ) : (
              <ul className="works-list">
                {d.rows.map((row) => (
                  <li className="work" key={`${row.kind}:${row.canonicalId}`}>
                    <div className="work-head">
                      <div>
                        <h3>{row.copies[0]?.titleVariants[0]}</h3>
                        <span>
                          {row.kind === "film" ? "TMDB" : "TVDB"}{" "}
                          {row.canonicalId}
                        </span>
                      </div>
                      <StatusBadge>{`${n(row.copyCount)} ${t.copies}`}</StatusBadge>
                    </div>
                    <ul className="copies-list">
                      {row.copies.map((c) => (
                        <li key={c.source}>
                          <strong>{label(c.source)}</strong>
                          <span className="variants">
                            {c.titleVariants.join(" · ")}
                            {c.otherTitleVariants > 0
                              ? ` · +${n(c.otherTitleVariants)} ${t.also}`
                              : ""}
                          </span>
                          <div className="file-counts">
                            <span>
                              {t.reported}: {n(c.files.reported)}
                            </span>
                            <span>
                              {t.absent}: {n(c.files.none)}
                            </span>
                            <span>
                              {t.unknownFiles}: {n(c.files.unknown)}
                            </span>
                          </div>
                          <div className="file-counts">
                            <span>
                              {t.monitoring}: {n(c.monitoring.monitored)}
                            </span>
                            <span>
                              {t.unmonitored}: {n(c.monitoring.unmonitored)}
                            </span>
                            {c.resolutions.length > 0 && (
                              <span>
                                {c.resolutions
                                  .map((r) => `${n(r)}p`)
                                  .join(" · ")}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
            <nav className="pagination" aria-label={t.page}>
              <Button
                disabled={!canNavigate || d.page <= 1}
                onClick={() => requestAction("previous")}
              >
                {t.previous}
              </Button>
              <span>
                {t.page} {n(d.page)}
              </span>
              <Button
                disabled={!canNavigate || d.nextPage === null}
                onClick={() => requestAction("next")}
              >
                {t.next}
              </Button>
            </nav>
          </Panel>
          <p className="view-note">{t.fileNotice}</p>
        </>
      )}
    </main>
  );
}
