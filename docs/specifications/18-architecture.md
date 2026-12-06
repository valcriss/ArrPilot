# 18 — Architecture technique et modèle de données

## Architecture et organisation

<a id="arc-001"></a>

**ARC-001 — Cible.** Monolithe modulaire TypeScript dans un monorepo, un conteneur ArrPilot de production, pas de microservices, Redis, broker ou PostgreSQL obligatoires. Node.js LTS, pnpm workspaces/Turborepo, Fastify, React/Vite, Prisma/SQLite, Zod, SDK MCP officiel, Pino, i18next, Vitest/Playwright/Storybook, Docker et GitHub Actions/GHCR. Versions verrouillées (lockfile, runtime) après validation de compatibilité. Front web compilé servi par Fastify (même origine), MCP Apps compilées dans l'image, Vite proxy vers backend en dev. Services métier partagés REST/MCP/CLI/scheduler ; aucun LLM embarqué.

```mermaid
flowchart TD
  U[Web / Claude / ChatGPT] --> H[Fastify : REST, MCP, OAuth, SSE]
  H --> A[Cas d'utilisation et autorisations]
  C[CLI administrative] --> A
  S[Planificateur] --> A
  A --> D[Domaine métier]
  A --> P[Ports / interfaces]
  I[Infrastructure : DB, cache, événements] --> P
  R[Adaptateurs Sonarr / Radarr] --> P
  I --> Q[(SQLite et volumes)]
  R --> E[Instances Arr]
```

<a id="arc-002"></a>

**ARC-002 — Structure.** Applications `apps/server`, `apps/web`, `apps/mcp-apps`, `apps/cli`. Packages `core`, `contracts`, `database`, `security`, `scheduler`, `events`, `cache`, `notifications`, `diagnostics`, `observability`, `mcp`, `arr-sdk`, `adapter-sonarr`, `adapter-radarr`, `ui`, `i18n`, `config`, `testing`. Tests unitaires proches du code, suites transversales `tests/`. `docs/`, `scripts/`, `docker/`, workflows, README et règles. `docker-compose.yml` et `.env.example` production à la racine ; `docker-compose.dev.yml`, `.env.development.example` séparés, `docker-compose.test.yml` isolé. Dockerfile multi-stage ; aucun `build` dans Compose de production.

