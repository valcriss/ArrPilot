# MCP : Claude et ChatGPT

::: warning Qualification en attente
Les tests SDK MCP et de compatibilité native ne prouvent pas la connexion des clients Claude et ChatGPT réels. Aucun endpoint public approuvé n'est fourni dans ce guide de développement. N'ouvrez pas de tunnel et ne modifiez pas un proxy de production pour tester une fixture.
:::

Commencez par le [parcours OAuth HTTPS privé et les tests SDK isolés](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). Connectez-vous via le flux d'autorisation configuré ; approuvez uniquement le client, la source et le scope voulus. Aucune clé API, clé d'installation, jeton OAuth ou secret ne doit entrer dans la conversation.

Pour qualifier les vrais clients, utilisez un endpoint HTTPS de test approuvé séparément et deux droits de sources disjoints. Vérifiez découverte, autorisation, lecture du catalogue, refus d'une source non accordée, révocation et absence d'écriture sans confirmation. Notez client/version, build exact, résultat attendu et réel, sans jeton. Voir [issue #28](https://github.com/valcriss/ArrPilot/issues/28).

## Exemples de conversation sur le catalogue de test

Ces demandes sont à essayer sur une fixture contrôlée ; elles ne constituent pas des tests clients réels réussis.

- « Montre-moi les films qui correspondent à ce titre. Vérifie ce qui existe déjà sans rien ajouter. »
- « Quels épisodes manquent ? Sépare les sources indisponibles. »
- « Affiche le calendrier de la semaine prochaine et signale toute couverture partielle. »
- « Explique le dernier problème observé pour ce transfert exact. Ne relance rien et ne supprime rien. »
- « Prépare l'ajout sans surveillance de ce film précis et montre-moi la configuration. Attends ma confirmation. »

Si une recherche interactive de releases est disponible, laissez-la consultative ; la sélection est une opération distincte explicitement autorisée. Ne contournez jamais les droits de source.

[Recette et limites](/fr/acceptance).

## Objectifs personnels de qualité

`get_quality_goals` et `get_quality_goal` exigent `library:read` et `preferences:read`. Fournissez les sources sélectionnées et l'identifiant local pour le détail ; chaque source du but doit être autorisée. `create_quality_goal`, `evaluate_quality_goal` et `manage_quality_goal` exigent en plus `preferences:write`, une confirmation explicite, et la version courante pour les changements d'un objectif existant. L'évaluation est uniquement consultative côté Arr et enregistre localement des compteurs bornés. Aucun accès aux profils en écriture, aucun effet de téléchargement. Les révisions internes du profil et de la source ne sont jamais retournées. En cas de réponse ambiguë, relisez avant de réessayer.

Avant de créer un objectif pour un groupe natif borné (dont votre propre liste de films, référence `{kind: 'radarr-personal-list', source, listId}`), appeler `preview_quality_goal_group` (preferences:read) avec sa source et sa référence exactes, puis fournir ses cibles et la référence `group` à `create_quality_goal` après confirmation (preferences:write). 1 à 25 identités connues complètes, sans troncature ni élargissement silencieux. Un changement de composition constaté exige un nouvel objectif ; l’ancienne progression est historique et le planificateur suspendu. Les notifications internes peuvent comprendre `group-changed`.

`get_quality_goal_schedule` lit les métadonnées privées du planificateur pour un objectif exact et toutes ses sources approuvées (`preferences:read`). `configure_quality_goal_schedule` requiert `preferences:write`, accord explicite persistant, les versions du but et de la planification (0 si absente), et un mode `daily`, `weekly` ou `off`. L’activation exige le planificateur serveur optionnel ; désactivation toujours possible si la source reste autorisée. Relire après réponse incertaine. Aucune écriture Arr ni livraison de notification externe.

Les préférences de notifications personnelles (`get_quality_goal_notification_preference`, `set_quality_goal_notification_preference`) sont distinctes de la planification, désactivées par défaut et liées au propriétaire. `get_quality_goal_notifications` consulte les nouveaux jalons observés (objectif atteint ou profil changé), avec l’ensemble des sources encore autorisées ; `mark_quality_goal_notification_read` marque une notice comme lue. Canal interne uniquement, aucun historique rétroactif ni livraison SMTP/webhook.

Pour une petite instance Sonarr (`sonarr-instance`) ou votre liste de séries homogène (`sonarr-personal-list`), la prévisualisation retourne la référence enrichie avec `series` (paires seriesId/TVDB). Confirmer cette référence exacte, y compris les séries sans épisode, avec la sélection complète des épisodes. Limites : 25 séries et 25 épisodes connus ; aucune création partielle.

Une liste mixte personnelle utilise `{kind:'mixed-personal-list',listId,filmSource,seriesSource}` (Radarr et Sonarr distincts explicitement sélectionnés). Le résultat observé comprend le manifeste `series` et toutes les cibles portant leur source. Confirmer l'ensemble exact, puis utiliser les deux sources pour consulter, évaluer, planifier ou modifier les préférences de l'objectif. Toute permission manquante ou composition incomplète empêche la création. Limites : 25 membres de la liste et 25 cibles, au moins une cible de chaque source.

Le nouvel outil `get_notification_overview` (scopes `library:read` et `preferences:read`) lit un instantané borné des notifications internes avec `{sources:[...],days:7}` : 1 à 16 sources approuvées distinctes, période glissante 1/7/30/365 jours, compteurs non lus par source et avis personnels éligibles sur leur rétention distincte de 366 jours. Les 20 derniers éléments portent le type `source` ou `goal` ; la troncature est explicite. Aucun résultat partiel si une source n’est plus autorisée ; aucune alerte système/sécurité, livraison externe ni mutation. Pour marquer un élément, utilisez l’outil spécifique à sa catégorie et les droits nécessaires.

`get_calendar` et `get_calendar_statistics` consultent une paire Sonarr/Radarr explicitement sélectionnée (1–31 jours UTC). La seconde action retourne les compteurs filtrés avant pagination, avec couverture distincte et compte nul au sens JSON `null` pour une source indisponible. `get_unmonitored_upcoming_media` sélectionne la surveillance explicitement fausse dans une période à venir (jour courant UTC inclus). Les dates sont déclarées, pas des preuves de diffusion ou de commercialisation. Le nom historique `read_local_arr_agenda` reste compatible.

Pour une seule source approuvée, `get_upcoming_movies` utilise `{source,window:{from,to,kind?},monitoring?,fileState?,page?}` (jusqu’à 366 jours UTC à venir, contenus surveillés par défaut) et inclut la couverture des dates distincte de la disponibilité. `get_movie_release_dates` utilise `{source,tmdbId}` pour les dates du film exact inscrit dans la source locale ; une date absente reste inconnue. `get_upcoming_episodes` utilise une seule source Sonarr avec `{source,window:{from,to,includeUnmonitored?},page?}` (1–31 jours UTC à venir, lecture fraîche). `get_recent_releases` consulte une paire Sonarr/Radarr explicite sur une période passée dans les 31 derniers jours UTC ; une date déclarée passée ne prouve ni diffusion ni disponibilité.

Pour une série Sonarr exacte, utilisez une référence fraîche `episodeRef` retournée par `read_local_arr_catalogue_page` avec `includeEpisodeRefs:true`, sur la même source autorisée et avec le même jeton. `get_season_schedule({source,episodeRef,season,page?})` affiche les positions déclarées de la saison (0 explicitement pour les spéciaux), heures UTC, dates seules et dates inconnues. `get_upcoming_seasons({source,episodeRef,window,page?})` sélectionne les épisodes n° 1 des saisons régulières sur 1–31 jours UTC ; `window.includeUnmonitored:true` inclut les épisodes non surveillés et ceux au suivi inconnu. Le suivi est celui déclaré pour l'épisode, pas un suivi effectif combiné avec la série. `get_season_finales({source,episodeRef,season?,includeSpecials?,window?,page?})` utilise uniquement la métadonnée explicite `finaleType` de Sonarr (fin de saison, série ou mi-saison), pas le dernier épisode connu. `get_completed_seasons({source,episodeRef,page?})` ne retient que les saisons régulières aux épisodes contigus, tous avec fichier déclaré, dernière position explicitement marquée fin de saison/série et sans finale antérieure contradictoire. Il s'agit de déclarations d'une source, non de preuves de diffusion, disponibilité commerciale ou présence physique ; données absentes/ambiguës comptées séparément. Aucune écriture ni recherche externe. Voir [ressource épisode Sonarr](https://github.com/Sonarr/Sonarr/blob/develop/src/Sonarr.Api.V3/Episodes/EpisodeResource.cs) et [contrat des métadonnées TVDB](https://github.com/thetvdb/v4-api/blob/main/docs/swagger.yml).
