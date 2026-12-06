# Critères d'acceptation — checklist de référence

Cette checklist est dérivée des scénarios de validation des 22 chapitres. Elle ne contient aucun résultat de test réel. Les critères sont des groupes de scénarios : les issues devront détailler les assertions, fixtures et tests pour chaque exigence, et rattacher les véritables rapports CI et validations manuelles. Aucun critère ne peut être considéré comme rempli sur la seule base de ce document.


## 01 — Vision, périmètre et principes produit

[Spécifications du chapitre](01-vision-and-scope.md)

- [ ] **AC-01-01** — Un utilisateur peut effectuer les opérations courantes depuis Claude et ChatGPT sans validation web supplémentaire.
- [ ] **AC-01-02** — Deux installations Sonarr/Radarr ou davantage sont configurables indépendamment, sans accès direct des assistants aux clés API.
- [ ] **AC-01-03** — Une recherche interactive n'a aucun effet de téléchargement ; aucune fonction V1 ne supprime un fichier média.
- [ ] **AC-01-04** — Installation via GHCR et Compose, sans dépendance de compilation ni service SaaS obligatoire.

## 02 — Utilisateurs, authentification et autorisations

[Spécifications du chapitre](02-users-and-authentication.md)

- [ ] **AC-02-01** — Tester création initiale concurrente, impossibilité de retirer le dernier administrateur, invitation/réinitialisation expirée et récupération CLI.
- [ ] **AC-02-02** — Tester MFA, WebAuthn, cookies, CSRF, rotation des sessions et révocation immédiate.
- [ ] **AC-02-03** — Tester les permutations rôle/instance/scope, y compris agrégats, caches, exports, SSE, automatisations, accès par identifiant et révocation pendant une opération.
- [ ] **AC-02-04** — Valider les connexions OAuth réelles Claude et ChatGPT, DCR/CIMD, PKCE invalide, audience erronée, refresh rejoué et compte désactivé.

## 03 — Configuration et gestion des instances Arr

[Spécifications du chapitre](03-arr-instances.md)

- [ ] **AC-03-01** — Configurer deux Sonarr et deux Radarr, avec profils, chemins et préférences distincts ; tester une URL avec sous-chemin et une instance HTTPS privée.
- [ ] **AC-03-02** — Refuser une clé invalide et un profil disparu ; tester l'ordre exact des défauts et absence de fallback non demandé.
- [ ] **AC-03-03** — Empêcher un doublon dans la même instance, signaler une présence ailleurs sans dévoiler d'instance interdite.
- [ ] **AC-03-04** — Simuler panne, timeout, version inconnue, révocation, DNS/SSRF et redémarrage ; autres services disponibles.

## 04 — Recherche et gestion des films

[Spécifications du chapitre](04-movies.md)

- [ ] **AC-04-01** — Recherche homonymes, titre traduit et année ; sélection du bon TMDB, session expirée sans substitution.
- [ ] **AC-04-02** — Ajout avec défauts, profil invalide, film futur, doublon et copie 4K explicitement choisie.
- [ ] **AC-04-03** — Ajout groupé avec panne partielle et reprise sûre ; distinction demande/commande/import.
- [ ] **AC-04-04** — Vérifier les quatre modes de surveillance/recherche et l'absence de changement implicite de profil.

## 05 — Recherche et gestion des séries, saisons et épisodes

[Spécifications du chapitre](05-tv-series.md)

- [ ] **AC-05-01** — Ajouter deux dernières saisons en excluant S00, conserver leur sélection après arrivée d'une nouvelle saison.
- [ ] **AC-05-02** — Tester choix uniquement futures, épisode individuel, saison spéciale, série anime et absence de surveillance.
- [ ] **AC-05-03** — Sur série existante, modifier une seule saison sans activer les autres ; vérifier les données après l'opération.
- [ ] **AC-05-04** — Simuler doublon, résultat de recherche expiré, version ne supportant pas une option et lot partiellement échoué.

## 06 — Surveillance des contenus et règles temporaires

[Spécifications du chapitre](06-monitoring.md)

