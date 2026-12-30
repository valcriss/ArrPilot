import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { Language } from "./read-only-app";
import type { QueueAction, QueueRow, QueueState } from "./queue-model";

const states: Record<QueueRow["state"], [string, string]> = {
  queued: ["En file", "Queued"],
  delayed: ["Retardé", "Delayed"],
  downloading: ["En téléchargement", "Downloading"],
  paused: ["En pause", "Paused"],
  "import-blocked": ["Import bloqué", "Import blocked"],
  "import-pending": ["Import en attente", "Import pending"],
  importing: ["Import en cours", "Importing"],
  "import-reported": ["Import signalé", "Reported import"],
  "transfer-reported-complete": [
    "Transfert signalé terminé",
    "Reported transfer complete",
  ],
  "failure-pending": ["Échec en attente", "Failure pending"],
  failure: ["Échec signalé", "Reported failure"],
  ignored: ["Ignoré", "Ignored"],
  "client-unavailable": ["Client indisponible", "Client unavailable"],
  warning: ["Avertissement", "Warning"],
  fallback: ["État de repli", "Fallback"],
  unknown: ["Inconnu", "Unknown"],
};
const text = {
  fr: {
    title: "File de téléchargements",
    subtitle: "Une source sélectionnée · lecture seule",
    awaiting: "En attente de la sélection…",
    loading: "Lecture de la file autorisée…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    fallback:
      "Utilise la réponse de la conversation si la vue ou la navigation est indisponible.",
    refresh: "Relire",
    previous: "Page précédente",
    next: "Page suivante",
    source: "Source sélectionnée",
    page: "Page",
    count: "Entrées déclarées par Arr (pas des transferts uniques)",
    shown: "Entrées sur cette page",
    empty: "Aucune entrée observée sur cette page.",
    unknown: "Inconnu",
    untitled: "Entrée sans libellé",
    progress: "Progression signalée",
    size: "Taille",
    remaining: "Restant",
    estimated: "Estimation native",
    quality: "Résolution signalée",
    at: "Observé le",
    filter: "Filtre natif",
    limit: "Limite de 100 pages atteinte par la file.",
    disclaimer:
      "Les états et estimations sont ceux déclarés par Arr, pas une preuve de téléchargement réussi, d’import ou de fichier. Aucun accès direct au client de téléchargement et aucune écriture.",
  },
  en: {
    title: "Download queue",
    subtitle: "One selected source · read only",
    awaiting: "Waiting for selection…",
    loading: "Reading the authorized queue…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    fallback:
      "Use the conversational response if the view or navigation is unavailable.",
    refresh: "Refresh",
    previous: "Previous page",
    next: "Next page",
    source: "Selected source",
    page: "Page",
    count: "Entries reported by Arr (not unique transfers)",
    shown: "Entries on this page",
    empty: "No entries observed on this page.",
    unknown: "Unknown",
    untitled: "Untitled entry",
    progress: "Reported progress",
    size: "Size",
    remaining: "Remaining",
    estimated: "Native estimate",
    quality: "Reported resolution",
    at: "Observed at",
    filter: "Native filter",
    limit: "The queue exceeds the 100-page limit.",
    disclaimer:
      "Status and estimates are reported by Arr, not proof of successful download, import or file existence. No direct download-client access or writes.",
  },
} as const;
export function QueueView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: QueueState;
  language: Language;
  canNavigate: boolean;
  action: (a: QueueAction) => boolean;
}) {
  const t = text[language],
    lang = language === "fr" ? 0 : 1;
  const n = new Intl.NumberFormat(language);
  const formatBytes = (value: number | null) => {
    if (value === null) return t.unknown;
    const units =
      language === "fr"
        ? ["o", "Kio", "Mio", "Gio", "Tio"]
        : ["B", "KiB", "MiB", "GiB", "TiB"];
    let unit = 0,
      amount = value;
    while (amount >= 1024 && unit < units.length - 1) {
      amount /= 1024;
      unit++;
    }
    return `${n.format(Math.round(amount * 10) / 10)} ${units[unit]}`;
  };
  const formatTime = (value: string) =>
    new Date(value).toLocaleString(language);
  const data = state.data,
    q = state.selection;
  const statusRef = useRef<HTMLParagraphElement>(null);
  const local = useRef<number | null>(null);
  const navigate = (a: QueueAction) => {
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
              {data.kind === "sonarr" ? "Sonarr" : "Radarr"} · {t.page}{" "}
              {n.format(data.page)}
            </p>
            <p>
              {t.at}:{" "}
              <time dateTime={data.observedAt}>
                {formatTime(data.observedAt)}
              </time>
            </p>
            {q.filters && (
              <p>
                {t.filter}:{" "}
                {[q.filters.nativeStatus, q.filters.protocol]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            <p>
              {t.count}: {n.format(data.totalRecords)}
            </p>
            {data.beyondPageLimit && <p className="view-note">{t.limit}</p>}
            {data.rows.length === 0 ? (
              <p>{t.empty}</p>
            ) : (
              <ul className="copies-list">
                {data.rows.map((r, i) => (
                  <li key={i}>
                    <div className="work-head">
                      <h3 className="diagnostic-heading">
                        {r.label ?? t.untitled}
                      </h3>
                      <StatusBadge
                        tone={
                          r.state === "failure" ||
                          r.state === "import-blocked" ||
                          r.state === "warning"
                            ? "warn"
                            : ""
                        }
                      >
                        {states[r.state][lang]}
                      </StatusBadge>
                    </div>
                    <p>
                      {t.progress}:{" "}
                      {r.progress === null
                        ? t.unknown
                        : `${n.format(r.progress)} %`}
                    </p>
                    <p>
                      {t.size}: {formatBytes(r.sizeBytes)} · {t.remaining}:{" "}
                      {formatBytes(r.remainingBytes)}
                    </p>
                    {r.telemetry?.reportedResolution != null && (
                      <p>
                        {t.quality}: {r.telemetry.reportedResolution}p
                      </p>
                    )}
                    {r.telemetry?.protocol && <p>{r.telemetry.protocol}</p>}
                    {r.telemetry?.estimatedCompletionAt && (
                      <p>
                        {t.estimated}:{" "}
                        <time dateTime={r.telemetry.estimatedCompletionAt}>
                          {formatTime(r.telemetry.estimatedCompletionAt)}
                        </time>
                      </p>
                    )}
                  </li>
                ))}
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
