import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { Language } from "./read-only-app";
import type { HealthAction, HealthState, HealthStatus } from "./health-model";
const status: Record<HealthStatus, [string, string]> = {
  operational: ["Opérationnel", "Operational"],
  degraded: ["Dégradé", "Degraded"],
  unavailable: ["Indisponible", "Unavailable"],
  "auth-rejected": ["Authentification refusée", "Authentication rejected"],
  incompatible: ["Incompatible", "Incompatible"],
  maintenance: ["Maintenance", "Maintenance"],
  unknown: ["Inconnu", "Unknown"],
};
const resolution = {
  "observed-recovery": ["Rétablissement observé", "Observed recovery"],
  "activation-ended": ["Activation terminée", "Activation ended"],
  restored: ["Interrompu par restauration", "Interrupted by restore"],
} as const;
const labels = {
  fr: {
    title: "Supervision ArrPilot",
    subtitle: "Une source autorisée · observations stockées · lecture seule",
    awaiting: "En attente de la sélection…",
    loading: "Lecture des observations autorisées…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    fallback:
      "Utilise les outils de la conversation si la vue ou la relecture est indisponible.",
    refresh: "Relire",
    source: "Source sélectionnée",
    period: "Période",
    days: "j",
    coverage: "Couverture observée",
    availability: "Disponibilité des périodes éligibles observées",
    operational: "Temps opérationnel éligible observé",
    checks: "Contrôles observés",
    error: "Proportion d’erreurs",
    latest: "Dernière observation",
    stale: "Observation ancienne",
    unknown: "Inconnu",
    at: "Observé le",
    duration: "Répartition du temps",
    latency: "Latence des contrôles",
    mean: "Moyenne",
    median: "Médiane",
    p95: "95e percentile",
    approx: "Quantiles approximatifs à 100 ms",
    incidents: "Incidents observés",
    open: "Ouvert",
    closed: "Clôturé",
    truncated: "Historique des incidents limité.",
    empty:
      "Aucun incident dans cet historique. Ce n’est pas une preuve d’absence de panne.",
    notice:
      "La disponibilité est calculée sur les périodes éligibles observées ; l’inconnu et la maintenance ne sont pas du temps disponible. Les incidents ne prouvent pas une panne continue. Aucun contrôle direct, aucune écriture.",
  },
  en: {
    title: "ArrPilot supervision",
    subtitle: "One authorized source · stored observations · read only",
    awaiting: "Waiting for selection…",
    loading: "Reading authorized observations…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    fallback: "Use conversational tools if the view or refresh is unavailable.",
    refresh: "Refresh",
    source: "Selected source",
    period: "Period",
    days: "d",
    coverage: "Observed coverage",
    availability: "Availability during observed eligible periods",
    operational: "Operational time observed and eligible",
    checks: "Observed checks",
    error: "Error ratio",
    latest: "Latest observation",
    stale: "Stale observation",
    unknown: "Unknown",
    at: "Observed at",
    duration: "Time breakdown",
    latency: "Check latency",
    mean: "Mean",
    median: "Median",
    p95: "95th percentile",
    approx: "Approximate quantiles to 100 ms",
    incidents: "Observed incidents",
    open: "Open",
    closed: "Closed",
    truncated: "Incident history is limited.",
    empty:
      "No incidents in this history. This does not prove there was no outage.",
    notice:
      "Availability concerns observed eligible periods; unknown and maintenance time is not available time. Incident elapsed time does not prove continuous outage. No direct checks or writes.",
  },
} as const;
const periods = [1, 7, 30, 365] as const;
export function HealthView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: HealthState;
  language: Language;
  canNavigate: boolean;
  action: (a: HealthAction) => boolean;
}) {
  const t = labels[language],
    lang = language === "fr" ? 0 : 1,
    d = state.data,
    q = state.selection;
  const n = new Intl.NumberFormat(language, { maximumFractionDigits: 1 }),
    p = new Intl.NumberFormat(language, {
      style: "percent",
      maximumFractionDigits: 1,
    });
  const ratio = (v: number | null) => (v === null ? t.unknown : p.format(v));
  const duration = (ms: number) => {
    if (ms === 0) return "0 ms";
    if (ms < 1000) return `${n.format(ms)} ms`;
    if (ms < 60000) return `${n.format(ms / 1000)} s`;
    if (ms < 3600000) return `${n.format(ms / 60000)} min`;
    return `${n.format(ms / 3600000)} h`;
  };
  const time = (at: number) => new Date(at).toISOString();
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const navigate = (a: HealthAction) => {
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
                ? `${t.coverage}: ${ratio(d.statistics.coverageRatio)}`
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {q &&
        canNavigate &&
        (state.status === "ready" || state.status === "unavailable") && (
          <Button onClick={() => navigate("refresh")}>{t.refresh}</Button>
        )}
      {d && q && (
        <>
          {canNavigate && (
            <div className="work-head" role="group" aria-label={t.period}>
              {periods.map((v) => (
                <Button
                  key={v}
                  disabled={q.days === v}
                  onClick={() => navigate(v)}
                >
                  {v} {t.days}
                </Button>
              ))}
            </div>
          )}
          <Panel title={t.source} note={d.source}>
            <div className="work">
              <p>
                {t.at}:{" "}
                <time dateTime={time(d.observedAtMs)}>
                  {time(d.observedAtMs)}
                </time>
              </p>
              <p>
                {t.period}: {time(d.statistics.fromMs)} –{" "}
                {time(d.statistics.toMs)}
              </p>
              <h3>{t.latest}</h3>
              {d.latest ? (
                <div className="work-head">
                  <StatusBadge
                    tone={
                      d.latest.stale || d.latest.state !== "operational"
                        ? "warn"
                        : ""
                    }
                  >
                    {`${status[d.latest.state][lang]}${d.latest.stale ? ` · ${t.stale}` : ""}`}
                  </StatusBadge>
                  <time dateTime={time(d.latest.observedAtMs)}>
                    {time(d.latest.observedAtMs)}
                  </time>
                </div>
              ) : (
                <StatusBadge tone="warn">{t.unknown}</StatusBadge>
              )}
              <p>
                {t.coverage}: {ratio(d.statistics.coverageRatio)}
              </p>
              <p>
                {t.availability}: {ratio(d.statistics.availableRatio)}
              </p>
              <p>
                {t.operational}: {ratio(d.statistics.operationalRatio)}
              </p>
              <p>
                {t.checks}: {n.format(d.statistics.observedChecks)} · {t.error}:{" "}
                {ratio(d.statistics.errorRatio)}
              </p>
              <h3>{t.duration}</h3>
              <ul className="copies-list">
                {Object.entries(d.statistics.duration).map(([key, value]) => (
                  <li key={key}>
                    {status[key as HealthStatus][lang]}: {duration(value)}
                  </li>
                ))}
              </ul>
              <h3>{t.latency}</h3>
              {d.statistics.latency ? (
                <p>
                  {t.mean}: {n.format(d.statistics.latency.meanMs)} ms ·{" "}
                  {t.median}: {n.format(d.statistics.latency.medianMs)} ms ·{" "}
                  {t.p95}: {n.format(d.statistics.latency.p95Ms)} ms
                </p>
              ) : (
                <p>{t.unknown}</p>
              )}
              {d.quantilePrecisionMs === 100 && (
                <p className="view-note">{t.approx}</p>
              )}
            </div>
          </Panel>
          <Panel title={t.incidents} note={t.subtitle}>
            <div className="work">
              {d.incidentsTruncated && (
                <p className="view-note">{t.truncated}</p>
              )}
              {d.incidents.length === 0 ? (
                <p>{t.empty}</p>
              ) : (
                <ul className="copies-list">
                  {d.incidents.map((i) => (
                    <li key={i.id}>
                      <div className="work-head">
                        <h3>{status[i.reason][lang]}</h3>
                        <StatusBadge tone={i.closedAtMs === null ? "warn" : ""}>
                          {i.closedAtMs === null ? t.open : t.closed}
                        </StatusBadge>
                      </div>
                      <p>
                        <time dateTime={time(i.openedAtMs)}>
                          {time(i.openedAtMs)}
                        </time>
                      </p>
                      {i.closedAtMs !== null && i.resolution && (
                        <p>
                          {resolution[i.resolution][lang]} ·{" "}
                          <time dateTime={time(i.closedAtMs)}>
                            {time(i.closedAtMs)}
                          </time>
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
        </>
      )}
      <p className="view-note">{t.notice}</p>
    </main>
  );
}