- [ ] **AC-06-01** — Vérifier effective/configurée avec série désactivée, additif/exclusif et absence de recherche implicite.
- [ ] **AC-06-02** — Horloge simulée : règle temporaire, condition complétude/qualité, arrêt/redémarrage, règle suspendue après conflit ou révocation.
- [ ] **AC-06-03** — Annulation valide, refus après conflit ou expiration, aucun effet sur fichiers ou téléchargements.
- [ ] **AC-06-04** — Groupe avec plusieurs instances et droits distincts, résultat partiel et audit.

## 07 — Recherche interactive de releases et téléchargement explicite

[Spécifications du chapitre](07-release-search.md)

- [ ] **AC-07-01** — Recherche interactive via MCP : aucun grab et aucun changement de surveillance dans l'instance de test.
- [ ] **AC-07-02** — Release rejetée, référence expirée, autre utilisateur/instance, pack plus large, doublon : refus ou choix explicite approprié.
- [ ] **AC-07-03** — Comparer score et qualité natifs, motifs de rejet et données inconnues ; aucune modification de profil.
- [ ] **AC-07-04** — Simuler timeout après envoi, résultat partiel, quotas et annulation ; pas de double téléchargement involontaire.

## 08 — Médiathèque, statistiques et préférences personnelles

[Spécifications du chapitre](08-media-library.md)

- [ ] **AC-08-01** — Bibliothèque multi-instances avec doublons et fichiers manquants : vérifier les comptages uniques et exemplaires, filtres, pagination et export.
- [ ] **AC-08-02** — Volume partagé non déterminé : aucun total trompeur ; agrégats sans valeurs préinstallation.
- [ ] **AC-08-03** — Vérifier confidentialité des listes, partage sans élargissement des droits, progression indépendante par utilisateur et retrait sans suppression Arr.
- [ ] **AC-08-04** — Test de charge 10 000 films / 50 000 épisodes, panne partielle, permissions révoquées et données de fichier inconnues.

## 09 — Calendrier, sorties et notifications personnelles

[Spécifications du chapitre](09-calendar.md)

- [ ] **AC-09-01** — Horloge simulée, UTC et DST, date seule, changement de date, déduplication et saison finale vs complète.
- [ ] **AC-09-02** — Vérifier filtres, droits et résultats partiels ; révocation iCal et impossibilité de fuite du jeton.
- [ ] **AC-09-03** — Notifications dédupliquées après redémarrage, digest et échec SMTP sans perte du centre interne.
- [ ] **AC-09-04** — Pas d'envoi réel aux destinataires personnels durant les tests.

## 10 — Contenus manquants, priorités et recherches ciblées

[Spécifications du chapitre](10-missing-media.md)

- [ ] **AC-10-01** — Tester film futur, épisode diffusé, spécial, date inconnue, non-surveillance effective, transfert en cours et qualité insuffisante.
- [ ] **AC-10-02** — Compter correctement deux copies dans des instances distinctes ; vérifier complétude d'une saison en cours et série terminée.
- [ ] **AC-10-03** — Rechercher explicitement un lot, dédupliquer les commandes, appliquer délais/plafonds et ne pas écraser les profils.
- [ ] **AC-10-04** — Simuler reprise de règle, révocation, échec partiel et importation ; vérifier historique et statistiques sans données fictives.

## 11 — Qualité, conformité et objectifs d'amélioration

[Spécifications du chapitre](11-quality.md)

- [ ] **AC-11-01** — Tester cutoff atteint ou non, qualités groupées, score minimum/cible, upgrades désactivés et média non surveillé.
- [ ] **AC-11-02** — Comparer une release de résolution supérieure mais rejetée par le profil ; aucune possibilité de forcer le grab.
- [ ] **AC-11-03** — Afficher audio/langue/HDR inconnus et stats sans faux dénominateur ; préserver l'isolation des instances.
- [ ] **AC-11-04** — Tester objectif atteint, modification externe du profil, planificateur et révocation ; aucune modification de définition de profil.

## 12 — Diagnostic intelligent, recommandations et incidents

[Spécifications du chapitre](12-diagnostics.md)

- [ ] **AC-12-01** — Simuler épisode non surveillé, film futur, profil restrictif, score insuffisant, indexeur indisponible, importation bloquée, stockage faible et panne partielle.
- [ ] **AC-12-02** — Vérifier que les faits et hypothèses sont séparés ; absence de résultat n'est pas une preuve d'absence universelle.
- [ ] **AC-12-03** — Créer puis dédupliquer un incident, acquitter sans prétendre résoudre, détecter récupération et récidive ; contrôler les notifications et droits.
- [ ] **AC-12-04** — Un diagnostic ne déclenche aucune recherche automatique ou téléchargement sans choix explicite ; test de masquage de secrets dans les erreurs externes.

