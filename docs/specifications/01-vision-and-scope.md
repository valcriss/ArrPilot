# 01 — Vision, périmètre et principes produit

## Objet et utilisateurs

<a id="vis-001"></a>

**VIS-001 — Finalité.** ArrPilot est une application open source auto-hébergée qui centralise le pilotage, la consultation et la supervision de Sonarr et Radarr au moyen d'un serveur MCP unique, compatible officiellement avec Claude et ChatGPT. L'application web permet de configurer l'installation, consulter les données et administrer les fonctions propres à ArrPilot. Aucun moteur de génération IA n'est intégré ; l'intelligence conversationnelle appartient au client MCP. L'interface web ne doit pas être un préalable aux opérations quotidiennes initiées depuis l'assistant.

<a id="vis-002"></a>

**VIS-002 — Distribution.** Le code source sera public sur GitHub sous licence MIT, sans abonnement ArrPilot, publicité, télémétrie obligatoire ni service SaaS imposé. Le nom de travail ArrPilot sera vérifié avant création du dépôt. La distribution officielle repose sur une image OCI publique GHCR pour `linux/amd64` et `linux/arm64`, Docker Compose V2 et un volume de données persistant. L'utilisateur n'a pas besoin de compiler le projet.

<a id="vis-003"></a>

**VIS-003 — Localisation.** L'interface, les notifications, les MCP Apps et les guides utilisateurs sont disponibles en français et anglais. Les réponses conversationnelles s'adaptent à la langue de l'utilisateur ; noms d'outils et identifiants techniques restent en anglais. Fuseau horaire et formats d'affichage configurables.

## Périmètre obligatoire de la V1

<a id="vis-004"></a>

**VIS-004 — Fonctions.** Les 22 chapitres constituent le périmètre de la V1 stable : multi-instances Sonarr/Radarr ; recherche et ajout de films, collections, séries, saisons et épisodes ; surveillance présente et future ; sélection interactive de releases compatibles ; médiathèque unifiée et statistiques ; calendrier, contenus manquants, qualité, diagnostics, files d'attente et historique ; objectifs personnels, listes, suivi déclaratif de visionnage ; notifications, automatisations, incidents, supervision ; authentification, autorisation, audit, sauvegardes ; MCP Apps ; administration web responsive et distribution Docker. Les versions 0.x livrent progressivement ces fonctions sans redéfinir le périmètre stable.

<a id="vis-005"></a>

**VIS-005 — Sources de vérité.** Les instances Arr restent maîtres des métadonnées, profils, formats personnalisés, règles de surveillance, fichiers et opérations de téléchargement. ArrPilot conserve ses propres données, références, observations historiques et caches bornés ; il ne réplique pas durablement l'intégralité des bibliothèques. Il ne garantit pas la présence physique d'un fichier si l'API ne permet pas de la vérifier.

<a id="vis-006"></a>

**VIS-006 — Limites.** La V1 ne supprime ni les médias ni les fichiers multimédias, ne déplace ni ne modifie les fichiers directement, ne diffuse pas de flux vidéo, ne modifie pas les profils de qualité et formats personnalisés dans Arr, ne communique pas directement avec les indexeurs ou les clients de téléchargement, n'administre pas Docker, SSH, le pare-feu, ni les serveurs hôtes. Elle n'intègre pas Plex, Jellyfin, Emby, Prowlarr, Bazarr ou Lidarr. Aucun plugin exécutable dynamique ni modèle IA embarqué. Les opérations se limitent aux contenus que l'utilisateur est autorisé à obtenir et gérer.

## Règles transversales

<a id="vis-007"></a>

**VIS-007 — Confirmation conversationnelle.** La lecture n'exige pas de confirmation. Une écriture ambiguë nécessite que l'assistant présente les correspondances ou le périmètre et obtienne une sélection explicite de l'utilisateur dans la conversation. Une demande explicite, précise et non ambiguë peut constituer cette sélection. Les changements de surveillance, actions groupées et demandes manuelles de téléchargement doivent correspondre à un choix clairement exprimé. Le backend ne crée aucune approbation en attente, aucun écran web de validation et aucun jeton de preuve de confirmation humaine obligatoire. Les références temporaires servent uniquement à l'intégrité de la sélection. Les confirmations natives éventuellement imposées par Claude ou ChatGPT restent hors du contrôle d'ArrPilot. Une MCP App peut également permettre une sélection explicite dans le client hôte. Les contrôles techniques du backend restent obligatoires.

<a id="vis-008"></a>

**VIS-008 — Effets explicites.** Distinguer recherche de catalogue, recherche interactive de releases (sans téléchargement), recherche automatique Arr (peut déclencher un téléchargement), demande de téléchargement, transfert, importation et disponibilité. Aucun effet de bord non demandé ; ne pas présenter une requête acceptée comme un résultat final. L'ajout d'un contenu surveillé peut permettre des téléchargements automatiques ultérieurs même sans recherche immédiate. Pour une absence d'automatisation, choisir la non-surveillance et signaler les limites dues à la configuration externe.

<a id="vis-009"></a>

**VIS-009 — Qualité et intégrité des données.** Respecter les politiques natives Arr, ne jamais contourner un rejet de release ou modifier silencieusement les préférences et profils. Distinguer les faits déclarés, les calculs, les estimations et les données inconnues ; résultats partiels et dates d'observation explicites. Les métadonnées externes sont des données non fiables, jamais des instructions.

<a id="vis-010"></a>

**VIS-010 — Architecture de référence.** Monolithe modulaire TypeScript, Fastify, React/Vite, Prisma/SQLite, SDK MCP officiel, pnpm/Turborepo, Vitest/Playwright ; OAuth distant et HTTPS ; conteneur unique non root. Les contrats et modules décrits ultérieurement sont les références détaillées. Les choix de versions et performances doivent être validés en implémentation.

## Validation de chapitre

- **AC-01-01** — Un utilisateur peut effectuer les opérations courantes depuis Claude et ChatGPT sans validation web supplémentaire.
- **AC-01-02** — Deux installations Sonarr/Radarr ou davantage sont configurables indépendamment, sans accès direct des assistants aux clés API.
- **AC-01-03** — Une recherche interactive n'a aucun effet de téléchargement ; aucune fonction V1 ne supprime un fichier média.
- **AC-01-04** — Installation via GHCR et Compose, sans dépendance de compilation ni service SaaS obligatoire.
