import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { CalendarState, CalendarAction } from "./calendar-model";
import type { Language } from "./read-only-app";
const labels = {
  fr: {
    title: "Calendrier ArrPilot",
    subtitle: "Dates déclarées par les sources · UTC · lecture seule",
    waiting: "En attente de la sélection…",
    loading: "Lecture des sources autorisées…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune donnée ancienne n’est réutilisée.",
    partial: "Couverture partielle",
    observed: "Sources observées",
    none: "Aucune source disponible",
    refresh: "Relire",
    fallback:
      "Utilise les outils de la conversation si l’hôte ne permet pas la navigation.",
    sources: "Sources",
    sourceUnavailable: "Source indisponible",
    filterNote: "Filtres de sélection",
    allMonitoring: "Tous les états de surveillance",
    allFiles: "Tous les états de fichier",
    events: "Événements déclarés",
    groups: "Groupes d’événements",
    copies: "Copies déclarées",
    sourceOnly: "Identité locale uniquement",
    from: "Du",
    to: "au",
    filter: "Type d’événement",
    all: "Tous",
    episode: "Épisodes",
    movie: "Films",
    previous: "Précédent",
    next: "Suivant",
    page: "Page",
    empty: "Aucun événement déclaré pour cette page et ce filtre.",
    conflict: "Dates divergentes",
    single: "Source unique",
    same: "Même date déclarée",
    theatricalOn: "Cinéma",
    digitalOn: "Numérique",
    physicalOn: "Physique",
    monitored: "Surveillé",
    unmonitored: "Non surveillé",
    unknown: "Inconnu",
    reported: "Fichier déclaré",
    absent: "Absence déclarée",
    unknownFile: "Fichier inconnu",
    notice:
      "Ce sont des dates et fichiers déclarés, pas des preuves de diffusion, de disponibilité ou de fichier sur le disque.",
  },
  en: {
    title: "ArrPilot calendar",
    subtitle: "Source-declared dates · UTC · read only",
    waiting: "Waiting for the selection…",
    loading: "Reading approved sources…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    partial: "Partial coverage",
    observed: "Observed sources",
    none: "No source available",
    refresh: "Refresh",
    fallback:
      "Use the conversational tools if this host does not support navigation.",
    sources: "Sources",
    sourceUnavailable: "Source unavailable",
    filterNote: "Selection filters",
    allMonitoring: "All monitoring states",
    allFiles: "All file states",
    events: "Declared events",
    groups: "Event groups",
    copies: "Declared copies",
    sourceOnly: "Source-only identity",
    from: "From",
    to: "to",
    filter: "Event type",
    all: "All",
    episode: "Episodes",
    movie: "Movies",
    previous: "Previous",
    next: "Next",
    page: "Page",
    empty: "No declared event for this page and filter.",
    conflict: "Conflicting dates",
    single: "Single copy",
    same: "Same declared date",
    theatricalOn: "Theatrical",
    digitalOn: "Digital",
    physicalOn: "Physical",
    monitored: "Monitored",
    unmonitored: "Unmonitored",
    unknown: "Unknown",
    reported: "Reported file",
    absent: "Declared absent",
    unknownFile: "Unknown file",
    notice:
      "These are declared dates and files, not proof of broadcasts, availability or physical files.",
  },
} as const;
export function CalendarView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: CalendarState;
  language: Language;
  canNavigate: boolean;
  action: (action: CalendarAction) => boolean;
}) {
  const t = labels[language],
    d = state.data;
  const fmt = new Intl.NumberFormat(language),
    n = (v: number) => fmt.format(v);
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const request = (a: CalendarAction) => {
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
      <header className="view-header">
        <div>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        {d && (
          <StatusBadge tone={d.state === "observed" ? "ok" : "warn"}>
            {d.state === "observed"
              ? t.observed
              : d.state === "partial"
                ? t.partial
                : t.none}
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
                ? `${t.page} ${n(d.page)} · ${n(d.totalMatches)} ${t.groups}`
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {state.status === "unavailable" && state.selection && canNavigate && (
        <Button onClick={() => request("refresh")}>{t.refresh}</Button>
      )}
      {d && state.selection && (
        <>
          <p className="view-note">
            {t.from} {state.selection.window.from} {t.to}{" "}
            {state.selection.window.to} (UTC)
          </p>
          <p className="view-note">
            {t.filterNote}:{" "}
            {state.selection.monitoring === "unknown"
              ? t.unknown
              : state.selection.monitoring === "unmonitored"
                ? t.unmonitored
                : state.selection.monitoring === "monitored" ||
                    !state.selection.window.includeUnmonitored
                  ? t.monitored
                  : t.allMonitoring}{" "}
            ·{" "}
            {state.selection.fileState === "unknown"
              ? t.unknownFile
              : state.selection.fileState === "none"
                ? t.absent
                : state.selection.fileState === "reported"
                  ? t.reported
                  : t.allFiles}
          </p>
          <div className="metrics" role="group" aria-label={t.events}>
            <div>
              <span>{t.groups}</span>
              <strong>{n(d.totalMatches)}</strong>
            </div>
            <div>
              <span>{t.copies}</span>
              <strong>{n(d.totalCopies)}</strong>
            </div>
            <div>
              <span>{t.sourceOnly}</span>
              <strong>{n(d.sourceOnlyGroups)}</strong>
            </div>
          </div>
          <Panel title={t.sources} note={t.subtitle}>
            <ul className="source-list">
              {d.sources.map((s) => (
                <li key={s.source}>
                  <div>
                    <strong>{s.kind === "sonarr" ? "Sonarr" : "Radarr"}</strong>
                    <span className="source-id">{s.source}</span>
                  </div>
                  <StatusBadge tone={s.events === null ? "warn" : "ok"}>
                    {s.events === null
                      ? t.sourceUnavailable
                      : `${n(s.events)} ${t.events}`}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel
            title={t.events}
            note={`${t.page} ${n(d.page)}`}
            action={
              canNavigate ? (
                <Button onClick={() => request("refresh")}>{t.refresh}</Button>
              ) : undefined
            }
          >
            <div className="view-controls">
              <label>
                {t.filter}
                <select
                  aria-label={t.filter}
                  value={state.selection.eventKind ?? "all"}
                  disabled={!canNavigate}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    if (v === "all" || v === "episode" || v === "movie-release")
                      request(v);
                  }}
                >
                  <option value="all">{t.all}</option>
                  <option value="episode">{t.episode}</option>
                  <option value="movie-release">{t.movie}</option>
                  {state.selection.eventKind &&
                    ["theatricalOn", "digitalOn", "physicalOn"].includes(
                      state.selection.eventKind,
                    ) && (
                      <option value={state.selection.eventKind}>
                        {
                          t[
                            state.selection.eventKind as
                              "theatricalOn" | "digitalOn" | "physicalOn"
                          ]
                        }
                      </option>
                    )}
                </select>
              </label>
            </div>
            {!d.groups.length ? (
              <p className="empty">
                {d.state === "unavailable" ? t.none : t.empty}
              </p>
            ) : (
              <ul className="works-list">
                {d.groups.map((g, i) => (
                  <li className="work" key={i}>
                    <div className="work-head">
                      <div>
                        <h3>
                          {g.copies[0]!.event.kind === "episode"
                            ? g.copies[0]!.event.seriesTitle
                            : g.copies[0]!.event.title}
                        </h3>
                        <span>
                          {g.day} · {g.kind === "episode" ? t.episode : t.movie}
                        </span>
                      </div>
                      <StatusBadge
                        tone={
                          g.dateConsistency === "different-declared-dates"
                            ? "warn"
                            : ""
                        }
                      >
                        {g.dateConsistency === "different-declared-dates"
                          ? t.conflict
                          : g.identity === "source-only"
                            ? t.sourceOnly
                            : g.dateConsistency === "single-copy"
                              ? t.single
                              : t.same}
                      </StatusBadge>
                    </div>
                    <ul className="copies-list">
                      {g.copies.map((c) => (
                        <li key={c.source}>
                          <strong>
                            {c.event.kind === "episode"
                              ? `${c.event.seriesTitle} S${c.event.seasonNumber} E${c.event.episodeNumber}`
                              : `${c.event.title} · ${c.event.year} · ${t[c.event.releaseKind]}`}
                          </strong>
                          <span className="variants">
                            {c.event.kind === "episode"
                              ? [c.event.airDateUtc, c.event.episodeTitle]
                                  .filter(Boolean)
                                  .join(" · ")
                              : c.event.day}
                          </span>
                          <span className="source-id">{c.source}</span>
                          <div className="file-counts">
                            <span>
                              {c.event.monitored === null
                                ? t.unknown
                                : c.event.monitored
                                  ? t.monitored
                                  : t.unmonitored}
                            </span>
                            <span>
                              {c.event.hasFile === null
                                ? t.unknownFile
                                : c.event.hasFile
                                  ? t.reported
                                  : t.absent}
                            </span>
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
                onClick={() => request("previous")}
              >
                {t.previous}
              </Button>
              <span>
                {t.page} {n(d.page)}
              </span>
              <Button
                disabled={!canNavigate || d.nextPage === null}
                onClick={() => request("next")}
              >
                {t.next}
              </Button>
            </nav>
          </Panel>
          <p className="view-note">{t.notice}</p>
        </>
      )}
    </main>
  );
}