## 13 — File d'attente, téléchargements, importations et historique

[Spécifications du chapitre](13-downloads-and-history.md)

- [ ] **AC-13-01** — Simuler file multi-instances, packs, progression, taille inconnue, pause, importation échouée, transfert disparu et fichier disponible.
- [ ] **AC-13-02** — Vérifier calcul de progression et ETA inconnue quand nécessaire, stagnation de 2 h, non-duplication, notifications et suivi après redémarrage.
- [ ] **AC-13-03** — Tester historique partiel, source des événements, droits et absence d'accès direct au client.
- [ ] **AC-13-04** — Simuler timeout après grab ; aucun double transfert, aucun effacement de fichier ou action de pause non validée.

## 14 — Santé des services, supervision et sauvegardes

[Spécifications du chapitre](14-system-health.md)

- [ ] **AC-14-01** — Pannes temporaires/répétées, auth/TLS invalide, rétablissement, périodes inconnues et maintenance : état et incidents corrects.
- [ ] **AC-14-02** — SQLite WAL, intégrité, job bloqué/redémarré, sauvegarde cohérente, archive corrompue et restauration avec sessions révoquées.
- [ ] **AC-14-03** — Métriques sans secrets, healthcheck ArrPilot indépendant des pannes Arr, rétention et droits des rapports.
- [ ] **AC-14-04** — Mesurer disponibilité sans assimiler absence d'observation et succès ; vérifier compatibilité des versions et notifications dédupliquées.

## 15 — Intégration MCP, Claude et ChatGPT

[Spécifications du chapitre](15-mcp-integration.md)

- [ ] **AC-15-01** — Connexions OAuth réelles Claude et ChatGPT : initialisation, catalogue, lecture, écriture autorisée, confirmation native documentée, révocation.
- [ ] **AC-15-02** — Scénarios recherche ambiguë/saisons/pack/release rejetée, données partielles, expiration, double appel et métadonnées malveillantes.
- [ ] **AC-15-03** — Tester chaque schéma d'entrée/sortie, annotation et mapping scope, ressources et prompts autorisés, hôte sans MCP Apps et opérations longues.
- [ ] **AC-15-04** — Vérifier aucun secret dans ressources, outils, logs et interface ; pas de validation web supplémentaire.

## 16 — Interface web, expérience utilisateur et design system

[Spécifications du chapitre](16-web-interface.md)

- [ ] **AC-16-01** — Prototype validé, navigation cohérente desktop/tablette/mobile, modes bibliothèque et préférences conservées.
- [ ] **AC-16-02** — Grande bibliothèque (10 000 films) fluide avec pagination ; résultat partiel et erreurs explicites.
- [ ] **AC-16-03** — Tester premier admin, permissions, révocation OAuth, formulaires, PWA sans cache sensible, thèmes/langues et clavier.
- [ ] **AC-16-04** — Toute modification significative respecte DESIGN.md et références visuelles ; vérifier l'absence de validation web supplémentaire des opérations MCP.

## 17 — Sécurité, confidentialité et journalisation

[Spécifications du chapitre](17-security.md)

- [ ] **AC-17-01** — Tester auth/MFA/OAuth PKCE/rejeu/révocation/IDOR, droits par rôle/scope/instance, CSRF, XSS, SQL, SSRF, DNS rebinding et redirections ; aucune donnée interdite via cache, export ou SSE.
- [ ] **AC-17-02** — Scanner réponses/logs/traces/archives et image Docker pour secrets ; clé absente ou incorrecte refusée, rotation/récupération testée.
- [ ] **AC-17-03** — Tester compte compromis et suspension des automatisations ; audit avant/après, refus, purge et consultation limitée.
- [ ] **AC-17-04** — Vérifier conteneur non root/lecture seule, CVE bloquante, tag invalide et permissions CI ; aucune publication en cas de contrôle bloquant.

## 18 — Architecture technique et modèle de données

[Spécifications du chapitre](18-architecture.md)

