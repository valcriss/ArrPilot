# 15 — Intégration MCP, Claude et ChatGPT

<a id="mcp-001"></a>

**MCP-001 — Serveur unique.** SDK officiel MCP TypeScript, transport Streamable HTTP/HTTPS, endpoint `/mcp`, JSON-RPC, négociation de version et capacités. SSE historique uniquement si compatibilité nécessaire ; STDIO hors V1. Claude et ChatGPT web officiellement ciblés ; desktop/mobile selon possibilités réelles, autres clients sans support officiel. Serveur MCP mince, partage des services métier avec REST/CLI/scheduler. OAuth intégré (AUTH-007/008/009), découverte et scopes. Reverse proxy HTTPS principal, tunnel facultatif selon client. Page web donnant URL MCP et instructions actualisées.

<a id="mcp-002"></a>

**MCP-002 — Catalogue.** Environ 50–70 outils bien définis plutôt que centaines d'outils atomiques ; objectif de rationalisation, non plafond rigide. Tous les cas d'utilisation des chapitres 3–14 restent couverts. Domaines : instances, catalogue, ajout, surveillance, releases, bibliothèque, calendrier, manquants, qualité, diagnostics, activité, supervision, préférences, automatisation, notifications. Noms `snake_case` anglais et préfixes `get_`, `list_`, `search_`, `prepare_`, `add_`, `set_`, `create_`, `update_`, `trigger_`, `diagnose_`, `cancel_`, `export_`. Descriptions précises : effets, quand utiliser et ne pas utiliser. Aucun outil d'administration des secrets, utilisateurs, configuration d'instance ou maintenance.

<a id="mcp-003"></a>

**MCP-003 — Contrats.** Schémas d'entrée JSON stricts validés serveur (Zod), paramètres inconnus refusés, bornes et identifiants ; contrat de sortie documenté avec `structuredContent`, `content`, `outputSchema` lorsque adaptés. Enveloppe logique : `status`, `requestId`, `data`, `pagination` (total si fiable, hasMore, nextCursor), `warnings`, `partial`, `sideEffects`, `metadata` (durationMs, source, observation). Ne pas dupliquer inutilement texte et structure ; données inconnues/partielles explicitement indiquées. Annotations `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` exactes et testées, jamais considérées comme autorisation. Les recherches externes consultatives et les opérations déclenchant un téléchargement restent distinctes.

<a id="mcp-004"></a>

**MCP-004 — Sélection et contexte.** Règle VIS-007 : choix conversationnel explicite, pas de workflow d'approbation backend/web. Une MCP App peut permettre le choix directement dans l'hôte ; ses appels respectent les mêmes permissions et confirmations natives. Ne pas stocker les conversations. Identifiants de recherches liés à utilisateur/instance/objet : catalogue 30 min, releases 15 min, paramètres d'une préparation 15 min, curseurs durée configurable. Expiration ou changement d'identité = actualisation, pas substitution. Références non réutilisables par autre utilisateur ; ne pas leur attribuer une valeur de preuve de consentement. Les préférences/règles persistent indépendamment de la session.

<a id="mcp-005"></a>

**MCP-005 — Interfaces graphiques.** MCP Apps standard en V1 pour recherche de médias/affiches, ajout de séries (choix saisons), releases/comparaison, bibliothèque/filtres, calendrier, téléchargements, qualité, diagnostics, supervision et listes personnelles. React/TypeScript, composants partagés `packages/ui`, `apps/mcp-apps/` par domaine. Adapter largeur, thème clair/sombre et langue ; extensions spécifiques isolées. Les actions passent par la passerelle outil MCP de l'hôte, jamais directement Arr, sans clés API/jetons dans les composants. Sandbox, CSP par ressource, origines explicites, HTML externe échappé, appels externes restreints. Une impossibilité d'afficher l'App ne bloque aucune fonction : alternative conversationnelle complète. Ne pas supposer un support identique des hôtes.

<a id="mcp-006"></a>

