# 19 — Extensibilité et adaptateurs Arr

<a id="adp-001"></a>

**ADP-001 — Périmètre.** Sonarr/Radarr intégrés officiellement V1, packages indépendants. Extensions envisagées Prowlarr (indexeurs), Bazarr (sous-titres), Lidarr (musique), Plex/Jellyfin/Emby (médiathèque/visionnage), Seerr, autres clients et Readarr selon état du projet : hors V1 et cadrage dédié requis. Pas de plugin exécutable dynamique ou marketplace. Objectif éviter refonte, pas garantir qu'un nouveau domaine ne nécessite aucune modification métier.

<a id="adp-002"></a>

**ADP-002 — SDK.** `packages/arr-sdk/src/{contracts,capabilities,models,registry,http,errors,testing}` ; `adapter-sonarr` et `adapter-radarr` avec client/endpoints/schemas/mappers/capabilities/compatibility/diagnostics/tests. Couche HTTP sécurisée commune (ARC-018/SEC-006/007), normalisation des modèles et erreurs. Contrat minimal `ServiceAdapter` : descriptor, `testConnection()`, `getSystemInfo()`, `getCapabilities()`, `getHealth()`. Interfaces spécialisées optionnelles plutôt que méthodes universelles retournant unsupported. Aucun accès Prisma/permissions direct depuis adaptateur ; aucun modèle natif dans domaine et aucun HTTP Arr hors adaptateur.

<a id="adp-003"></a>

**ADP-003 — Capacités spécialisées.** Catalogue, bibliothèque, films, séries, surveillance, qualité, recherche interactive, grab, calendrier, queue, historique, stockage, commandes autorisées, diagnostics et informations indexeurs ; futurs sous-titres/playback. Sonarr gère séries/saisons/épisodes, Radarr films/collections ; les deux partagent les capacités pertinentes selon version. Prowlarr ne devient pas artificiellement une médiathèque ; modèles spécialisés pour musique et sous-titres. Toutes capacités déclarées sont vérifiées et leur usage autorisé côté serveur.

<a id="adp-004"></a>

**ADP-004 — Manifeste et registre.** `AdapterDescriptor` : id, name, version, catégorie (media_manager/indexer_manager/subtitle_manager/media_server/download_client), mediaTypes, supportedApiVersions, declaredCapabilities, authenticationType api_key/oauth/token. Exemples `catalog.search`, `library.read`, `series.add`, `monitoring.write`, `quality.read`, `calendar.read`, `releases.search/grab`, `downloads.read`, `history.read`, `health.read`, `storage.read`. `AdapterRegistry.register(factory)`, `list`, `get(type)`, `create(configuration)`. Enregistrer les adaptateurs officiels au startup ; chaque instance a config, secrets, quotas/circuit et état propres ; aucun code utilisateur injecté.

<a id="adp-005"></a>

**ADP-005 — Capacités effectives.** Intersection déclaré par adaptateur, détecté dans version/instance, configuration valide, permission/scope et disponibilité. Détecter à ajout, modification, mise à jour et périodiquement ; tests consultatifs uniquement, jamais d'écriture de détection sur production. Si non supporté, version trop ancienne/inconnue, configuration invalide, désactivée, indisponible ou droits insuffisants, retourner erreur structurée `CAPABILITY_UNAVAILABLE`/code approprié avec raison, retryable si pertinent. Ne pas simuler par appels non maîtrisés. Ne pas dévoiler une instance interdite. Les outils MCP partagés consultent les adaptateurs compatibles, pas un outil par service ; découverte de capacités effectives via MCP.

<a id="adp-006"></a>

**ADP-006 — Compatibilité et OpenAPI.** Distinguer version application, API et adaptateur. Une même API peut varier entre versions ; conserver matrice, règles de compatibilité et détection. Utiliser spécifications OpenAPI Sonarr/Radarr versionnées (si licence compatible), génération reproductible des types et éventuellement client interne ; jamais exposer le client généré au domaine. Zod runtime : tolérer champs nouveaux non critiques, valeurs d'énumération inconnues explicites, rejeter type/identifiant indispensable invalide ; si endpoint/champ requis disparaît, désactiver capacité ou appliquer mapping testé. Pas de clone complet par version mineure. CI compare spécifications et évolutions ; ne pas dépendre du dernier téléchargement externe à chaque test. Versions précises supportées à établir avec tests.

<a id="adp-007"></a>

