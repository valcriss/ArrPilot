import {
  parseProductionOAuthReadScopes,
  parseProductionOAuthGrantScopes,
} from "@arrpilot/security";

// Advertise only scopes with a mounted production read path. Remaining
// specification scopes are deliberately not advertised until qualified.
export const productionAdmittedReadScopes = Object.freeze([
  "library:read",
  "calendar:read",
  "statistics:read",
  "downloads:read",
  "history:read",
  "health:read",
  "diagnostics:read",
  "preferences:read",
  "media:search",
  "supervision:read",
  "quality:read",
  "releases:search",
] as const);
export type ProductionAdmittedReadScope =
  (typeof productionAdmittedReadScopes)[number];
export const productionAdmittedScopeString =
  productionAdmittedReadScopes.join(" ");
export function parseAdmittedProductionReadScopes(
  value: unknown,
): readonly ProductionAdmittedReadScope[] | null {
  const parsed = parseProductionOAuthReadScopes(value);
  return parsed?.every((scope) =>
    (productionAdmittedReadScopes as readonly string[]).includes(scope),
  )
    ? (parsed as readonly ProductionAdmittedReadScope[])
    : null;
}
export const productionReadScopeLabels: Readonly<
  Record<ProductionAdmittedReadScope, string>
> = Object.freeze({
  "library:read": "Bibliothèque et instances approuvées",
  "calendar:read": "Calendrier des sorties et épisodes",
  "statistics:read": "Statistiques et synthèse de bibliothèque",
  "downloads:read": "File de téléchargement et état déclaré",
  "history:read": "Historique des transferts déclaré",
  "health:read": "Santé et historique des observations des instances",
  "diagnostics:read": "Diagnostics et incidents issus des observations",
  "preferences:read":
    "Listes personnelles, visionnage et préférences en lecture seule",
  "media:search":
    "Recherche de métadonnées externe ponctuelle et préparation consultative",
  "supervision:read":
    "Journal personnel des commandes, règles planifiées et maintenance en lecture seule",
  "quality:read":
    "Profils, conformité et listes manquants/cutoff en lecture seule",
  "releases:search":
    "Recherche interactive explicite via les indexeurs Arr et comparaison consultative ; aucun téléchargement ni commande",
});

export type ProductionAdmittedScope =
  | ProductionAdmittedReadScope
  | "preferences:write"
  | "monitoring:write"
  | "media:add"
  | "series:add"
  | "downloads:write"
  | "release:grab"
  | "monitoring:bulk"
  | "media:bulk"
  | "series:bulk"
  | "series:policy"
  | "season:policy"
  | "monitoring:mode"
  | "downloads:bulk"
  | "release:bulk"
  | "supervision:global"
  | "supervision:statistics"
  | "quality:goals:write"
  | "quality:rules:write";
export function productionAdmittedScopes(
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
  enableMonitoringBulk = false,
  enableAdditionBulk = false,
  enablePolicyWrite = false,
  enableModeWrite = false,
  enableTargetedSearchBulk = false,
  enableReleaseGrabBulk = false,
  enableGlobalSupervision = false,
  enableMcpStatistics = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
): readonly ProductionAdmittedScope[] {
  return [
    ...productionAdmittedReadScopes,
    ...(enablePreferenceWrite ? ["preferences:write" as const] : []),
    ...(enableMonitoringWrite ? ["monitoring:write" as const] : []),
    ...(enableAdditionWrite ? (["media:add", "series:add"] as const) : []),
    ...(enableTargetedSearchWrite ? ["downloads:write" as const] : []),
    ...(enableReleaseGrabWrite ? ["release:grab" as const] : []),
    ...(enableMonitoringWrite && enableMonitoringBulk
      ? ["monitoring:bulk" as const]
      : []),
    ...(enableAdditionWrite && enableAdditionBulk
      ? (["media:bulk", "series:bulk"] as const)
      : []),
    ...(enablePolicyWrite ? (["series:policy", "season:policy"] as const) : []),
    ...(enableMonitoringWrite && enableModeWrite
      ? ["monitoring:mode" as const]
      : []),
    ...(enableTargetedSearchWrite && enableTargetedSearchBulk
      ? ["downloads:bulk" as const]
      : []),
    ...(enableReleaseGrabWrite && enableReleaseGrabBulk
      ? ["release:bulk" as const]
      : []),
    ...(enableGlobalSupervision ? ["supervision:global" as const] : []),
    ...(enableMcpStatistics ? ["supervision:statistics" as const] : []),
    ...(enableGoalWrite ? ["quality:goals:write" as const] : []),
    ...(enableUpgradeDraft ? ["quality:rules:write" as const] : []),
  ];
}
export function parseAdmittedProductionScopes(
  value: unknown,
  enablePreferenceWrite = false,
  enableMonitoringWrite = false,
  enableAdditionWrite = false,
  enableTargetedSearchWrite = false,
  enableReleaseGrabWrite = false,
  enableMonitoringBulk = false,
  enableAdditionBulk = false,
  enablePolicyWrite = false,
  enableModeWrite = false,
  enableTargetedSearchBulk = false,
  enableReleaseGrabBulk = false,
  enableGlobalSupervision = false,
  enableMcpStatistics = false,
  enableGoalWrite = false,
  enableUpgradeDraft = false,
): readonly ProductionAdmittedScope[] | null {
  const scopes = parseProductionOAuthGrantScopes(
    value,
    enablePreferenceWrite,
    enableMonitoringWrite,
    enableAdditionWrite,
    enableTargetedSearchWrite,
    enableReleaseGrabWrite,
    enableMonitoringBulk,
    enableAdditionBulk,
    enablePolicyWrite,
    enableModeWrite,
    enableTargetedSearchBulk,
    enableReleaseGrabBulk,
    enableGlobalSupervision,
    enableMcpStatistics,
    enableGoalWrite,
    enableUpgradeDraft,
  );
  return scopes?.every((s) =>
    productionAdmittedScopes(
      enablePreferenceWrite,
      enableMonitoringWrite,
      enableAdditionWrite,
      enableTargetedSearchWrite,
      enableReleaseGrabWrite,
      enableMonitoringBulk,
      enableAdditionBulk,
      enablePolicyWrite,
      enableModeWrite,
      enableTargetedSearchBulk,
      enableReleaseGrabBulk,
      enableGlobalSupervision,
      enableMcpStatistics,
      enableGoalWrite,
      enableUpgradeDraft,
    ).includes(s as ProductionAdmittedScope),
  )
    ? (scopes as readonly ProductionAdmittedScope[])
    : null;
}
export const productionScopeLabels: Readonly<
  Record<ProductionAdmittedScope, string>
