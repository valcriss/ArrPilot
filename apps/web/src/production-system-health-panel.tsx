import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useEffect, useState } from "react";
import type { Locale } from "./i18n";

const backupStates = [
  "unknown",
  "pending",
  "failed",
  "verified",
  "missing-or-changed",
] as const;
type BackupState = (typeof backupStates)[number];
const archiveEvidenceStates = [
  "unknown",
  "verified",
  "missing-or-changed",
] as const;
type BackupEvidence = {
  archive: (typeof archiveEvidenceStates)[number];
  lastSuccessAtMs: number | null;
  overdue: boolean;
  attemptsToday: number;
};
const sourceStates = [
  "operational",
  "degraded",
  "unavailable",
  "maintenance",
  "unknown",
] as const;
type Loop = "not-installed" | "idle" | "running";
type Report = {
  observedAtMs: number;
  uptimeSeconds: number;
  rssBytes: number;
  allocatedBytes: number;
  reusableBytes: number;
  databaseWal: boolean;
  sourcesEnabled: number;
  sourcesDrafts: number;
  sources: Record<(typeof sourceStates)[number], number>;
  activeAlerts: number;
  unresolvedCommands: number;
  scheduler: Loop;
  collector: Loop;
  mcpAvailable: boolean;
  backup: BackupState;
  backupEvidence?: BackupEvidence;
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid system health");
  return value as Record<string, unknown>;
}
function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw Error("Invalid system health count");
  return value;
}
function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw Error("Invalid system health flag");
  return value;
}
function loop(value: unknown): Loop {
  if (value === null) return "not-installed";
  const item = record(value);
  const installed = flag(item.installed),
    running = flag(item.running);
  if (!installed && running) throw Error("Invalid system health loop");
  return !installed ? "not-installed" : running ? "running" : "idle";
}
/** Only the narrow numeric/state projection is used in the UI. Never render
 * raw remote messages, notification identifiers, paths, or unknown fields. */
export function readProductionSystemHealthPanel(value: unknown): Report {
  const root = record(value),
    db = record(root.database),
    sources = record(root.sources),
    process = record(root.process),
    runtime = record(root.runtime);
  const observedAtMs = count(root.observedAtMs),
    allocatedBytes = count(db.allocatedBytes),
    reusableBytes = count(db.reusableBytes),
    enabled = count(sources.enabled),
    parsedSources = Object.fromEntries(
      sourceStates.map((state) => [state, count(sources[state])]),
    ) as Report["sources"];
  const backup = runtime.backupStatus;
  if (
    observedAtMs === 0 ||
    observedAtMs > 8_640_000_000_000_000 ||
    reusableBytes > allocatedBytes ||
    (db.journalMode !== "wal" && db.journalMode !== "other") ||
    Object.values(parsedSources).reduce((a, b) => a + b, 0) !== enabled ||
    !backupStates.includes(backup as BackupState)
  )
    throw Error("Invalid system health status");
  let backupEvidence: BackupEvidence | undefined;
  if (runtime.backup !== undefined) {
    const details = record(runtime.backup),
      archive = details.archiveEvidence,
      lastSuccessAtMs =
        details.lastSuccessAtMs === null
          ? null
          : count(details.lastSuccessAtMs),
      attemptsToday = count(details.attemptsToday);
    if (
      details.enabled !== true ||
      details.state !== backup ||
      !archiveEvidenceStates.includes(archive as BackupEvidence["archive"]) ||
      (lastSuccessAtMs !== null &&
        (lastSuccessAtMs === 0 || lastSuccessAtMs > 8_640_000_000_000_000)) ||
      attemptsToday > 3 ||
      (archive === "verified" && lastSuccessAtMs === null) ||
      (backup === "verified" && archive !== "verified")
    )
      throw Error("Invalid backup evidence");
    backupEvidence = {
      archive: archive as BackupEvidence["archive"],
      lastSuccessAtMs,
      attemptsToday,
      overdue: flag(details.overdue),
    };
  } else if (backup !== "unknown") {
    throw Error("Missing backup evidence");
  }
  return {
    observedAtMs,
    uptimeSeconds: count(process.uptimeSeconds),
    rssBytes: count(process.rssBytes),
    allocatedBytes,
    reusableBytes,
    databaseWal: db.journalMode === "wal",
    sourcesEnabled: enabled,
    sourcesDrafts: count(sources.drafts),
    sources: parsedSources,
    activeAlerts: count(root.activeAlerts),
    unresolvedCommands: count(root.unresolvedCommands),
    scheduler: loop(runtime.scheduler),
    collector: loop(runtime.collector),
    mcpAvailable: flag(runtime.mcpAvailable),
    backup: backup as BackupState,
    ...(backupEvidence ? { backupEvidence } : {}),
  };
}
type State =
  | { kind: "loading" | "hidden" | "unavailable" }
  | { kind: "ready"; report: Report };