<a id="arc-003"></a>
**ARC-003 — Frontières.** Présentation (REST/MCP/CLI/jobs) → application (cas d'usage, orchestration, autorisation) → domaine (règles/entités/politiques) ; infrastructure implémente ports, jamais dépendance domaine vers client HTTP/Prisma/UI. API publique de chaque package, pas d'import de fichiers internes ni cycles. Injection explicite par constructeur/fonction et composition root au démarrage ; pas de framework DI lourd. Les cas d'utilisation reçoivent ports (repository, adapter registry, authorization, audit, events). Aucun accès Prisma dans routes, aucun HTTP Arr dans React/core. Autorisations imposées dans services partagés, pas seulement middlewares de présentation.

<a id="arc-004"></a>

**ARC-004 — Modules métier.** `core` par domaine : instances, catalog, movies, series, monitoring, releases, library, calendar, missing-media, quality, downloads, history, diagnostics, supervision, incidents, automation, notifications, personal-lists, watch-progress, goals, users, permissions, audit, settings. Chaque module : `domain`, `application`, `ports`, `services`, `tests`, `index.ts` selon besoin. Éviter la complexité d'une Clean Architecture stricte si non utile ; maintenir séparation et responsabilité. Les packages diagnostics/notifications spécialisés réutilisent les ports sans cycle.

<a id="arc-005"></a>

**ARC-005 — Contexte d'exécution.** `ExecutionContext` : requestId/correlationId, acteur user/system, userId/onBehalfOfUserId si pertinent, source web/mcp/cli/scheduler, clientId, locale, timezone. Identité/permissions résolues serveur, jamais fournies par le client comme preuve. Pipeline : auth → validation Zod → autorisation → cas d'usage → adaptateur/infrastructure → audit et événements → réponse normalisée. Contexte propagé aux logs, jobs et événements, aucune donnée d'auth inutile.

## Serveur, API et persistance

<a id="arc-006"></a>

**ARC-006 — Fastify.** Plugins config/database/authentication/authorization/rate-limit/security-headers/logging/error-handler/metrics/static-assets ; routes `api`, `oauth`, `mcp`, `health`, `metrics`, `events`, `calendar`, bootstrap et lifecycle startup/shutdown. API REST `/api/v1/` : auth, users, instances, library, movies, series, calendar, downloads, quality, diagnostics, incidents, automation, notifications, settings, backups, audit et autres modules nécessaires. `/mcp`, `/.well-known/*`, `/health/live`, `/health/ready`, `/health/details`, `/metrics`. Documenter endpoints système et SSE, séparer flux web/MCP. OpenAPI générée depuis contrats, requêtes/réponses/codes/auth/exemples/types ; Swagger UI dev/admin autorisé, pas public par défaut. Synchroniser contrats Zod/TS/OpenAPI/MCP.

<a id="arc-007"></a>

**ARC-007 — SQLite.** SQLite seule DB V1, Prisma et migrations versionnées, WAL, transactions courtes, FK, index, busy timeout configurable, écritures de télémétrie regroupées, purges/agrégats, vérification d'intégrité et sauvegarde native cohérente. Éviter fichiers SQLite sur stockage réseau ne garantissant pas verrous ; une instance applicative active, pas de multi-réplica partageant la DB en V1. Arr reste source de vérité, pas de miroir persistant complet. Ne conserver que données propres, références, observations historiques et agrégats nécessaires.

<a id="arc-008"></a>

**ARC-008 — Modèle conceptuel identités et configuration.** Entités à préciser lors du schéma Prisma : `User`, `Role`, `Permission`, `RolePermission`, `UserRole`, `Session`, `MfaCredential`, `WebAuthnCredential`, `RecoveryCode`, `Invitation`, `PasswordResetToken`, `OAuthClient`, `OAuthGrant`, `OAuthAuthorizationCode`, `OAuthToken` (adapter à bibliothèque retenue) ; `ArrInstance`, `ArrInstanceSecret`, `ArrInstanceDefaults`, `UserInstancePermission`, `UserInstancePreference`, `InstanceCapability`, `InstanceHealthSnapshot`, `InstanceVersionHistory`, `InstanceMaintenanceWindow`. PK/FK et unicité appropriées, cascade contrôlée ; suppression configuration ne touche pas Arr. Secrets chiffrés, clés externes.

<a id="arc-009"></a>

**ARC-009 — Modèle conceptuel données personnelles.** `UserPreference`, `DashboardPreference`, `MediaPreference`, `PersonalList`, `PersonalListItem`, `PersonalListShare`, `WatchProgress`, `MediaPriority`, `MissingMediaExclusion`, `MediaGoal`, `NotificationPreference`, `CalendarSubscription`. Propriétaire explicite et ACL, partage sans élargissement accès Arr. Références externes permettant listes de contenus non enregistrés. Suppression compte ne supprime pas médias Arr.

<a id="arc-010"></a>

**ARC-010 — Modèle conceptuel tâches et observations.** `AutomationRule`, `AutomationCondition`, `AutomationExecution`, `ScheduledJob`, `JobExecution`, `JobLease`, `Operation`, registre d'idempotence, outbox durable ; `AuditEvent`, `DiagnosticReport`, `DiagnosticFinding`, `Incident`, `IncidentEvent`, `Notification`, `NotificationDelivery`, `SearchAttempt`, `DownloadObservation`, `DownloadActivity`, `CalendarEventObservation`, `QualityProfileSnapshot`, `StatisticsSnapshot`, `BackupRecord`. Typage des règles et états, références traçables, timestamps UTC, rétention chap. 14/17. Les relations permettant diagnostic/incident/notification ne justifient pas de conserver un catalogue complet.

<a id="arc-011"></a>

**ARC-011 — Identités.** UUIDv7 privilégiés pour entités ArrPilot et identifiants de corrélation distincts. `MediaReference` : mediaType movie/series/season/episode, externalIds TMDB/TVDB/IMDb, seasonNumber/episodeNumber selon type. `InstanceMediaReference` : instanceId, mediaId natif, type. Identifiant natif non global ; différencier ID ArrPilot, œuvre externe et occurrence dans instance. Vérifier version/identité et permissions sur références temporaires. Pas de fusion de deux médias sur simple titre.

<a id="arc-012"></a>

**ARC-012 — Migrations.** Migrations Prisma versionnées, `prisma migrate deploy` en production, jamais `db push` ou modification manuelle non tracée. Test DB vide, migration depuis versions supportées, données/chiffrement, sauvegarde préalable, intégrité, échec bloquant readiness. Verrou exclusif startup/migration/restauration/rotation ; pas de travail métier sur schéma incompatible. Rollback binaire non garanti ; restaurer sauvegarde pré-migration et clés correspondantes lorsque nécessaire. Ne pas modifier une migration déjà publiée sans procédure explicitement validée.

## Cache, planificateur et événements

<a id="arc-013"></a>

**ARC-013 — Cache.** Manager mémoire borné, TTL/LRU, invalidation et mutualisation de requêtes identiques. TTL : version/capacités 1 h ; profils/formats/dossiers/tags 5 min ; bibliothèque/statistiques/disque consultatif 60 s ; santé 30 s ; calendrier 5 min ; queue récente ou actualisée ; catalogue 30 min ; releases 15 min ; permissions invalidation immédiate. Séparer cache source partagé autorisé et données personnalisées par périmètre, vérifier droits à restitution. Données périmées seulement en lecture avec date et warning ; invalidation après écriture ou changement config/permissions. Revalider état courant pour écriture ; pas de secrets inutiles dans cache.

<a id="arc-014"></a>

**ARC-014 — Planificateur persistant.** SQLite, jobs récurrents/ponctuels/différés, priorité, verrous/leases et délais bornés, reprise après redémarrage, historique, timeout, retry/backoff, annulation si possible, suspension par instance et permission. Catégories `health`, `calendar`, `downloads`, `statistics`, `automation`, `search`, `notifications`, `backup`, `maintenance`, `security` ; limites de concurrence distinctes pour que recherches n'affament pas sauvegardes/contrôles. Règles typées : `monitoring_temporary`, `monitoring_until_complete`, `monitoring_until_quality`, `missing_media_search`, `quality_upgrade_search`, `notification_digest`, `completion_goal_check`, `quality_goal_check`. Bibliothèque cron éprouvée possible ; dates/fuseaux/DST testés. Pas de JavaScript/Python/commandes arbitraires. Cycle planifié → en attente → en cours → terminé/à retenter/échoué/annulé selon nature. Un lease expiré révèle une interruption, pas une preuve d'absence d'effet externe. Reprise progressive, quotas et droits à chaque exécution.

<a id="arc-015"></a>

**ARC-015 — Concurrence et idempotence.** Verrous métier par instance/média/opération, transactions courtes et limites. Même film ajouté simultanément = un ajout ; même release demandée = déduplication. Modifications concurrentes avec comparaison d'état courant ; pas d'écrasement externe silencieux. Registre `IdempotentOperation` (id, userId, operationType, key, inputHash, status pending/executing/completed/failed/unknown, résultat). Même clé/mêmes paramètres retourne état connu ; même clé/autres paramètres conflit ; en cours retourne statut. Générer/accepter identifiants lorsque client le permet et déduplication métier complémentaire, ne pas supposer que le client MCP fournit une clé. Ne pas conserver une clé de façon à empêcher définitivement une demande ultérieure légitime.

<a id="arc-016"></a>

**ARC-016 — Bus et outbox.** Bus métier typé et versionné : `movie.added`, `series.added`, `monitoring.changed`, `release.grab.requested`, `download.started/completed/failed`, `media.imported/available/quality.upgraded`, `season.completed`, `calendar.event.changed`, `instance.unavailable/recovered`, `incident.created/resolved`, `automation.executed/failed`, `goal.completed`, `user.permissions.changed`, `oauth.grant.revoked`. Événements mémoire pour cache/UI/progression ; événements durables pour notifications importantes, sécurité, actions et automatisations. Transactional Outbox : mutation locale + audit + événement dans même transaction, worker interne, consommateurs idempotents (livraison au moins une fois), pas de broker. Révocation synchrone et non différée par l'outbox. Aucune clé API/jeton dans événements.

<a id="arc-017"></a>

**ARC-017 — Cohérence externe.** Une transaction SQLite ne couvre pas Arr. Valider droits et paramètres, enregistrer intention/état, revérifier avant appel externe, envoyer, vérifier résultat, persister et publier événements. Si arrêt entre effet externe et enregistrement, statut inconnu et réconciliation par API au redémarrage ; aucune relance automatique non sûre. Ne jamais promettre exactement une fois sans mécanisme natif ; résultats groupés indépendants et erreurs partielles explicites. Une action directe dans Sonarr/Radarr peut modifier l'état hors des verrous ArrPilot.

## Résilience, configuration et exploitation

<a id="arc-018"></a>

**ARC-018 — Erreurs et réseau.** `ApplicationError` code, catégorie validation/authentication/authorization/not_found/conflict/external_service/rate_limit/timeout/configuration/internal, retryable, détails filtrés. Traduire REST codes HTTP/JSON, MCP erreur structurée, web message localisé, CLI exit code, scheduler résultat/incident. Client HTTP commun : pool/keep-alive, timeout par instance/opération, retry lectures uniquement par défaut, backoff exponentiel+jitter, circuit breaker fermé/ouvert/semi-ouvert par instance, validation réponse, redirections contrôlées, annulation et quotas. Aucune cascade d'indisponibilité ; pas de fuite de données natives dans erreurs.

<a id="arc-019"></a>

**ARC-019 — Configuration et stockage.** Trois niveaux : environnement validé au démarrage (URL publique, port, secrets, chemins, proxy), installation en DB (instances, politiques, SMTP, quotas), utilisateur (préférences) ; priorité documentée, défauts selon ARR-005. `.env.example` production documenté, `_FILE`, aucun secret préconfiguré. Conteneur `/app/dist/{server,web,mcp-apps}` lecture seule, `/app/data/arrpilot.db` + WAL/SHM et assets temporaires nécessaires, `/app/backups/{daily,weekly,monthly,manual}`, `/tmp` tmpfs, stdout logs. Chemins à valider avec Dockerfile ; ports/host distincts (chap. 21).

<a id="arc-020"></a>

**ARC-020 — Lifecycle.** Startup : valider config/secrets, stockage et permissions, DB/schéma, backup préalable, migrations, initialiser modules, HTTP/MCP, puis reprise progressive/réconciliation jobs. Instance Arr inaccessible n'empêche pas startup ; clé invalide/migration échouée empêchent readiness. Arrêt SIGTERM/SIGINT : readiness false, refuser nouvelles opérations, suspendre jobs, attendre traitements dans délai borné, persister états, fermer connexions HTTP/SQLite, terminer. Délai gracieux initial 60 s configurable. Une opération interrompue est réconciliée, pas considérée annulée de façon certaine.

<a id="arc-021"></a>

**ARC-021 — CLI.** Commandes administratives envisagées : `arrpilot version`, `health`, `doctor`, `admin recover`, `admin reset-password`, `backup create/list/verify/restore`, `secrets generate/rotate`, `database integrity/migrate`, `jobs list/status`, `config validate`, récupération du jeton bootstrap. Depuis conteneur ou `docker compose run` pour opérations hors ligne. Codes de sortie, sortie JSON/texte selon besoin, aucune exposition MCP. Opérations exclusives pour restauration/migration/rotation ; sécuriser l'accès hôte et éviter les secrets dans l'historique shell.

<a id="arc-022"></a>

**ARC-022 — Opérations longues et observabilité.** Lectures/catalogue synchrones si possible ; recherche interactive/diagnostic/exports/groupes suivis si nécessaire ; backups et automatisations persistants. ID/statut/progression, annulation selon nature, permissions. Logs/métriques/correlationId communs : durée, erreurs, cache hit/miss, appels externes, jobs, mémoire, outils MCP, SQL lent selon instrumentation. Pas de titre/secret dans labels. SSE mutualisé web pour activité, autorisation et invalidation lors de révocation.

<a id="arc-023"></a>

**ARC-023 — Dimensionnement.** Objectifs de conception : RAM repos <150 Mo si possible, courant <300 Mo, limite défaut 512 Mo, 1–2 vCPU, image <300 Mo compressée, startup sans migration <15 s, p95 cache <100 ms, requête métier locale <500 ms. Tester 5 000 films/50 000 épisodes/5 utilisateurs et scénario 10 000 films ; documenter environnement et latence externe séparée. Bornes cache, tailles et concurrence ; pas de promesse de performance avant benchmark. NAS/ARM64 testés.

## Gouvernance technique

<a id="arc-024"></a>

**ARC-024 — Qualité du code.** TypeScript strict, `any` interdit sans justification, Zod externe, ESLint/Prettier, Dependency Cruiser (frontières/cycles), Knip (code/dépendances inutilisés), EditorConfig, Conventional Commits, CODEOWNERS sur modules sensibles, lockfile. Tests unitaires et intégration obligatoires selon fonctionnalité, Playwright parcours web ; pas de duplication ni accès direct secrets, Prisma/routes ou HTTP Arr/frontend. Nouvelle dépendance justifiée, contrat public documenté, CI bloque violations. Commandes `pnpm lint`, `format:check`, `typecheck`, `architecture:check`, `test`, `test:integration`, `test:e2e`, `build` et autres chap. 20.

<a id="arc-025"></a>

**ARC-025 — ADR et évolutivité.** `docs/architecture/overview.md`, `module-boundaries`, `data-model`, `event-catalog`, `api-contracts`, `scheduler`, `caching`, `lifecycle` ; ADR contexte/options/décision/conséquences (monolithe, monorepo, SQLite, conteneur unique, services partagés, adaptateurs, scheduler, outbox, MCP, sécurité). Évolutions possibles PostgreSQL, Redis, workers/broker, déploiement distribué, stockage objet, OIDC, autres adaptateurs, OpenTelemetry ; interfaces propres, aucune implémentation prématurée. Modifier une décision majeure uniquement via ADR et validation.

## Validation de chapitre

- **AC-18-01** — Un même cas d'usage invoqué depuis REST/MCP/CLI respecte les mêmes règles et droits ; imports interdits/cycles détectés automatiquement.
- **AC-18-02** — SQLite WAL et migrations sauvegardées, crash entre appel Arr et audit réconcilié, outbox rejouée sans duplication, scheduler reprend et révoque droits.
- **AC-18-03** — Cache borné et invalidé, panne d'une instance isolée, résultat partiel et données périmées explicitement signalés.
- **AC-18-04** — Démarrage/arrêt propre sous restrictions Docker, image AMD64/ARM64, aucun Redis/PostgreSQL requis, benchmarks et CLI vérifiés.
