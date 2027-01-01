import type { Locale } from "./i18n";
const labels = {
  "grab-recorded": ["Téléchargement demandé", "Grab reported"],
  "import-recorded": ["Import signalé", "Import reported"],
  "failure-recorded": ["Échec signalé", "Failure reported"],
  "ignored-recorded": ["Téléchargement ignoré", "Download ignored"],
  "file-removal-recorded": [
    "Suppression de fichier signalée",
    "File removal reported",
  ],
  "file-rename-recorded": [
    "Renommage de fichier signalé",
    "File rename reported",
  ],
  "folder-import-recorded": [
    "Import de dossier signalé",
    "Folder import reported",
  ],
  unknown: ["Inconnu", "Unknown"],
  "source-operational": ["Instance opérationnelle", "Instance operational"],
  "source-degraded": ["Instance dégradée", "Instance degraded"],
  "source-unavailable": ["Instance indisponible", "Instance unavailable"],
  "source-auth-rejected": [
    "Authentification refusée",
    "Authentication rejected",
  ],
  "source-incompatible": ["Instance incompatible", "Instance incompatible"],
  "source-maintenance": ["Instance en maintenance", "Instance in maintenance"],
  "health-missing": ["Aucune observation de santé", "No health observation"],
  "health-stale": ["Observation de santé ancienne", "Health observation stale"],
  "health-unknown": ["État de santé inconnu", "Health state unknown"],
  "version-changed": [
    "Version modifiée depuis activation",
    "Version changed since activation",
  ],
  "source-incident": ["Incident de l’instance", "Instance incident"],
  "native-health-warning": ["Avertissement natif Arr", "Native Arr warning"],
  "native-health-error": ["Erreur de santé Arr", "Native Arr health error"],
  "storage-warning": ["Avertissement stockage", "Storage warning"],
  "storage-critical": ["Stockage critique", "Critical storage"],
  "latency-warning": ["Latence anormale signalée", "Latency warning"],
  "downloads-missing": [
    "Aucune observation de téléchargements",
    "No download observation",
  ],
  "downloads-stale": [
    "Observation de téléchargements ancienne",
    "Download observation stale",
  ],
  "downloads-unavailable": [
    "Téléchargements indisponibles",
    "Downloads unavailable",
  ],
  "downloads-maintenance": [
    "Téléchargements en maintenance",
    "Downloads in maintenance",
  ],
  "queue-incomplete": [
    "Observation de file incomplète",
    "Queue observation incomplete",
  ],
  "history-incomplete": [
    "Observation d’historique incomplète",
    "History observation incomplete",
  ],
  "queue-blocked": [
    "Transferts bloqués signalés",
    "Blocked transfers reported",
  ],
  "queue-failed": ["Transferts en échec signalés", "Failed transfers reported"],
  "history-failures": [
    "Échecs dans l’historique observé",
    "Failures in observed history",
  ],
  "possible-stagnation": ["Stagnation possible", "Possible stagnation"],
  "download-queue-blocked": [
    "Transfert bloqué signalé",
    "Blocked transfer reported",
  ],
  "download-queue-failed": [
    "Transfert en échec signalé",
    "Failed transfer reported",
  ],
  "download-possible-stagnation": [
    "Stagnation possible d’un transfert",
    "Possible transfer stagnation",
  ],
  information: ["Information", "Information"],
  warning: ["Avertissement", "Warning"],
  error: ["Erreur", "Error"],
  critical: ["Critique", "Critical"],
  reported: ["Fait signalé", "Reported fact"],
  derived: ["Déduit des observations", "Derived from observations"],
  possible: ["Possible", "Possible"],
  health: ["Santé", "Health"],
  version: ["Version", "Version"],
  alert: ["Alerte", "Alert"],
  queue: ["File", "Queue"],
  history: ["Historique", "History"],
  none: ["Aucune action suggérée", "No action suggested"],
  "check-source": ["Vérifier l’instance Arr", "Check the Arr instance"],
  "check-credentials": [
    "Vérifier les identifiants dans le service d’origine",
    "Check credentials in the original service",
  ],
  "check-version": ["Vérifier la version Arr", "Check the Arr version"],
  "check-arr-health": ["Consulter la santé dans Arr", "Review health in Arr"],
  "check-storage": ["Vérifier le stockage dans Arr", "Check storage in Arr"],
  "check-arr-queue": ["Consulter la file dans Arr", "Review queue in Arr"],
  "check-arr-history": [
    "Consulter l’historique dans Arr",
    "Review history in Arr",
  ],
  "wait-for-observation": [
    "Attendre une observation récente",
    "Wait for a recent observation",
  ],
  open: ["Ouvert", "Open"],
  acknowledged: ["Acquitté, toujours ouvert", "Acknowledged, still open"],
  resolved: ["Rétablissement observé", "Recovery observed"],
  "severity-changed": ["Gravité modifiée", "Severity changed"],
  interrupted: ["Observation interrompue", "Observation interrupted"],
  "condition-ended": [
    "Condition non observée (pas une preuve de résolution)",
    "Condition no longer observed (not proof of resolution)",
  ],
} as const;
export type ObservationLabel = keyof typeof labels;
export function observationLabel(label: ObservationLabel, locale: Locale) {
  return labels[label][locale === "fr" ? 0 : 1];
}