export function ProductionSystemHealthPanel({ locale }: { locale: Locale }) {
  const fr = locale === "fr";
  const text = (f: string, e: string) => (fr ? f : e);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    async function read(): Promise<State> {
      const response = await fetch("/health/details", {
        credentials: "same-origin",
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if ([401, 403, 404].includes(response.status)) return { kind: "hidden" };
      if (!response.ok) return { kind: "unavailable" };
      return {
        kind: "ready",
        report: readProductionSystemHealthPanel(await response.json()),
      };
    }
    void read().then(
      (next) => {
        if (!controller.signal.aborted) setState(next);
      },
      () => {
        if (!controller.signal.aborted) setState({ kind: "unavailable" });
      },
    );
    return () => controller.abort();
  }, [revision]);
  if (state.kind === "hidden") return null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const mib = (bytes: number) => number.format(bytes / 1048576) + " MiB";
  const loopLabel = (value: Loop) =>
    value === "not-installed"
      ? text("Non installé", "Not installed")
      : value === "running"
        ? text("En cours", "Running")
        : text("En attente", "Idle");
  const sourceLabels = {
    operational: text("Opérationnelles", "Operational"),
    degraded: text("Dégradées", "Degraded"),
    unavailable: text("Indisponibles", "Unavailable"),
    maintenance: text("En maintenance", "In maintenance"),
    unknown: text("État inconnu", "Unknown state"),
  };
  const archiveLabels: Record<BackupEvidence["archive"], string> = {
    unknown: text("Non vérifiée", "Unverified"),
    verified: text("Vérifiée", "Verified"),
    "missing-or-changed": text("Absente ou modifiée", "Missing or changed"),
  };
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const backupLabels: Record<BackupState, string> = {
    unknown: text("Inconnu / non activé", "Unknown / not enabled"),
    pending: text("En attente", "Pending"),
    failed: text("Échec", "Failed"),
    verified: text("Vérifiée", "Verified"),
    "missing-or-changed": text("Absente ou modifiée", "Missing or changed"),
  };
  return (
    <Panel
      title={text("Santé d’ArrPilot", "ArrPilot health")}
      note={text(
        "Agrégats locaux en lecture seule. La disponibilité du processus ne prouve ni celle des sources ni une recette complète.",
        "Read-only local aggregates. Process availability does not prove source availability or completed acceptance.",
      )}
      action={
        <Button
          className="installation-refresh"
          aria-label={text(
            "Actualiser la santé d’ArrPilot",
            "Refresh ArrPilot health",
          )}
          disabled={state.kind === "loading"}
          onClick={() => {
            setState({ kind: "loading" });
            setRevision((value) => value + 1);
          }}
        >
          {text("Actualiser", "Refresh")}
        </Button>
      }
    >
      {state.kind === "loading" && (
        <p role="status">{text("Lecture en cours…", "Reading…")}</p>
      )}
      {state.kind === "unavailable" && (
        <p role="alert">{text("État indisponible.", "Health unavailable.")}</p>
      )}
      {state.kind === "ready" && (
        <>
          <p>
            {text("Dernière observation", "Last observation")} :{" "}
            <time dateTime={new Date(state.report.observedAtMs).toISOString()}>
              {new Intl.DateTimeFormat(locale, {
                dateStyle: "short",
                timeStyle: "short",
              }).format(state.report.observedAtMs)}
            </time>
          </p>
          <dl className="installation-diagnostics" aria-live="polite">
            <div className="line">
              <dt>{text("Processus · durée", "Process · uptime")}</dt>
              <dd>{number.format(state.report.uptimeSeconds)} s</dd>
            </div>
            <div className="line">
              <dt>{text("Mémoire résidente", "Resident memory")}</dt>
              <dd>{mib(state.report.rssBytes)}</dd>
            </div>
            <div className="line">
              <dt>{text("Base SQLite · allocation", "SQLite · allocation")}</dt>
              <dd>{mib(state.report.allocatedBytes)}</dd>
            </div>
            <div className="line">
              <dt>{text("Pages réutilisables", "Reusable pages")}</dt>
              <dd>{mib(state.report.reusableBytes)}</dd>
            </div>
            <div className="line">
              <dt>{text("Journal SQLite", "SQLite journal")}</dt>
              <dd>
                <StatusBadge tone={state.report.databaseWal ? "ok" : "warn"}>
                  {state.report.databaseWal ? "WAL" : text("Autre", "Other")}
                </StatusBadge>
              </dd>
            </div>
            <div className="line">
              <dt>
                {text(
                  "Sources actives / brouillons",
                  "Active sources / drafts",
                )}
              </dt>
              <dd>
                {state.report.sourcesEnabled} / {state.report.sourcesDrafts}
              </dd>
            </div>
            {sourceStates.map((source) => (
              <div className="line" key={source}>
                <dt>{sourceLabels[source]}</dt>
                <dd>{state.report.sources[source]}</dd>
              </div>
            ))}
            <div className="line">
              <dt>{text("Alertes actives", "Active alerts")}</dt>
              <dd>{state.report.activeAlerts}</dd>
            </div>
            <div className="line">
              <dt>{text("Commandes non résolues", "Unresolved commands")}</dt>
              <dd>{state.report.unresolvedCommands}</dd>
            </div>
            <div className="line">
              <dt>{text("Planificateur", "Scheduler")}</dt>
              <dd>{loopLabel(state.report.scheduler)}</dd>
            </div>
            <div className="line">
              <dt>
                {text("Collecte des observations", "Observation collector")}
              </dt>
              <dd>{loopLabel(state.report.collector)}</dd>
            </div>
            <div className="line">
              <dt>{text("Runtime MCP", "MCP runtime")}</dt>
              <dd>
                {state.report.mcpAvailable
                  ? text("Installé", "Installed")
                  : text("Non installé", "Not installed")}
              </dd>
            </div>
            <div className="line">
              <dt>{text("Sauvegarde", "Backup")}</dt>
              <dd>
                <StatusBadge
                  tone={
                    state.report.backup === "verified"
                      ? "ok"
                      : state.report.backup === "failed" ||
                          state.report.backup === "missing-or-changed"
                        ? "warn"
                        : ""
                  }
                >
                  {state.report.backup === "unknown" &&
                  state.report.backupEvidence
                    ? text("En attente de preuve", "Awaiting evidence")
                    : backupLabels[state.report.backup]}
                </StatusBadge>
              </dd>
            </div>
            {state.report.backupEvidence && (
              <>
                <div className="line">
                  <dt>
                    {text(
                      "Preuve actuelle de l’archive",
                      "Current archive evidence",
                    )}
                  </dt>
                  <dd>{archiveLabels[state.report.backupEvidence.archive]}</dd>
                </div>
                <div className="line">
                  <dt>
                    {text(
                      "Dernière sauvegarde réussie",
                      "Last successful backup",
                    )}
                  </dt>
                  <dd>
                    {state.report.backupEvidence.lastSuccessAtMs === null ? (
                      text("Aucune preuve", "No evidence")
                    ) : (
                      <time
                        dateTime={new Date(
                          state.report.backupEvidence.lastSuccessAtMs,
                        ).toISOString()}
                      >
                        {time.format(
                          state.report.backupEvidence.lastSuccessAtMs,
                        )}
                      </time>
                    )}
                  </dd>
                </div>
                <div className="line">
                  <dt>{text("Tentatives aujourd’hui", "Attempts today")}</dt>
                  <dd>{state.report.backupEvidence.attemptsToday} / 3</dd>
                </div>
                {state.report.backupEvidence.overdue && (
                  <div className="line">
                    <dt>{text("Retard de sauvegarde", "Backup overdue")}</dt>
                    <dd>
                      <StatusBadge tone="warn">
                        {text("Plus de 48 h", "Over 48 h")}
                      </StatusBadge>
                    </dd>
                  </div>
                )}
              </>
            )}
          </dl>
        </>
      )}
    </Panel>
  );
}
