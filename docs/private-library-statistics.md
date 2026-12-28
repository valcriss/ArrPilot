# Statistiques de bibliothèque – observation filtrée par source

P6-02 / LIB-004, première tranche consultative.

## Utilisation

- Web : ouvrir « Parcourir le catalogue Radarr » sur une source déjà approuvée, cocher « Statistiques des résultats », puis rechercher. Les statistiques concernent tous les films qui satisfont les filtres de cette lecture, pas uniquement la page de 20 films. Un changement de filtre, fermeture ou expiration efface les résultats.
- MCP privé : appeler `read_local_arr_catalogue_page` avec `source` et `includeStatistics: true`, et les filtres souhaités. Pour la lecture Radarr étendue jusqu'à 10 000 films, utiliser également `extendedRadarr: true` si l'administrateur a activé ce parcours. La lecture ordinaire reste bornée. L'option est incompatible avec `reuseObservation: true` ; chaque demande statistique réalise une observation fraîche, soumise à la même admission et aux mêmes contrôles de droits que la page. Aucun appel Arr supplémentaire n'est ajouté pour calculer les statistiques.

## Contrat et limites

`statistics.source` est la même source autorisée que la requête ; `observedAt` indique l'heure de la projection serveur après lecture, pas l'heure d'importation ou la date de modification d'Arr. Le périmètre `filtered-source-copies` compte les exemplaires correspondant aux filtres, même si plusieurs partagent un identifiant. Aucune fusion ou déduplication entre instances n'est supposée. Les états de fichier sont déclarés par Arr, pas vérifiés sur le disque.

- Tous les résultats : nombre de titres, suivi/non suivi, états de fichiers, années (128 années les plus récentes au maximum, nombre de titres omis et année inconnue explicites).
- Radarr : distribution des cinq résolutions déclarées sur les films avec fichier signalé, inconnues séparées ; sous-total **exact** des tailles connues en octets, nombre de fichiers avec taille connue ou inconnue. Les tailles ne sont retenues que si le lecteur vérifié a associé le modèle de fichier au film exact. Les totaux sont des chaînes décimales pour ne pas arrondir les grands agrégats. Ils valent `null` quand des fichiers sont déclarés mais aucune taille n'est fournie. Si aucun fichier n'est déclaré, zéro est le sous-total connu, pas l'occupation du disque.
- Sonarr : total déclaré des fichiers d'épisodes sur les séries dont le compte est renseigné, nombre de séries connues et inconnues. Zéro et inconnu sont distincts. Ce nombre ne prétend pas mesurer les épisodes distincts, saisons complètes ni fichiers physiquement disponibles.
- Un refus, une source indisponible ou trop volumineuse ne donne pas de statistiques. Aucune observation n'est enregistrée ni reconstruite. La validation de sortie vérifie la source, le type, les sommes et la présence de l'option, sans jamais transférer de chemins natifs.

Pas de total de stockage physique : hardlinks et volumes partagés peuvent rendre la somme trompeuse. Cette tranche ne couvre pas encore l'historique quotidien 24 mois, la normalisation multi-instance, les genres/langues/codecs/durée/HDR, les tailles Sonarr, les saisons et épisodes uniques, ni les imports récents. LIB-004 et LIB-008 restent à compléter.
