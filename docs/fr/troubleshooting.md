# Dépannage

| Symptôme                              | Vérification                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Écran de configuration inaccessible   | Utilisez l'adresse locale affichée et laissez la commande interactive tourner. Ne publiez pas son port.                          |
| Processus sain, application non prête | Consultez le diagnostic local et les dépendances de démarrage. La liveness ne vérifie ni base ni source.                         |
| Accès à la source refusé              | Comparez URL du brouillon, IP approuvée, empreinte de clé, chaîne TLS et droit courant. Ne désactivez pas TLS.                   |
| Bibliothèque ou historique vide       | Vérifiez source, filtre, date et complétude de page. Vide n'est pas indisponible ; partiel n'est pas complet.                    |
| Commande ou transfert ambigu          | Relisez le reçu et les preuves natives ; ne rejouez pas une écriture incertaine. Une disparition de file ne prouve pas l'import. |
| OAuth révoqué ou inconnu              | Réautorisez le client/source exacts seulement si nécessaire. N'élargissez pas automatiquement les scopes.                        |
| Échec sauvegarde/restauration         | Vérifiez intégrité, compatibilité et disponibilité des clés sans écraser l'état existant.                                        |

Consultez le [guide de dépannage Docker](https://github.com/valcriss/ArrPilot/blob/main/docs/local-docker.md) et la [politique de sécurité](https://github.com/valcriss/ArrPilot/blob/main/SECURITY.md). Pour signaler un problème, précisez révision du candidat, plateforme, erreur nettoyée, outil et étapes de reproduction. N'incluez jamais clés API, URL d'hôte privé, jetons OAuth, chemins natifs ou informations de compte.
