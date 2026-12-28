# Visionnage déclaratif

LIB-007/P6-03. Les statuts sont propres au compte : inconnu, à regarder, en cours, vu, abandonné, à revoir. Une clé externe TMDB (film) ou TVDB (série, saison, épisode) ne dépend pas d'une copie dans Arr. Aucun identifiant natif de fichier, chemin, historique de téléchargement ou état Plex/Jellyfin/Emby. Une déclaration série/saison ne propage pas un statut à ses enfants, ni inversement. « Inconnu » implicite a version 0 ; un retour explicite à inconnu conserve la version pour éviter une écriture périmée. Aucun partage avec les listes privées ou autre compte.

## Parcours Web et MCP local

- Web actif « Visionnage déclaré » : sélectionner un film TMDB ou une série/saison/épisode TVDB, lire le statut, sélectionner un statut explicite, confirmer. Un changement de cible invalide l'autorisation de sauvegarde. Un conflit nécessite une nouvelle lecture et confirmation. Pas de mutation Arr.
- `get_watch_status` : lecture de la déclaration personnelle sur une cible exacte via une source active approuvée comme ancre d'autorisation ; pas de requête native.
- `set_watch_status` : version lue puis confirmation explicite, rôle autorisé et révalidation du consentement/transaction avant sauvegarde.
- `get_watch_progress` / `get_next_unwatched_episode` : observation séparée, complète et fraîche du catalogue d'épisodes de la série TVDB sélectionnée, parent natif réobservé avant/après, déclarations du compte revérifiées. Pagination 20, couverture des six statuts, nombre de déclarations explicites, affichage distinct de la présence du fichier. Inclure les spéciaux est facultatif. Le prochain candidat est le premier épisode non déclaré vu, abandonné ou à revoir ; le statut inconnu n'établit pas l'absence de visionnage. Aucune action native, aucun mécanisme de lecture réelle. Si identité ambiguë, source indisponible, accès retiré ou données partielles, ne pas inventer de progression.
- MCP nécessite `preferences:read` ; mutation nécessite en plus `preferences:write` et `confirmedByUser: true`, `expectedVersion` issu d'une lecture fraîche. Autorisations de source jamais élargies.

Persistance bornée (200 000 déclarations par compte ; lecture série 50 000), catalogue natif de la série borné à 1 500 épisodes / 1 Mio par observation. Données de visionnage indépendantes du catalogue, non déduites d'un fichier. Les séries dépassant les limites sont indisponibles, jamais tronquées sous apparence de complétude.
