# Rôles métier personnalisés : périmètre et barrières d’autorisation

Cette documentation distingue les permissions **configurables** des actions **effectivement admises**. Le rôle n'est jamais une promesse que toutes les surfaces Web, MCP ou planifiées sont disponibles. Voir [AUTH-002 et AUTH-003](specifications/02-users-and-authentication.md#auth-002).

## Autorité effective

- Une identité de rôle personnalisée est définie par sa clé, son numéro de révision et la révision de son affectation au compte. Aucun champ d’identité fourni par un client ne suffit à autoriser une action.
- Chaque permission requiert `library:read` et, le cas échéant, ses lectures dépendantes. Une opération Arr exige aussi le niveau exact sur l’instance active, son activation et sa configuration approuvée. Un droit d’écriture seul ne délivre pas d’autorisation native.
- Pour MCP, les scopes du grant OAuth et ses instances sélectionnées sont une restriction supplémentaire. Un grant de lecture ne devient pas un grant d’écriture. L’administration reste exclusivement Web/CLI.
- Un changement de rôle, d’affectation ou de droit d’instance invalide les preuves concernées. Les révisions persistées distinguent aussi un droit supprimé puis recréé : un ancien curseur, grant, aperçu ou reçu ne peut être repris comme s’il n’y avait eu aucun changement.
- L’administration des rôles et des droits requiert une session administrateur exacte, une preuve récente (mot de passe/TOTP) et une confirmation du changement proposé. Les approbations natives sont distinctes et ne déclenchent aucune opération.

## Parcours Web métier

| Fonction                                       | Permissions nécessaires            | Effet                                                                                     |
| ---------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| Instances accessibles                          | `library:read`                     | Métadonnées strictement nécessaires des sources approuvées                                |
| Catalogue films/séries et pagination           | `library:read`, `quality:read`     | Lecture Arr, aucune vérification des fichiers physiques                                   |
| Statistiques                                   | `library:read`, `statistics:read`  | Copies signalées, pas de déduction sur le stockage physique                               |
| File d’attente                                 | `library:read`, `downloads:read`   | État observé de la file, aucune commande                                                  |
| Agenda groupé borné                            | `library:read`, `calendar:read`    | Dates déclarées, état partiel explicite                                                   |
| Statut personnel et préférences du compte      | `library:read`, `preferences:read` | Lecture propriétaire, ancrée à une source autorisée                                       |
| Modification du statut et des goûts personnels | ci-dessus + `preferences:write`    | Écriture dans la base locale, après confirmation et contrôle de version ; aucun effet Arr |

Les listes personnelles de production utilisent une instance autorisée comme ancre et sont liées au compte. La consultation paginée exige `library:read` et `preferences:read`. La création, le renommage, la suppression, l'ajout d'une référence de catalogue, le retrait et le déplacement exigent aussi `preferences:write`, une confirmation et, pour une modification, la version exacte. Le partage existant est consultable en lecture seule et les identifiants de destinataires sont supprimés de la réponse Web de production. Les opérations de partage restent fermées. Aucun appel de mutation Arr n'est effectué.

Les objectifs qualité Web de production sont limités à un film exact sur une instance Radarr autorisée. Leur consultation exige `library:read`, `preferences:read`, `quality:read` ; création, évaluation, pause, reprise et suppression exigent aussi `preferences:write`, une confirmation et, pour une modification, la version courante. Le filtre de production intervient avant pagination et refuse les autres formes d'objectif, notamment groupes et épisodes. L'observation relit le profil affecté et le fichier déclaré avant/après, sur la source exacte ; le résultat ne prouve ni disponibilité physique ni possibilité d'action. Aucun appel de mutation Arr, recherche interactive, automatisation ou notification n'est déclenché. Les droits MCP d'écriture native ne sont pas élargis.

L’historique des téléchargements Web est une lecture native, paginée sur une instance explicitement autorisée (`library:read`, `history:read`). Les filtres sont des types d’événements connus. Le résumé porte uniquement sur la page courante ; aucun événement d’import, de grab ou de suppression ne prouve l’état du fichier ni une commande ArrPilot. Aucun identifiant de transfert, nom de release ou chemin natif n’est affiché. Les résultats privés disparaissent lors d'un changement d'instance ou d'une révocation.

Le panneau de diagnostic et le centre d’incidents Web sont limités à des observations conservées pour l’activation courante (`library:read`, `diagnostics:read`, `health:read`, `downloads:read`, `history:read`). Leur lecture de production vérifie la même preuve de rôle, d'affectation et de droit d'instance dans l'instantané SQLite et la révision active avant/après, sans requête réseau native. Les constats affichent la gravité, la certitude, la provenance, la date d’observation et une recommandation manuelle. Le centre d’incidents sépare les épisodes ouverts, acquittés, résolus, interrompus et les conditions non observées ; ces dernières ne prouvent pas le rétablissement. Les périodes et le caractère ancien/partiel ou tronqué sont visibles. Ni acquittement, ni export, ni correction, ni interrogation d'un client/indexeur ou du disque n'est admis. La portée du MCP n'est pas élargie.

Le panneau d’administration explique que les permissions constituent un plafond, non une activation implicite. Les résultats privés disparaissent lors d’un changement de contexte ou d’un refus. Les écritures personnelles sont déclenchées par un acte volontaire unique : aucune répétition automatique après erreur, conflit ou actualisation de contexte. Les dates, états et résultats sont affichés comme observations, non comme preuves d’existence ou de disponibilité physique.

Le serveur possède d’autres chemins de lecture explicitement classifiés (rapports approfondis, statistiques périodiques, calendriers, etc.) : voir `production-source-action-policy.ts` et `custom-web-action-policy.ts`. Le Web métier ne présente pas une fonction non disponible sous forme d'une maquette factice. Les opérations natives, exports/partages non qualifiés, notifications externes, objectifs groupés ou d’épisodes et automatisations nécessitent leur propre validation. Une approbation administrative n’outrepasse jamais la liste d’admission de production.

## Parcours de qualification

- Un test de navigateur traverse le runtime de production, la vraie session, la protection CSRF et la projection métier ; un relais **isolé et synthétique TLS**, avec certificat et identité vérifiés, fournit des réponses Radarr fictives. Cela ne qualifie pas le routage RFC1918 d'un déploiement réel.
- Le scénario vérifie le catalogue paginé, les statistiques, la file, le calendrier, le refus des sélections non accordées et la disparition des résultats après révocation. Les déclarations personnelles sont testées avec contrôle de version et séparation par compte, sans requête native de mutation. Le panneau de goûts est également contrôlé à 390 px, sans défilement horizontal, et avec un audit automatisé WCAG A/AA ciblé (ce n’est pas une certification générale d’accessibilité).
- Les tests des contrats de rôle, des révisions, des migrations SQLite, des politiques de session/OAuth et des projections sont complémentaires. La CI protégée, les tests de déploiement et les essais OAuth clients réels restent nécessaires avant toute certification V1.
