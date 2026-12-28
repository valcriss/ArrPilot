# Préférences et candidats personnels de bibliothèque

P6-03 / LIB-005. Profil explicite par compte, sans moteur IA intégré.

## Web et MCP

- Web actif : panneau « Préférences et recommandations » d'une source approuvée. Lire le profil, choisir les genres aimés/exclus, éventuellement la note minimale sur 10 et les séries terminées uniquement, puis enregistrer explicitement. Les préférences sont communes aux sources approuvées du **même compte** ; aucun autre utilisateur ne les voit.
- Un observateur peut consulter son profil mais ne peut pas le modifier. Les écritures exigent une session Web personnelle encore valide, un droit de lecture/écriture de source en vigueur et la révision exacte de son activation. La préférence locale n'accorde aucun droit sur Arr.
- MCP privé actif : `get_media_preferences {source}` et `get_recommendation_candidates {source, fileState, page}` nécessitent `preferences:read` en plus du consentement de bibliothèque à cette source. `update_media_preferences {source, expectedVersion, preference, confirmedByUser:true}` nécessite la portée d'écriture explicitement consentie. Il s'agit uniquement des préférences du compte authentifié ; aucun identifiant d'utilisateur fourni par le client.
- La sauvegarde remplace explicitement les quatre choix du profil (CAS version, pas d'écrasement implicite). Un conflit requiert une nouvelle lecture et un nouveau choix. Le consentement d'écriture et sa session Web sont revalidés dans la transaction avant commit. Retirer un droit ne supprime pas le profil et ne permet pas de le lire via la source retirée.

## Critères des candidats

Les candidats sont uniquement des copies **observées fraîchement** dans cette instance, jamais une suggestion de catalogue externe ni un fichier physiquement vérifié. La lecture prend un instantané autorisé de source (512 séries Sonarr/10 000 films Radarr maximum ; une seule lecture de candidats à la fois par processus, aucun cache). Une révision/source/session modifiée ou un profil qui change pendant la lecture invalide le résultat.

- État fichier par défaut `reported`, filtres `all` ou `none`. « Signalé » reste une déclaration Arr, pas une preuve disque.
- Genres exclus : une correspondance est écartée. Si une exclusion est définie, les métadonnées inconnues ou hors vocabulaire ne peuvent pas prouver l'absence du genre exclu. Une liste native explicitement vide reste distincte.
- Note minimale : comparaison sur dixièmes entiers, arrondis par défaut **vers le bas** à partir de la note déclarée avec votes positifs (TMDB pour Radarr, note rapportée par Sonarr). Aucune note inférée ; si un minimum est demandé, une note inconnue est écartée.
- Séries terminées : uniquement statut Sonarr explicitement `ended`; un statut inconnu ou en cours ne satisfait pas ce choix. Le choix ne s'applique pas aux films.
- Tri des copies qui satisfont les filtres : nombre de genres aimés correspondants décroissant, note déclarée décroissante (connue avant inconnue), titre puis identifiant canonique. Les genres indisponibles n'obtiennent pas de points inventés. Les genres aimés classent, ne sont pas une obligation de correspondance.
- Pages de 20, statistiques de couverture et d'écartements exclusifs. Une nouvelle page est une nouvelle observation (pas de promesse de gel des données entre requêtes).

Aucun appel d'écriture Arr, recherche d'indexeur, ajout, téléchargement ou moteur de recommandation externe. Les listes, le visionnage déclaratif et le prochain épisode sont indépendants ; voir [Listes personnelles](private-personal-lists.md) (LIB-006) et [Visionnage déclaratif](private-watch-status.md) (LIB-007).
