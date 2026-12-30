import { parseProductionOAuthReadScopes } from "@arrpilot/security";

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
