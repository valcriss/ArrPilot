# 20 — Stratégie de tests, intégration continue et publication

## Politique de tests

<a id="tst-001"></a>

**TST-001 — Pyramide et outils.** Chaque fonctionnalité dans la même PR avec tests adaptés ; bug reproductible avec non-régression. Vitest (unitaires/intégration), Testing Library React, Storybook, MSW, Testcontainers, Playwright, MCP Inspector/client SDK officiel, axe-core, k6, Trivy/CodeQL/Gitleaks/OWASP ZAP. Outils open source exécutables localement et GitHub Actions sans abonnement externe obligatoire. Tests unitaires rapides offline, intégration vraie DB et contrats, E2E comportement réel, sécurité/performance/accessibilité/compatibilité transversales. Tester le résultat métier, pas uniquement couverture ou rendu.

<a id="tst-002"></a>

**TST-002 — Organisation et couverture.** Tests unitaires proches du code (`*.test.ts`), suites `tests/integration/{api,database,adapters,scheduler,oauth}`, `tests/e2e/{authentication,administration,library,monitoring,downloads,mcp-apps}`, `tests/{mcp,security,performance,compatibility,docker,fixtures,contracts}`. Vitest config, Playwright config, `docker-compose.test.yml`. Seuils bloquants après initialisation modules : global lignes 85 %, branches 80 % ; sécurité/permissions 95 %, services métier 90 %, scheduler/automatisations 90 %, adaptateurs 85 %, MCP 85 %, infrastructure 80 %, composants frontend 75 % (couverture lignes par module, branche globale et scénarios critiques obligatoires). Exclure code généré et exclusions justifiées ; aucune baisse/exclusion pour rendre une CI verte.

<a id="tst-003"></a>

**TST-003 — Intégration.** Véritable SQLite temporaire et migrations, Fastify et auth/permissions, OAuth/MCP, core/adaptateurs, scheduler/leases/outbox/reprise, notifications, cache, sauvegardes, SMTP/webhooks. Environnement Docker isolé ArrPilot, Sonarr/Radarr de test, Mailpit, mocks API/client de téléchargement, Toxiproxy ou équivalent. Clés et comptes spécifiques, réseau isolé, jamais de destination production ou réelle ; empêcher téléchargements et emails involontaires. Détruire/recréer environnement, tests indépendants de l'ordre. Simuler timeout/latence/connexion interrompue/réponse invalide/rétablissement et écriture ambiguë ; réconcilier avant répétition.

<a id="tst-004"></a>

**TST-004 — Fixtures et horloge.** Datasets minimal, standard 100 films/20 séries, familial droits, multi-instances 2 Sonarr/2 Radarr, profils complexes, téléchargements/importations simulés, 10 000 films/50 000 épisodes, sécurité, historique et incidents. Versionnés, sans vraie donnée personnelle ; pas de dépendance catalogue distant/date réelle. Abstraction Clock `now()` pour sessions, règles 30 j, recherches périodiques, blocage 12 h, DST, rétention, backup/digest ; tests déterministes. Générateurs reproductibles pour gros volumes.

<a id="tst-005"></a>

**TST-005 — E2E.** Playwright : bootstrap, login/logout, MFA/passkeys, invitations/permissions, instances Arr, bibliothèque/recherche/ajout/surveillance, calendrier/manquants/qualité, automatisations, téléchargements, diagnostics/incidents, notifications, OAuth/révocation, backup/restore, thèmes/langues. PR : Chromium desktop et mobile, parcours critiques Firefox/WebKit/WebKit mobile ; release : suites complètes sur tous. Tailles 1440×900, 1920×1080, 768×1024, 390×844, ajuster selon environnement. Vérifications manuelles ciblées sur appareils réels. Sélecteurs accessibles/stables, pas de sleep arbitraire, assertions comportement, isolation, parallélisation ; traces/captures/rapport HTML en échec. Visuels reproductibles thèmes/mobile/composants, snapshots modifiés avec justification. axe-core bloque violations sérieuses/critiques sauf exception justifiée ; clavier/lecteur écran/zoom/contraste testés, WCAG pas garanti par automatique seul.

<a id="tst-006"></a>

