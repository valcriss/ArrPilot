import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type {
  DiagnosticsState,
  DiagnosticsAction,
  Finding,
} from "./diagnostics-model";
import type { Language } from "./read-only-app";

const codeLabels: Record<Finding["code"], [string, string]> = {
  "source-operational": ["Source opérationnelle", "Source operational"],
  "source-degraded": ["Source dégradée", "Source degraded"],
  "source-unavailable": ["Source indisponible", "Source unavailable"],
  "source-auth-rejected": [
    "Authentification refusée",
    "Authentication rejected",
  ],
  "source-incompatible": ["Version incompatible", "Incompatible version"],
  "source-maintenance": ["Source en maintenance", "Source in maintenance"],
  "health-missing": [
    "Observation de santé manquante",
    "Health observation missing",
  ],
  "health-stale": ["Observation de santé ancienne", "Health observation stale"],
  "health-unknown": ["État de santé inconnu", "Health unknown"],
  "version-changed": ["Version modifiée", "Version changed"],
  "source-incident": ["Incident de source", "Source incident"],
  "native-health-warning": ["Avertissement natif", "Native health warning"],
  "native-health-error": ["Erreur de santé native", "Native health error"],
  "storage-warning": ["Avertissement de stockage", "Storage warning"],
  "storage-critical": ["Stockage critique", "Critical storage"],
  "latency-warning": ["Latence élevée", "High latency"],
  "downloads-missing": [
    "Observation des téléchargements manquante",
    "Download observation missing",
  ],
  "downloads-stale": [
    "Observation des téléchargements ancienne",
    "Download observation stale",
  ],
  "downloads-unavailable": [
    "Téléchargements non observables",
    "Downloads unavailable",
  ],
  "downloads-maintenance": [
    "Téléchargements en maintenance",
    "Downloads in maintenance",
  ],
  "queue-incomplete": [
    "File partiellement observée",
    "Queue observation incomplete",
  ],
  "history-incomplete": [
    "Historique partiellement observé",
    "History observation incomplete",
  ],
  "queue-blocked": ["Entrées bloquées dans la file", "Blocked queue entries"],
  "queue-failed": ["Échecs signalés dans la file", "Reported queue failures"],
  "history-failures": [
    "Échecs signalés dans l’historique",
    "Reported history failures",
  ],
  "possible-stagnation": ["Stagnation possible", "Possible stagnation"],
};
const certaintyLabels: Record<Finding["certainty"], [string, string]> = {
  reported: ["Signalé", "Reported"],
  derived: ["Déduit", "Derived"],
  possible: ["Possible", "Possible"],
  unknown: ["Inconnu", "Unknown"],
};
const severityLabels: Record<Finding["severity"], [string, string]> = {
  information: ["Information", "Information"],
  warning: ["Avertissement", "Warning"],
  error: ["Erreur", "Error"],
  critical: ["Critique", "Critical"],
};
const evidenceLabels: Record<Finding["evidence"], [string, string]> = {
  health: ["Santé", "Health"],
  version: ["Version", "Version"],
  alert: ["Alerte", "Alert"],
  queue: ["File", "Queue"],
  history: ["Historique", "History"],
};
const recommendations: Record<Finding["recommendation"], [string, string]> = {
  none: ["Aucune action proposée", "No suggested action"],
  "check-source": ["Vérifier la source", "Check the source"],
  "check-credentials": [
    "Vérifier la configuration d’accès (ne pas partager de secret)",
    "Check access configuration (do not share secrets)",
  ],
  "check-version": ["Vérifier la version", "Check the version"],
  "check-arr-health": ["Consulter la santé Arr", "Review Arr health"],
  "check-storage": ["Vérifier le stockage", "Check storage"],
  "check-arr-queue": ["Consulter la file Arr", "Review Arr queue"],
  "check-arr-history": ["Consulter l’historique Arr", "Review Arr history"],
  "wait-for-observation": [
    "Attendre une observation",
    "Wait for an observation",
  ],
};
const labels = {
  fr: {
    title: "Diagnostic ArrPilot",
    subtitle:
      "Deux à huit sources sélectionnées · observations stockées · lecture seule",
    awaiting: "En attente de la sélection…",
    loading: "Lecture des observations autorisées…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune donnée ancienne n’est réutilisée.",
    refresh: "Relire",
    fallback:
      "Utilise les outils de la conversation si l’hôte ne permet pas la relecture.",
    partial: "Couverture partielle",
    observed: "Sources observées",
    source: "Source",
    sourceUnavailable: "Source indisponible",
    complete: "Observation disponible",
    snapshot: "Instantané stocké",
    findings: "Constats",
    none: "Aucun constat dans cet instantané. Ce n’est pas une preuve d’absence de problème.",
    count: "Entrées signalées (pas des transferts uniques)",
    threshold: "Seuil",
    minutes: "min",
    timeUnknown: "Date inconnue",
    recommendation: "Suggestion",
    notice:
      "Pas de contrôle direct d’Arr, d’indexeur, du client de téléchargement ou du disque. Pas de preuve de cause, de transfert réussi ou d’état global.",
  },
  en: {
    title: "ArrPilot diagnostics",
    subtitle: "Two to eight selected sources · stored observations · read only",
    awaiting: "Waiting for the selection…",
    loading: "Reading approved observations…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    refresh: "Refresh",
    fallback:
      "Use the conversational tools if this host does not support refresh.",
    partial: "Partial coverage",
    observed: "Observed sources",
    source: "Source",
    sourceUnavailable: "Source unavailable",
    complete: "Observation available",
    snapshot: "Stored snapshot",
    findings: "Findings",
    none: "No findings in this snapshot. This does not prove that there is no issue.",
    count: "Reported entries (not unique transfers)",
    threshold: "Threshold",
    minutes: "min",
    timeUnknown: "Unknown date",
    recommendation: "Suggestion",
    notice:
      "No direct Arr, indexer, download client or disk check. No causal, successful transfer or global status proof.",
  },
} as const;
export function DiagnosticsView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: DiagnosticsState;
  language: Language;
  canNavigate: boolean;
  action: (action: DiagnosticsAction) => boolean;
}) {
  const t = labels[language],
    d = state.data,
    lang = language === "fr" ? 0 : 1;
  const n = new Intl.NumberFormat(language);
  const formatTime = (ms: number | null) =>
    ms === null ? t.timeUnknown : new Date(ms).toISOString();
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const refresh = () => {
    local.current = state.version + 1;
    if (!action("refresh")) local.current = null;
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
          <StatusBadge
            tone={d.partialSources || d.unavailableSources ? "warn" : ""}
          >
            {d.partialSources || d.unavailableSources ? t.partial : t.observed}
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
          ? t.awaiting
          : state.status === "loading"
            ? t.loading
            : state.status === "unavailable"
              ? t.unavailable
              : d
                ? `${d.observedSources}/${d.sources.length} · ${t.observed}`
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {state.selection &&
        canNavigate &&
        (state.status === "ready" || state.status === "unavailable") && (
          <Button onClick={refresh}>{t.refresh}</Button>
        )}
      {d && (
        <>
          <p className="view-note">
            {t.snapshot}:{" "}
            <time dateTime={formatTime(d.observedAtMs)}>
              {formatTime(d.observedAtMs)}
            </time>
          </p>
          {d.sources.map((s, i) => (
            <Panel
              key={s.source}
              title={`${t.source} ${i + 1}`}
              note={s.source}
            >
              <div className="work">
                {s.state === "unavailable" ? (
                  <StatusBadge tone="warn">{t.sourceUnavailable}</StatusBadge>
                ) : (
                  <>
                    <div className="work-head">
                      <StatusBadge
                        tone={
                          s.result.evidenceState === "partial" ? "warn" : ""
                        }
                      >
                        {s.result.evidenceState === "partial"
                          ? t.partial
                          : t.complete}
                      </StatusBadge>
                      <StatusBadge
                        tone={s.highestSeverity === "information" ? "" : "warn"}
                      >
                        {severityLabels[s.highestSeverity][lang]}
                      </StatusBadge>
                    </div>
                    <h3>{t.findings}</h3>
                    {s.result.findings.length === 0 ? (
                      <p className="view-note">{t.none}</p>
                    ) : (
                      <ul className="copies-list">
                        {s.result.findings.map((f, i) => (
                          <li key={i}>
                            <div className="work-head">
                              <h4 className="diagnostic-heading">
                                {codeLabels[f.code][lang]}
                              </h4>
                              <StatusBadge
                                tone={
                                  f.severity === "information" ? "" : "warn"
                                }
                              >
                                {severityLabels[f.severity][lang]}
                              </StatusBadge>
                            </div>
                            <p className="view-note">
                              {certaintyLabels[f.certainty][lang]} ·{" "}
                              {evidenceLabels[f.evidence][lang]} ·{" "}
                              {formatTime(f.observedAtMs)}
                            </p>
                            {f.count !== undefined && (
                              <p>
                                {t.count}: {n.format(f.count)}
                              </p>
                            )}
                            {f.thresholdMinutes !== undefined && (
                              <p>
                                {t.threshold}: {n.format(f.thresholdMinutes)}{" "}
                                {t.minutes}
                              </p>
                            )}
                            <p className="view-note">
                              {t.recommendation}:{" "}
                              {recommendations[f.recommendation][lang]}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </Panel>
          ))}
          <p className="view-note">{t.notice}</p>
        </>
      )}
    </main>
  );
}