**ADP-007 — Modèles.** `NormalizedMedia` référence, type, titre/original/année, genres, synopsis, référence affiche, disponibilité, provenance adapterId/instanceId/externalMediaId ; modèles spécialisés Movie, Series, Season, Episode, MediaFile, Release, QualityProfile, CustomFormat, Download, HistoryEvent, CalendarEvent, HealthIssue, StorageVolume. Ne pas inventer des champs ni utiliser objet universel avec dizaines de propriétés facultatives ; distinguer métadonnée catalogue et occurrence instance. `ObservedValue<T>` pour champs sensibles à provenance : valeur/null, source, confidence reported/derived/estimated/unknown, observedAt. Les degrés de certitude diagnostics sont distincts des sources. Conserver données natives utiles (rejet) nettoyées.

<a id="adp-008"></a>

**ADP-008 — UI et diagnostic.** Formulaires partiellement générés depuis schémas validés serveur : base URL/type/clé et champs spécifiques (Sonarr type/saison/futures/dossiers ; Radarr disponibilité minimale, etc.), composants communs et traductions ; aucun HTML/JS arbitraire injecté. Règles de diagnostic `DiagnosticRule` id, supportedAdapters, requiredCapabilities, `evaluate(context)` ; mutualiser règles communes et maintenir spécificités Sonarr/Radarr. Les formulaires MCP et web respectent les mêmes contrats et permissions.

<a id="adp-009"></a>

**ADP-009 — Webhooks entrants.** Optionnels ; config manuelle dans Arr documentée, pas de modification automatique de paramètres Arr. Récepteur authentifié par secret par instance, validation taille/JSON/instance, déduplication, rate limit, logs sans secrets. Normaliser événement via adaptateur, publier bus, vérifier les événements importants auprès de l'API Arr ; jamais autoriser une écriture du seul fait d'un webhook. Vérifier capacités réelles d'authentification des versions ; si pas de mécanisme sûr, conserver polling de secours. Sans webhook le fonctionnement complet est maintenu. Ne pas confondre webhooks entrants Arr et webhooks sortants de notification utilisateur.

<a id="adp-010"></a>

**ADP-010 — Isolation et plugins.** Timeout, JSON invalide, mapping, version, initialization et quotas gérés par instance. Autres instances restent disponibles lors d'une erreur contrôlable ; monolithe partage mémoire/processus, pas de garantie d'isolation d'un bug fatal. Aucun chargement de code npm externe, script, marketplace ou plugins depuis interface. Contributions par PR et compilation source ; SDK interne documenté et versionné, pas de publication npm obligatoire V1. Ajouter capacité facultative/champ facultatif compatible si sémantique inchangée ; méthode obligatoire/renommage/suppression ou changement de sens = rupture à documenter, mise à jour coordonnée des adaptateurs officiels.

<a id="adp-011"></a>

**ADP-011 — Simulation et conformité.** `packages/testing/adapters/{mock-sonarr,mock-radarr,simulated-adapter,fixtures,scenarios}` ; données déterministes, horloge contrôlée, grande bibliothèque, erreurs, blocages, qualité, changements de calendrier, API invalide/version incompatible. Utiliser prototype et tests, pas d'instance simulée proposée en production. Suite commune : auth/connexion, version, capacités, modèles, erreurs, pagination, secrets, timeout/annulation, isolation et validation écritures. Tests spécifiques/mocks HTTP et vraies instances Docker isolées, données/fichiers autorisés de test, pas de connexion aux services personnels ni téléchargement réel involontaire.

<a id="adp-012"></a>

**ADP-012 — Workflow et contributions.** `.github/workflows/adapter-compatibility.yml` hebdomadaire : détecter nouvelles versions, comparer OpenAPI, tester compatibilité, produire rapport ou issue dédupliquée, ne pas publier d'image. Ajout d'adaptateur : étudier API/auth/version/licence, cadrer fonctions autorisées/exclues, package/manifest/capacités, client/schémas/mappers, cas métier, configuration UI/traductions/diagnostics, conformité/intégration/sécurité et documentation. `docs/development/adapters/` overview, getting-started, sdk-contracts, capabilities, normalized-models, authentication, compatibility, openapi-generation, diagnostics, webhooks, testing, security, contribution-checklist ; référencé AGENTS.md. CI contrôle frontières architecturales.

## Validation de chapitre

- **AC-19-01** — Plusieurs instances du même adaptateur, sélection automatique, versions différentes et capacité indisponible avec message correct.
- **AC-19-02** — Réponse nouvelle/invalide, énumération inconnue, panne et quotas : mapping contrôlé, autres instances disponibles.
- **AC-19-03** — Webhook non authentifié/dupliqué refusé ou dédupliqué, aucune écriture directe ; fonctionnement sans webhook.
- **AC-19-04** — Suite commune et réelle Docker, règles diagnostics, découverte filtrée des capacités et workflow périodique vérifiés.
