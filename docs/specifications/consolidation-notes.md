# Annexe A — Arbitrages de consolidation et points à confirmer

## Statut du document

Cadrage : 22 parties validées le 6 décembre 2026. Ce référentiel consolide les décisions fonctionnelles et techniques disponibles ; il n'est pas une retranscription mot à mot de la conversation. Les identifiants d'exigences, la structure des chapitres et des critères d'acceptation ont été introduits pour le développement et la traçabilité. Aucun code applicatif, dépôt GitHub, pipeline, image Docker, test d'intégration ni publication n'est créé ou exécuté par cette rédaction.

La référence de maintenance est constituée des 22 fichiers de chapitre. Le fichier intégral `CAHIER_DES_CHARGES_ARRPILOT.md` est une compilation de lecture ; les deux représentations ne doivent pas évoluer indépendamment. Les valeurs proposées et validées sont des valeurs initiales configurables lorsque précisé ; les objectifs de performance ne sont pas des mesures réelles. Toute évolution fonctionnelle substantielle nécessite l'accord du mainteneur et, si pertinente, un ADR.

## Arbitrages transversaux retenus

| Sujet | Règle de consolidation | Références |
|---|---|---|
| Confirmation | Choix explicite dans la conversation ou MCP App, aucune validation supplémentaire dans le backend/web. Les contrôles techniques restent obligatoires ; l'hôte peut imposer sa confirmation native. | VIS-007, MCP-004, UI-008 |
| Recherche | Recherche interactive sans téléchargement ; commande native automatique et grab sont des opérations séparées à effet de bord. | VIS-008, REL-001, REL-006 |
| Surveillance | La surveillance ne signifie pas recherche immédiate, mais peut déclencher une récupération future dans Arr. Non-surveillance pour éviter cette automatisation, dans les limites du service externe. | MOV-004, SER-005, MON-002 |
| Qualité | Les profils et rejets natifs restent la référence, aucun bypass ou changement automatique de leur définition. | REL-004, QUA-001 |
| Autorisation | Intersection des droits rôle, instance et grant OAuth ; revérification y compris lors des restitutions de cache et exécutions différées. | AUTH-003, SEC-002 |
| Administration | Configuration d'installation, secrets, utilisateurs, sauvegardes et maintenances exclusivement web/CLI. Les outils MCP de supervision autorisés restent consultatifs. | AUTH-002, HLT-012 |
| Données | Pas de miroir persistant complet des bibliothèques. Agrégats, observations, références et données propres autorisés ; inconnus et résultats partiels signalés. | VIS-005, LIB-001, ARC-007 |
| Limites des lots | Maximum 50 contenus pour les recherches groupées de manquants ; limite plus stricte de 10 si recherche interactive de releases. Les quotas de concurrence généraux restent applicables. | REL-007, MIS-006 |
| Cache et collecte | TTL consultatif et fréquence d'observation sont deux notions distinctes ; exemples santé 30 s/collecte 60 s, espace disque 60 s/collecte 5 min. | HLT-002, ARC-013 |
| Logs et rétention | Objectif de 30 jours pour les journaux techniques ; rotation Docker en taille pouvant réduire la durée effective. Audit SQLite distinct. | SEC-013, SEC-018 |
| Restauration | Invalidation des sessions et grants ; vérifier aussi les autres accès réactivables par une archive, suspendre les règles jusqu'au contrôle. Cette précision évite de rétablir des droits révoqués. | HLT-008, DEP-010 |
| Écriture externe | SQLite ne peut pas garantir une transaction avec une API distante. En cas d'état inconnu, réconciliation plutôt que relance aveugle. | ARC-015, ARC-017 |
| Publication | Tag numérique strict sans `v`. Images exactes testées/scannées avant promotion, même digest ; test de pull après publication, `latest` inchangé si échec final. Ne pas prétendre qu'un tag déjà poussé n'a jamais été publié. | CICD-004–006 |
| Versions 0.x | La règle finale de la partie 22 prime : tags exacts pour versions intermédiaires, `latest` réservé aux stables >= 1.0.0. Les fichiers d'une release 0.x sont épinglés sur cette version. | CICD-006, DEP-002, PLN-003 |
| Réseau Docker | Écoute interne 0.0.0.0:8080, publication hôte loopback par défaut. Proxy conteneur : retirer le port hôte, configurer réseau et adresses de confiance explicitement. | DEP-003, DEP-006 |
| CI-gate | Un contrôle global doit agréger tous les résultats attendus via une orchestration réellement compatible avec GitHub Actions. Pas de dépendance `needs` entre workflows indépendants. | CICD-001 |
| Documents | Spécifications canoniques par chapitre ; synthèses, matrice et fichier intégral dérivés. | DOC-001, DOC-004, PLN-008 |