**TST-006 — Tests instables.** Retries locaux 0, CI 1 pour diagnostic ; réussite seulement après retry identifiée flaky et bloquante en suite obligatoire. Quarantaine exceptionnelle documentée avec raison, responsable et expiration ; réactivation avant échéance. Ne jamais supprimer test/affaiblir assertion/ignorer échec ou réduire couverture pour fusionner. Tests visuels comparés dans environnement fixe et données fictives.

<a id="tst-007"></a>

**TST-007 — MCP/OAuth.** Init et négociation, tools/list, schemas entrées/sorties, ressources/prompts, UI simulée, scopes, permissions, idempotence, pagination, opérations longues/annulation/erreurs/déconnexion/révocation. SDK client automatisé, pas de dépendance aux abonnements pour tests automatiques. OAuth découverte, DCR/CIMD, PKCE S256, redirect exact, expiré/audience/scope incorrect, renouvellement/rejeu, compte désactivé, droit modifié, révocation, SSRF. Scénarios conversationnels de référence : homonymes, deux dernières saisons et futures, recherche sans grab, rejet, pack, partial, observateur, MCP App absente, résultat expiré, double appel, injection, pas de confirmation web. Tester clients réels Claude/ChatGPT tôt (phase 4) et avant version stable/majeure, documenter limitations, ne pas confondre SDK et assistant réel.

<a id="tst-008"></a>

**TST-008 — Migrations et sauvegardes.** Tester DB vide, depuis précédente stable et anciennes versions supportées, données et secrets chiffrés, backup avant migration, échec/interruption, intégrité, archive corrompue, mauvaise clé, restauration et rollback documenté. Avant release, simulation de mise à jour depuis dernière stable (ou précédente version publiée avant V1). Aucun secret/donnée réelle dans fixtures.

<a id="tst-009"></a>

**TST-009 — Performance.** Mesurer objectifs ARC-023/UI-012 sur environnement de référence ; grande bibliothèque, plusieurs utilisateurs, recherches groupées, scheduler, exports, mémoire CPU et startup, cache p95. k6 principalement avec adaptateurs simulés : profils indicatifs 5 utilisateurs/5 req/s, 10/20, 25/50, stress 50/100 ; ajuster quotas et tests à environnement, ne pas charger indexeurs/services réels. Seuils définitifs calibrés avant blocage de performance, rapports et tendance. Contrôles hebdomadaires approfondis et avant stable selon critères.

<a id="tst-010"></a>

**TST-010 — Sécurité et Docker.** PR/release : Gitleaks, npm audit, CodeQL, auth/SSRF/XSS/CSRF/OAuth, Trivy image test puis AMD64/ARM64 ; ZAP rapide PR/approfondi release, SBOM et provenance release, scans périodiques images. Appliquer politique SEC-011. Tester vraie image candidate : startup, health, UID non root, root FS lecture seule, SQLite/migrations, web/MCP/OAuth, CLI/backup, arrêt/restart, persistance, AMD64/ARM64. Même durcissement que Compose de production. Vérifier `docker compose config`, déploiement de l'image et installation réelle depuis GHCR.

## Intégration continue et gouvernance Git

<a id="cicd-001"></a>

