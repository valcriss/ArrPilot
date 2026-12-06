# ArrPilot — Backlog V1

Les tâches suivantes sont des lots initiaux, non des fonctionnalités déjà implémentées. Chaque lot doit être affiné en PR cohérentes selon AGENTS.md. Les références canoniques sont dans [docs/specifications](docs/specifications/index.md). Les identifiants Pn-nn servent de dépendances stables. P0-06 bloque les détails non confirmés des parties 10–13. Toutes les tâches impliquent tests pertinents, documentation FR/EN lorsque nécessaire, sécurité et CI gate ; aucune release sans accord explicite.

## P0-01 — Initialiser le monorepo et les conventions

**Issue :** [#1](https://github.com/valcriss/ArrPilot/issues/1)

**Dépendances :** Aucune

**Périmètre et critères :** pnpm/Turbo, TypeScript strict, ESLint, Prettier, règles d'import, ADR initiaux. Vérifier installation reproductible et build.

**Exigences :** [VIS-001 — Finalité](docs/specifications/01-vision-and-scope.md#vis-001); [VIS-005 — Sources de vérité](docs/specifications/01-vision-and-scope.md#vis-005); [VIS-006 — Limites](docs/specifications/01-vision-and-scope.md#vis-006); [VIS-010 — Architecture de référence](docs/specifications/01-vision-and-scope.md#vis-010); [ARC-001 — Cible](docs/specifications/18-architecture.md#arc-001); [ARC-002 — Structure](docs/specifications/18-architecture.md#arc-002); [ARC-024 — Qualité du code](docs/specifications/18-architecture.md#arc-024); [ARC-025 — ADR et évolutivité](docs/specifications/18-architecture.md#arc-025)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P0-02 — Préparer les documents de référence et instructions agents

**Issue :** [#2](https://github.com/valcriss/ArrPilot/issues/2)

**Dépendances :** Aucune

**Périmètre et critères :** README FR/EN, AGENTS.md, DESIGN.md, ARCHITECTURE.md, ROADMAP.md, SECURITY.md, CONTRIBUTING.md, licence MIT et instructions locales. Les chapitres canoniques priment.

**Exigences :** [DOC-001 — Documentation versionnée](docs/specifications/22-documentation-and-roadmap.md#doc-001); [DOC-005 — Règles agents](docs/specifications/22-documentation-and-roadmap.md#doc-005); [PLN-008 — Livrables de cadrage et développement](docs/specifications/22-documentation-and-roadmap.md#pln-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P0-03 — Configurer la CI initiale et les protections du dépôt

**Issue :** [#3](https://github.com/valcriss/ArrPilot/issues/3)

**Dépendances :** P0-01

**Périmètre et critères :** CI gate bloquant, Dependabot, protections et auto-merge selon droits, scans et règles de contribution. Aucun tag.

**Exigences :** [SEC-001 — Principes](docs/specifications/17-security.md#sec-001); [SEC-011 — Supply chain](docs/specifications/17-security.md#sec-011); [SEC-019 — Documentation et divulgation](docs/specifications/17-security.md#sec-019); [CICD-001 — Workflows](docs/specifications/20-testing-and-cicd.md#cicd-001); [CICD-002 — Git Flow](docs/specifications/20-testing-and-cicd.md#cicd-002); [CICD-003 — Dependabot](docs/specifications/20-testing-and-cicd.md#cicd-003); [CICD-009 — Workflows périodiques](docs/specifications/20-testing-and-cicd.md#cicd-009); [CICD-010 — Définition de Done](docs/specifications/20-testing-and-cicd.md#cicd-010)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P0-04 — Mettre en place le socle de tests

**Issue :** [#4](https://github.com/valcriss/ArrPilot/issues/4)

**Dépendances :** P0-01

**Périmètre et critères :** Vitest, Playwright, fixtures, horloge, tests isolés, seuils et rapports, smoke tests. Les suites sont enrichies au fil des phases.

**Exigences :** [TST-001 — Pyramide et outils](docs/specifications/20-testing-and-cicd.md#tst-001); [TST-002 — Organisation et couverture](docs/specifications/20-testing-and-cicd.md#tst-002); [TST-003 — Intégration](docs/specifications/20-testing-and-cicd.md#tst-003); [TST-004 — Fixtures et horloge](docs/specifications/20-testing-and-cicd.md#tst-004); [TST-005 — E2E](docs/specifications/20-testing-and-cicd.md#tst-005); [TST-006 — Tests instables](docs/specifications/20-testing-and-cicd.md#tst-006); [TST-007 — MCP/OAuth](docs/specifications/20-testing-and-cicd.md#tst-007); [TST-008 — Migrations et sauvegardes](docs/specifications/20-testing-and-cicd.md#tst-008); [TST-009 — Performance](docs/specifications/20-testing-and-cicd.md#tst-009); [TST-010 — Sécurité et Docker](docs/specifications/20-testing-and-cicd.md#tst-010)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P0-05 — Organiser le backlog et la traçabilité GitHub

**Issue :** [#5](https://github.com/valcriss/ArrPilot/issues/5)

**Dépendances :** P0-02

**Périmètre et critères :** Milestones, labels, Project si disponible, templates, dépendances et matrice. Ne pas déclarer les exigences implémentées.

**Exigences :** [DOC-004 — Traçabilité](docs/specifications/22-documentation-and-roadmap.md#doc-004); [DOC-006 — Gouvernance](docs/specifications/22-documentation-and-roadmap.md#doc-006); [DOC-007 — Issue et PR](docs/specifications/22-documentation-and-roadmap.md#doc-007); [DOC-008 — Évolution et coordination](docs/specifications/22-documentation-and-roadmap.md#doc-008); [PLN-001 — Principes](docs/specifications/22-documentation-and-roadmap.md#pln-001); [PLN-002 — Dépendances](docs/specifications/22-documentation-and-roadmap.md#pln-002); [PLN-006 — Risques et indicateurs](docs/specifications/22-documentation-and-roadmap.md#pln-006)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P0-06 — Confirmer les détails incomplets des chapitres 10 à 13

**Issue :** [#6](https://github.com/valcriss/ArrPilot/issues/6)

**Dépendances :** P0-02

**Périmètre et critères :** Consulter consolidation-notes.md ; récupérer les formulations d'origine ou faire valider les arbitrages par le mainteneur avant les fonctionnalités concernées.

**Exigences :** [Notes de consolidation](docs/specifications/consolidation-notes.md)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P1-01 — Créer le design system et Storybook

**Issue :** [#7](https://github.com/valcriss/ArrPilot/issues/7)

**Dépendances :** P0-01 P0-02

**Périmètre et critères :** Identité visuelle, composants, tokens, thèmes clair/sombre, FR/EN, accessibilité et références visuelles. Pas de généralisation avant validation.

**Exigences :** [VIS-003 — Localisation](docs/specifications/01-vision-and-scope.md#vis-003); [UI-001 — Identité](docs/specifications/16-web-interface.md#ui-001); [UI-008 — États et formulaires](docs/specifications/16-web-interface.md#ui-008); [UI-009 — Accessibilité et internationalisation](docs/specifications/16-web-interface.md#ui-009); [UI-010 — Stack et composants](docs/specifications/16-web-interface.md#ui-010)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P1-02 — Prototyper la navigation et les écrans principaux

**Issue :** [#8](https://github.com/valcriss/ArrPilot/issues/8)

**Dépendances :** P1-01

**Périmètre et critères :** Dashboard, bibliothèque, file d'attente et administration sur fixtures. Desktop/mobile, tests visuels et validation personnelle du mainteneur.

**Exigences :** [UI-002 — Navigation](docs/specifications/16-web-interface.md#ui-002); [UI-003 — Dashboard et médiathèque](docs/specifications/16-web-interface.md#ui-003); [UI-007 — Responsive et PWA](docs/specifications/16-web-interface.md#ui-007); [UI-011 — Prototype obligatoire](docs/specifications/16-web-interface.md#ui-011); [UI-012 — Performance et confidentialité](docs/specifications/16-web-interface.md#ui-012); [UI-013 — Tests](docs/specifications/16-web-interface.md#ui-013); [ADP-011 — Simulation et conformité](docs/specifications/19-adapters.md#adp-011)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P1-03 — Prototyper les interfaces interactives MCP

**Issue :** [#9](https://github.com/valcriss/ArrPilot/issues/9)

**Dépendances :** P1-01

**Périmètre et critères :** Composants de sélection de médias et résultats ; fallback textuel, pas de secrets. Validation visuelle avant connexion réelle en P4.

**Exigences :** [MCP-005 — Interfaces graphiques](docs/specifications/15-mcp-integration.md#mcp-005)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-01 — Construire Fastify, contrats REST et configuration

**Issue :** [#10](https://github.com/valcriss/ArrPilot/issues/10)

**Dépendances :** P0-01 P0-04

**Périmètre et critères :** Composition root, validation Zod, OpenAPI, erreurs et contexte partagé, configuration stricte, API versionnée et séparation des couches.

**Exigences :** [ARC-003 — Frontières](docs/specifications/18-architecture.md#arc-003); [ARC-004 — Modules métier](docs/specifications/18-architecture.md#arc-004); [ARC-005 — Contexte d'exécution](docs/specifications/18-architecture.md#arc-005); [ARC-006 — Fastify](docs/specifications/18-architecture.md#arc-006); [ARC-019 — Configuration et stockage](docs/specifications/18-architecture.md#arc-019)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-02 — Implémenter SQLite, Prisma, migrations et sauvegarde préalable

**Issue :** [#11](https://github.com/valcriss/ArrPilot/issues/11)

**Dépendances :** P2-01

**Périmètre et critères :** WAL, transactions et repositories ; migrations versionnées, backup cohérent préalable et restore testé ; pas de duplication permanente de bibliothèque.

**Exigences :** [HLT-007 — Sauvegardes natives](docs/specifications/14-system-health.md#hlt-007); [HLT-008 — Restauration](docs/specifications/14-system-health.md#hlt-008); [SEC-012 — Sauvegardes](docs/specifications/17-security.md#sec-012); [ARC-007 — SQLite](docs/specifications/18-architecture.md#arc-007); [ARC-008 — Modèle conceptuel identités et configuration](docs/specifications/18-architecture.md#arc-008); [ARC-011 — Identités](docs/specifications/18-architecture.md#arc-011); [ARC-012 — Migrations](docs/specifications/18-architecture.md#arc-012)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-03 — Implémenter comptes, rôles, sessions et récupération

**Issue :** [#12](https://github.com/valcriss/ArrPilot/issues/12)

**Dépendances :** P2-02

**Périmètre et critères :** Bootstrap à usage unique, Argon2id, invitations, TOTP/passkeys et codes hachés, révocation, permissions et dernier admin protégé.

**Exigences :** [AUTH-001 — Comptes](docs/specifications/02-users-and-authentication.md#auth-001); [AUTH-002 — Rôles](docs/specifications/02-users-and-authentication.md#auth-002); [AUTH-003 — Instance et scope](docs/specifications/02-users-and-authentication.md#auth-003); [AUTH-004 — Identifiants](docs/specifications/02-users-and-authentication.md#auth-004); [AUTH-005 — Sessions](docs/specifications/02-users-and-authentication.md#auth-005); [AUTH-006 — Invitations et récupération](docs/specifications/02-users-and-authentication.md#auth-006); [SEC-002 — Identité et permissions](docs/specifications/17-security.md#sec-002)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-04 — Sécuriser secrets, HTTP et limites

**Issue :** [#13](https://github.com/valcriss/ArrPilot/issues/13)

**Dépendances :** P2-01 P2-03

**Périmètre et critères :** AES-GCM, clé externe, contrôles SSRF/DNS/redirections, CSP/CSRF, rate limiting, redaction et tests négatifs.

**Exigences :** [AUTH-010 — Données protégées](docs/specifications/02-users-and-authentication.md#auth-010); [SEC-003 — Classification](docs/specifications/17-security.md#sec-003); [SEC-004 — Cryptographie](docs/specifications/17-security.md#sec-004); [SEC-005 — Cycle de vie des secrets](docs/specifications/17-security.md#sec-005); [SEC-006 — SSRF et egress](docs/specifications/17-security.md#sec-006); [SEC-007 — TLS et proxy](docs/specifications/17-security.md#sec-007); [SEC-008 — Sécurité web et MCP Apps](docs/specifications/17-security.md#sec-008); [SEC-009 — Limites et abus](docs/specifications/17-security.md#sec-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-05 — Construire cache, HTTP résilient et idempotence

**Issue :** [#14](https://github.com/valcriss/ArrPilot/issues/14)

**Dépendances :** P2-01 P2-02

**Périmètre et critères :** Cache borné TTL, mutualisation, erreurs partielles, timeout/circuit breaker, réconciliation des écritures ambiguës et concurrence.

**Exigences :** [ARC-013 — Cache](docs/specifications/18-architecture.md#arc-013); [ARC-015 — Concurrence et idempotence](docs/specifications/18-architecture.md#arc-015); [ARC-017 — Cohérence externe](docs/specifications/18-architecture.md#arc-017); [ARC-018 — Erreurs et réseau](docs/specifications/18-architecture.md#arc-018)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-06 — Construire le scheduler et le bus durable

**Issue :** [#15](https://github.com/valcriss/ArrPilot/issues/15)

**Dépendances :** P2-02

**Périmètre et critères :** Jobs persistants, verrous, outbox, consommateurs idempotents, reprise contrôlée, horloge simulée et quotas.

**Exigences :** [ARC-010 — Modèle conceptuel tâches et observations](docs/specifications/18-architecture.md#arc-010); [ARC-014 — Planificateur persistant](docs/specifications/18-architecture.md#arc-014); [ARC-016 — Bus et outbox](docs/specifications/18-architecture.md#arc-016)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-07 — Implémenter audit, observabilité et sécurité administrative

**Issue :** [#16](https://github.com/valcriss/ArrPilot/issues/16)

**Dépendances :** P2-03 P2-04

**Périmètre et critères :** Pino, corrélation, audit non modifiable via UI, rétention, centre sécurité et export filtré, aucun secret.

**Exigences :** [SEC-013 — Journaux techniques](docs/specifications/17-security.md#sec-013); [SEC-014 — Audit obligatoire](docs/specifications/17-security.md#sec-014); [SEC-015 — Intégrité et visibilité](docs/specifications/17-security.md#sec-015); [SEC-016 — Centre sécurité et réponse à incident](docs/specifications/17-security.md#sec-016); [SEC-017 — Minimisation et données personnelles](docs/specifications/17-security.md#sec-017); [SEC-018 — Rétention](docs/specifications/17-security.md#sec-018); [ARC-022 — Opérations longues et observabilité](docs/specifications/18-architecture.md#arc-022)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-08 — Démarrer l'application Docker et l'administration sécurisée

**Issue :** [#17](https://github.com/valcriss/ArrPilot/issues/17)

**Dépendances :** P2-02 P2-03 P2-04 P1-02

**Périmètre et critères :** Image non root, startup/shutdown, health, CLI minimale et écran d'administration ; validation du bootstrap sécurisé.

**Exigences :** [UI-004 — Administration](docs/specifications/16-web-interface.md#ui-004); [UI-006 — Paramètres](docs/specifications/16-web-interface.md#ui-006); [SEC-010 — Docker](docs/specifications/17-security.md#sec-010); [ARC-020 — Lifecycle](docs/specifications/18-architecture.md#arc-020); [ARC-021 — CLI](docs/specifications/18-architecture.md#arc-021); [DEP-004 — Dockerfile](docs/specifications/21-deployment.md#dep-004); [DEP-005 — Installation initiale](docs/specifications/21-deployment.md#dep-005); [DEP-008 — Health et redémarrage](docs/specifications/21-deployment.md#dep-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P2-09 — Préparer préproduction et publication versionnée

**Issue :** [#18](https://github.com/valcriss/ArrPilot/issues/18)

**Dépendances :** P2-08 P0-03

**Périmètre et critères :** Environnement isolé, pipeline candidat par digest AMD64/ARM64, tags numériques sans v, aucun latest avant 1.0.0, rollback avec DB compatible. Aucun tag sans accord.

**Exigences :** [CICD-004 — Déclencheur obligatoire](docs/specifications/20-testing-and-cicd.md#cicd-004); [CICD-005 — Pipeline de publication](docs/specifications/20-testing-and-cicd.md#cicd-005); [CICD-006 — Tags et immutabilité](docs/specifications/20-testing-and-cicd.md#cicd-006); [CICD-008 — Retour arrière](docs/specifications/20-testing-and-cicd.md#cicd-008); [PLN-004 — Préproduction](docs/specifications/22-documentation-and-roadmap.md#pln-004)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P3-01 — Créer le SDK Arr et le registre de capacités

**Issue :** [#19](https://github.com/valcriss/ArrPilot/issues/19)

**Dépendances :** P2-05

**Périmètre et critères :** Contrats spécialisés, manifeste, modèles normalisés, isolation par instance et capacités effectives ; pas de plugins dynamiques.

**Exigences :** [ADP-001 — Périmètre](docs/specifications/19-adapters.md#adp-001); [ADP-002 — SDK](docs/specifications/19-adapters.md#adp-002); [ADP-003 — Capacités spécialisées](docs/specifications/19-adapters.md#adp-003); [ADP-004 — Manifeste et registre](docs/specifications/19-adapters.md#adp-004); [ADP-005 — Capacités effectives](docs/specifications/19-adapters.md#adp-005); [ADP-007 — Modèles](docs/specifications/19-adapters.md#adp-007); [ADP-010 — Isolation et plugins](docs/specifications/19-adapters.md#adp-010)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P3-02 — Implémenter l'adaptateur Sonarr

**Issue :** [#22](https://github.com/valcriss/ArrPilot/issues/22)

**Dépendances :** P3-01

**Périmètre et critères :** API versionnée, schémas validés, profils/formats/dossiers, série/épisodes, compatibilité et tests sur instance isolée.

**Exigences :** [ARR-003 — Configuration Sonarr](docs/specifications/03-arr-instances.md#arr-003); [ADP-006 — Compatibilité et OpenAPI](docs/specifications/19-adapters.md#adp-006)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P3-03 — Implémenter l'adaptateur Radarr

**Issue :** [#23](https://github.com/valcriss/ArrPilot/issues/23)

**Dépendances :** P3-01

**Périmètre et critères :** API versionnée, films/collections, profils/formats/dossiers, compatibilité et tests sur instance isolée.

**Exigences :** [ARR-004 — Configuration Radarr](docs/specifications/03-arr-instances.md#arr-004)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P3-04 — Administrer les instances et les préférences

**Issue :** [#24](https://github.com/valcriss/ArrPilot/issues/24)

**Dépendances :** P3-02 P3-03 P2-03

**Périmètre et critères :** Assistant web multi-instances, droits, résolution de destination, défauts, validation des URL et clés chiffrées, cache et santé. Pas de suppression des médias.

**Exigences :** [ARR-001 — Multi-instances](docs/specifications/03-arr-instances.md#arr-001); [ARR-002 — Assistant](docs/specifications/03-arr-instances.md#arr-002); [ARR-005 — Résolution de destination](docs/specifications/03-arr-instances.md#arr-005); [ARR-006 — Identité et doublons](docs/specifications/03-arr-instances.md#arr-006); [ARR-007 — Connexions](docs/specifications/03-arr-instances.md#arr-007); [ARR-008 — Détection et résilience](docs/specifications/03-arr-instances.md#arr-008); [ARR-009 — Cache](docs/specifications/03-arr-instances.md#arr-009); [ARR-010 — Outils et administration](docs/specifications/03-arr-instances.md#arr-010); [HLT-002 — Collecte](docs/specifications/14-system-health.md#hlt-002); [ADP-008 — UI et diagnostic](docs/specifications/19-adapters.md#adp-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P3-05 — Tester la conformité et les versions Arr

**Issue :** [#25](https://github.com/valcriss/ArrPilot/issues/25)

**Dépendances :** P3-02 P3-03

**Périmètre et critères :** Suites communes, OpenAPI versionnée, mocks et vraies instances isolées, workflow hebdomadaire et rapport de compatibilité.

**Exigences :** [ADP-012 — Workflow et contributions](docs/specifications/19-adapters.md#adp-012)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P4-01 — Mettre en œuvre OAuth pour le MCP distant

**Issue :** [#26](https://github.com/valcriss/ArrPilot/issues/26)

**Dépendances :** P2-03 P2-04 P3-04

**Périmètre et critères :** Bibliothèque éprouvée, PKCE S256, DCR/CIMD selon compatibilité, audience, scopes, rotation et révocation, tests SSRF et replay.

**Exigences :** [AUTH-007 — OAuth intégré](docs/specifications/02-users-and-authentication.md#auth-007); [AUTH-008 — Durées et révocation](docs/specifications/02-users-and-authentication.md#auth-008); [AUTH-009 — Scopes](docs/specifications/02-users-and-authentication.md#auth-009); [MCP-009 — Erreurs et sécurité](docs/specifications/15-mcp-integration.md#mcp-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P4-02 — Exposer les outils MCP et contrats communs

**Issue :** [#27](https://github.com/valcriss/ArrPilot/issues/27)

**Dépendances :** P4-01

**Périmètre et critères :** SDK officiel, Streamable HTTP, premiers outils de lecture, résultats structurés et paginés, ressources/prompts et suivi des opérations longues.

**Exigences :** [MCP-001 — Serveur unique](docs/specifications/15-mcp-integration.md#mcp-001); [MCP-002 — Catalogue](docs/specifications/15-mcp-integration.md#mcp-002); [MCP-003 — Contrats](docs/specifications/15-mcp-integration.md#mcp-003); [MCP-004 — Sélection et contexte](docs/specifications/15-mcp-integration.md#mcp-004); [MCP-006 — Ressources et prompts](docs/specifications/15-mcp-integration.md#mcp-006); [MCP-007 — Optimisation](docs/specifications/15-mcp-integration.md#mcp-007); [MCP-008 — Opérations longues](docs/specifications/15-mcp-integration.md#mcp-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P4-03 — Valider Claude et ChatGPT en conditions réelles

**Issue :** [#28](https://github.com/valcriss/ArrPilot/issues/28)

**Dépendances :** P4-02 P1-03

**Périmètre et critères :** Connexion OAuth réelle des deux clients, outils de lecture et MCP Apps/fallback, aucune confirmation web supplémentaire ; documenter limitations, validation mainteneur.

**Exigences :** [VIS-007 — Confirmation conversationnelle](docs/specifications/01-vision-and-scope.md#vis-007); [MCP-010 — Compatibilité, versionnement et tests](docs/specifications/15-mcp-integration.md#mcp-010)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P5-01 — Rechercher et ajouter les films

**Issue :** [#29](https://github.com/valcriss/ArrPilot/issues/29)

**Dépendances :** P4-03

**Périmètre et critères :** Recherche Radarr, sélection conversationnelle, profils, collections et lots, distinction surveillance/recherche immédiate, idempotence, réponses et tests MCP/web.

**Exigences :** [MOV-001 — Catalogue](docs/specifications/04-movies.md#mov-001); [MOV-002 — Résultats](docs/specifications/04-movies.md#mov-002); [MOV-003 — Sélection et préparation](docs/specifications/04-movies.md#mov-003); [MOV-004 — Modes d'ajout](docs/specifications/04-movies.md#mov-004); [MOV-005 — Doublons et existants](docs/specifications/04-movies.md#mov-005); [MOV-006 — Collections](docs/specifications/04-movies.md#mov-006); [MOV-007 — Groupes](docs/specifications/04-movies.md#mov-007); [MOV-008 — Résultats d'écriture](docs/specifications/04-movies.md#mov-008); [MOV-009 — Surface MCP](docs/specifications/04-movies.md#mov-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P5-02 — Rechercher et ajouter séries, saisons et épisodes

**Issue :** [#30](https://github.com/valcriss/ArrPilot/issues/30)

**Dépendances :** P4-03

**Périmètre et critères :** Sonarr, choix saisons récentes/futures/spécifiques, specials, anime, ajout progressif et ciblage exact, aucun changement non demandé.

**Exigences :** [SER-001 — Catalogue](docs/specifications/05-tv-series.md#ser-001); [SER-002 — Sélection des saisons](docs/specifications/05-tv-series.md#ser-002); [SER-003 — Futures saisons](docs/specifications/05-tv-series.md#ser-003); [SER-004 — Type et paramètres](docs/specifications/05-tv-series.md#ser-004); [SER-005 — Modes de recherche](docs/specifications/05-tv-series.md#ser-005); [SER-006 — Série existante](docs/specifications/05-tv-series.md#ser-006); [SER-007 — Ajout groupé](docs/specifications/05-tv-series.md#ser-007); [SER-008 — Consultation](docs/specifications/05-tv-series.md#ser-008); [SER-009 — Surface MCP](docs/specifications/05-tv-series.md#ser-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P5-03 — Modifier et auditer la surveillance

**Issue :** [#31](https://github.com/valcriss/ArrPilot/issues/31)

**Dépendances :** P5-01 P5-02

**Périmètre et critères :** États configurés/effectifs, ajout vs remplacement, batch, preview, historique et undo sans conflits, pas de recherche implicite.

**Exigences :** [VIS-008 — Effets explicites](docs/specifications/01-vision-and-scope.md#vis-008); [MON-001 — États et portée](docs/specifications/06-monitoring.md#mon-001); [MON-002 — Modes](docs/specifications/06-monitoring.md#mon-002); [MON-003 — Groupes](docs/specifications/06-monitoring.md#mon-003); [MON-006 — Historique et annulation](docs/specifications/06-monitoring.md#mon-006); [MON-007 — Tableau de bord](docs/specifications/06-monitoring.md#mon-007); [MON-008 — Surface MCP](docs/specifications/06-monitoring.md#mon-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P5-04 — Rechercher et comparer les releases sans téléchargement

**Issue :** [#32](https://github.com/valcriss/ArrPilot/issues/32)

**Dépendances :** P5-01 P5-02

**Périmètre et critères :** Sessions fraîches, filtres, formats et scores natifs, motifs de rejet, packs et épisodes, quotas et résultats partiels. Aucun effet de bord de téléchargement.

**Exigences :** [VIS-009 — Qualité et intégrité des données](docs/specifications/01-vision-and-scope.md#vis-009); [REL-001 — Types d'opération](docs/specifications/07-release-search.md#rel-001); [REL-002 — Périmètres](docs/specifications/07-release-search.md#rel-002); [REL-003 — Résultats](docs/specifications/07-release-search.md#rel-003); [REL-004 — Respect des règles](docs/specifications/07-release-search.md#rel-004); [REL-007 — Limites](docs/specifications/07-release-search.md#rel-007)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P5-05 — Exécuter une sélection explicite de release compatible

**Issue :** [#33](https://github.com/valcriss/ArrPilot/issues/33)

**Dépendances :** P5-04

**Périmètre et critères :** Référence sécurisée utilisateur/instance, revalidation, rejet bloqué, idempotence et états réels ; seulement contenus autorisés, pas d'accès direct indexeurs/clients.

**Exigences :** [REL-005 — Sélection sécurisée](docs/specifications/07-release-search.md#rel-005); [REL-006 — Exécution](docs/specifications/07-release-search.md#rel-006); [REL-008 — Outils métier à couvrir](docs/specifications/07-release-search.md#rel-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P6-01 — Construire la médiathèque unifiée et ses filtres

**Issue :** [#34](https://github.com/valcriss/ArrPilot/issues/34)

**Dépendances :** P5-01 P5-02

**Périmètre et critères :** Agrégation par identifiants externes, versions par instance, pagination, détails fichiers, permissions, cache et exports.

**Exigences :** [LIB-001 — Vue unifiée](docs/specifications/08-media-library.md#lib-001); [LIB-002 — Recherche locale](docs/specifications/08-media-library.md#lib-002); [LIB-003 — Fiches](docs/specifications/08-media-library.md#lib-003); [LIB-008 — Tableau de bord](docs/specifications/08-media-library.md#lib-008); [LIB-009 — Surface MCP](docs/specifications/08-media-library.md#lib-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P6-02 — Calculer statistiques, stockage et historique de croissance

**Issue :** [#35](https://github.com/valcriss/ArrPilot/issues/35)

**Dépendances :** P6-01

**Périmètre et critères :** Agrégats quotidiens, stockage partagé signalé, aucune fausse donnée historique, statistiques par qualité/genre et export.

**Exigences :** [LIB-004 — Statistiques](docs/specifications/08-media-library.md#lib-004); [ARC-009 — Modèle conceptuel données personnelles](docs/specifications/18-architecture.md#arc-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P6-03 — Ajouter préférences, listes et visionnage

**Issue :** [#36](https://github.com/valcriss/ArrPilot/issues/36)

**Dépendances :** P6-01

**Périmètre et critères :** Listes privées et partage contrôlé, progression déclarative, prochains épisodes, préférences et recommandations sans moteur IA intégré.

**Exigences :** [LIB-005 — Préférences et recommandations](docs/specifications/08-media-library.md#lib-005); [LIB-006 — Listes](docs/specifications/08-media-library.md#lib-006); [LIB-007 — Visionnage](docs/specifications/08-media-library.md#lib-007)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P6-04 — Unifier le calendrier et les abonnements iCal

**Issue :** [#37](https://github.com/valcriss/ArrPilot/issues/37)

**Dépendances :** P6-01

**Périmètre et critères :** Dates réelles/estimées, événements et changements, fuseaux horaires, abonnement privé révocable, filtres, droits et tests DST.

**Exigences :** [CAL-001 — Événements](docs/specifications/09-calendar.md#cal-001); [CAL-002 — Consultation](docs/specifications/09-calendar.md#cal-002); [CAL-003 — États](docs/specifications/09-calendar.md#cal-003); [CAL-004 — Temps](docs/specifications/09-calendar.md#cal-004); [CAL-006 — iCal](docs/specifications/09-calendar.md#cal-006); [CAL-007 — Collecte](docs/specifications/09-calendar.md#cal-007); [CAL-008 — Surface MCP](docs/specifications/09-calendar.md#cal-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P6-05 — Notifier les nouvelles sorties et disponibilités

**Issue :** [#38](https://github.com/valcriss/ArrPilot/issues/38)

**Dépendances :** P6-04 P2-06

**Périmètre et critères :** Notifications internes, préférences, déduplication et historique ; préparer SMTP/digests/webhooks pour P9.

**Exigences :** [CAL-005 — Notifications](docs/specifications/09-calendar.md#cal-005); [UI-005 — Automatisations et notifications](docs/specifications/16-web-interface.md#ui-005)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P7-01 — Analyser les contenus manquants

**Issue :** [#39](https://github.com/valcriss/ArrPilot/issues/39)

**Dépendances :** P6-01 P0-06

**Périmètre et critères :** Éligibilité Arr, dates, complétude, absent vs en cours, versions multi-instances, filtres et données inconnues.

**Exigences :** [MIS-001 — Définition](docs/specifications/10-missing-media.md#mis-001); [MIS-002 — Éligibilité](docs/specifications/10-missing-media.md#mis-002); [MIS-003 — Complétude multi-instances](docs/specifications/10-missing-media.md#mis-003); [MIS-004 — Tableau et filtres](docs/specifications/10-missing-media.md#mis-004)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P7-02 — Gérer priorités, recherches ciblées et statistiques des manquants

**Issue :** [#40](https://github.com/valcriss/ArrPilot/issues/40)

**Dépendances :** P7-01 P5-04

**Périmètre et critères :** Priorités et exclusions locales, recherches explicites, historique des tentatives et recommandations ; pas de modification silencieuse.

**Exigences :** [MIS-005 — Priorités et exclusions](docs/specifications/10-missing-media.md#mis-005); [MIS-006 — Recherches manuelles](docs/specifications/10-missing-media.md#mis-006); [MIS-008 — Historique et statistiques](docs/specifications/10-missing-media.md#mis-008); [MIS-009 — Surface MCP](docs/specifications/10-missing-media.md#mis-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P7-03 — Analyser la conformité des qualités et formats

**Issue :** [#41](https://github.com/valcriss/ArrPilot/issues/41)

**Dépendances :** P6-01 P5-04 P0-06

**Périmètre et critères :** Profil natif, cutoff, score formats, comparaison fichiers/releases, tableau de bord et valeurs inconnues ; aucun contournement des profils.

**Exigences :** [QUA-001 — Source de vérité](docs/specifications/11-quality.md#qua-001); [QUA-002 — Dimensions](docs/specifications/11-quality.md#qua-002); [QUA-003 — Conformité](docs/specifications/11-quality.md#qua-003); [QUA-004 — Comparaison et recherche](docs/specifications/11-quality.md#qua-004); [QUA-005 — Tableau de bord](docs/specifications/11-quality.md#qua-005)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P7-04 — Gérer les objectifs de qualité

**Issue :** [#42](https://github.com/valcriss/ArrPilot/issues/42)

**Dépendances :** P7-03

**Périmètre et critères :** Objectifs personnels, progression mesurable, recommandations et outils MCP ; modifications uniquement explicites.

**Exigences :** [QUA-006 — Objectifs personnels](docs/specifications/11-quality.md#qua-006); [QUA-008 — Surface MCP](docs/specifications/11-quality.md#qua-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P8-01 — Agréger file d'attente et états de téléchargement

**Issue :** [#43](https://github.com/valcriss/ArrPilot/issues/43)

**Dépendances :** P5-05 P0-06

**Périmètre et critères :** États observés, progression/estimation avec provenance, blocages, SSE et déduplication, distinction importé/disponible.

**Exigences :** [DWL-001 — Consultation](docs/specifications/13-downloads-and-history.md#dwl-001); [DWL-002 — Cycle de vie](docs/specifications/13-downloads-and-history.md#dwl-002); [DWL-003 — Progression et estimations](docs/specifications/13-downloads-and-history.md#dwl-003); [DWL-004 — Détection des blocages](docs/specifications/13-downloads-and-history.md#dwl-004)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P8-02 — Historique, statistiques et actions de téléchargement

**Issue :** [#44](https://github.com/valcriss/ArrPilot/issues/44)

**Dépendances :** P8-01

**Périmètre et critères :** Historique Arr/ArrPilot, commandes et actions autorisées selon capacités, confirmations conversationnelles, notifications, tests d'idempotence.

**Exigences :** [DWL-005 — Historique](docs/specifications/13-downloads-and-history.md#dwl-005); [DWL-006 — Statistiques](docs/specifications/13-downloads-and-history.md#dwl-006); [DWL-007 — Actions](docs/specifications/13-downloads-and-history.md#dwl-007); [DWL-008 — Notifications et cohérence](docs/specifications/13-downloads-and-history.md#dwl-008); [DWL-009 — Surface MCP](docs/specifications/13-downloads-and-history.md#dwl-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P8-03 — Recevoir les webhooks Arr facultatifs

**Issue :** [#45](https://github.com/valcriss/ArrPilot/issues/45)

**Dépendances :** P3-04 P2-06

**Périmètre et critères :** Secret par instance, validation, déduplication et réconciliation API ; polling reste fonctionnel sans webhook, aucun effet d'écriture implicite.

**Exigences :** [ADP-009 — Webhooks entrants](docs/specifications/19-adapters.md#adp-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P9-01 — Automatiser la surveillance temporaire et conditionnelle

**Issue :** [#46](https://github.com/valcriss/ArrPilot/issues/46)

**Dépendances :** P5-03 P2-06

**Périmètre et critères :** Règles persistantes, restauration d'état, conflits externes, autorisation à chaque exécution, pause/reprise et reprise après restart.

**Exigences :** [MON-004 — Automatisations persistantes](docs/specifications/06-monitoring.md#mon-004); [MON-005 — Sécurité des règles](docs/specifications/06-monitoring.md#mon-005)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P9-02 — Planifier les recherches manquants et améliorations

**Issue :** [#47](https://github.com/valcriss/ArrPilot/issues/47)

**Dépendances :** P7-02 P7-04 P9-01

**Périmètre et critères :** Opt-in, cooldown et quotas, arrêt sur disponibilité/queue, profils natifs, pas de retry ambigu ni de téléchargement non autorisé.

**Exigences :** [MIS-007 — Recherches planifiées](docs/specifications/10-missing-media.md#mis-007); [QUA-007 — Améliorations planifiées](docs/specifications/11-quality.md#qua-007)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P9-03 — Implémenter le moteur de diagnostic

**Issue :** [#48](https://github.com/valcriss/ArrPilot/issues/48)

**Dépendances :** P7-03 P8-02 P0-06

**Périmètre et critères :** Règles et constats structurés, niveaux de diagnostic, faits vs hypothèses, recommandations et corrections assistées via opérations autorisées.

**Exigences :** [DIA-001 — Finalité](docs/specifications/12-diagnostics.md#dia-001); [DIA-002 — Niveaux de diagnostic](docs/specifications/12-diagnostics.md#dia-002); [DIA-003 — Structure d'un constat](docs/specifications/12-diagnostics.md#dia-003); [DIA-004 — Catalogue de règles](docs/specifications/12-diagnostics.md#dia-004); [DIA-005 — Recommandations et corrections](docs/specifications/12-diagnostics.md#dia-005); [DIA-008 — Extensibilité et outils](docs/specifications/12-diagnostics.md#dia-008)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P9-04 — Gérer les incidents et rapports

**Issue :** [#49](https://github.com/valcriss/ArrPilot/issues/49)

**Dépendances :** P9-03

**Périmètre et critères :** Corrélation, gravité, cycle de vie, historique, exports filtrés et déduplication ; diagnostic partiel explicite.

**Exigences :** [DIA-006 — Incidents](docs/specifications/12-diagnostics.md#dia-006); [DIA-007 — Rapports et collecte](docs/specifications/12-diagnostics.md#dia-007)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P9-05 — Finaliser notifications SMTP, webhooks et digests

**Issue :** [#50](https://github.com/valcriss/ArrPilot/issues/50)

**Dépendances :** P6-05 P9-04

**Périmètre et critères :** Canaux configurables, envoi test, préférences et notifications sécurité, reprise/déduplication, Mailpit et aucune vraie destination en CI.

**Exigences :** [HLT-009 — Alertes](docs/specifications/14-system-health.md#hlt-009)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P10-01 — Superviser ArrPilot et les services Arr

**Issue :** [#51](https://github.com/valcriss/ArrPilot/issues/51)

**Dépendances :** P3-04 P9-04

**Périmètre et critères :** Santé, versions, maintenance, état dégradé, rétention et MCP ; panne isolée et métriques factuelles.

**Exigences :** [HLT-001 — Périmètre et états](docs/specifications/14-system-health.md#hlt-001); [HLT-003 — Disponibilité et incidents](docs/specifications/14-system-health.md#hlt-003); [HLT-004 — Versions et compatibilité](docs/specifications/14-system-health.md#hlt-004); [HLT-005 — Maintenances](docs/specifications/14-system-health.md#hlt-005); [HLT-006 — Supervision ArrPilot](docs/specifications/14-system-health.md#hlt-006); [HLT-011 — Rétention](docs/specifications/14-system-health.md#hlt-011); [HLT-012 — Mode dégradé et surface MCP](docs/specifications/14-system-health.md#hlt-012)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P10-02 — Finaliser sauvegardes, restauration et CLI

**Issue :** [#52](https://github.com/valcriss/ArrPilot/issues/52)

**Dépendances :** P2-02 P2-08

**Périmètre et critères :** Rétention, archives vérifiées, rotation et recovery, arrpilot doctor, restauration hors ligne, invalidation accès et règles suspendues.

**Exigences :** [DEP-010 — Sauvegardes et récupération](docs/specifications/21-deployment.md#dep-010); [DEP-012 — Exploitation et guides](docs/specifications/21-deployment.md#dep-012)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P10-03 — Fournir Docker Compose et .env.example de production

**Issue :** [#53](https://github.com/valcriss/ArrPilot/issues/53)

**Dépendances :** P2-09 P10-02

**Périmètre et critères :** GHCR ghcr.io/valcriss/arrpilot, sans build, secrets _FILE, ports/volumes/UID, Traefik/Nginx/Caddy, installation et rollback testés.

**Exigences :** [VIS-002 — Distribution](docs/specifications/01-vision-and-scope.md#vis-002); [DEP-001 — Distribution](docs/specifications/21-deployment.md#dep-001); [DEP-002 — Fichiers de production obligatoires](docs/specifications/21-deployment.md#dep-002); [DEP-003 — Port et chemins](docs/specifications/21-deployment.md#dep-003); [DEP-006 — Reverse proxies](docs/specifications/21-deployment.md#dep-006); [DEP-007 — Connexions Arr et diagnostic public](docs/specifications/21-deployment.md#dep-007); [DEP-009 — Mise à jour et rollback](docs/specifications/21-deployment.md#dep-009); [DEP-011 — Secrets Docker](docs/specifications/21-deployment.md#dep-011)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P10-04 — Finaliser pipeline GHCR multi-architecture

**Issue :** [#54](https://github.com/valcriss/ArrPilot/issues/54)

**Dépendances :** P10-03 P0-03

**Périmètre et critères :** Tags MAJOR.MINOR.PATCH sans v, candidats testés par digest, Trivy, SBOM, provenance, smoke tests après push, latest stable seulement et non rétrogradé, archives de release.

**Exigences :** [CICD-007 — Permissions et artefacts](docs/specifications/20-testing-and-cicd.md#cicd-007); [DEP-013 — Fichiers de release et checklist](docs/specifications/21-deployment.md#dep-013); [PLN-003 — Versions intermédiaires](docs/specifications/22-documentation-and-roadmap.md#pln-003)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P10-05 — Intégrer supervision externe et métriques

**Issue :** [#55](https://github.com/valcriss/ArrPilot/issues/55)

**Dépendances :** P10-01

**Périmètre et critères :** Endpoints protégés, métriques sans secrets, dashboard Grafana, Uptime Kuma, documentation et tests ; aucun service externe imposé.

**Exigences :** [HLT-010 — Intégrations externes](docs/specifications/14-system-health.md#hlt-010)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P11-01 — Finaliser documentation bilingue et site

**Issue :** [#56](https://github.com/valcriss/ArrPilot/issues/56)

**Dépendances :** P10-03 P9-05

**Périmètre et critères :** VitePress, guides FR/EN, exemples MCP réels, captures exactes, liens, compatibilité et installation versionnée.

**Exigences :** [DOC-002 — README et guides](docs/specifications/22-documentation-and-roadmap.md#doc-002); [DOC-003 — Site](docs/specifications/22-documentation-and-roadmap.md#doc-003)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P11-02 — Valider performance, accessibilité et compatibilité finale

**Issue :** [#57](https://github.com/valcriss/ArrPilot/issues/57)

**Dépendances :** P10-04 P11-01

**Périmètre et critères :** Benchmarks reproductibles, Playwright multi-navigateurs, tests natifs AMD64/ARM64, accessibilité et tests conversationnels réels.

**Exigences :** [ARC-023 — Dimensionnement](docs/specifications/18-architecture.md#arc-023)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.

## P11-03 — Valider la V1 et préparer la release 1.0.0

**Issue :** [#58](https://github.com/valcriss/ArrPilot/issues/58)

**Dépendances :** P11-02 P10-05 P9-05

**Périmètre et critères :** Vérifier toutes les exigences et critères, limites acceptées, préproduction, docs, sécurité et migration. Roadmap post-V1 distincte. Tag uniquement après accord explicite.

**Exigences :** [VIS-004 — Fonctions](docs/specifications/01-vision-and-scope.md#vis-004); [PLN-005 — Critères de publication V1](docs/specifications/22-documentation-and-roadmap.md#pln-005); [PLN-007 — Après V1 et communauté](docs/specifications/22-documentation-and-roadmap.md#pln-007)

- [ ] Implémentation conforme aux exigences et critères de chapitre.
- [ ] Tests unitaires/intégration/MCP/Playwright selon périmètre ; cas négatifs et régression.
- [ ] Documentation, traçabilité et CI validées.