Ces clarifications précisent la mise en cohérence des décisions déjà prises ; elles ne constituent pas une autorisation d'élargir le périmètre ni d'exécuter une action sur un système réel.

## Éléments à vérifier ou à confirmer

Les chapitres 10 à 13 ont été consolidés à partir des résumés disponibles des parties validées et de leurs références dans les chapitres ultérieurs. Le texte intégral de ces quatre échanges n'a pas pu être récupéré ; les éléments ci-dessous ne doivent pas être considérés comme la retranscription certaine de leur formulation originale. Les exigences communes et celles dont le contenu a été retrouvé sont conservées. Les noms d'outils de travail n'imposent pas le catalogue final.

| ID de suivi | Point | État / traitement avant implémentation |
|---|---|---|
| REV-01 | Partie 10 — manquants | Catégories, degrés de certitude, plafonds 50 groupés / 10 planifiés / 24 h par contenu / 50 par jour / concurrence 1 par instance, rétentions 12 et 24 mois retrouvés. Confirmer granularité exacte des filtres, statuts, noms et critères non récupérés. |
| REV-02 | Partie 11 — qualité | Dimensions et états de conformité retrouvés ; confirmer les paramètres spécifiques d'améliorations planifiées, objectifs, rétentions et outils lorsque non explicitement établis. Ne pas créer de règles contournant les profils. |
| REV-03 | Partie 12 — diagnostics | Niveaux rapide/approfondi/interactif, règles/causes, recommandations, incidents, historique et fréquences de santé appuyés par chapitres connexes. Confirmer gravités, transitions et format précis des rapports, actions éventuelles et catalogue d'outils. Les états proposés restent des modèles de travail. |
| REV-04 | Partie 13 — téléchargements | Consultation, historique, importations, blocages et cycle de vie établis ; fréquence d'observation détaillée, rétention spécifique et éventuelles opérations de modification de file ne sont pas retrouvées intégralement. V1 conservatrice : pas de gestion destructive ou directe du client sans accord spécifique. |
| REV-05 | API Arr | Vérifier les endpoints, versions, capacités de surveillance future/collection/pack, formats, règles de compatibilité et webhooks authentifiables contre de vraies instances isolées. Les spécifications et exemples de contrats ne prouvent pas le support. |
| REV-06 | MCP/OAuth | Sélectionner la bibliothèque éprouvée, confirmer versions protocole/SDK, DCR/CIMD, annotations, clients réels, droits par compte et plateformes, confirmation native, ressources/prompts/progression et MCP Apps. Valider dès P4. |
| REV-07 | Catalogue MCP | Rationaliser les fonctions validées vers ~50–70 outils, définir contrats d'entrée/sortie, mapping scopes/permissions, pagination et erreurs sans perte fonctionnelle. Les noms de travail ne sont pas une API publiée. |
| REV-08 | Modèle SQLite | Finaliser schéma, index/contraintes, transactions, migrations, rétention fine, outbox, stratégie de sauvegarde cohérente, primitives de rotation et cohérence externe. Tester WAL et ressources AMD64/ARM64. |
| REV-09 | Infrastructure CI | Vérifier permissions GHCR, runners ARM64, orchestrateur ci-gate, promotion par digest, attestations, prévention publication de tags invalides, concurrence et reprise. Les extraits YAML sont illustratifs. |
| REV-10 | Déploiement | Vérifier propriétaire GHCR, disponibilité du nom ArrPilot, base Docker, chemins/UID, commande healthcheck, versions Compose, overlay Traefik sans port hôte, IP/CIDR de confiance, `_FILE`, bootstrap et commandes CLI hors ligne. |
| REV-11 | Performance/accessibilité | Calibrer mémoire/CPU, image, LCP/INP/CLS, p95, charge, seuils et temps CI, vérifier les objectifs sur environnement documenté ; WCAG AA cible à valider manuellement et automatiquement. |
| REV-12 | Graphisme | Le logo, palette et maquettes sont des orientations validées ; le prototype réel doit recevoir une validation visuelle avant généralisation. |
| REV-13 | Roadmap | Les poids d'effort et numéros 0.x sont indicatifs. Définir les issues et dépendances fines, puis établir les estimations de charge sur résultats techniques. |

Aucune vérification externe récente ou test logiciel n'a été réalisé spécifiquement pour cette consolidation. Les références aux bibliothèques, protocoles et produits expriment les choix de conception validés ; leur version et compatibilité réelles devront être confirmées à l'implémentation.
