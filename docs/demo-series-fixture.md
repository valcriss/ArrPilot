# Démonstration locale Sonarr / Local Sonarr demo

Cette tranche relie trois séries fictives du même jeu de données à l’interface
et à `list_library_series`. La réponse partagée ne contient que l’identifiant,
le titre, l’année et le statut de suivi. Aucune connexion Sonarr, aucun secret,
aucune écriture.

- L’hôte de démonstration authentifié peut activer l’interface en ajoutant
  `data-sonarr-fixture` à l’élément HTML `#root`. L’interface lit seulement
  `GET /api/v1/demo/series` sur la même origine. L’hôte doit appliquer ses
  propres contrôles de session et renvoyer le résultat de `readDemoSeries()`.
- `createDemoSeriesMcpHandler()` instancie le transport HTTP du SDK MCP
  officiel. Il n’écoute sur aucun port et ne participe pas au démarrage
  normal. L’hôte local doit vérifier le transport, l’origine et les droits
  avant de le monter.
- Le serveur standard ne déclare ni la route Web ni la route MCP de
  démonstration. La validation couvre un échange protocolaire MCP local au
  processus et le panneau Web sur Chromium, sans OAuth ni client distant.

This slice connects a single fixed Sonarr-shaped fixture to the web panel and
the `list_library_series` read-only MCP tool. It returns IDs, titles, years and
monitoring flags only. No live Sonarr, secrets or writes. The authenticated
local host may opt the panel in through the `#root` marker and serve the shared
result to its same-origin API. The unmounted MCP handler does not implement
host security or authorization. The normal server still exposes neither
demo endpoint.

## Identifier une série puis consulter ses saisons

Dans le catalogue Sonarr de démonstration, filtrer le titre (partiel, insensible aux accents) et éventuellement l'année exacte. « Voir les saisons » ne se déclenche qu'après le choix d'une ligne. En MCP local, utiliser `search_demo_library` avec `kind: "sonarr"`, puis transmettre `source`, `seriesId` (l'identifiant de la ligne), `title` et `year` à `list_demo_series_seasons`. Les saisons proviennent exclusivement de cet exemplaire, y compris S00 si observée. La source et ses droits sont revérifiés à chaque lecture ; une liste vide n'est pas une lecture indisponible. Aucun ajout, surveillance, téléchargement ou choix de saison n'est appliqué.