- [ ] **AC-18-01** — Un même cas d'usage invoqué depuis REST/MCP/CLI respecte les mêmes règles et droits ; imports interdits/cycles détectés automatiquement.
- [ ] **AC-18-02** — SQLite WAL et migrations sauvegardées, crash entre appel Arr et audit réconcilié, outbox rejouée sans duplication, scheduler reprend et révoque droits.
- [ ] **AC-18-03** — Cache borné et invalidé, panne d'une instance isolée, résultat partiel et données périmées explicitement signalés.
- [ ] **AC-18-04** — Démarrage/arrêt propre sous restrictions Docker, image AMD64/ARM64, aucun Redis/PostgreSQL requis, benchmarks et CLI vérifiés.

## 19 — Extensibilité et adaptateurs Arr

[Spécifications du chapitre](19-adapters.md)

- [ ] **AC-19-01** — Plusieurs instances du même adaptateur, sélection automatique, versions différentes et capacité indisponible avec message correct.
- [ ] **AC-19-02** — Réponse nouvelle/invalide, énumération inconnue, panne et quotas : mapping contrôlé, autres instances disponibles.
- [ ] **AC-19-03** — Webhook non authentifié/dupliqué refusé ou dédupliqué, aucune écriture directe ; fonctionnement sans webhook.
- [ ] **AC-19-04** — Suite commune et réelle Docker, règles diagnostics, découverte filtrée des capacités et workflow périodique vérifiés.

## 20 — Stratégie de tests, intégration continue et publication

[Spécifications du chapitre](20-testing-and-cicd.md)

- [ ] **AC-20-01** — CI-gate bloque test instable obligatoire, couverture insuffisante, violation architecture, secret ou échec Playwright ; Dependabot suit mêmes règles.
- [ ] **AC-20-02** — Tags `v1.2.3`, `1.2.3-beta`, `01.2.3` ne publient pas ; `1.2.3` déclenche pipeline complet, `0.9.0` ne touche pas latest.
- [ ] **AC-20-03** — Échec ARM64, AMD64, scan ou migration bloque promotion ; digests testés = digests distribués ; pull public sans auth, Compose sans build et version correcte.
- [ ] **AC-20-04** — Vérifier promotion latest non rétrograde et reprise sûre d'une release incomplète ; notes et fichiers versionnés disponibles.
- [ ] **AC-20-05** — Tester sauvegarde/restore et mise à jour, code source sans accès installations personnelles, aucune publication automatique sur fusion ou workflow périodique.

## 21 — Déploiement et exploitation en production

[Spécifications du chapitre](21-deployment.md)

- [ ] **AC-21-01** — Installer réellement depuis release GHCR publique sur AMD64/ARM64 sans compilation ; Compose root sans build, `.env.example` complet, startup refuse secret invalide, droits UID corrects et FS lecture seule.
- [ ] **AC-21-02** — Vérifier Traefik (sans port hôte), Nginx/Caddy, TLS/proxy et flux MCP/OAuth/SSE ; bootstrap protégé et instances privées accessibles.
- [ ] **AC-21-03** — Redémarrage, mise à jour, migration, backup/restore, rollback, migration de serveur et maintenance hors ligne ; données persistantes et aucune duplication d'automatisation.
- [ ] **AC-21-04** — Vérifier health malgré panne Arr, logs masqués, CLI et rapports ; fonctionnement sans Redis/PostgreSQL/Prometheus ; tag numérique sans v déclenche publication GHCR.

## 22 — Documentation, roadmap et organisation du développement

[Spécifications du chapitre](22-documentation-and-roadmap.md)

- [ ] **AC-22-01** — Chaque issue/PR cite IDs et critères ; matrice permet de retrouver tests et statut sans déclarer une fonction terminée non validée.
- [ ] **AC-22-02** — Le prototype, la première connexion MCP réelle et les jalons mainteneur sont des portes explicites ; aucun changement métier majeur non approuvé.
- [ ] **AC-22-03** — Versions 0.x exactes sans latest, tous contrôles de release ; V1 complète avec checklist et accord du mainteneur.
- [ ] **AC-22-04** — Guides FR/EN et versions, README honnête, docs buildables, agents réutilisent règles et composants ; roadmap future distincte de V1.
