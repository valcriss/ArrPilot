# Annexe C — Matrice de traçabilité des exigences

**Statuts de suivi.** « Planifiée » n'indique aucun début de livraison ; « En revue (partiel) » désigne un travail proposé, parfois limité à une partie de l'exigence. « Démo partielle » désigne une preuve fusionnée sur données fictives, sans acceptation complète de l’exigence. Un lien de CI concerne uniquement la révision testée. Les groupes `AC-XX-YY` sont des critères de chapitre, pas des tests exécutés. Une PR ouverte, une validation de maquette ou une CI verte ne valent ni fusion, ni déploiement, ni validation complète.

Les exigences des chapitres 10 à 13 marquées par les notes de consolidation nécessitent en outre la vérification des détails non récupérés (annexe A). La roadmap post-V1 n'est pas un engagement d'implémentation V1.


## 01 — Vision, périmètre et principes produit

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [VIS-001](01-vision-and-scope.md#vis-001) | Finalité | P0 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | — | — | Planifiée |
| [VIS-002](01-vision-and-scope.md#vis-002) | Distribution | P0/P10 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [VIS-003](01-vision-and-scope.md#vis-003) | Localisation | P1–P11 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#7](https://github.com/valcriss/ArrPilot/issues/7) | — | — | Planifiée |
| [VIS-004](01-vision-and-scope.md#vis-004) | Fonctions | P5–P11 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#58](https://github.com/valcriss/ArrPilot/issues/58) | — | — | Planifiée |
| [VIS-005](01-vision-and-scope.md#vis-005) | Sources de vérité | P2/P3 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | — | — | Planifiée |
| [VIS-006](01-vision-and-scope.md#vis-006) | Limites | P0–P11 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | — | — | Planifiée |
| [VIS-007](01-vision-and-scope.md#vis-007) | Confirmation conversationnelle | P4/P5 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#28](https://github.com/valcriss/ArrPilot/issues/28) | — | — | Planifiée |
| [VIS-008](01-vision-and-scope.md#vis-008) | Effets explicites | P5 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |
| [VIS-009](01-vision-and-scope.md#vis-009) | Qualité et intégrité des données | P3–P11 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#32](https://github.com/valcriss/ArrPilot/issues/32) | — | — | Planifiée |
| [VIS-010](01-vision-and-scope.md#vis-010) | Architecture de référence | P0/P2 | [AC-01-01 à 04](01-vision-and-scope.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | — | — | Planifiée |

## 02 — Utilisateurs, authentification et autorisations

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [AUTH-001](02-users-and-authentication.md#auth-001) | Comptes | P2 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | [Socle des comptes](../sqlite-foundation.md#comptes-et-rôles--accounts-and-roles) | [Migration des comptes et des rôles](../../packages/database/test/accounts-migration.test.mjs) ; [Normalisation des e-mails](../../apps/server/src/application/account-email.test.ts) | Partielle |
| [AUTH-002](02-users-and-authentication.md#auth-002) | Rôles | P2 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | [Socle des comptes](../sqlite-foundation.md#comptes-et-rôles--accounts-and-roles) | [Migration des comptes et des rôles](../../packages/database/test/accounts-migration.test.mjs) | Partielle |
| [AUTH-003](02-users-and-authentication.md#auth-003) | Instance et scope | P2/P3/P4 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | — | — | Planifiée |
| [AUTH-004](02-users-and-authentication.md#auth-004) | Identifiants | P2 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | [Profil de hachage](../password-hashing.md) | [Tests Argon2id](../../packages/security/test/password-hash.test.mjs) | Partielle |
| [AUTH-005](02-users-and-authentication.md#auth-005) | Sessions | P2 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | — | — | Planifiée |
| [AUTH-006](02-users-and-authentication.md#auth-006) | Invitations et récupération | P2 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | — | — | Planifiée |
| [AUTH-007](02-users-and-authentication.md#auth-007) | OAuth intégré | P4 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#26](https://github.com/valcriss/ArrPilot/issues/26) | — | — | Planifiée |
| [AUTH-008](02-users-and-authentication.md#auth-008) | Durées et révocation | P4 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#26](https://github.com/valcriss/ArrPilot/issues/26) | — | — | Planifiée |
| [AUTH-009](02-users-and-authentication.md#auth-009) | Scopes | P4 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#26](https://github.com/valcriss/ArrPilot/issues/26) | — | — | Planifiée |
| [AUTH-010](02-users-and-authentication.md#auth-010) | Données protégées | P2/P4 | [AC-02-01 à 04](02-users-and-authentication.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |

## 03 — Configuration et gestion des instances Arr

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [ARR-001](03-arr-instances.md#arr-001) | Multi-instances | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-002](03-arr-instances.md#arr-002) | Assistant | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-003](03-arr-instances.md#arr-003) | Configuration Sonarr | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#22](https://github.com/valcriss/ArrPilot/issues/22) | — | — | Planifiée |
| [ARR-004](03-arr-instances.md#arr-004) | Configuration Radarr | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#23](https://github.com/valcriss/ArrPilot/issues/23) | — | — | Planifiée |
| [ARR-005](03-arr-instances.md#arr-005) | Résolution de destination | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-006](03-arr-instances.md#arr-006) | Identité et doublons | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-007](03-arr-instances.md#arr-007) | Connexions | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-008](03-arr-instances.md#arr-008) | Détection et résilience | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-009](03-arr-instances.md#arr-009) | Cache | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ARR-010](03-arr-instances.md#arr-010) | Outils et administration | P3 | [AC-03-01 à 04](03-arr-instances.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |

## 04 — Recherche et gestion des films

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MOV-001](04-movies.md#mov-001) | Catalogue | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-002](04-movies.md#mov-002) | Résultats | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-003](04-movies.md#mov-003) | Sélection et préparation | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-004](04-movies.md#mov-004) | Modes d'ajout | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-005](04-movies.md#mov-005) | Doublons et existants | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-006](04-movies.md#mov-006) | Collections | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-007](04-movies.md#mov-007) | Groupes | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-008](04-movies.md#mov-008) | Résultats d'écriture | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |
| [MOV-009](04-movies.md#mov-009) | Surface MCP | P5 | [AC-04-01 à 04](04-movies.md#validation-de-chapitre) | [#29](https://github.com/valcriss/ArrPilot/issues/29) | — | — | Planifiée |

## 05 — Recherche et gestion des séries, saisons et épisodes

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [SER-001](05-tv-series.md#ser-001) | Catalogue | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-002](05-tv-series.md#ser-002) | Sélection des saisons | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-003](05-tv-series.md#ser-003) | Futures saisons | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-004](05-tv-series.md#ser-004) | Type et paramètres | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-005](05-tv-series.md#ser-005) | Modes de recherche | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-006](05-tv-series.md#ser-006) | Série existante | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-007](05-tv-series.md#ser-007) | Ajout groupé | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-008](05-tv-series.md#ser-008) | Consultation | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |
| [SER-009](05-tv-series.md#ser-009) | Surface MCP | P5 | [AC-05-01 à 04](05-tv-series.md#validation-de-chapitre) | [#30](https://github.com/valcriss/ArrPilot/issues/30) | — | — | Planifiée |

## 06 — Surveillance des contenus et règles temporaires

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MON-001](06-monitoring.md#mon-001) | États et portée | P5/P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |
| [MON-002](06-monitoring.md#mon-002) | Modes | P5/P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |
| [MON-003](06-monitoring.md#mon-003) | Groupes | P5/P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |
| [MON-004](06-monitoring.md#mon-004) | Automatisations persistantes | P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#46](https://github.com/valcriss/ArrPilot/issues/46) | — | — | Planifiée |
| [MON-005](06-monitoring.md#mon-005) | Sécurité des règles | P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#46](https://github.com/valcriss/ArrPilot/issues/46) | — | — | Planifiée |
| [MON-006](06-monitoring.md#mon-006) | Historique et annulation | P5/P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |
| [MON-007](06-monitoring.md#mon-007) | Tableau de bord | P5/P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |
| [MON-008](06-monitoring.md#mon-008) | Surface MCP | P5/P9 | [AC-06-01 à 04](06-monitoring.md#validation-de-chapitre) | [#31](https://github.com/valcriss/ArrPilot/issues/31) | — | — | Planifiée |

## 07 — Recherche interactive de releases et téléchargement explicite

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [REL-001](07-release-search.md#rel-001) | Types d'opération | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#32](https://github.com/valcriss/ArrPilot/issues/32) | — | — | Planifiée |
| [REL-002](07-release-search.md#rel-002) | Périmètres | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#32](https://github.com/valcriss/ArrPilot/issues/32) | — | — | Planifiée |
| [REL-003](07-release-search.md#rel-003) | Résultats | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#32](https://github.com/valcriss/ArrPilot/issues/32) | — | — | Planifiée |
| [REL-004](07-release-search.md#rel-004) | Respect des règles | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#32](https://github.com/valcriss/ArrPilot/issues/32) | — | — | Planifiée |
| [REL-005](07-release-search.md#rel-005) | Sélection sécurisée | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#33](https://github.com/valcriss/ArrPilot/issues/33) | — | — | Planifiée |
| [REL-006](07-release-search.md#rel-006) | Exécution | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#33](https://github.com/valcriss/ArrPilot/issues/33) | — | — | Planifiée |
| [REL-007](07-release-search.md#rel-007) | Limites | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#32](https://github.com/valcriss/ArrPilot/issues/32) | — | — | Planifiée |
| [REL-008](07-release-search.md#rel-008) | Outils métier à couvrir | P5 | [AC-07-01 à 04](07-release-search.md#validation-de-chapitre) | [#33](https://github.com/valcriss/ArrPilot/issues/33) | — | — | Planifiée |

## 08 — Médiathèque, statistiques et préférences personnelles

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [LIB-001](08-media-library.md#lib-001) | Vue unifiée | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#34](https://github.com/valcriss/ArrPilot/issues/34) | — | — | Planifiée |
| [LIB-002](08-media-library.md#lib-002) | Recherche locale | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#34](https://github.com/valcriss/ArrPilot/issues/34) | — | — | Planifiée |
| [LIB-003](08-media-library.md#lib-003) | Fiches | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#34](https://github.com/valcriss/ArrPilot/issues/34) | — | — | Planifiée |
| [LIB-004](08-media-library.md#lib-004) | Statistiques | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#35](https://github.com/valcriss/ArrPilot/issues/35) | — | — | Planifiée |
| [LIB-005](08-media-library.md#lib-005) | Préférences et recommandations | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#36](https://github.com/valcriss/ArrPilot/issues/36) | — | — | Planifiée |
| [LIB-006](08-media-library.md#lib-006) | Listes | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#36](https://github.com/valcriss/ArrPilot/issues/36) | — | — | Planifiée |
| [LIB-007](08-media-library.md#lib-007) | Visionnage | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#36](https://github.com/valcriss/ArrPilot/issues/36) | — | — | Planifiée |
| [LIB-008](08-media-library.md#lib-008) | Tableau de bord | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#34](https://github.com/valcriss/ArrPilot/issues/34) | — | — | Planifiée |
| [LIB-009](08-media-library.md#lib-009) | Surface MCP | P6 | [AC-08-01 à 04](08-media-library.md#validation-de-chapitre) | [#34](https://github.com/valcriss/ArrPilot/issues/34) | — | — | Planifiée |

## 09 — Calendrier, sorties et notifications personnelles

[Preuves partielles sur fixtures pour #37 et #38](../demo-agenda-notifications.md#preuves-et-limites) :
le parcours Web/MCP n’implique ni validation de l’ensemble du chapitre ni livraison en production.

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [CAL-001](09-calendar.md#cal-001) | Événements | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#207](https://github.com/valcriss/ArrPilot/pull/207) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-002](09-calendar.md#cal-002) | Consultation | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#206](https://github.com/valcriss/ArrPilot/pull/206) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-003](09-calendar.md#cal-003) | États | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#211](https://github.com/valcriss/ArrPilot/pull/211) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-004](09-calendar.md#cal-004) | Temps | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#207](https://github.com/valcriss/ArrPilot/pull/207) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-005](09-calendar.md#cal-005) | Notifications | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#38](https://github.com/valcriss/ArrPilot/issues/38) | [#229](https://github.com/valcriss/ArrPilot/pull/229) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-006](09-calendar.md#cal-006) | iCal | P6 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#220](https://github.com/valcriss/ArrPilot/pull/220) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-007](09-calendar.md#cal-007) | Collecte | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#226](https://github.com/valcriss/ArrPilot/pull/226) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [CAL-008](09-calendar.md#cal-008) | Surface MCP | P6/P9 | [AC-09-01 à 04](09-calendar.md#validation-de-chapitre) | [#37](https://github.com/valcriss/ArrPilot/issues/37) | [#214](https://github.com/valcriss/ArrPilot/pull/214) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |

## 10 — Contenus manquants, priorités et recherches ciblées

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MIS-001](10-missing-media.md#mis-001) | Définition | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#39](https://github.com/valcriss/ArrPilot/issues/39) | — | — | Planifiée |
| [MIS-002](10-missing-media.md#mis-002) | Éligibilité | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#39](https://github.com/valcriss/ArrPilot/issues/39) | — | — | Planifiée |
| [MIS-003](10-missing-media.md#mis-003) | Complétude multi-instances | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#39](https://github.com/valcriss/ArrPilot/issues/39) | — | — | Planifiée |
| [MIS-004](10-missing-media.md#mis-004) | Tableau et filtres | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#39](https://github.com/valcriss/ArrPilot/issues/39) | — | — | Planifiée |
| [MIS-005](10-missing-media.md#mis-005) | Priorités et exclusions | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#40](https://github.com/valcriss/ArrPilot/issues/40) | — | — | Planifiée |
| [MIS-006](10-missing-media.md#mis-006) | Recherches manuelles | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#40](https://github.com/valcriss/ArrPilot/issues/40) | — | — | Planifiée |
| [MIS-007](10-missing-media.md#mis-007) | Recherches planifiées | P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#47](https://github.com/valcriss/ArrPilot/issues/47) | — | — | Planifiée |
| [MIS-008](10-missing-media.md#mis-008) | Historique et statistiques | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#40](https://github.com/valcriss/ArrPilot/issues/40) | — | — | Planifiée |
| [MIS-009](10-missing-media.md#mis-009) | Surface MCP | P7/P9 | [AC-10-01 à 04](10-missing-media.md#validation-de-chapitre) | [#40](https://github.com/valcriss/ArrPilot/issues/40) | — | — | Planifiée |

## 11 — Qualité, conformité et objectifs d'amélioration

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [QUA-001](11-quality.md#qua-001) | Source de vérité | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#41](https://github.com/valcriss/ArrPilot/issues/41) | — | — | Planifiée |
| [QUA-002](11-quality.md#qua-002) | Dimensions | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#41](https://github.com/valcriss/ArrPilot/issues/41) | — | — | Planifiée |
| [QUA-003](11-quality.md#qua-003) | Conformité | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#41](https://github.com/valcriss/ArrPilot/issues/41) | — | — | Planifiée |
| [QUA-004](11-quality.md#qua-004) | Comparaison et recherche | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#41](https://github.com/valcriss/ArrPilot/issues/41) | — | — | Planifiée |
| [QUA-005](11-quality.md#qua-005) | Tableau de bord | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#41](https://github.com/valcriss/ArrPilot/issues/41) | — | — | Planifiée |
| [QUA-006](11-quality.md#qua-006) | Objectifs personnels | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#42](https://github.com/valcriss/ArrPilot/issues/42) | — | — | Planifiée |
| [QUA-007](11-quality.md#qua-007) | Améliorations planifiées | P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#47](https://github.com/valcriss/ArrPilot/issues/47) | — | — | Planifiée |
| [QUA-008](11-quality.md#qua-008) | Surface MCP | P7/P9 | [AC-11-01 à 04](11-quality.md#validation-de-chapitre) | [#42](https://github.com/valcriss/ArrPilot/issues/42) | — | — | Planifiée |

## 12 — Diagnostic intelligent, recommandations et incidents

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DIA-001](12-diagnostics.md#dia-001) | Finalité | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#48](https://github.com/valcriss/ArrPilot/issues/48) | — | — | Planifiée |
| [DIA-002](12-diagnostics.md#dia-002) | Niveaux de diagnostic | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#48](https://github.com/valcriss/ArrPilot/issues/48) | — | — | Planifiée |
| [DIA-003](12-diagnostics.md#dia-003) | Structure d'un constat | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#48](https://github.com/valcriss/ArrPilot/issues/48) | — | — | Planifiée |
| [DIA-004](12-diagnostics.md#dia-004) | Catalogue de règles | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#48](https://github.com/valcriss/ArrPilot/issues/48) | — | — | Planifiée |
| [DIA-005](12-diagnostics.md#dia-005) | Recommandations et corrections | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#48](https://github.com/valcriss/ArrPilot/issues/48) | — | — | Planifiée |
| [DIA-006](12-diagnostics.md#dia-006) | Incidents | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#49](https://github.com/valcriss/ArrPilot/issues/49) | — | — | Planifiée |
| [DIA-007](12-diagnostics.md#dia-007) | Rapports et collecte | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#49](https://github.com/valcriss/ArrPilot/issues/49) | — | — | Planifiée |
| [DIA-008](12-diagnostics.md#dia-008) | Extensibilité et outils | P9 | [AC-12-01 à 04](12-diagnostics.md#validation-de-chapitre) | [#48](https://github.com/valcriss/ArrPilot/issues/48) | — | — | Planifiée |

## 13 — File d'attente, téléchargements, importations et historique

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DWL-001](13-downloads-and-history.md#dwl-001) | Consultation | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#43](https://github.com/valcriss/ArrPilot/issues/43) | — | — | Planifiée |
| [DWL-002](13-downloads-and-history.md#dwl-002) | Cycle de vie | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#43](https://github.com/valcriss/ArrPilot/issues/43) | — | — | Planifiée |
| [DWL-003](13-downloads-and-history.md#dwl-003) | Progression et estimations | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#43](https://github.com/valcriss/ArrPilot/issues/43) | — | — | Planifiée |
| [DWL-004](13-downloads-and-history.md#dwl-004) | Détection des blocages | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#43](https://github.com/valcriss/ArrPilot/issues/43) | — | — | Planifiée |
| [DWL-005](13-downloads-and-history.md#dwl-005) | Historique | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#44](https://github.com/valcriss/ArrPilot/issues/44) | — | — | Planifiée |
| [DWL-006](13-downloads-and-history.md#dwl-006) | Statistiques | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#44](https://github.com/valcriss/ArrPilot/issues/44) | — | — | Planifiée |
| [DWL-007](13-downloads-and-history.md#dwl-007) | Actions | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#44](https://github.com/valcriss/ArrPilot/issues/44) | — | — | Planifiée |
| [DWL-008](13-downloads-and-history.md#dwl-008) | Notifications et cohérence | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#44](https://github.com/valcriss/ArrPilot/issues/44) | — | — | Planifiée |
| [DWL-009](13-downloads-and-history.md#dwl-009) | Surface MCP | P8 | [AC-13-01 à 04](13-downloads-and-history.md#validation-de-chapitre) | [#44](https://github.com/valcriss/ArrPilot/issues/44) | — | — | Planifiée |

## 14 — Santé des services, supervision et sauvegardes

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [HLT-001](14-system-health.md#hlt-001) | Périmètre et états | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |
| [HLT-002](14-system-health.md#hlt-002) | Collecte | P3/P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [HLT-003](14-system-health.md#hlt-003) | Disponibilité et incidents | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |
| [HLT-004](14-system-health.md#hlt-004) | Versions et compatibilité | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |
| [HLT-005](14-system-health.md#hlt-005) | Maintenances | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |
| [HLT-006](14-system-health.md#hlt-006) | Supervision ArrPilot | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |
| [HLT-007](14-system-health.md#hlt-007) | Sauvegardes natives | P2/P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | [Socle SQLite](../sqlite-foundation.md) | [Migration et snapshot](../../packages/database/test/migrations.test.mjs) ; [Sauvegarde avant migration et restauration isolée](../../packages/database/test/snapshots.test.mjs) | Partielle |
| [HLT-008](14-system-health.md#hlt-008) | Restauration | P2/P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | [Socle SQLite](../sqlite-foundation.md) | [Restauration isolée](../../packages/database/test/snapshots.test.mjs) | Partielle |
| [HLT-009](14-system-health.md#hlt-009) | Alertes | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#50](https://github.com/valcriss/ArrPilot/issues/50) | — | — | Planifiée |
| [HLT-010](14-system-health.md#hlt-010) | Intégrations externes | P2/P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#55](https://github.com/valcriss/ArrPilot/issues/55) | — | — | Planifiée |
| [HLT-011](14-system-health.md#hlt-011) | Rétention | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |
| [HLT-012](14-system-health.md#hlt-012) | Mode dégradé et surface MCP | P10 | [AC-14-01 à 04](14-system-health.md#validation-de-chapitre) | [#51](https://github.com/valcriss/ArrPilot/issues/51) | — | — | Planifiée |

## 15 — Intégration MCP, Claude et ChatGPT

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MCP-001](15-mcp-integration.md#mcp-001) | Serveur unique | P4 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-002](15-mcp-integration.md#mcp-002) | Catalogue | P4–P11 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-003](15-mcp-integration.md#mcp-003) | Contrats | P4 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-004](15-mcp-integration.md#mcp-004) | Sélection et contexte | P4/P5 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-005](15-mcp-integration.md#mcp-005) | Interfaces graphiques | P1/P4–P11 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#9](https://github.com/valcriss/ArrPilot/issues/9) | [Prototype web](../prototypes/README.md#prototype-de-sélection-mcp) | [Vitest](../../apps/web/src/mcp-selection.test.ts), [Playwright](../../tests/e2e/web-shell.spec.ts) | Prototype partiel |
| [MCP-006](15-mcp-integration.md#mcp-006) | Ressources et prompts | P4–P11 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-007](15-mcp-integration.md#mcp-007) | Optimisation | P4 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-008](15-mcp-integration.md#mcp-008) | Opérations longues | P4–P9 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#27](https://github.com/valcriss/ArrPilot/issues/27) | — | — | Planifiée |
| [MCP-009](15-mcp-integration.md#mcp-009) | Erreurs et sécurité | P4 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#26](https://github.com/valcriss/ArrPilot/issues/26) | — | — | Planifiée |
| [MCP-010](15-mcp-integration.md#mcp-010) | Compatibilité, versionnement et tests | P4/P11 | [AC-15-01 à 04](15-mcp-integration.md#validation-de-chapitre) | [#28](https://github.com/valcriss/ArrPilot/issues/28) | — | — | Planifiée |

## 16 — Interface web, expérience utilisateur et design system

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [UI-001](16-web-interface.md#ui-001) | Identité | P1 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#7](https://github.com/valcriss/ArrPilot/issues/7) | — | — | Planifiée |
| [UI-002](16-web-interface.md#ui-002) | Navigation | P1 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | — | — | Planifiée |
| [UI-003](16-web-interface.md#ui-003) | Dashboard et médiathèque | P1/P6 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | — | — | Planifiée |
| [UI-004](16-web-interface.md#ui-004) | Administration | P2/P3/P4 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [UI-005](16-web-interface.md#ui-005) | Automatisations et notifications | P6/P9 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#38](https://github.com/valcriss/ArrPilot/issues/38) | [#229](https://github.com/valcriss/ArrPilot/pull/229) | [Preuves de démo](../demo-agenda-notifications.md#preuves-et-limites) | Démo partielle |
| [UI-006](16-web-interface.md#ui-006) | Paramètres | P2–P10 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [UI-007](16-web-interface.md#ui-007) | Responsive et PWA | P1/P10 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | — | — | Planifiée |
| [UI-008](16-web-interface.md#ui-008) | États et formulaires | P1–P11 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#7](https://github.com/valcriss/ArrPilot/issues/7) | — | — | Planifiée |
| [UI-009](16-web-interface.md#ui-009) | Accessibilité et internationalisation | P1–P11 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#7](https://github.com/valcriss/ArrPilot/issues/7) | — | — | Planifiée |
| [UI-010](16-web-interface.md#ui-010) | Stack et composants | P1 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#7](https://github.com/valcriss/ArrPilot/issues/7) | — | — | Planifiée |
| [UI-011](16-web-interface.md#ui-011) | Prototype obligatoire | P1 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | [#60](https://github.com/valcriss/ArrPilot/pull/60) | Maquette approuvée ; parcours Chromium local à 1 920 et 390 px, sur données fictives | En revue (partiel) |
| [UI-012](16-web-interface.md#ui-012) | Performance et confidentialité | P1/P11 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | — | — | Planifiée |
| [UI-013](16-web-interface.md#ui-013) | Tests | P1–P11 | [AC-16-01 à 04](16-web-interface.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | — | — | Planifiée |

## 17 — Sécurité, confidentialité et journalisation

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [SEC-001](17-security.md#sec-001) | Principes | P0/P2 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | — | — | Planifiée |
| [SEC-002](17-security.md#sec-002) | Identité et permissions | P2/P4 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#12](https://github.com/valcriss/ArrPilot/issues/12) | — | — | Planifiée |
| [SEC-003](17-security.md#sec-003) | Classification | P2 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-004](17-security.md#sec-004) | Cryptographie | P2 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-005](17-security.md#sec-005) | Cycle de vie des secrets | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-006](17-security.md#sec-006) | SSRF et egress | P2/P3/P4 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-007](17-security.md#sec-007) | TLS et proxy | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-008](17-security.md#sec-008) | Sécurité web et MCP Apps | P1/P2/P4 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-009](17-security.md#sec-009) | Limites et abus | P2/P4 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#13](https://github.com/valcriss/ArrPilot/issues/13) | — | — | Planifiée |
| [SEC-010](17-security.md#sec-010) | Docker | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [SEC-011](17-security.md#sec-011) | Supply chain | P0/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | — | — | Planifiée |
| [SEC-012](17-security.md#sec-012) | Sauvegardes | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | — | — | Planifiée |
| [SEC-013](17-security.md#sec-013) | Journaux techniques | P2 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [SEC-014](17-security.md#sec-014) | Audit obligatoire | P2–P11 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [SEC-015](17-security.md#sec-015) | Intégrité et visibilité | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [SEC-016](17-security.md#sec-016) | Centre sécurité et réponse à incident | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [SEC-017](17-security.md#sec-017) | Minimisation et données personnelles | P2/P6 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [SEC-018](17-security.md#sec-018) | Rétention | P2/P10 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [SEC-019](17-security.md#sec-019) | Documentation et divulgation | P0–P11 | [AC-17-01 à 04](17-security.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | — | — | Planifiée |

## 18 — Architecture technique et modèle de données

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [ARC-001](18-architecture.md#arc-001) | Cible | P0/P2 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | [#59](https://github.com/valcriss/ArrPilot/pull/59) | [CI socle](https://github.com/valcriss/ArrPilot/actions/runs/47710507114) : compilation et smoke du serveur ; autres briques hors lot | En revue (partiel) |
| [ARC-002](18-architecture.md#arc-002) | Structure | P0 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | [#59](https://github.com/valcriss/ArrPilot/pull/59) | [CI socle](https://github.com/valcriss/ArrPilot/actions/runs/47710507114) : installation, compilation ; structure initiale seulement | En revue (partiel) |
| [ARC-003](18-architecture.md#arc-003) | Frontières | P2 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#10](https://github.com/valcriss/ArrPilot/issues/10) | — | — | Planifiée |
| [ARC-004](18-architecture.md#arc-004) | Modules métier | P2–P10 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#10](https://github.com/valcriss/ArrPilot/issues/10) | — | — | Planifiée |
| [ARC-005](18-architecture.md#arc-005) | Contexte d'exécution | P2 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#10](https://github.com/valcriss/ArrPilot/issues/10) | [Socle HTTP](../server-foundation.md) | [Contexte HTTP](../../apps/server/src/http/context.test.ts), [core](../../packages/core/src/execution-context.test.ts) | Partielle |
| [ARC-006](18-architecture.md#arc-006) | Fastify | P2/P4 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#10](https://github.com/valcriss/ArrPilot/issues/10) | [Socle HTTP](../server-foundation.md) | [Contrats et export](../../apps/server/src/http/contracts.test.ts) | Partielle |
| [ARC-007](18-architecture.md#arc-007) | SQLite | P2 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | [Socle SQLite](../sqlite-foundation.md) | [Migration et snapshot](../../packages/database/test/migrations.test.mjs) ; [Contrôle du schéma](../../packages/database/test/schema-check.test.mjs) ; [Contrôle au démarrage](../../apps/server/src/app.test.ts) ; [Lecture des réglages via Prisma](../../packages/database/test/settings-repository.test.mjs) ; [Chargement interne au démarrage](../../apps/server/test/startup-lease.test.mjs) ; [Activation WAL hors ligne](../../packages/database/test/wal-maintenance.test.mjs) ; [Commit et rollback Prisma](../../packages/database/test/settings-transaction.test.mjs) | Partielle |
| [ARC-008](18-architecture.md#arc-008) | Modèle conceptuel identités et configuration | P2/P3/P4 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | [Socle des comptes](../sqlite-foundation.md#comptes-et-rôles--accounts-and-roles) | [Migration des comptes et des rôles](../../packages/database/test/accounts-migration.test.mjs) | Partielle |
| [ARC-009](18-architecture.md#arc-009) | Modèle conceptuel données personnelles | P6/P7 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#35](https://github.com/valcriss/ArrPilot/issues/35) | — | — | Planifiée |
| [ARC-010](18-architecture.md#arc-010) | Modèle conceptuel tâches et observations | P2/P8/P9/P10 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#15](https://github.com/valcriss/ArrPilot/issues/15) | — | — | Planifiée |
| [ARC-011](18-architecture.md#arc-011) | Identités | P2/P3 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | — | — | Planifiée |
| [ARC-012](18-architecture.md#arc-012) | Migrations | P2 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#11](https://github.com/valcriss/ArrPilot/issues/11) | [Socle SQLite](../sqlite-foundation.md) | [Migration et snapshot](../../packages/database/test/migrations.test.mjs) ; [Sauvegarde avant migration et restauration isolée](../../packages/database/test/snapshots.test.mjs) ; [Verrou de maintenance](../../packages/database/test/maintenance-lock.test.mjs) ; [Contrôle du schéma](../../packages/database/test/schema-check.test.mjs) ; [Contrôle au démarrage](../../apps/server/src/app.test.ts) ; [Exclusion jusqu’à l’arrêt](../../apps/server/test/startup-lease.test.mjs) | Partielle |
| [ARC-013](18-architecture.md#arc-013) | Cache | P2/P3 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#14](https://github.com/valcriss/ArrPilot/issues/14) | — | — | Planifiée |
| [ARC-014](18-architecture.md#arc-014) | Planificateur persistant | P2/P9 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#15](https://github.com/valcriss/ArrPilot/issues/15) | — | — | Planifiée |
| [ARC-015](18-architecture.md#arc-015) | Concurrence et idempotence | P2/P5 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#14](https://github.com/valcriss/ArrPilot/issues/14) | — | — | Planifiée |
| [ARC-016](18-architecture.md#arc-016) | Bus et outbox | P2/P9 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#15](https://github.com/valcriss/ArrPilot/issues/15) | — | — | Planifiée |
| [ARC-017](18-architecture.md#arc-017) | Cohérence externe | P2/P5 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#14](https://github.com/valcriss/ArrPilot/issues/14) | — | — | Planifiée |
| [ARC-018](18-architecture.md#arc-018) | Erreurs et réseau | P2/P3 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#14](https://github.com/valcriss/ArrPilot/issues/14) | — | — | Planifiée |
| [ARC-019](18-architecture.md#arc-019) | Configuration et stockage | P2/P10 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#10](https://github.com/valcriss/ArrPilot/issues/10) | [Socle HTTP](../server-foundation.md) | [Vitest](../../apps/server/src/config.test.ts) | Partielle |
| [ARC-020](18-architecture.md#arc-020) | Lifecycle | P2/P10 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [ARC-021](18-architecture.md#arc-021) | CLI | P2/P10 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [ARC-022](18-architecture.md#arc-022) | Opérations longues et observabilité | P2–P10 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#16](https://github.com/valcriss/ArrPilot/issues/16) | — | — | Planifiée |
| [ARC-023](18-architecture.md#arc-023) | Dimensionnement | P2/P11 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#57](https://github.com/valcriss/ArrPilot/issues/57) | — | — | Planifiée |
| [ARC-024](18-architecture.md#arc-024) | Qualité du code | P0–P11 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | [#59](https://github.com/valcriss/ArrPilot/pull/59) | [CI socle](https://github.com/valcriss/ArrPilot/actions/runs/47710507114) : lint, format, TypeScript et tests initiaux | En revue (partiel) |
| [ARC-025](18-architecture.md#arc-025) | ADR et évolutivité | P0–P11 | [AC-18-01 à 04](18-architecture.md#validation-de-chapitre) | [#1](https://github.com/valcriss/ArrPilot/issues/1) | — | — | Planifiée |

## 19 — Extensibilité et adaptateurs Arr

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [ADP-001](19-adapters.md#adp-001) | Périmètre | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-002](19-adapters.md#adp-002) | SDK | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-003](19-adapters.md#adp-003) | Capacités spécialisées | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-004](19-adapters.md#adp-004) | Manifeste et registre | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-005](19-adapters.md#adp-005) | Capacités effectives | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-006](19-adapters.md#adp-006) | Compatibilité et OpenAPI | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#22](https://github.com/valcriss/ArrPilot/issues/22) | — | — | Planifiée |
| [ADP-007](19-adapters.md#adp-007) | Modèles | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-008](19-adapters.md#adp-008) | UI et diagnostic | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#24](https://github.com/valcriss/ArrPilot/issues/24) | — | — | Planifiée |
| [ADP-009](19-adapters.md#adp-009) | Webhooks entrants | P3/P8/P9 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#45](https://github.com/valcriss/ArrPilot/issues/45) | — | — | Planifiée |
| [ADP-010](19-adapters.md#adp-010) | Isolation et plugins | P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#19](https://github.com/valcriss/ArrPilot/issues/19) | — | — | Planifiée |
| [ADP-011](19-adapters.md#adp-011) | Simulation et conformité | P1/P3 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#8](https://github.com/valcriss/ArrPilot/issues/8) | — | — | Planifiée |
| [ADP-012](19-adapters.md#adp-012) | Workflow et contributions | P3–P11 | [AC-19-01 à 04](19-adapters.md#validation-de-chapitre) | [#25](https://github.com/valcriss/ArrPilot/issues/25) | — | — | Planifiée |

## 20 — Stratégie de tests, intégration continue et publication

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [TST-001](20-testing-and-cicd.md#tst-001) | Pyramide et outils | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | [#59](https://github.com/valcriss/ArrPilot/pull/59), [#62](https://github.com/valcriss/ArrPilot/pull/62) | [CI socle](https://github.com/valcriss/ArrPilot/actions/runs/47710507114), [CI fixtures](https://github.com/valcriss/ArrPilot/actions/runs/47715309891) : Vitest et Chromium (ordinateur/mobile) ; autres niveaux non couverts | En revue (partiel) |
| [TST-002](20-testing-and-cicd.md#tst-002) | Organisation et couverture | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | [#59](https://github.com/valcriss/ArrPilot/pull/59), [#62](https://github.com/valcriss/ArrPilot/pull/62) | [CI socle](https://github.com/valcriss/ArrPilot/actions/runs/47710507114), [CI fixtures](https://github.com/valcriss/ArrPilot/actions/runs/47715309891) : suites initiales et contrôle de couverture | En revue (partiel) |
| [TST-003](20-testing-and-cicd.md#tst-003) | Intégration | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [TST-004](20-testing-and-cicd.md#tst-004) | Fixtures et horloge | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | [#62](https://github.com/valcriss/ArrPilot/pull/62) | [CI fixtures](https://github.com/valcriss/ArrPilot/actions/runs/47715309891) : horloge contrôlable et catalogues fictifs déterministes | En revue (partiel) |
| [TST-005](20-testing-and-cicd.md#tst-005) | E2E | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [TST-006](20-testing-and-cicd.md#tst-006) | Tests instables | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [TST-007](20-testing-and-cicd.md#tst-007) | MCP/OAuth | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [TST-008](20-testing-and-cicd.md#tst-008) | Migrations et sauvegardes | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [TST-009](20-testing-and-cicd.md#tst-009) | Performance | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [TST-010](20-testing-and-cicd.md#tst-010) | Sécurité et Docker | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#4](https://github.com/valcriss/ArrPilot/issues/4) | — | — | Planifiée |
| [CICD-001](20-testing-and-cicd.md#cicd-001) | Workflows | P0 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | [#59](https://github.com/valcriss/ArrPilot/pull/59), [#61](https://github.com/valcriss/ArrPilot/pull/61) | [CI socle](https://github.com/valcriss/ArrPilot/actions/runs/47710507114), [CI audit](https://github.com/valcriss/ArrPilot/actions/runs/47715226597) : suite qualité, smoke, audit et job ci-gate | En revue (partiel) |
| [CICD-002](20-testing-and-cicd.md#cicd-002) | Git Flow | P0 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | [#59](https://github.com/valcriss/ArrPilot/pull/59), [#61](https://github.com/valcriss/ArrPilot/pull/61) | [CI audit](https://github.com/valcriss/ArrPilot/actions/runs/47715226597) : job ci-gate au vert ; main non protégée au dernier contrôle | En revue (partiel) |
| [CICD-003](20-testing-and-cicd.md#cicd-003) | Dependabot | P0 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | [#61](https://github.com/valcriss/ArrPilot/pull/61) | [CI audit](https://github.com/valcriss/ArrPilot/actions/runs/47715226597) : validation statique de la configuration pnpm/Actions ; exécution Dependabot non vérifiée | En revue (partiel) |
| [CICD-004](20-testing-and-cicd.md#cicd-004) | Déclencheur obligatoire | P0/P10 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#18](https://github.com/valcriss/ArrPilot/issues/18) | — | — | Planifiée |
| [CICD-005](20-testing-and-cicd.md#cicd-005) | Pipeline de publication | P2/P10 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#18](https://github.com/valcriss/ArrPilot/issues/18) | — | — | Planifiée |
| [CICD-006](20-testing-and-cicd.md#cicd-006) | Tags et immutabilité | P2/P10 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#18](https://github.com/valcriss/ArrPilot/issues/18) | — | — | Planifiée |
| [CICD-007](20-testing-and-cicd.md#cicd-007) | Permissions et artefacts | P10 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#54](https://github.com/valcriss/ArrPilot/issues/54) | — | — | Planifiée |
| [CICD-008](20-testing-and-cicd.md#cicd-008) | Retour arrière | P2/P10 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#18](https://github.com/valcriss/ArrPilot/issues/18) | — | — | Planifiée |
| [CICD-009](20-testing-and-cicd.md#cicd-009) | Workflows périodiques | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | — | — | Planifiée |
| [CICD-010](20-testing-and-cicd.md#cicd-010) | Définition de Done | P0–P11 | [AC-20-01 à 05](20-testing-and-cicd.md#validation-de-chapitre) | [#3](https://github.com/valcriss/ArrPilot/issues/3) | — | — | Planifiée |

## 21 — Déploiement et exploitation en production

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DEP-001](21-deployment.md#dep-001) | Distribution | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-002](21-deployment.md#dep-002) | Fichiers de production obligatoires | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-003](21-deployment.md#dep-003) | Port et chemins | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-004](21-deployment.md#dep-004) | Dockerfile | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [DEP-005](21-deployment.md#dep-005) | Installation initiale | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [DEP-006](21-deployment.md#dep-006) | Reverse proxies | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-007](21-deployment.md#dep-007) | Connexions Arr et diagnostic public | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-008](21-deployment.md#dep-008) | Health et redémarrage | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#17](https://github.com/valcriss/ArrPilot/issues/17) | — | — | Planifiée |
| [DEP-009](21-deployment.md#dep-009) | Mise à jour et rollback | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-010](21-deployment.md#dep-010) | Sauvegardes et récupération | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#52](https://github.com/valcriss/ArrPilot/issues/52) | — | — | Planifiée |
| [DEP-011](21-deployment.md#dep-011) | Secrets Docker | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#53](https://github.com/valcriss/ArrPilot/issues/53) | — | — | Planifiée |
| [DEP-012](21-deployment.md#dep-012) | Exploitation et guides | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#52](https://github.com/valcriss/ArrPilot/issues/52) | — | — | Planifiée |
| [DEP-013](21-deployment.md#dep-013) | Fichiers de release et checklist | P2/P10 | [AC-21-01 à 04](21-deployment.md#validation-de-chapitre) | [#54](https://github.com/valcriss/ArrPilot/issues/54) | — | — | Planifiée |

## 22 — Documentation, roadmap et organisation du développement

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DOC-001](22-documentation-and-roadmap.md#doc-001) | Documentation versionnée | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#2](https://github.com/valcriss/ArrPilot/issues/2) | [#60](https://github.com/valcriss/ArrPilot/pull/60) | Guides proposés ; CI à revalider une fois la PR portée sur le socle | En revue (partiel) |
| [DOC-002](22-documentation-and-roadmap.md#doc-002) | README et guides | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#56](https://github.com/valcriss/ArrPilot/issues/56) | — | — | Planifiée |
| [DOC-003](22-documentation-and-roadmap.md#doc-003) | Site | P0/P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#56](https://github.com/valcriss/ArrPilot/issues/56) | — | — | Planifiée |
| [DOC-004](22-documentation-and-roadmap.md#doc-004) | Traçabilité | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | [#60](https://github.com/valcriss/ArrPilot/pull/60) | Vérification statique des lignes modifiées ; aucun statut de livraison attribué | En revue (partiel) |
| [DOC-005](22-documentation-and-roadmap.md#doc-005) | Règles agents | P0 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#2](https://github.com/valcriss/ArrPilot/issues/2) | [#60](https://github.com/valcriss/ArrPilot/pull/60) | AGENTS.md proposé ; parcours de contribution non testé | En revue (partiel) |
| [DOC-006](22-documentation-and-roadmap.md#doc-006) | Gouvernance | P0 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | — | — | Planifiée |
| [DOC-007](22-documentation-and-roadmap.md#doc-007) | Issue et PR | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | [#60](https://github.com/valcriss/ArrPilot/pull/60), [#61](https://github.com/valcriss/ArrPilot/pull/61) | Modèle de PR et guides proposés ; workflow de bout en bout non vérifié | En revue (partiel) |
| [DOC-008](22-documentation-and-roadmap.md#doc-008) | Évolution et coordination | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | — | — | Planifiée |
| [PLN-001](22-documentation-and-roadmap.md#pln-001) | Principes | P0 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | — | — | Planifiée |
| [PLN-002](22-documentation-and-roadmap.md#pln-002) | Dépendances | P0 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | — | — | Planifiée |
| [PLN-003](22-documentation-and-roadmap.md#pln-003) | Versions intermédiaires | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#54](https://github.com/valcriss/ArrPilot/issues/54) | — | — | Planifiée |
| [PLN-004](22-documentation-and-roadmap.md#pln-004) | Préproduction | P2–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#18](https://github.com/valcriss/ArrPilot/issues/18) | — | — | Planifiée |
| [PLN-005](22-documentation-and-roadmap.md#pln-005) | Critères de publication V1 | P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#58](https://github.com/valcriss/ArrPilot/issues/58) | — | — | Planifiée |
| [PLN-006](22-documentation-and-roadmap.md#pln-006) | Risques et indicateurs | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#5](https://github.com/valcriss/ArrPilot/issues/5) | — | — | Planifiée |
| [PLN-007](22-documentation-and-roadmap.md#pln-007) | Après V1 et communauté | Post-V1 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#58](https://github.com/valcriss/ArrPilot/issues/58) | — | — | Roadmap future |
| [PLN-008](22-documentation-and-roadmap.md#pln-008) | Livrables de cadrage et développement | P0–P11 | [AC-22-01 à 04](22-documentation-and-roadmap.md#validation-de-chapitre) | [#2](https://github.com/valcriss/ArrPilot/issues/2) | — | — | Planifiée |