**CICD-001 — Workflows.** `.github/workflows/{ci,integration,e2e,security,performance,adapter-compatibility,docker,release,release-validation}.yml` ; workflows réutilisables pour PR/release, orchestration garantissant un contrôle global cohérent (un job ne peut pas utiliser `needs` d'un workflow indépendant ; regrouper via workflows réutilisables ou agréger de manière fiable les statuts attendus). `ci-gate` obligatoire, toujours évalué même si job échoue ; tout job obligatoire échoué/annulé/ignoré alors qu'attendu bloque. PR : install lockfile, lint/format/types/architecture/unitaires/couverture/security/build en parallèle, intégration/MCP/OAuth, Playwright/visuels/accessibilité, Docker smoke. CI ne publie pas d'image officielle.

<a id="cicd-002"></a>

**CICD-002 — Git Flow.** `main` stable protégée, branches `feature/*`, `fix/*`, `refactor/*`, `docs/*`, `dependabot/*`, `release/*` facultatif, pas de develop permanente. Toutes modifications via PR, squash merge, supprimer branche, auto-merge GitHub activé si CI, conflits résolus, branche à jour, conversations bloquantes résolues, revues requises respectées. CODEOWNERS/revue renforcée pour OAuth/chiffrement/droits/publication ; pas de bypass. Une fusion main ne crée ni tag ni release automatiquement. Les agents ne créent de tag production que sur demande explicite du mainteneur.

<a id="cicd-003"></a>

**CICD-003 — Dependabot.** JS/TS, Actions et images Docker hebdomadaire ; correctifs sécurité prioritaires. Groupes frontend, tests, backend, Prisma, MCP, dev, Actions, majeures/sécurité sensibles séparées. Patch auto-merge après CI, mineures non sensibles après CI, majeures validation explicite. SDK MCP contrat, Prisma migrations, OAuth/chiffrement revue renforcée, image base Trivy/smoke. Mêmes contrôles que PR ordinaire, aucune release déclenchée par Dependabot. Respecter permissions limitées des PR externes et ne pas exécuter leur code avec secrets/permissions d'écriture.

## Release et GHCR — exigence de distribution

<a id="cicd-004"></a>

**CICD-004 — Déclencheur obligatoire.** Push d'un tag Git strictement numérique `MAJOR.MINOR.PATCH`, sans `v`, suffixe beta, autre préfixe ni zéro initial sur composante non nulle. Expression de validation : `^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`. Utiliser filtre GitHub de tags et validation réelle dans le job (motifs GitHub ≠ regex). Tag protégé, commit autorisé de `main`, version officielle dérivée du tag ; vérifier métadonnées UI/CLI/MCP/image. Aucun job de publication si tag invalide. `git tag 1.2.3 && git push origin 1.2.3` illustre le déclencheur, pas une instruction de créer un tag maintenant.

```yaml
# Extrait indicatif, pas un workflow complet
name: Release
on:
  push:
    tags: ['*']
permissions:
  contents: read
jobs:
  validate-tag:
    runs-on: ubuntu-latest
    outputs:
      valid: ${{ steps.version.outputs.valid }}
      version: ${{ steps.version.outputs.version }}
    steps:
      - id: version
        shell: bash
        env:
          RELEASE_TAG: ${{ github.ref_name }}
        run: |
          if [[ "$RELEASE_TAG" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
            echo "valid=true" >> "$GITHUB_OUTPUT"
            echo "version=$RELEASE_TAG" >> "$GITHUB_OUTPUT"
          else
            echo "valid=false" >> "$GITHUB_OUTPUT"
          fi
```

<a id="cicd-005"></a>

**CICD-005 — Pipeline de publication.** Vérifier tag/commit/protection ; CI complète et migrations ; build linux/amd64 et linux/arm64 (runners natifs privilégiés, QEMU complément) ; tests et scans des deux images candidates identifiées par digest ; assembler manifest OCI multi-architecture, SBOM par image/architecture si nécessaire, attestations provenance ; publier référence exacte GHCR uniquement si contrôles préalables réussis ; validation finale en pullant l'image réellement publiée depuis registry publique (Compose, health, web, MCP, version, restart/persistance). Finaliser GitHub Release et promouvoir `latest` seulement après réussite de validation et critères CICD-006. Toute publication utilise exactement les images testées, pas de rebuild différent. Les images candidates restent en staging/références temporaires non officielles ; aucune image officielle si compilation ARM64 ou AMD64 échoue. Permettre reprise sûre du workflow avec mêmes digests.

<a id="cicd-006"></a>

**CICD-006 — Tags et immutabilité.** `ghcr.io/<proprietaire>/arrpilot:<version>` public, AMD64/ARM64 dans même référence. Tags exacts conservés, `latest` réservé aux stables >=1.0.0 conformément à la partie 22 ; versions 0.x publiées sous tag exact et identifiées préproduction, jamais `latest`. Pas de tags majeurs/mineurs/v/beta par défaut ; `sha-...` éventuel traçabilité. Ne jamais faire régresser `latest` si release ancienne publiée tardivement : comparer version sémantique stable et contrôler concurrence/promotion. Les releases simultanées ne doivent pas être perdues silencieusement ; sérialiser la promotion et vérifier explicitement les digests. Jamais remplacer un tag versionné publié par image différente ; bug = nouveau patch. Si validation finale échoue après création tag versionné, marquer release incomplète/non recommandée et conserver `latest` inchangé, ne pas prétendre avoir empêché une publication déjà réalisée. Attestation/notes échouées = finalisation à reprendre.

<a id="cicd-007"></a>

**CICD-007 — Permissions et artefacts.** `GITHUB_TOKEN` minimal, `packages: write` uniquement jobs nécessaires, permissions attestations et release seulement au moment approprié, Actions tierces SHA immuable, contrôles SEC-011. Vérifier visibilité publique GHCR et association dépôt (pull sans auth), labels OCI source/version/revision, SBOM SPDX et provenance. GitHub Release automatique avec notes, `docker-compose.yml`, `.env.example`, overlays et archive `arrpilot-deployment.zip`, checksums SHA-256, SBOM, code source. Fichiers issus du commit tagué et `.env.example` de release versionné exactement, pas récupération obligatoire de `main` ; archives cohérentes. Repo root Compose production sans `build`, `ARRPILOT_VERSION` variable. Avant 1.0 utiliser tag 0.x exact, puisque `latest` n'existe pas encore. Version sémantique MAJOR rupture, MINOR nouvelles fonctions compatibles, PATCH correction ; notes Conventional Commits feat/fix/perf/refactor/security/docs/test/ci/chore avec migrations, configuration et limitations.

<a id="cicd-008"></a>

**CICD-008 — Retour arrière.** Versions exactes conservées ; `.env` fixé ancienne version + pull/up seulement si schéma compatible. Si migration incompatible, arrêter et restaurer backup pré-migration avec ancienne clé si nécessaire, redémarrer version correspondante. Tests de rollback/migration ; ne pas remplacer image versionnée. Pas de mise à jour automatique interne. Notes de release indiquent procédure et changement des fichiers Compose/.env.

## Maintenance de CI et critères de terminaison

<a id="cicd-009"></a>

**CICD-009 — Workflows périodiques.** Scan vulnérabilités images publiées quotidien, compatibilité Sonarr/Radarr, Playwright complet, benchmarks, liens docs, dépendances obsolètes, comparaison OpenAPI et restauration test hebdomadaires. Issues/rapports dédupliqués, aucune publication. Caches pnpm/Turbo/BuildKit, parallélisation, sharding, sélection tâches rapides, annuler anciennes CI de PR sans annuler release active. Objectifs indicatifs : contrôles rapides 3 min, CI PR 10 min, approfondis 20 min, release 25 min ; fiabilité prioritaire. Rapports unitaires/Playwright/traces/captures 14 j, couverture/Trivy 30 j, performance/compatibilité 90 j, SBOM/attestations et images stables avec release ; données de test uniquement, rétention configurable.

<a id="cicd-010"></a>

**CICD-010 — Définition de Done.** Conforme spécification et critères, code compilé/typecheck strict, architecture, tests unitaires/intégration/E2E selon périmètre et couverture, droits/sécurité, pas de secret/CVE bloquante, docs FR/EN, DESIGN.md/Storybook et visuels si concernés, CI réussie. AGENTS.md interdit affaiblir tests, couverture, contrôles ou snapshots sans justification, impose tests migrations/MCP/images et déclaration des limitations. Commandes : `pnpm install --frozen-lockfile`, `pnpm lint`, `format:check`, `typecheck`, `architecture:check`, `test`, `test:coverage`, `test:integration`, `test:mcp`, `test:e2e`, `test:security`, `test:performance`, `storybook`, `test:visual`, `build`, `ci:check`. Docker documenté. Aucun tag sans accord mainteneur, même après auto-merge.

## Validation de chapitre

- **AC-20-01** — CI-gate bloque test instable obligatoire, couverture insuffisante, violation architecture, secret ou échec Playwright ; Dependabot suit mêmes règles.
- **AC-20-02** — Tags `v1.2.3`, `1.2.3-beta`, `01.2.3` ne publient pas ; `1.2.3` déclenche pipeline complet, `0.9.0` ne touche pas latest.
- **AC-20-03** — Échec ARM64, AMD64, scan ou migration bloque promotion ; digests testés = digests distribués ; pull public sans auth, Compose sans build et version correcte.
- **AC-20-04** — Vérifier promotion latest non rétrograde et reprise sûre d'une release incomplète ; notes et fichiers versionnés disponibles.
- **AC-20-05** — Tester sauvegarde/restore et mise à jour, code source sans accès installations personnelles, aucune publication automatique sur fusion ou workflow périodique.
