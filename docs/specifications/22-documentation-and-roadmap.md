# 22 — Documentation, roadmap et organisation du développement

## Référentiel documentaire

<a id="doc-001"></a>

**DOC-001 — Documentation versionnée.** README anglais principal, `README.fr.md`, `AGENTS.md`, `DESIGN.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `ROADMAP.md`, `LICENSE` MIT. Documentation utilisateur FR/EN, technique, référence agents. `docs/specifications/` : index, 22 chapitres numérotés et traçabilité ; `docs/en` et `docs/fr` guides installation/démarrage/user-guide/admin/MCP/dépannage ; `docs/architecture` ADR et modèles, `docs/development` setup/conventions/testing/adapters/release-process, `docs/security`, `api`, `design`, `operations`. Documentation code/version liée ; aucune fonctionnalité non livrée annoncée comme disponible. Cahier des charges consolidé fait foi sur règles métier ; clarifier contradictions, les changements explicitement approuvés plus tard priment.

<a id="doc-002"></a>

**DOC-002 — README et guides.** Présenter objectif ArrPilot auto-hébergé MCP Sonarr/Radarr Claude/ChatGPT, fonctionnalités réelles, prérequis, badges CI/licence/Docker exacts, captures d'écran réelles, quickstart Compose (inclure téléchargement fichiers, secrets et proxy), limites, documentation/contribution/licence. Guides : installation rapide/avancée, bootstrap, instances, Claude/ChatGPT, films/séries/surveillance/releases, bibliothèque/listes/calendrier/qualité, automations/diagnostics/téléchargements, sauvegarde/dépannage. Exemples conversationnels testés : rechercher film et vérifier présence, dernières saisons et futures, releases sans téléchargement, contenus non vus, qualité, sorties semaine, épisode manquant, santé, transferts bloqués, surveillance 30 jours. Préciser compatibilité et limitations clients.

<a id="doc-003"></a>

**DOC-003 — Site.** VitePress, site statique Markdown, FR/EN, navigation/recherche, thème clair/sombre, code/diagrammes, GitHub Pages et compilation automatique. Publication doc `main` distincte de stable ; versionnée avec release. Pas de dépendance au site pour fonctionner ; consultation locale. Vérification des liens et build CI. Documentation technique et spécifications principalement Markdown versionnable ; PDF facultatif.

<a id="doc-004"></a>

**DOC-004 — Traçabilité.** Identifiant stable pour chaque exigence (`AUTH`, `ARR`, `MOV`, `SER`, `REL`, `MCP`, `SEC`, `CICD`, `DEP`, etc.). Relier exigence au chapitre, phase, issue, PR, tests, critères d'acceptation et statut ; ne marquer Done que si tests et validation requis réussis. Une matrice initiale n'est pas preuve d'implémentation. Chaque spécification : périmètre, règles, limites, critères, tests ; conserver décisions dans ADR et référencer requirements. Documenter les informations non récupérées ou hypothèses à confirmer avant code.

<a id="doc-005"></a>

**DOC-005 — Règles agents.** `AGENTS.md` racine : contexte, lecture cahier des charges pertinent, architecture/stack/ports, sécurité, DESIGN.md, tests obligatoires, branche/PR par tâche, pas de contournement CI, docs/traductions, dépendances justifiées, aucun tag production sans accord, signaler blocages/limitations/décisions hors cadrage. Fichiers complémentaires apps/server, web, mcp-apps, packages/security, arr-sdk, database, tests selon besoin, éviter duplication et contradiction. Skills `SKILL.md` envisagés `arrpilot-feature`, `adapter`, `mcp-tool`, `ui`, `migration`, `playwright`, `security`, `ci`, `release` ; procédures réutilisables, installation/découverte Codex/Claude Code selon versions à vérifier. Aucune autorisation implicite de modifier spécification ou secrets.

## Gestion GitHub et processus

<a id="doc-006"></a>

**DOC-006 — Gouvernance.** GitHub public repository/issues/milestones/Projects/pull requests/Actions/Discussions/Security Advisories/Releases/Packages ; pas de Jira/Trello obligatoire. États Backlog, Ready, In progress, In review, CI validation, Blocked, Done (fusionnée et critères vérifiés), dépendances et motif de blocage. Labels nature feature/bug/enhancement/refactor, domaine backend/frontend/mcp/adapter/sonarr/radarr/database/architecture/performance/security/authentication/permissions/testing/playwright/accessibility/docker/ci/deployment/documentation/i18n, priorité critical/high/normal/low, good first issue/help wanted. Milestones par phase.

<a id="doc-007"></a>

**DOC-007 — Issue et PR.** Issue : objectif, IDs d'exigences, documents, périmètre/hors périmètre, dépendances, critères d'acceptation, tests et contraintes AGENTS.md. PR : résumé, exigences couvertes, tests réellement exécutés, résultats, impact données/sécurité/déploiement et migration, captures desktop/mobile si UI, limitations/tests non exécutés/décisions hors cadrage. Cycle sélectionner issue prête → lire spécification → étudier réutilisation → branche → implémenter → tests → documentation → PR → CI → fusion/clôture. Auto-merge selon CI/revues, pas de release systématique. PR sensible revue renforcée. Les agents ne modifient pas un contrat ou design arbitrairement.

<a id="doc-008"></a>

**DOC-008 — Évolution et coordination.** Correction typo/clarification sans changement fonctionnel par PR ; détail technique non structurant documenté ; changement important ADR et validation ; règle métier modifiée ou fonction V1 supprimée = accord explicite ; nouvelle fonctionnalité importante cadrée ; contrainte externe signalée avec alternatives. Agents parallèles sur branches distinctes (core, adaptateurs, frontend, MCP, tests/sécurité), contrats définis avant travaux concurrents. Coordonner schéma Prisma, API/MCP, design tokens/config et workflows partagés. Pas de suppression de fonctionnalité parce que difficile. Validation mainteneur : cadrage, dépôt, prototype, premier MCP, expérience gestion contenus, automatisations, admin, préprod, V1 candidate et release.

## Roadmap — 12 phases vers 1.0.0

<a id="pln-001"></a>

**PLN-001 — Principes.** Séquençage par dépendances, sécurité/tests/docs dans chaque phase ; phases non strictement séquentielles, certains travaux parallèles après contrats. Les fonctionnalités validées restent V1, même si elles apparaissent progressivement dans 0.x. Priorité à une chaîne fonctionnelle tôt (instance configurée, utilisateur, OAuth/MCP, lecture puis écriture testée). Aucun calendrier de livraison garanti avant mesures réelles ; répartition relative indicative, pas de charge estimée en jours.

| Phase | Lot principal | Livrables / travaux | Critère de sortie | Effort indicatif |
|---|---|---|---|---:|
| P0 | Initialisation | Nom disponible, dépôt public MIT, cahier des charges, pnpm/Turbo, strict TS, ESLint/Prettier, Vitest/Playwright, CI/Dependabot, README/AGENTS, ADR, issues/milestones/labels | Dépôt et CI opérationnels, référence prête ; aucun tag imposé | 3 % |
| P1 | Prototype | Logo/palette/tokens, composants, navigation, dashboard, films/séries, queue, admin, MCP App, mobile, Storybook/visuels | Mainteneur valide l'identité graphique et principaux écrans | 7 % |
| P2 | Fondations | Fastify/REST, Prisma/SQLite, config, comptes/rôles, sessions/MFA, chiffrement, cache/events/outbox/scheduler, audit, health, première image Docker, backup pré-migration | Démarrage Docker sécurisé, création admin, infrastructure testée | 13 % |
| P3 | Adaptateurs | SDK, Sonarr/Radarr, registre, instances/capacités, profils/formats/dossiers/disque, permissions, vrais services isolés | Plusieurs Sonarr/Radarr configurables et consultables avec droits | 10 % |
| P4 | MCP/OAuth | Streamable HTTP, OAuth/PKCE/DCR/CIMD, scopes/révocation, premiers outils et MCP App, SDK tests et connexions réelles | Claude et ChatGPT connectés et premier résultat métier ; limitations identifiées | 11 % |
| P5 | Contenus | Catalogue/collections, ajout films/séries/saisons/épisodes, préférences, surveillance, recherches interactives, comparaisons et grab, MCP Apps | Choix précis et gestion conforme depuis assistants ; aucune validation web supplémentaire | 12 % |
| P6 | Bibliothèque/calendrier | Agrégats/recherche/versions/listes/visionnage/recommandations, calendrier, notifications de disponibilité/iCal et exports | Médiathèque et prochaines sorties utilisables web/MCP | 9 % |
| P7 | Manquants/qualité | Manquants, ancienneté, complétude, priorités, conformité, formats, upgrades, objectifs/stats | Analyse fiable absence et qualité ; pas de contournement de profil | 8 % |
| P8 | Téléchargements/historique | Queue, progression, importations, blocages, history, commandes, stats, dédup, SSE/notifications | Cycle demande → importation consultable avec provenance | 6 % |
| P9 | Automatisations/diagnostics | Règles monitoring, recherches planifiées, objectifs, SMTP/webhooks/digests, diagnostics et incidents/corrections assistées | Problèmes expliqués et règles autorisées exécutées avec droits | 9 % |
| P10 | Exploitation | Santé/versions/maintenance, sauvegarde/restauration, Prometheus/Grafana, Docker durci, Compose/.env, proxy et CLI | Installation représentative sauvegardée, restaurée et supervisée | 7 % |
| P11 | Finalisation | Traçabilité V1, tous tests/clients réels, performance/accessibilité, docs FR/EN, images/installation/migrations/release | Accord mainteneur et tag `1.0.0` | 5 % |

<a id="pln-002"></a>

**PLN-002 — Dépendances.** P0 précède P1/P2 ; prototype validé avant généraliser UI, P2 permet P3 et préparation OAuth, P3/P2 précèdent validation P4 ; P4 et adaptateurs permettent P5 ; P6/P7/P8 progressent parallèlement selon contrats ; P9 s'appuie sur scheduler et données de P5–P8, P10 sur fondations et supervision/diagnostic ; P11 après tous critères. Sauvegardes pré-migration, sécurité, CI, Docker et contrôles de santé introduits dès fondations, pas reportés à P10. Les notifications introduites en P6 ont infrastructure minimale dès P2/P6, fonctionnalités avancées P9. Ne pas bloquer le test de connexion MCP sur la réalisation complète de toutes les pages. Dépendances d'issues plus fines à établir dans backlog.

<a id="pln-003"></a>

**PLN-003 — Versions intermédiaires.** `0.1.0` fondations/admin, `0.2.0` adaptateurs, `0.3.0` MCP/OAuth, `0.4.0` films/séries/surveillance, `0.5.0` releases/bibliothèque, `0.6.0` calendrier/qualité, `0.7.0` downloads/history, `0.8.0` automatisations/diagnostics, `0.9.0` supervision/fonctions complètes, `1.0.0` stable complète. Jalons indicatifs, pas obligation de dix releases ; contrôles de sécurité et publication pour chaque tag. Versions 0.x exactes sans préfixe `v`, pas `latest` ; `latest` uniquement stable >=1.0.0 et plus récente. La documentation/archives de préproduction utilisent version exacte. Aucune release sans autorisation explicite. Les versions 0.x n'impliquent pas toutes les fonctions V1.

<a id="pln-004"></a>

**PLN-004 — Préproduction.** Installation indépendante avec version exacte, DB/domaine/secrets/comptes/backup propres, instances de test ou lecture seule volontairement limitée pour données réalistes, automatisations désactivées par défaut, destinations de notification de test. Écritures d'abord en environnement isolé. Ne jamais tester sur vraie installation personnelle sans périmètre autorisé. Tests clients réels distincts de CI simulée. Documenter limites et critères avant stable.

<a id="pln-005"></a>

**PLN-005 — Critères de publication V1.** Tous IDs V1 implémentés et critères vérifiés, multi-instances, ajout/surveillance/releases, bibliothèque/calendrier/manquants/qualité, queue/diagnostic/automatisation/supervision ; clients Claude/ChatGPT réels (écriture et lecture, OAuth/révocation, MCP Apps fonctionnelles ou limitations explicitement documentées et acceptées), tests unitaires/intégration/E2E/couverture, sécurité sans problème bloquant, perf et accessibilité contrôlées, FR/EN complet, AMD64/ARM64 et Compose/.env, migrations/restore, proxy et guides. Une limitation qui retire une fonction V1 nécessite accord, pas simple note. Autorisation mainteneur, tag `1.0.0`, CI complète, GHCR versionnée et `latest` après validation, GitHub Release et fichiers. Aucun code ni release ne sont créés par la consolidation seule.

<a id="pln-006"></a>

**PLN-006 — Risques et indicateurs.** Risques principaux : périmètre V1, compatibilité réelle MCP et OAuth, API Arr évolutives, données incomplètes, dette des agents, design incohérent, conflits branches, CI lente, SQLite croissance, ARM64, exposition publique et migrations. Atténuation : chaîne précoce, règles/ADR, prototypes, tests réels isolés, cache/rétention, scans et backups. Suivre IDs implémentés, issues/milestones Done, couverture, taux CI, flaky, vulnérabilités, régressions, temps CI, compatibilité et validations hôtes ; pas de lignes de code comme mesure d'avancement. Roadmap alimentée par GitHub et critères, poids indicatifs total 100 % à recalibrer, pas une mesure réelle d'achèvement.

<a id="pln-007"></a>

**PLN-007 — Après V1 et communauté.** Prowlarr/Bazarr prioritaires envisagés, Lidarr, Plex/Jellyfin/Emby et suivi visionnage, notifications Discord/Telegram/ntfy/Gotify, OIDC/Keycloak, OpenTelemetry, autres clients MCP, SDK public et PostgreSQL/scale. Cadrage distinct selon intérêt et retours, pas de versions promises. Contributions PR, Issues bugs, Discussions suggestions, signalement privé sécurité, traductions/adaptateurs, MIT, pas de fonctionnalités payantes ni SaaS prévu, pas de télémétrie obligatoire. Maintenance et compatibilité documentées par release.

<a id="pln-008"></a>

**PLN-008 — Livrables de cadrage et développement.** Consolidation Markdown monofichier et 22 chapitres, index et traceability, puis `ARCHITECTURE.md`, `ROADMAP.md`, `AGENTS.md`, `DESIGN.md`, `SECURITY.md`, `CONTRIBUTING.md`, README FR/EN, `BACKLOG.md`, `ACCEPTANCE_CRITERIA.md`, matrice. Éviter double source : les documents de synthèse renvoient aux IDs/chapitres. Ordre : consolider, produire références, détailler backlog, vérifier nom/créer dépôt, initialiser monorepo/CI, milestones/issues, prototype puis implémentations. Livraison stable : code, web, MCP/OAuth/MCP Apps, Sonarr/Radarr, CLI, tests, GHCR/Compose/.env/pipeline, Prometheus/Grafana, docs et cahier. Aucun travail GitHub n'est présumé effectué par la rédaction.

## Validation de chapitre

- **AC-22-01** — Chaque issue/PR cite IDs et critères ; matrice permet de retrouver tests et statut sans déclarer une fonction terminée non validée.
- **AC-22-02** — Le prototype, la première connexion MCP réelle et les jalons mainteneur sont des portes explicites ; aucun changement métier majeur non approuvé.
- **AC-22-03** — Versions 0.x exactes sans latest, tous contrôles de release ; V1 complète avec checklist et accord du mainteneur.
- **AC-22-04** — Guides FR/EN et versions, README honnête, docs buildables, agents réutilisent règles et composants ; roadmap future distincte de V1.
