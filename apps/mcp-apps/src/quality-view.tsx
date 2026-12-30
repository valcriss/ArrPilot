import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { Language } from "./read-only-app";
import type { QualityAction, QualityState } from "./quality-model";
const labels = {
  fr: {
    title: "Profils de qualité natifs",
    subtitle: "Une source sélectionnée · lecture seule",
    awaiting: "En attente de la sélection…",
    loading: "Lecture des profils autorisés…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    fallback:
      "Utilise la réponse de la conversation si la vue ou la navigation est indisponible.",
    source: "Source sélectionnée",
    at: "Observé le",
    profiles: "Profils déclarés",
    empty: "Aucun profil observé.",
    refresh: "Relire",
    back: "Retour aux profils",
    details: "Consulter le profil",
    profile: "Profil sélectionné",
    upgradeAllowed: "Améliorations autorisées",
    upgradeOff: "Améliorations désactivées",
    cutoff: "Seuil déclaré",
    notObserved: "Profil non observé dans cette source.",
    detailUnavailable:
      "Détail du profil indisponible ; le résumé reste déclaré.",
    group: "Groupe",
    quality: "Qualité",
    allowed: "Autorisé",
    notAllowed: "Non autorisé",
    unknown: "Inconnu",
    nativeOrder: "Ordre natif des qualités et groupes",
    emptyOrder: "Aucun rang déclaré.",
    formats: "Scores des formats personnalisés",
    emptyFormats: "Aucun score de format déclaré.",
    minimum: "Score minimal",
    target: "Cible de score déclarée",
    upgradeMinimum: "Minimum pour amélioration",
    formatUnavailable: "Scores de formats indisponibles.",
    disclaimer:
      "Ordre et réglages natifs déclarés uniquement. Aucune conformité individuelle, preuve de fichier, éligibilité à un téléchargement ou modification du profil.",
  },
  en: {
    title: "Native quality profiles",
    subtitle: "One selected source · read only",
    awaiting: "Waiting for selection…",
    loading: "Reading authorized profiles…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    fallback:
      "Use the conversational response if the view or navigation is unavailable.",
    source: "Selected source",
    at: "Observed at",
    profiles: "Reported profiles",
    empty: "No profiles observed.",
    refresh: "Refresh",
    back: "Back to profiles",
    details: "View profile",
    profile: "Selected profile",
    upgradeAllowed: "Upgrades allowed",
    upgradeOff: "Upgrades disabled",
    cutoff: "Reported cutoff",
    notObserved: "Profile not observed on this source.",
    detailUnavailable: "Profile detail unavailable; summary remains reported.",
    group: "Group",
    quality: "Quality",
    allowed: "Allowed",
    notAllowed: "Not allowed",
    unknown: "Unknown",
    nativeOrder: "Native quality and group order",
    emptyOrder: "No reported ranks.",
    formats: "Custom format scores",
    emptyFormats: "No reported format scores.",
    minimum: "Minimum score",
    target: "Reported score target",
    upgradeMinimum: "Minimum upgrade score",
    formatUnavailable: "Format scores unavailable.",
    disclaimer:
      "Reported native order and settings only. No individual compliance, file proof, download eligibility or profile changes.",
  },
} as const;
export function QualityView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: QualityState;
  language: Language;
  canNavigate: boolean;
  action: (action: QualityAction) => boolean;
}) {
  const t = labels[language],
    n = new Intl.NumberFormat(language),
    data = state.data,
    q = state.selection;
  const detail =
    data?.selected.state === "observed" ? data.selected.profile : null;
  const format = (value: number | null) =>
    value === null ? t.unknown : n.format(value);
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const navigate = (a: QualityAction) => {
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
  const badge = (allowed: boolean) => (
    <StatusBadge tone={allowed ? "" : "warn"}>
      {allowed ? t.allowed : t.notAllowed}
    </StatusBadge>
  );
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
                ? `${t.profiles}: ${format(data.profiles.length)}`
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {q &&
        canNavigate &&
        (state.status === "ready" || state.status === "unavailable") && (
          <div className="work-head">
            <Button onClick={() => navigate("refresh")}>{t.refresh}</Button>
            {q.profileId !== undefined && (
              <Button onClick={() => navigate("back")}>{t.back}</Button>
            )}
          </div>
        )}
      {q && data && (
        <Panel title={t.source} note={q.source}>
          <p>
            {data.kind === "sonarr" ? "Sonarr" : "Radarr"} · {t.at}:{" "}
            <time dateTime={data.observedAt}>
              {new Date(data.observedAt).toLocaleString(language)}
            </time>
          </p>
          <h3>{t.profiles}</h3>
          {data.profiles.length === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <ul className="copies-list">
              {data.profiles.map((p) => (
                <li key={p.id}>
                  <div className="work-head">
                    <h4 className="diagnostic-heading">{p.name}</h4>
                    <StatusBadge tone={p.upgradeAllowed ? "" : "warn"}>
                      {p.upgradeAllowed ? t.upgradeAllowed : t.upgradeOff}
                    </StatusBadge>
                  </div>
                  <p>
                    {t.cutoff}: {format(p.cutoffId)}
                  </p>
                  {canNavigate && (
                    <Button
                      disabled={q.profileId === p.id}
                      onClick={() =>
                        navigate({ kind: "select", profileId: p.id })
                      }
                      aria-label={t.details + ": " + p.name}
                    >
                      {t.details}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {data.selected.state === "not-observed" && (
            <p className="view-note">{t.notObserved}</p>
          )}
          {data.selected.state === "detail-unavailable" && (
            <p className="view-note">{t.detailUnavailable}</p>
          )}
          {detail && (
            <section aria-label={t.profile}>
              <h3>
                {t.profile}: {detail.name}
              </h3>
              <p>
                {t.cutoff}:{" "}
                {detail.cutoff.kind === "unknown"
                  ? t.unknown + " (" + format(detail.cutoff.id) + ")"
                  : detail.cutoff.name +
                    " (" +
                    format(detail.cutoff.id) +
                    ")"}{" "}
                {detail.cutoff.kind !== "unknown" &&
                  badge(detail.cutoff.allowed)}
              </p>
              <h4>{t.nativeOrder}</h4>
              {detail.orderedItems.length === 0 ? (
                <p>{t.emptyOrder}</p>
              ) : (
                <ol className="copies-list">
                  {detail.orderedItems.map((item, index) =>
                    item.kind === "quality" ? (
                      <li key={item.quality.id}>
                        <div className="work-head">
                          <span>
                            {index + 1}. {t.quality}: {item.quality.name}
                          </span>
                          {badge(item.quality.allowed)}
                        </div>
                      </li>
                    ) : (
                      <li key={item.id}>
                        <div className="work-head">
                          <span>
                            {index + 1}. {t.group}: {item.name}
                          </span>
                          {badge(item.allowed)}
                        </div>
                        <ul>
                          {item.qualities.map((child) => (
                            <li key={child.id}>
                              <span>{child.name} </span>
                              {badge(child.allowed)}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ),
                  )}
                </ol>
              )}
              <h4>{t.formats}</h4>
              <p>
                {t.minimum}: {format(detail.minFormatScore)} · {t.target}:{" "}
                {format(detail.cutoffFormatScore)} · {t.upgradeMinimum}:{" "}
                {format(detail.minUpgradeFormatScore)}
              </p>
              {detail.formatScores === null ? (
                <p>{t.formatUnavailable}</p>
              ) : detail.formatScores.length === 0 ? (
                <p>{t.emptyFormats}</p>
              ) : (
                <ul className="copies-list">
                  {detail.formatScores.map((f) => (
                    <li key={f.id}>
                      {f.name}: {format(f.score)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </Panel>
      )}
      <p className="view-note">{t.disclaimer}</p>
    </main>
  );
}