> = Object.freeze({
  ...productionReadScopeLabels,
  "supervision:statistics":
    "Statistiques MCP administratives globales par outil, acteur et client pseudonymisés, uniquement des callbacks observés ; aucun contenu, paramètres, secret ni action d’écriture. Consentement distinct réservé à l’administrateur MFA.",
  "supervision:global":
    "Supervision administrative globale de l’installation (santé, sauvegardes et notifications internes), lecture seule, y compris les agrégats hors des sources sélectionnées. Consentement distinct réservé à l’administrateur MFA.",
  "quality:rules:write":
    "Préparer et enregistrer un brouillon désactivé de règle d’amélioration pour un film exact. Aucune activation, recherche ou écriture native Arr.",
  "quality:goals:write":
    "Créer, évaluer, mettre en pause ou supprimer vos objectifs qualité personnels confirmés. Aucun changement Arr, recherche, téléchargement ni planification.",
  "preferences:write":
    "Modifier uniquement vos priorités et exclusions locales d’un titre ou épisode précis ; aucune écriture Arr",
  "media:add":
    "Ajout natif d’un film précis dans Radarr après vérification de la destination et confirmation explicite ; recherche uniquement si choisie.",
  "series:add":
    "Ajout natif d’une série précise dans Sonarr après vérification de la destination et confirmation explicite ; aucune surveillance ni recherche implicite.",
  "release:bulk":
    "Saisir 2 à 10 releases compatibles précises d’une seule source après confirmation du plan exact ; chaque élément est contrôlé séparément, arrêt sur incertitude et aucun rejeu.",
  "downloads:bulk":
    "Lancer un groupe de 2 à 25 recherches ciblées dans une seule source après confirmation du plan exact ; chaque cible est admise séparément, arrêt sur incertitude et aucun rejeu automatique.",
  "downloads:write":
    "Lancer une recherche ciblée native pour un film ou épisode manquant précis après confirmation explicite ; peut déclencher un téléchargement, aucun autre contrôle de la file.",
  "release:grab":
    "Saisir une release compatible précise après examen des doublons et confirmation explicite ; peut déclencher un téléchargement, aucun remplacement de fichier.",
  "monitoring:write":
    "Modifier la surveillance native d’un film ou d’un épisode précis, après aperçu et confirmation explicite ; aucune recherche ni téléchargement demandé",
  "monitoring:bulk":
    "Autoriser un groupe borné de films ou d’épisodes identifiés, avec aperçu complet, confirmation explicite et reçu par élément ; aucune recherche ni téléchargement.",
  "media:bulk":
    "Autoriser un groupe borné de films exacts dans les destinations approuvées, après examen complet et confirmation explicite ; aucun ajout implicite.",
  "monitoring:mode":
    "Changer la surveillance des épisodes selon un mode explicitement revu pour une série Sonarr précise ; ajout/retrait séparés et confirmation du plan exact, aucune recherche.",
  "series:policy":
    "Modifier la surveillance globale ou future d’une série Sonarr précise après aperçu et confirmation explicite ; aucun épisode ni saison modifié.",
  "season:policy":
    "Modifier la surveillance d’une saison Sonarr précise après aperçu et confirmation explicite ; aucun épisode ni recherche modifié.",
  "series:bulk":
    "Autoriser un groupe borné de séries exactes non surveillées, après examen complet et confirmation explicite ; aucune recherche ni surveillance implicite.",
});