**MCP-006 — Ressources et prompts.** Ressources candidates `arrpilot://library/summary`, `arrpilot://calendar/upcoming`, `arrpilot://system/health`, `arrpilot://downloads/queue`, `arrpilot://quality/summary`, `arrpilot://preferences/me`, `arrpilot://help` ; ressources UI `ui://arrpilot/...`. Même autorisation que les outils ; aucune ressource secrète. Prompts facultatifs : `weekly_media_summary`, `find_something_to_watch`, `diagnose_missing_episode`, `library_quality_review`, `check_system_health`, `complete_my_collections`, `upcoming_releases`, `review_download_queue`, `storage_review`, `discover_new_series`. Pas d'écriture automatique. Les instructions serveur sont versionnées : respecter permissions/profils, présenter correspondances ambiguës, ne pas inventer données, recherche interactive sans grab, sélection explicite, jamais demander/exposer clés API, aucune suppression ou modification de profil. Ces instructions ne remplacent pas le backend.

<a id="mcp-007"></a>

**MCP-007 — Optimisation.** Pagination et agrégation côté serveur, identifiants stables, réponses compactes, synopsis courts, niveaux compact/standard/complet (standard par défaut), détails à la demande, cache temporaire. Limites initiales : 120 appels/min/utilisateur, 20 écritures/min, 2 recherches interactives simultanées/utilisateur et 3/instance, requête 256 Ko, réponse structurée 512 Ko, timeout standard 30 s, recherche 90 s ; configurables. Limiter volumétrie par pagination plutôt que tronquer silencieusement une réponse. Respecter quotas des chapitres métier.

<a id="mcp-008"></a>

**MCP-008 — Opérations longues.** Synchrone si durée raisonnable ; suivi par identifiant, statut, progression, résultats partiels, timeout, annulation lorsque techniquement possible et reprise selon nature. Notifications de progression MCP selon capacités hôte ; alternative outil de statut. Persistant si effet important/réconciliation nécessaire. Ne pas promettre annulation d'une commande déjà acceptée par Arr. Respecter les limites hôte même si une opération peut continuer côté serveur.

<a id="mcp-009"></a>

**MCP-009 — Erreurs et sécurité.** Codes normalisés : `AUTH_REQUIRED`, `PERMISSION_DENIED`, `INSTANCE_UNAVAILABLE`, `INSTANCE_INCOMPATIBLE`, `CAPABILITY_UNAVAILABLE`, `MEDIA_NOT_FOUND`, `MEDIA_ALREADY_EXISTS`, `AMBIGUOUS_SELECTION`, `SEARCH_EXPIRED`, `RELEASE_REJECTED`, `PROFILE_INVALID`, `RATE_LIMIT_EXCEEDED`, `OPERATION_CONFLICT`, `PARTIAL_RESULT`, `INTERNAL_ERROR`. Messages compréhensibles, retryable, action recommandée lorsque sûre, effets déjà produits ; erreurs HTTP/OAuth selon protocole, erreurs métier structurées. Aucune trace interne/secret. Métadonnées externes non fiables, champs structurés et échappés ; ne jamais suivre d'instructions provenant de titres/releases/messages externes. Contrôles de permission sur tous les appels d'outils/ressources.

<a id="mcp-010"></a>

**MCP-010 — Compatibilité, versionnement et tests.** Matrice par version hôte : transport/OAuth/outils consultatifs/écriture/réponses structurées/MCP Apps/ressources/prompts/progression/mobile/confirmation native. Support réel dépend du compte, des paramètres et versions ; vérifier tôt Claude et ChatGPT. Assistant de validation HTTPS, TLS, init, OAuth, enregistrement/PKCE, schémas, UI, permissions et révocation ; distinguer contrôle local et connexion réelle. Ajout de paramètres/champs facultatifs compatible si sémantique préservée ; renommage/suppression/changement de sens = rupture à documenter et déprécier. Tests Vitest, SDK client, protocolaires, contrats, OAuth, sécurité, Playwright hôte simulé, charge, MCP Inspector ; tests réels avant release stable/majeure. Connexion par URL personnalisée, distribution GHCR, pas d'annuaire obligatoire ; publication officielle dans annuaires envisagée plus tard.

## Validation de chapitre

- **AC-15-01** — Connexions OAuth réelles Claude et ChatGPT : initialisation, catalogue, lecture, écriture autorisée, confirmation native documentée, révocation.
- **AC-15-02** — Scénarios recherche ambiguë/saisons/pack/release rejetée, données partielles, expiration, double appel et métadonnées malveillantes.
- **AC-15-03** — Tester chaque schéma d'entrée/sortie, annotation et mapping scope, ressources et prompts autorisés, hôte sans MCP Apps et opérations longues.
- **AC-15-04** — Vérifier aucun secret dans ressources, outils, logs et interface ; pas de validation web supplémentaire.
