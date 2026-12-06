# ArrPilot — Cahier des charges fonctionnel et technique

**Référence :** consolidation du cadrage validé le 6 décembre 2026  
**Version du référentiel :** 1.0 — cadrage, avant implémentation  
**Cible produit :** ArrPilot `1.0.0` (V1 stable)  
**Licence prévue :** MIT  
**Distribution :** Docker Compose, GitHub Container Registry, AMD64 et ARM64  
**Clients MCP :** Claude et ChatGPT  
**Langues :** français et anglais

## Résumé exécutif

ArrPilot doit permettre de gérer plusieurs instances Sonarr et Radarr depuis des assistants IA, à travers un serveur MCP distant unique et une interface web d'administration. Il respecte les règles natives de qualité, distingue les recherches consultatives des opérations à effet de bord, et ne crée aucune approbation web supplémentaire pour les actions demandées dans la conversation. Les fonctionnalités incluent également une médiathèque unifiée, un calendrier, les contenus manquants, les diagnostics, les téléchargements, les automatisations, la supervision et les sauvegardes. La sécurité, les droits par instance, OAuth, les tests et la distribution font partie de la V1.

Ce document contient **22 chapitres, 255 exigences identifiées et 89 groupes de critères d'acceptation**. Il consolide les décisions de conception, non une implémentation déjà réalisée. Les précisions de consolidation et les détails des chapitres 10 à 13 dont la formulation originale n'a pas été intégralement récupérée sont explicitement signalés dans l'annexe A et dans les chapitres concernés. Les exemples et objectifs chiffrés devront être vérifiés lors du développement.

Le document complet est dérivé des chapitres canoniques conservés dans `docs/specifications/` afin de faciliter leur exploitation par les agents IA. Les exigences possèdent des identifiants stables ; les véritables issues, PR et tests seront associés pendant le développement.

## Table des matières

1. [Vision, périmètre et principes produit](#chapitre-01)
2. [Utilisateurs, authentification et autorisations](#chapitre-02)
3. [Configuration et gestion des instances Arr](#chapitre-03)
4. [Recherche et gestion des films](#chapitre-04)
5. [Recherche et gestion des séries, saisons et épisodes](#chapitre-05)
6. [Surveillance des contenus et règles temporaires](#chapitre-06)
7. [Recherche interactive de releases et téléchargement explicite](#chapitre-07)
8. [Médiathèque, statistiques et préférences personnelles](#chapitre-08)
9. [Calendrier, sorties et notifications personnelles](#chapitre-09)
10. [Contenus manquants, priorités et recherches ciblées](#chapitre-10)
11. [Qualité, conformité et objectifs d'amélioration](#chapitre-11)
12. [Diagnostic intelligent, recommandations et incidents](#chapitre-12)
13. [File d'attente, téléchargements, importations et historique](#chapitre-13)
14. [Santé des services, supervision et sauvegardes](#chapitre-14)
15. [Intégration MCP, Claude et ChatGPT](#chapitre-15)
16. [Interface web, expérience utilisateur et design system](#chapitre-16)
17. [Sécurité, confidentialité et journalisation](#chapitre-17)
18. [Architecture technique et modèle de données](#chapitre-18)
19. [Extensibilité et adaptateurs Arr](#chapitre-19)
20. [Stratégie de tests, intégration continue et publication](#chapitre-20)
21. [Déploiement et exploitation en production](#chapitre-21)
22. [Documentation, roadmap et organisation du développement](#chapitre-22)

- [Annexe A — Arbitrages et points à confirmer](#annexe-a)
- [Annexe B — Paramètres de référence](#annexe-b)
- [Annexe C — Traçabilité](#annexe-c)

---

<a id="chapitre-01"></a>

## 01 — Vision, périmètre et principes produit

### Objet et utilisateurs

<a id="vis-001"></a>

**VIS-001 — Finalité.** ArrPilot est une application open source auto-hébergée qui centralise le pilotage, la consultation et la supervision de Sonarr et Radarr au moyen d'un serveur MCP unique, compatible officiellement avec Claude et ChatGPT. L'application web permet de configurer l'installation, consulter les données et administrer les fonctions propres à ArrPilot. Aucun moteur de génération IA n'est intégré ; l'intelligence conversationnelle appartient au client MCP. L'interface web ne doit pas être un préalable aux opérations quotidiennes initiées depuis l'assistant.

<a id="vis-002"></a>

**VIS-002 — Distribution.** Le code source sera public sur GitHub sous licence MIT, sans abonnement ArrPilot, publicité, télémétrie obligatoire ni service SaaS imposé. Le nom de travail ArrPilot sera vérifié avant création du dépôt. La distribution officielle repose sur une image OCI publique GHCR pour `linux/amd64` et `linux/arm64`, Docker Compose V2 et un volume de données persistant. L'utilisateur n'a pas besoin de compiler le projet.

<a id="vis-003"></a>

**VIS-003 — Localisation.** L'interface, les notifications, les MCP Apps et les guides utilisateurs sont disponibles en français et anglais. Les réponses conversationnelles s'adaptent à la langue de l'utilisateur ; noms d'outils et identifiants techniques restent en anglais. Fuseau horaire et formats d'affichage configurables.

### Périmètre obligatoire de la V1

<a id="vis-004"></a>

**VIS-004 — Fonctions.** Les 22 chapitres constituent le périmètre de la V1 stable : multi-instances Sonarr/Radarr ; recherche et ajout de films, collections, séries, saisons et épisodes ; surveillance présente et future ; sélection interactive de releases compatibles ; médiathèque unifiée et statistiques ; calendrier, contenus manquants, qualité, diagnostics, files d'attente et historique ; objectifs personnels, listes, suivi déclaratif de visionnage ; notifications, automatisations, incidents, supervision ; authentification, autorisation, audit, sauvegardes ; MCP Apps ; administration web responsive et distribution Docker. Les versions 0.x livrent progressivement ces fonctions sans redéfinir le périmètre stable.

<a id="vis-005"></a>

**VIS-005 — Sources de vérité.** Les instances Arr restent maîtres des métadonnées, profils, formats personnalisés, règles de surveillance, fichiers et opérations de téléchargement. ArrPilot conserve ses propres données, références, observations historiques et caches bornés ; il ne réplique pas durablement l'intégralité des bibliothèques. Il ne garantit pas la présence physique d'un fichier si l'API ne permet pas de la vérifier.

<a id="vis-006"></a>

**VIS-006 — Limites.** La V1 ne supprime ni les médias ni les fichiers multimédias, ne déplace ni ne modifie les fichiers directement, ne diffuse pas de flux vidéo, ne modifie pas les profils de qualité et formats personnalisés dans Arr, ne communique pas directement avec les indexeurs ou les clients de téléchargement, n'administre pas Docker, SSH, le pare-feu, ni les serveurs hôtes. Elle n'intègre pas Plex, Jellyfin, Emby, Prowlarr, Bazarr ou Lidarr. Aucun plugin exécutable dynamique ni modèle IA embarqué. Les opérations se limitent aux contenus que l'utilisateur est autorisé à obtenir et gérer.

### Règles transversales

<a id="vis-007"></a>

**VIS-007 — Confirmation conversationnelle.** La lecture n'exige pas de confirmation. Une écriture ambiguë nécessite que l'assistant présente les correspondances ou le périmètre et obtienne une sélection explicite de l'utilisateur dans la conversation. Une demande explicite, précise et non ambiguë peut constituer cette sélection. Les changements de surveillance, actions groupées et demandes manuelles de téléchargement doivent correspondre à un choix clairement exprimé. Le backend ne crée aucune approbation en attente, aucun écran web de validation et aucun jeton de preuve de confirmation humaine obligatoire. Les références temporaires servent uniquement à l'intégrité de la sélection. Les confirmations natives éventuellement imposées par Claude ou ChatGPT restent hors du contrôle d'ArrPilot. Une MCP App peut également permettre une sélection explicite dans le client hôte. Les contrôles techniques du backend restent obligatoires.

<a id="vis-008"></a>

**VIS-008 — Effets explicites.** Distinguer recherche de catalogue, recherche interactive de releases (sans téléchargement), recherche automatique Arr (peut déclencher un téléchargement), demande de téléchargement, transfert, importation et disponibilité. Aucun effet de bord non demandé ; ne pas présenter une requête acceptée comme un résultat final. L'ajout d'un contenu surveillé peut permettre des téléchargements automatiques ultérieurs même sans recherche immédiate. Pour une absence d'automatisation, choisir la non-surveillance et signaler les limites dues à la configuration externe.

<a id="vis-009"></a>

**VIS-009 — Qualité et intégrité des données.** Respecter les politiques natives Arr, ne jamais contourner un rejet de release ou modifier silencieusement les préférences et profils. Distinguer les faits déclarés, les calculs, les estimations et les données inconnues ; résultats partiels et dates d'observation explicites. Les métadonnées externes sont des données non fiables, jamais des instructions.

<a id="vis-010"></a>

**VIS-010 — Architecture de référence.** Monolithe modulaire TypeScript, Fastify, React/Vite, Prisma/SQLite, SDK MCP officiel, pnpm/Turborepo, Vitest/Playwright ; OAuth distant et HTTPS ; conteneur unique non root. Les contrats et modules décrits ultérieurement sont les références détaillées. Les choix de versions et performances doivent être validés en implémentation.

<a id="acceptance-01"></a>

### Validation de chapitre

- **AC-01-01** — Un utilisateur peut effectuer les opérations courantes depuis Claude et ChatGPT sans validation web supplémentaire.
- **AC-01-02** — Deux installations Sonarr/Radarr ou davantage sont configurables indépendamment, sans accès direct des assistants aux clés API.
- **AC-01-03** — Une recherche interactive n'a aucun effet de téléchargement ; aucune fonction V1 ne supprime un fichier média.
- **AC-01-04** — Installation via GHCR et Compose, sans dépendance de compilation ni service SaaS obligatoire.

---

<a id="chapitre-02"></a>

## 02 — Utilisateurs, authentification et autorisations

### Comptes et rôles

<a id="auth-001"></a>

**AUTH-001 — Comptes.** Multi-utilisateurs dès la V1. Comptes créés ou invités par un administrateur ; aucun formulaire public d'inscription. Identité par email unique normalisé ; état actif/désactivé, préférences, sessions et moyens d'authentification propres à chaque utilisateur. Le premier administrateur est créé par un assistant d'initialisation protégé par un jeton local à usage unique (chapitre 21). Aucun identifiant par défaut ; bootstrap public définitivement désactivé après création. Impossible de désactiver ou supprimer le dernier administrateur actif sans transfert valide de responsabilité. Récupération par CLI locale documentée.

<a id="auth-002"></a>

**AUTH-002 — Rôles.** Administrateur : configuration web, comptes, instances et droits, supervision et exploitation ; utilisateur : consultation et opérations métier autorisées ; observateur : lecture seule, sans recherche interactive de releases par défaut ; rôles personnalisés par permissions métier. Les opérations administratives de configuration ne sont jamais accessibles via MCP, même pour un administrateur. Les outils de supervision internes autorisés restent consultatifs.

<a id="auth-003"></a>

**AUTH-003 — Instance et scope.** Chaque utilisateur possède un niveau par instance : aucun accès, lecture, écriture (avec lecture). Les permissions effectives sont l'intersection du rôle, des permissions sur l'instance et, pour MCP, des scopes du grant OAuth. Les instances non autorisées sont invisibles dans listes, statistiques, diagnostics, caches, exports, notifications, références temporaires et résultats agrégés. L'identifiant d'une ressource ne prouve jamais un droit. Contrôle côté serveur à chaque opération et à chaque exécution planifiée ; invalidation immédiate après révocation.

| Permission | Observateur (défaut) | Utilisateur (défaut) | Administrateur |
|---|---|---|---|
| Bibliothèque, calendrier, statistiques | Lecture | Lecture | Lecture |
| Catalogue de médias | Lecture si autorisée | Oui | Oui |
| Ajout, surveillance, grab | Non | Selon droits instance | Selon droits instance |
| Recherche interactive de releases | Non | Selon droits | Selon droits |
| Diagnostics, queue, historique | Lecture autorisée | Lecture autorisée | Lecture autorisée |
| Paramètres d'installation | Non | Non | Web/CLI uniquement |
| Préférences et listes personnelles | Selon rôle | Oui | Oui |

### Authentification web

<a id="auth-004"></a>

**AUTH-004 — Identifiants.** Email/mot de passe, Argon2id, longueur 12–128 caractères, phrases de passe permises sans règles arbitraires de composition ni rotation forcée. TOTP et WebAuthn/passkeys (clés matérielles incluses), codes de récupération à usage unique hachés. MFA obligatoire par défaut pour administrateurs, facultative autres ; politique configurable tous/facultative/admin. Authentification récente pour opérations sensibles, ajout/retrait des moyens MFA et changement de mot de passe. Impossible de retirer un moyen si cela viole la politique. Pas de SMS, SSO Google/Microsoft, LDAP ou OIDC externe en V1.

<a id="auth-005"></a>

**AUTH-005 — Sessions.** Cookies HttpOnly, Secure en production, SameSite Lax par défaut ; rotation à la connexion, inactivité 24 h, option prolongée max 30 jours. Liste des sessions, déconnexion individuelle ou globale, révocation immédiate. Protection CSRF, validation d'origine, aucune donnée de session dans localStorage. Désactivation du compte bloque sessions, grants et automatisations. Les réinitialisations sensibles révoquent les accès concernés.

<a id="auth-006"></a>
**AUTH-006 — Invitations et récupération.** Invitation valide 48 h, lien à usage unique ; réinitialisation 30 min, jetons aléatoires hachés et invalidés après utilisation ; SMTP facultatif, possibilité de transmettre une invitation de façon sûre par l'administrateur. Réponses neutres contre l'énumération d'emails. 5 échecs de connexion sur 15 min puis limitation configurable ; 3 réinitialisations par heure et compte, protection combinant IP et identité. CLI de secours protégée par l'accès hôte, pas d'accès MCP.

### Authentification MCP

<a id="auth-007"></a>

**AUTH-007 — OAuth intégré.** OAuth 2.1, Authorization Code avec PKCE S256, métadonnées d'autorisation et de ressource protégée, DCR et CIMD selon clients ; bibliothèque éprouvée, redirections strictes, validation d'audience, émetteur, expiration, scopes, codes à usage unique, protection contre rejeu et SSRF lors de la découverte. HTTPS public. L'utilisateur voit et consent aux scopes du client ; ceux-ci ne dépassent jamais ses droits. Un client inconnu n'est pas assimilé à Claude ou ChatGPT sans preuve.

<a id="auth-008"></a>

**AUTH-008 — Durées et révocation.** Access token 15 min, refresh token 90 jours glissants, rotation et détection de réutilisation ; stockage des jetons opaques sous forme hachée lorsque possible, jamais de jeton réutilisable en clair. Grant par utilisateur/client, liste et révocation indépendantes depuis le web. En cas de rejeu, révoquer la famille concernée et notifier. Le contrôle de révocation est effectué côté serveur même si les tokens ont encore une date de validité future. Aucun transfert des jetons MCP aux instances Arr.

<a id="auth-009"></a>

**AUTH-009 — Scopes.** Catalogue initial : `library:read`, `calendar:read`, `statistics:read`, `media:search`, `media:add`, `monitoring:write`, `releases:search`, `downloads:read`, `downloads:write`, `health:read`, `history:read`, `diagnostics:read`. Compléter avec les permissions nécessaires aux fonctions personnelles et automatisations sans élargir silencieusement un grant existant ; séparer lecture/écriture et exiger un consentement pour un élargissement. Le mapping outil/scope/permission/instance est documenté et testé. Aucun scope ne donne accès aux secrets ou à l'administration via MCP.

<a id="auth-010"></a>

**AUTH-010 — Données protégées.** Mots de passe et codes hachés ; secrets TOTP, clés API et autres secrets réutilisables chiffrés AES-256-GCM avec clé externe. Les journaux d'audit identifient l'acteur, le client et le résultat ; les lectures simples peuvent être journalisées selon configuration. Aucun secret, mot de passe ou jeton dans le navigateur, les réponses MCP ou les logs (sauf matériel strictement nécessaire à la cérémonie d'authentification elle-même, délivré par un canal prévu).

<a id="acceptance-02"></a>

### Validation de chapitre

- **AC-02-01** — Tester création initiale concurrente, impossibilité de retirer le dernier administrateur, invitation/réinitialisation expirée et récupération CLI.
- **AC-02-02** — Tester MFA, WebAuthn, cookies, CSRF, rotation des sessions et révocation immédiate.
- **AC-02-03** — Tester les permutations rôle/instance/scope, y compris agrégats, caches, exports, SSE, automatisations, accès par identifiant et révocation pendant une opération.
- **AC-02-04** — Valider les connexions OAuth réelles Claude et ChatGPT, DCR/CIMD, PKCE invalide, audience erronée, refresh rejoué et compte désactivé.

---

<a id="chapitre-03"></a>

## 03 — Configuration et gestion des instances Arr

<a id="arr-001"></a>

**ARR-001 — Multi-instances.** Nombre non plafonné fonctionnellement d'instances Sonarr et Radarr ; chaque instance a un identifiant stable, type, nom, description, couleur, URL de base avec sous-chemin éventuel, secret API chiffré, état, timeout, configuration TLS et indication de défaut. L'administrateur peut créer, tester, modifier, désactiver, supprimer la configuration et invalider le cache depuis le web. Supprimer une instance ArrPilot ne supprime aucun média ni paramètre dans Arr. Aucune administration d'instance via MCP.

<a id="arr-002"></a>

**ARR-002 — Assistant.** Quatre étapes : connexion, test, paramètres métier par défaut, activation. Tester DNS/connectivité HTTP, authentification, version et capacités, profils, formats, dossiers racines, tags et disponibilité des références. Une configuration invalide peut rester en brouillon mais n'est pas utilisable en écriture. Afficher des erreurs précises sans secrets. Après une modification critique, tester à nouveau ; ne pas remplacer silencieusement un profil ou dossier disparu.

<a id="arr-003"></a>

**ARR-003 — Configuration Sonarr.** Profil de qualité, dossier racine, mode de surveillance, recherche après ajout, dossiers par saison, type de série standard/anime/daily, tags ; réglages de futures saisons lorsque supportés. Préférences distinctes pour anime possibles.

<a id="arr-004"></a>

**ARR-004 — Configuration Radarr.** Profil de qualité, dossier racine, disponibilité minimale, surveillance, recherche après ajout et tags. Lecture des profils et formats natifs ; aucune modification de leur définition. Les valeurs sont référencées par identifiant natif et validées à l'exécution.

<a id="arr-005"></a>

**ARR-005 — Résolution de destination.** Priorité : instance explicitement demandée > préférence utilisateur > défaut installation > seule instance accessible > demander une sélection. Une instance explicitement demandée inaccessible, non autorisée ou incompatible ne déclenche aucun fallback automatique. Pour les paramètres métier : valeur explicite > préférence utilisateur > défaut instance ; si aucune valeur valide, retourner une erreur de configuration exploitable. Les défauts ne peuvent pas excéder les permissions.

<a id="arr-006"></a>

**ARR-006 — Identité et doublons.** Identifier films par TMDB, séries par TVDB, avec IMDb lorsque disponible. Empêcher les doublons dans une même instance, autoriser une seconde version dans une autre instance après choix explicite. Afficher les présences dans les autres instances autorisées uniquement. Un identifiant numérique natif doit toujours être associé à son instance.

<a id="arr-007"></a>

**ARR-007 — Connexions.** HTTP interne Docker/LAN selon configuration, HTTPS validé par défaut, CA personnalisée et exception explicite par instance pour certificat autosigné, authentification HTTP additionnelle facultative si nécessaire. Clé API dans l'en-tête, pas dans les logs/URL ; pas d'URL arbitraire issue de MCP. Préserver le sous-chemin. Restrictions SSRF : chapitre 17. Les instances n'ont pas besoin d'être exposées publiquement. Distinguer localhost du conteneur et réseau hôte.

<a id="arr-008"></a>

**ARR-008 — Détection et résilience.** Vérification périodique 60 s, backoff et isolation des erreurs par instance. Détecter version et capacités, distinguer accessible, dégradé, authentification invalide, incompatible, configuration invalide, maintenance, désactivé, brouillon et inconnu. Retenter automatiquement les lectures uniquement par défaut ; toute écriture dont l'issue est incertaine doit être réconciliée avant répétition. Une panne ne bloque pas les autres instances.

<a id="arr-009"></a>

**ARR-009 — Cache.** Version/capacités 1 h ; profils/formats/dossiers/tags 5 min ; bibliothèque/statistiques/espace disque consultatif 60 s ; santé 30 s ; file instantanée récente ou actualisation ; releases fraîches pour la sélection, session temporaire. Pas de duplication persistante du catalogue. Cache mémoire borné, invalidation immédiate après écriture ou changement de droits, données périmées explicitement signalées ; configuration invalidée ne doit pas être utilisée pour une écriture.

<a id="arr-010"></a>

**ARR-010 — Outils et administration.** Fonctions MCP consultatives à couvrir : `list_instances`, `get_instance_details`, profils, dossiers racines, formats personnalisés, tags, capacités, santé et espace disque (`get_instance_health` et équivalents). Le catalogue final peut regrouper les fonctions selon chapitre 15, sans en perdre. Page web avec onglets connexion/défauts/profils/permissions/santé/historique ; clé masquée et remplaçable. Les permissions filtrent aussi la découverte des capacités.

<a id="acceptance-03"></a>

### Validation de chapitre

- **AC-03-01** — Configurer deux Sonarr et deux Radarr, avec profils, chemins et préférences distincts ; tester une URL avec sous-chemin et une instance HTTPS privée.
- **AC-03-02** — Refuser une clé invalide et un profil disparu ; tester l'ordre exact des défauts et absence de fallback non demandé.
- **AC-03-03** — Empêcher un doublon dans la même instance, signaler une présence ailleurs sans dévoiler d'instance interdite.
- **AC-03-04** — Simuler panne, timeout, version inconnue, révocation, DNS/SSRF et redémarrage ; autres services disponibles.

---

<a id="chapitre-04"></a>

## 04 — Recherche et gestion des films

<a id="mov-001"></a>

**MOV-001 — Catalogue.** Rechercher par titre français/original/partiel, année, IMDb ou TMDB, variantes et plusieurs films ; une description indirecte peut être interprétée par l'assistant puis résolue via le catalogue. Source : recherche Radarr (`movie/lookup` et variantes supportées), sans clé TMDB supplémentaire obligatoire. Les métadonnées locales sont utilisées si disponibles. Ne pas confondre langue du titre/synopsis et langue du fichier.

<a id="mov-002"></a>

**MOV-002 — Résultats.** Afficher titre, titre original, année, affiche si disponible, synopsis court (500 caractères par défaut), genres, durée, note et provenance, identifiants externes, collection, disponibilité et présence/qualité dans les instances autorisées. Tri de pertinence : titre exact + année, titre exact, titre alternatif, correspondance partielle, autres résultats. Pagination 10 par défaut, 30 max, session de recherche 30 minutes. Ne pas inventer les données absentes.

<a id="mov-003"></a>

**MOV-003 — Sélection et préparation.** En cas de titre ambigu, présenter les résultats et obtenir le choix dans la conversation. Une sélection précise peut suffire sans nouvelle question. Préparer l'ajout avec instance, profil, dossier, disponibilité minimale, surveillance, tags et mode de recherche résolus selon ARR-005. La prévisualisation est consultative et ne crée pas de demande d'approbation ; le serveur contrôle à nouveau paramètres, droits, identifiants et doublons à l'exécution.

<a id="mov-004"></a>

**MOV-004 — Modes d'ajout.** Recherche automatique après ajout (selon défaut configurable ou choix explicite) ; recherche manuelle ultérieure sans recherche initiale ; surveillance seule ; ajout non surveillé. L'ajout d'un film surveillé sans recherche initiale n'interdit pas les recherches automatiques futures d'Arr. Pour empêcher celles-ci choisir non surveillé. La disponibilité minimale est gérée par Radarr et ne garantit pas une release présente. Un film futur peut être enregistré avec règles adaptées.

<a id="mov-005"></a>

**MOV-005 — Doublons et existants.** Dans la même instance, retourner l'état existant plutôt que réajouter. Présenter présence réelle rapportée, fichier, profil, qualité, surveillance et autres versions autorisées ; aucune modification implicite du profil ou de la surveillance d'un film existant. Une seconde version (HD/4K par exemple) peut être ajoutée dans une autre instance explicitement choisie.

<a id="mov-006"></a>

**MOV-006 — Collections.** Permettre de consulter les sagas/collections et les films connus, choisir tout ou certains titres, distinguer films déjà présents, futurs et absents. Surveillance des futurs films d'une collection uniquement si explicitement demandée et réellement supportée par Radarr. Ne pas assimiler l'ajout des films connus à cette surveillance. Signaler les métadonnées de collection incomplètes ; pas de scraping obligatoire d'un catalogue externe.

<a id="mov-007"></a>

**MOV-007 — Groupes.** Ajout groupé configurable, maximum initial 50 films/opération. Prévisualiser le périmètre et les défauts ; exécution indépendante par film avec statut succès, déjà présent, refusé, erreur ou issue inconnue. Pas de transaction fictive entre instances. Réconcilier une écriture après timeout, ne pas répéter automatiquement si l'état est ambigu. Les quotas, permissions et limites s'appliquent à chaque contenu.

<a id="mov-008"></a>

**MOV-008 — Résultats d'écriture.** Distinguer film ajouté, recherche demandée, commande acceptée, téléchargement observé, importation, disponibilité ; ne jamais annoncer un téléchargement sans preuve. Exposer les détails de fichier (qualité, score, langues, taille etc.) uniquement selon les données disponibles ; pas d'accès aux fichiers physiques. Aucune suppression de film/fichier.

<a id="mov-009"></a>

**MOV-009 — Surface MCP.** Couvrir `search_movies`, `get_movie_details`, `get_movie_library_status`, `get_movie_collections`, `get_collection_movies`, `prepare_movie_addition`, `add_movie`, `add_movies`, `set_movie_monitoring`, `set_collection_monitoring`, `get_movie_file_details`, `get_movie_availability` (noms de travail rationalisables). Adapter les routes `movie/lookup`, `movie`, `collection`, `moviefile`, `qualityprofile`, `rootfolder`, `command` à la version testée. Les routes citées sont des candidats techniques à vérifier, pas une garantie de support.

<a id="acceptance-04"></a>

### Validation de chapitre

- **AC-04-01** — Recherche homonymes, titre traduit et année ; sélection du bon TMDB, session expirée sans substitution.
- **AC-04-02** — Ajout avec défauts, profil invalide, film futur, doublon et copie 4K explicitement choisie.
- **AC-04-03** — Ajout groupé avec panne partielle et reprise sûre ; distinction demande/commande/import.
- **AC-04-04** — Vérifier les quatre modes de surveillance/recherche et l'absence de changement implicite de profil.

---

<a id="chapitre-05"></a>

## 05 — Recherche et gestion des séries, saisons et épisodes

<a id="ser-001"></a>

**SER-001 — Catalogue.** Recherche de titres français/originaux/partiels, année et identifiants TVDB/IMDb lorsque supportés. Source Sonarr, sans compte TVDB supplémentaire obligatoire. Résultats : titres, année, affiche, synopsis court, genres, statut de série, saisons connues, prochain épisode si disponible, identité TVDB, présence dans les instances autorisées. Pagination 10/30, recherche 30 min. Afficher les données manquantes comme inconnues.

<a id="ser-002"></a>

**SER-002 — Sélection des saisons.** Avant ajout lorsque nécessaire, consulter la liste des saisons et épisodes disponibles. Modes : toutes, première, dernière, N dernières, numéros précis, épisodes individuels, futures uniquement, aucune surveillance. Les saisons spéciales (S00) sont exclues par défaut et activables. Les « N dernières » sont résolues en numéros concrets au moment de l'ajout, pas une fenêtre glissante qui désactive d'anciennes saisons. Présenter les saisons sélectionnées et la règle pour les futures. Ne pas inventer une saison non référencée.

<a id="ser-003"></a>

**SER-003 — Futures saisons.** Politique indépendante des saisons existantes, activée par défaut lorsque supportée et compatible avec la demande. Une demande « uniquement ces saisons, aucune future » désactive les futures. Un ajout totalement non surveillé n'active pas de surveillance future implicite. Vérifier les interactions de Sonarr entre surveillance série/saison/épisode et futures saisons ; signaler une limite de version plutôt que surveiller un périmètre plus large.

<a id="ser-004"></a>

**SER-004 — Type et paramètres.** Standard/anime/daily ; détection si disponible, choix utilisateur prioritaire. Préférences spécifiques anime (instance, profil, dossier, tags) ; dossiers par saison, profil, dossier racine, tags et recherche selon ARR-005. Ne pas modifier les profils natifs.

<a id="ser-005"></a>

**SER-005 — Modes de recherche.** Ajouter et rechercher automatiquement le périmètre autorisé, lancer ultérieurement une recherche ciblée, surveiller uniquement, ou enregistrer sans surveillance. Distinguer monitoring et recherche. Éviter même une surveillance transitoire des épisodes non demandés ; si l'API ne permet pas un ajout atomique suffisamment sûr, bloquer ou proposer une alternative explicitement choisie. Une recherche interactive seule ne déclenche pas de téléchargement.

<a id="ser-006"></a>

**SER-006 — Série existante.** Afficher les saisons/épisodes suivis et disponibles, permettre l'ajout progressif de saisons ou épisodes sans modifier les autres. Une opération additive (« aussi ») ne remplace pas les sélections antérieures ; une demande exclusive (« uniquement ») est explicitement distinguée. Préserver le statut des fichiers et opérations en cours. Ne pas réactiver silencieusement toute la série si un épisode seulement est demandé.

<a id="ser-007"></a>

**SER-007 — Ajout groupé.** Maximum initial configurable 20 séries/opération ; présenter sélection par série, instance, saisons, futures, profil et recherche. Résultats indépendants ; chaque série reçoit un statut distinct (ajoutée, existante, erreur, inconnu). Idempotence et réconciliation après timeout. Vérifier la disponibilité des métadonnées au moment de l'exécution.

<a id="ser-008"></a>

**SER-008 — Consultation.** Fiches série/saison/épisode : statut, dates connues, surveillance configurée/effective, complétude, présence de fichier, qualité, caractéristiques et scores si disponibles. Séries terminées, futures et en cours prises en charge. Distinction épisodes diffusés/à venir/date inconnue et saisons complètes ou partiellement disponibles.

<a id="ser-009"></a>

**SER-009 — Surface MCP.** `search_series`, `get_series_details`, `get_series_library_status`, `list_seasons`, `list_episodes`, `get_episode_details`, `prepare_series_addition`, `add_series`, `add_multiple_series`, `set_series_monitoring`, `set_season_monitoring`, `set_episode_monitoring`, `get_series_availability`, `get_episode_file_details`. Rationalisation possible par opérations paramétrées. Vérifier le contrat réel Sonarr (ajout, surveillance, recherche ciblée et futurs épisodes) dans la matrice de compatibilité.

<a id="acceptance-05"></a>

### Validation de chapitre

- **AC-05-01** — Ajouter deux dernières saisons en excluant S00, conserver leur sélection après arrivée d'une nouvelle saison.
- **AC-05-02** — Tester choix uniquement futures, épisode individuel, saison spéciale, série anime et absence de surveillance.
- **AC-05-03** — Sur série existante, modifier une seule saison sans activer les autres ; vérifier les données après l'opération.
- **AC-05-04** — Simuler doublon, résultat de recherche expiré, version ne supportant pas une option et lot partiellement échoué.

---

<a id="chapitre-06"></a>

## 06 — Surveillance des contenus et règles temporaires

<a id="mon-001"></a>

**MON-001 — États et portée.** Surveillance film, collection, série, saison, épisode, futures saisons/films et groupes, selon capacités. Distinguer drapeau configuré et surveillance effective (ex. épisode suivi mais série globalement désactivée). L'interface et MCP indiquent les deux et expliquent pourquoi la surveillance effective est inactive. Ne pas réactiver implicitement d'autres contenus.

<a id="mon-002"></a>

**MON-002 — Modes.** Tous, manquants uniquement, existants pour améliorations, futurs, pilote, saison courante, N récentes, personnalisée, hors spéciaux, aucune ; les modes réellement disponibles dépendent du type de média et de l'adaptateur. Différencier action additive et remplacement ; afficher le périmètre concret avant un changement important. Ne pas lancer une recherche immédiate sauf demande distincte. La modification n'interrompt pas les téléchargements en cours ni ne supprime les fichiers. Ne pas désactiver automatiquement les médias complets : la surveillance peut servir aux améliorations.

<a id="mon-003"></a>

**MON-003 — Groupes.** Maximum initial 100 contenus par modification groupée, configurable. Prévisualisation du nombre d'éléments par instance, exclusions, surveillance avant/après, futures et effets ; demander confirmation conversationnelle si nécessaire. Revalider droits et état, signaler les conflits ; exécution indépendante par contenu, résultats détaillés.

<a id="mon-004"></a>

**MON-004 — Automatisations persistantes.** Autoriser activation, pause ou restauration d'une surveillance à une date, pendant une durée, jusqu'à complétude ou jusqu'à qualité cible. Enregistrer créateur, instance, référence, état initial, conditions, échéance, action finale, historique, statut et résultat. Vérification des échéances toutes les minutes, conditions toutes les 15 minutes par défaut, configurables. Utiliser le planificateur commun SQLite, verrou par règle et reprise après redémarrage. Pas de script arbitraire ni de recherche additionnelle implicite.

<a id="mon-005"></a>

**MON-005 — Sécurité des règles.** Une règle ne possède pas de droits supplémentaires à son créateur ; vérifier compte, accès et scope d'autorisation applicable à chaque exécution. Suspendre si droit révoqué, instance supprimée/désactivée, profil/configuration invalide ou modification externe conflictuelle ; ne pas écraser une décision plus récente. Respecter maintenances, quotas, reprises progressives, historique et audit. Les règles sont explicitement créées/modifiées/annulées ; une recommandation ne crée jamais une règle sans accord.

<a id="mon-006"></a>

**MON-006 — Historique et annulation.** Auditer avant/après, acteur, canal, date, instance et résultat. Permettre l'annulation d'un changement de surveillance dans une fenêtre initiale de 30 jours si le contexte n'a pas changé, avec choix explicite et nouveaux contrôles. Une annulation ne peut pas annuler un téléchargement déjà initié. Ne jamais prétendre qu'un changement externe est réversible s'il ne peut être vérifié.

<a id="mon-007"></a>

**MON-007 — Tableau de bord.** Présenter contenus suivis et non suivis, surveillance effective, règles en cours/terminées/suspendues et recommandations (séries incomplètes, futures saisons non suivies, etc.). Recommandations consultatives, filtrées par permission et préférences.

<a id="mon-008"></a>

**MON-008 — Surface MCP.** `get_monitoring_status`, `get_monitoring_summary`, `prepare_monitoring_change`, `set_movie_monitoring`, `set_series_monitoring`, `set_season_monitoring`, `set_episode_monitoring`, `set_future_monitoring`, `bulk_set_monitoring`, `create_monitoring_rule`, `list_monitoring_rules`, `update_monitoring_rule`, `cancel_monitoring_rule`, `get_monitoring_history`, `undo_monitoring_change`, `get_monitoring_recommendations`. Regrouper sans perdre les fonctions ni les distinctions d'effets.

<a id="acceptance-06"></a>

### Validation de chapitre

- **AC-06-01** — Vérifier effective/configurée avec série désactivée, additif/exclusif et absence de recherche implicite.
- **AC-06-02** — Horloge simulée : règle temporaire, condition complétude/qualité, arrêt/redémarrage, règle suspendue après conflit ou révocation.
- **AC-06-03** — Annulation valide, refus après conflit ou expiration, aucun effet sur fichiers ou téléchargements.
- **AC-06-04** — Groupe avec plusieurs instances et droits distincts, résultat partiel et audit.

---

<a id="chapitre-07"></a>

## 07 — Recherche interactive de releases et téléchargement explicite

<a id="rel-001"></a>

**REL-001 — Types d'opération.** Trois opérations séparées : recherche interactive consultative ; recherche automatique native Arr pouvant lancer un téléchargement ; demande de téléchargement d'une release précise. En cas d'ambiguïté rester en lecture seule. La recherche interactive seule n'ajoute pas, ne modifie pas la surveillance et ne déclenche pas de téléchargement. Une recherche sur contenu non surveillé est possible si supportée, sans modifier la surveillance.

<a id="rel-002"></a>

**REL-002 — Périmètres.** Film, épisode, saison, série, plusieurs contenus, manquants et améliorations ; vérifier la portée exacte des packs. Un pack de saison ou série ne doit pas être proposé comme un seul épisode sans signaler les contenus supplémentaires. Aucun téléchargement groupé implicite. Utiliser exclusivement les API Arr prévues, jamais un indexeur ou client directement.

<a id="rel-003"></a>

**REL-003 — Résultats.** Afficher nom de release, qualité, résolution, source, codec vidéo/audio, langues, HDR, taille, groupe, indexeur, protocole, date/âge, score de formats personnalisés, formats reconnus, motifs de rejet, correspondance film/épisodes/saison et périmètre du pack, selon données disponibles. Distinguer métadonnées déduites du titre et caractéristiques réellement vérifiées d'un fichier importé. Ordre natif Arr par défaut ; filtres et tris modifient seulement la présentation. Afficher par défaut les résultats compatibles et le nombre de rejets ; vue des rejetés et raisons traduites avec texte original si disponible.

<a id="rel-004"></a>

**REL-004 — Respect des règles.** Respecter le profil, cutoff, améliorations, disponibilité, scores et rejets natifs. Ne pas reclasser arbitrairement une release rejetée comme compatible. Aucun outil ne contourne les restrictions ni ne modifie les profils. Expliquer les règles et, si nécessaire, inviter l'utilisateur à modifier directement son service Arr. Comparaison avec le fichier existant : différences connues de qualité/taille/langues/score ; avertir qu'une amélioration native peut remplacer le fichier existant.

<a id="rel-005"></a>

**REL-005 — Sélection sécurisée.** Références de résultats liées à l'utilisateur, l'instance, le média et la session de recherche ; TTL 15 minutes. Pagination 10 par défaut, 30 max. Résultats non conservés durablement ; si expiration, refaire la recherche et identifier précisément la même release avant toute action, sans substitution silencieuse. Les références ne sont pas des autorisations, les droits et la compatibilité sont revérifiés avant le grab. Aucun paramètre ne permet de fournir une URL de téléchargement arbitraire. Confirmation conversationnelle ou sélection explicite dans une MCP App, sans workflow d'approbation web.

<a id="rel-006"></a>

**REL-006 — Exécution.** Avant demande de grab, vérifier portée exacte, droit d'écriture, instance, session, résultat, absence de rejet et éventuel doublon dans la file/historique. Une release rejetée est bloquée, même si l'utilisateur insiste. Distinguer accepté, mis en file, transfert observé, terminé côté client, importation, fichier disponible, échec et résultat inconnu. Une demande acceptée par Arr ne garantit ni transfert ni importation. Réconcilier les écritures ambiguës, protéger contre les doubles appels.

<a id="rel-007"></a>

**REL-007 — Limites.** Deux recherches interactives simultanées par utilisateur, trois par instance, timeout initial 90 s, groupe interactif de 10 contenus max configurable. Mutualiser les recherches identiques compatibles avec les permissions ; annuler une opération en attente lorsque possible. Limites globales et planificateur coordonnés. Résultats partiels indiquant instances/éléments en échec ; aucun résultat n'équivaut pas à échec réseau. Le cache de présentation n'autorise jamais une écriture fondée sur une ancienne compatibilité.

<a id="rel-008"></a>

**REL-008 — Outils métier à couvrir.** `search_movie_releases`, `search_episode_releases`, `search_season_releases`, `search_series_releases`, `get_release_details`, `filter_release_results`, `compare_releases`, `compare_release_with_existing_file`, `get_release_rejections`, `refresh_release_search`, `prepare_release_download`, `grab_release`, `grab_multiple_releases`, `trigger_movie_search`, `trigger_episode_search`, `trigger_season_search`, `trigger_series_search`, `get_search_status`. Les contrats finaux pourront regrouper ces fonctions ; un outil de lecture ne doit jamais être converti en outil de grab implicite.

<a id="acceptance-07"></a>

### Validation de chapitre

- **AC-07-01** — Recherche interactive via MCP : aucun grab et aucun changement de surveillance dans l'instance de test.
- **AC-07-02** — Release rejetée, référence expirée, autre utilisateur/instance, pack plus large, doublon : refus ou choix explicite approprié.
- **AC-07-03** — Comparer score et qualité natifs, motifs de rejet et données inconnues ; aucune modification de profil.
- **AC-07-04** — Simuler timeout après envoi, résultat partiel, quotas et annulation ; pas de double téléchargement involontaire.

---

<a id="chapitre-08"></a>

## 08 — Médiathèque, statistiques et préférences personnelles

<a id="lib-001"></a>

**LIB-001 — Vue unifiée.** Distinguer médias enregistrés, fichiers déclarés disponibles, médias surveillés, manquants et futurs. Vue unifiée par identité TMDB/TVDB, avec détail par instance et version. Une copie HD et une copie 4K ne sont pas deux œuvres dans un compteur unique, mais restent deux exemplaires. Les résultats incluent la date d'observation, les sources et les échecs partiels. La présence d'un fichier est celle déclarée par Arr, pas une vérification physique indépendante.

<a id="lib-002"></a>

**LIB-002 — Recherche locale.** Séparer recherche de bibliothèque et recherche de catalogue. Filtres combinables : titre, année, genre, note, durée, réalisateur/distribution si disponibles, langue, codecs, canaux, HDR, taille, date ajout/import, surveillance, disponibilité, qualité cible, tags, statut de série, saisons/épisodes, complétude, instance. Pagination par curseur 20 par défaut, 100 max ; détail à la demande. Tri et agrégation côté serveur ; filtres respectant les droits.

<a id="lib-003"></a>

**LIB-003 — Fiches.** Film, série, saison et épisode : métadonnées, identifiants, statut, surveillance, qualité/profil, fichiers et versions, scores/formats, langues, dates, progression, manquants et historique pertinent. Comparer les versions et détecter doublons sans suggérer une suppression automatique. Les métadonnées inconnues ne sont pas fabriquées. Export CSV/JSON filtré, sans secrets ni URL privées inutiles, protégé contre injections de formules.

<a id="lib-004"></a>
**LIB-004 — Statistiques.** Comptages films/séries/saisons/épisodes/fichiers, disponibles/manquants, distributions par genre/année/résolution/source/codecs/langues/HDR/formats/durée, stockage, activité récente et qualité. Agrégats historiques quotidiens conservés 24 mois, aucune reconstitution fictive avant installation. Distinction date d'ajout, sortie et importation. Dédupliquer les instances partageant le même volume si relation connue ; sinon montrer les valeurs par instance et préciser que hardlinks et volumes partagés peuvent empêcher un total fiable.

<a id="lib-005"></a>

**LIB-005 — Préférences et recommandations.** Genres aimés/exclus, note minimale, préférence séries terminées et autres préférences explicites stockées par utilisateur et modifiables depuis web ou MCP autorisé. ArrPilot fournit des candidats locaux et informations de présence dans la bibliothèque, l'assistant formule des recommandations ; aucun LLM embarqué. Une suggestion externe n'est pas déclarée disponible sans vérification. Pas d'ajout automatique à la bibliothèque.

<a id="lib-006"></a>

**LIB-006 — Listes.** Listes personnelles, favoris, à voir et listes personnalisées avec médias présents ou pas encore enregistrés, références externes, ordre et métadonnées utiles. Privées par défaut ; partage facultatif contrôlé. Retirer un élément ou supprimer une liste ne supprime ni média ni fichier dans Arr. Le partage ne permet pas d'accéder à une instance interdite. Export et édition explicite.

<a id="lib-007"></a>

**LIB-007 — Visionnage.** Déclaratif et propre à chaque utilisateur : inconnu, à regarder, en cours, vu, abandonné, à revoir ; suivi film, série, saison, épisode et prochain épisode non vu. Aucun accès Plex/Jellyfin/Emby en V1, aucune déduction d'un visionnage depuis une importation ou téléchargement. Mettre à jour uniquement sur demande explicite ; afficher progression et statut indépendamment de la présence du fichier.

<a id="lib-008"></a>

**LIB-008 — Tableau de bord.** Statistiques de bibliothèque, ajouts/importations récents, stockage et doublons, listes et séries en cours, disponibilité et qualité. Widgets personnalisables (chapitre 16), API efficace pour grandes bibliothèques. Données de cache 60 s ; historique des agrégats persistant, catalogue source non répliqué.

<a id="lib-009"></a>

**LIB-009 — Surface MCP.** `get_library_summary`, `search_library`, `list_library_movies`, `list_library_series`, `get_library_statistics`, `get_library_growth`, `get_library_storage`, `get_recently_added`, `get_recently_imported`, `get_media_versions`, `get_library_duplicates`, `get_recommendation_candidates`, `get_media_preferences`, `update_media_preferences`, `list_personal_lists`, `create_personal_list`, `update_personal_list`, `delete_personal_list`, `add_to_personal_list`, `remove_from_personal_list`, `set_watch_status`, `get_watch_progress`, `get_next_unwatched_episode`, `export_library`. Regroupement possible sans réduire le périmètre.

<a id="acceptance-08"></a>

### Validation de chapitre

- **AC-08-01** — Bibliothèque multi-instances avec doublons et fichiers manquants : vérifier les comptages uniques et exemplaires, filtres, pagination et export.
- **AC-08-02** — Volume partagé non déterminé : aucun total trompeur ; agrégats sans valeurs préinstallation.
- **AC-08-03** — Vérifier confidentialité des listes, partage sans élargissement des droits, progression indépendante par utilisateur et retrait sans suppression Arr.
- **AC-08-04** — Test de charge 10 000 films / 50 000 épisodes, panne partielle, permissions révoquées et données de fichier inconnues.

---

<a id="chapitre-09"></a>

## 09 — Calendrier, sorties et notifications personnelles

<a id="cal-001"></a>

**CAL-001 — Événements.** Calendrier unifié : Sonarr épisodes, débuts de séries/saisons et finales ; Radarr sorties cinéma, numériques et physiques lorsque disponibles, disponibilité estimée seulement si donnée ; règles ArrPilot de reprise/expiration. Dédupliquer même contenu/type d'événement à travers instances autorisées, conserver les détails par instance. Ne pas confondre sortie annoncée, diffusée, disponibilité commerciale et fichier importé. Dates inconnues affichées comme telles.

<a id="cal-002"></a>

**CAL-002 — Consultation.** Jour, demain, semaine, mois, plage personnalisée, série/instance, vue agenda. Filtres type de média/instance/surveillance/type d'événement/genre/disponibilité/nouvelles saisons/finales/favoris/listes/visionnage. Par défaut contenus surveillés, préférence utilisateur mémorisée. Modes bibliothèque, en cours, favoris, listes, nouvelles saisons et films attendus. Épisode : titre, saison/numéro, date/heure, chaîne si connue, suivi/fichier, première/finale. Film : dates distinctes et état du fichier. Inclure les nouvelles saisons non surveillées, possibilité de les suivre après choix explicite. Finale diffusée ≠ saison complète en fichiers. Spéciaux selon préférence.

<a id="cal-003"></a>

**CAL-003 — États.** Annoncé, à venir, diffusé, cinéma, numérique, attente, téléchargement, importation, disponible, inconnu. Utiliser les informations de disponibilité du service et les observations réelles ; aucun délai de release inventé. Statistiques des événements à venir et changements de date.

<a id="cal-004"></a>

**CAL-004 — Temps.** Horodatages UTC, présentation selon fuseau utilisateur ou défaut installation ; début de semaine lundi par défaut, date seule pour un événement sans heure connue, DST testé. Identifiants stables pour événements iCal. Conserver un état minimal des dates observées afin de détecter les changements sans inventer d'historique.

<a id="cal-005"></a>

**CAL-005 — Notifications.** Centre interne, email SMTP facultatif, webhooks génériques sortants et consultation MCP dès V1. Événements : épisode diffusé, fichier disponible, nouvelle saison, finale, saison complète, sortie numérique, film disponible, modification de date, saison non suivie et expiration de règle. Préférences par utilisateur, instance, événement, canal, mode individuel/quotidien/hebdomadaire/aucun ; heure et fuseau configurables. Digests à la demande et programmés. Pas de promesse de push spontané dans une conversation Claude/ChatGPT inactive. Discord/Telegram/Slack/ntfy/Gotify et push natif ultérieurement.

<a id="cal-006"></a>

**CAL-006 — iCal.** Export ponctuel `.ics` et abonnement URL privée, plusieurs abonnements personnalisés avec filtres et horizons 30/90/180/365 jours. Jeton aléatoire secret haché, révocable/régénérable, expiration configurable. URL complète secret visible via web uniquement, jamais dans les réponses MCP ni les logs. Contrôler à chaque requête les droits actuels et l'état du compte/abonnement. Flux strictement lecture seule ; les calendriers tiers peuvent conserver d'anciennes données et leur actualisation dépend du client. Pas de connexion directe Google/Microsoft en V1.

<a id="cal-007"></a>

**CAL-007 — Collecte.** Réutiliser planificateur et cache : cache calendrier 5 min, contrôle changements de dates toutes les heures, nouveaux fichiers toutes les 5 min, horizon initial 365 jours, historique de changements 12 mois. Déduplication persistante et reprise, synchronisation manuelle autorisée ; notifications Arr entrantes facultatives avec polling de secours. Résultats partiels et données périmées signalés. Les notifications ne doivent pas divulguer des droits révoqués.

<a id="cal-008"></a>

**CAL-008 — Surface MCP.** `get_calendar`, `get_upcoming_movies`, `get_upcoming_episodes`, `get_upcoming_seasons`, `get_season_schedule`, `get_movie_release_dates`, `get_season_finales`, `get_completed_seasons`, `get_recent_releases`, `get_calendar_changes`, `get_unmonitored_upcoming_media`, `get_calendar_statistics`, `get_personal_calendar`, `get_notifications`, `mark_notifications_as_read`, `get_notification_preferences`, `update_notification_preferences`, `get_daily_digest`, `get_weekly_digest`, `list_calendar_subscriptions`, `create_calendar_subscription`, `revoke_calendar_subscription`. Les créations d'abonnements via MCP ne renvoient jamais le jeton secret ; récupération sécurisée dans le web.

<a id="acceptance-09"></a>

### Validation de chapitre

- **AC-09-01** — Horloge simulée, UTC et DST, date seule, changement de date, déduplication et saison finale vs complète.
- **AC-09-02** — Vérifier filtres, droits et résultats partiels ; révocation iCal et impossibilité de fuite du jeton.
- **AC-09-03** — Notifications dédupliquées après redémarrage, digest et échec SMTP sans perte du centre interne.
- **AC-09-04** — Pas d'envoi réel aux destinataires personnels durant les tests.

---

<a id="chapitre-10"></a>

## 10 — Contenus manquants, priorités et recherches ciblées

<a id="mis-001"></a>

**MIS-001 — Définition.** Distinguer les contenus enregistrés mais sans fichier déclaré, ceux effectivement surveillés et éligibles, ceux non surveillés, les sorties à venir, les dates inconnues, les transferts/importations en cours et les fichiers présents sous la qualité cible. Le dernier cas relève de l'amélioration de qualité, pas de l'absence de fichier. Un média non enregistré est un manque de collection ou de liste, pas nécessairement un manque signalé par Arr. Le comptage actionnable exclut par défaut les contenus futurs, non surveillés ou déjà en cours ; les autres restent consultables séparément.

<a id="mis-002"></a>

**MIS-002 — Éligibilité.** Pour un épisode, tenir compte de la date de diffusion, des spéciaux et du monitoring effectif. Pour un film, utiliser le seuil de disponibilité minimale de Radarr et les dates connues sans prétendre qu'une release existe. Distinguer une information confirmée, probable, possible ou inconnue selon la provenance des observations. Une panne API ne prouve pas l'absence du contenu. Distinguer absence déclarée d'un fichier et absence physique non vérifiée.

<a id="mis-003"></a>

**MIS-003 — Complétude multi-instances.** Afficher manquants par instance et par œuvre ; une copie présente dans Radarr HD ne satisfait pas automatiquement un objectif 4K. Pour une saison, comparer épisodes connus et diffusés, épisodes surveillés et fichiers ; afficher numérateur et dénominateur, dates inconnues et épisodes futurs séparément. Identifier séries terminées incomplètes, collections incomplètes, saisons partiellement disponibles et trous au milieu d'une saison. Ne pas supposer que les métadonnées de collection sont exhaustives.

<a id="mis-004"></a>

**MIS-004 — Tableau et filtres.** Vue web/MCP par film, série, saison et épisode, instance, durée d'attente, année, genre, statut, surveillance, priorité, qualité cible, présence d'un téléchargement et cause identifiée. Trier par ancienneté, priorité, date de sortie, complétude, dernières tentatives ou difficulté observable. Afficher l'âge depuis l'éligibilité connue ou la première observation ; ne pas assimiler date d'ajout et date de disparition du fichier. Permettre l'exploration des éléments exclus, non surveillés et à venir.

<a id="mis-005"></a>

**MIS-005 — Priorités et exclusions.** Priorité personnelle et possibilité d'ignorer ou différer un contenu dans ArrPilot, avec durée/échéance et raison facultative. Cela ne modifie pas la surveillance dans Arr ni les préférences d'un autre utilisateur. Les exclusions sont visibles et réversibles ; les règles globales, si administratives, restent explicitement distinctes. Les suggestions de priorité sont consultatives et ne créent pas de recherche ou automatisation.

<a id="mis-006"></a>

**MIS-006 — Recherches manuelles.** Proposer une recherche interactive, un diagnostic ou une recherche automatique Arr ciblée en distinguant leurs effets. L'utilisateur choisit les éléments ou un ensemble explicitement délimité. Maximum initial 50 contenus par recherche groupée de manquants ; limite de 10 pour une opération de recherche interactive de releases (REL-007) toujours applicable. Afficher ceux déjà en file, devenus disponibles, non surveillés ou incompatibles et ne pas modifier silencieusement leur monitoring. Aucun contournement des profils, des quotas ou des droits.

<a id="mis-007"></a>

**MIS-007 — Recherches planifiées.** Automatisations explicitement autorisées et désactivées par défaut en l'absence de règle utilisateur. Périmètre et filtres, fréquence, priorité, limites, créateur, état et prochaine exécution persistés. Valeurs initiales : 10 contenus par exécution, délai minimal 24 h par contenu, maximum 50/jour, concurrence 1 par instance pour les recherches planifiées ; plafonds configurables et soumis aux limites générales. Suspendre en maintenance, si droits révoqués, instance indisponible ou configuration incohérente. Éviter les recherches redondantes avec commandes déjà actives, téléchargements ou importations. Arrêter lorsque le fichier est présent ; backoff et reprises progressives. Pas de relance aveugle d'une commande dont le résultat est inconnu.

<a id="mis-008"></a>

**MIS-008 — Historique et statistiques.** Enregistrer tentatives effectuées par ArrPilot, date, déclencheur, périmètre, réponse de commande et observations ultérieures ; distinguer historique natif Arr et historique propre, qui peut être incomplet. Aucun résultat de recherche enregistré comme certitude universelle. Historique des tentatives 12 mois, statistiques agrégées 24 mois ; tendances, anciens manquants, résolutions et délais, sans reconstituer le passé avant installation. Notifications selon préférences, notamment nouvelle disponibilité et objectifs atteints.

<a id="mis-009"></a>

**MIS-009 — Surface MCP.** Exposer synthèse et liste filtrée des films/épisodes manquants, détail et ancienneté, séries/collections incomplètes, priorités/exclusions, préparation et lancement de recherche ciblée/groupée, historique des tentatives, statistiques et règles planifiées. Noms de travail possibles : `get_missing_media`, `get_missing_summary`, `get_incomplete_seasons`, `get_missing_search_history`, `set_media_priority`, `set_missing_exclusion`, `trigger_missing_search`, `create_missing_search_rule`. Rattacher les écritures aux scopes appropriés et à la confirmation conversationnelle.

<a id="acceptance-10"></a>

### Validation de chapitre

- **AC-10-01** — Tester film futur, épisode diffusé, spécial, date inconnue, non-surveillance effective, transfert en cours et qualité insuffisante.
- **AC-10-02** — Compter correctement deux copies dans des instances distinctes ; vérifier complétude d'une saison en cours et série terminée.
- **AC-10-03** — Rechercher explicitement un lot, dédupliquer les commandes, appliquer délais/plafonds et ne pas écraser les profils.
- **AC-10-04** — Simuler reprise de règle, révocation, échec partiel et importation ; vérifier historique et statistiques sans données fictives.

> Note de consolidation : les catégories, degrés de certitude, plafonds de recherche et rétentions sont retrouvés dans les décisions du cadrage. La terminologie fine des états et les noms MCP ci-dessus sont normalisés pour cohérence avec les autres chapitres ; la liste originale mot à mot n'est pas disponible intégralement.

---

<a id="chapitre-11"></a>

## 11 — Qualité, conformité et objectifs d'amélioration

<a id="qua-001"></a>

**QUA-001 — Source de vérité.** Analyser, expliquer et comparer les profils de qualité et formats personnalisés configurés dans Sonarr/Radarr, sans créer un moteur concurrent de décision de téléchargement. Respecter les qualités autorisées, ordre/groupes, cible/cutoff, autorisation d'améliorations, score minimum et cible de score, selon données et sémantique de la version. Aucun outil web/MCP ne modifie les définitions des profils ou formats dans Arr. Ne pas assimiler « résolution plus élevée » à « meilleure selon le profil ».

<a id="qua-002"></a>

**QUA-002 — Dimensions.** Qualité native, résolution, source (WEB-DL, BluRay, etc.), codecs vidéo/audio, canaux, langues, sous-titres lorsque déclarés, HDR, débit, taille, score et formats personnalisés, profil, cible et possibilités d'amélioration. Distinguer qualité annoncée d'une release, caractéristiques déduites et fichier réellement importé. Pas d'analyse physique (ffprobe, accès filesystem distant) en V1. Données absentes = inconnues ; aucune affirmation sur une langue ou un format non observé.

<a id="qua-003"></a>

**QUA-003 — Conformité.** Fournir des états explicites et éventuellement combinables : cible atteinte, acceptable mais améliorable, non conforme, score insuffisant, cible de score non atteinte, améliorations désactivées, non surveillé, indéterminé. Distinguer conformité du fichier, atteinte de la cible et possibilité effective d'amélioration (monitoring, upgrades, disponibilité des informations). Si plusieurs axes se contredisent, expliquer les axes plutôt qu'inventer un score universel. Calculer à partir des informations natives lorsque possible ; sinon conserver l'incertitude. Afficher la raison, profil appliqué, observation et source.

<a id="qua-004"></a>

**QUA-004 — Comparaison et recherche.** Comparer fichier existant et releases compatibles, profils et versions multi-instances ; détailler différences de qualité, score, formats, langues, taille et incertitudes. Rechercher des améliorations via les outils REL et commandes Arr autorisées ; une recherche interactive seule ne déclenche jamais un grab. Aucun bypass des rejets, aucun remplacement forcé ni suppression de fichiers. Avertir qu'une amélioration native peut remplacer une version existante. Les résultats rejetés restent consultables avec motif.

<a id="qua-005"></a>

**QUA-005 — Tableau de bord.** Nombre/proportion de films et épisodes à la cible, sous-cibles, améliorables, non conformes, non surveillés et indéterminés ; répartition par instance, profil, qualité, score, codecs, langues, source et HDR si connus. Filtres, tri, pagination, détails et exports protégés. Distinguer œuvres uniques et exemplaires par instance. Présenter les dénominateurs et l'étendue observée ; exclure ou identifier les inconnus dans les pourcentages. Historique agrégé quotidien et évolution des objectifs ; pas de passé inventé. Historiser les profils seulement pour expliquer les changements observés.

<a id="qua-006"></a>

**QUA-006 — Objectifs personnels.** Permettre des objectifs de complétude ou de qualité associés à une liste, série, film, collection, instance ou groupe explicitement sélectionné. Conserver créateur, référence, état, critères, progression et échéance éventuelle ; un objectif personnel n'est pas une modification de profil Arr. Évaluer par planificateur et notifier les résultats selon préférences. L'objectif ne déclenche aucune action d'écriture tant qu'une règle explicitement autorisée n'est pas créée.

<a id="qua-007"></a>

**QUA-007 — Améliorations planifiées.** Autoriser des règles ciblées de recherche d'amélioration, selon les critères natifs et les droits en vigueur. Reprendre le planificateur, quotas, délais minimaux, vérification des commandes/téléchargements en cours, backoff et maintenance. Les limites générales du chapitre 7 et celles des recherches planifiées du chapitre 10 bornent le comportement ; les valeurs propres à la qualité qui ne sont pas confirmées dans le cadrage récupérable seront fixées avant implémentation sans élargir les effets. Suspendre si cible atteinte, droits révoqués ou conflit ; aucune modification de profil pour atteindre l'objectif.

<a id="qua-008"></a>

**QUA-008 — Surface MCP.** Outils consultatifs de synthèse qualité, distribution, profils/formats, conformité d'un média, listes de contenus améliorables, comparaison des versions et des releases, analyse des scores, diagnostics et progression d'objectifs. Écritures explicitement séparées pour objectifs et règles de recherche, sous permissions. Noms de travail : `get_quality_summary`, `get_quality_statistics`, `get_media_quality_status`, `get_upgrade_candidates`, `compare_media_quality`, `explain_quality_profile`, `get_quality_goals`, `create_quality_goal`, `create_quality_upgrade_rule`. Le catalogue final couvre les fonctions sans dupliquer les outils existants.

<a id="acceptance-11"></a>

### Validation de chapitre

- **AC-11-01** — Tester cutoff atteint ou non, qualités groupées, score minimum/cible, upgrades désactivés et média non surveillé.
- **AC-11-02** — Comparer une release de résolution supérieure mais rejetée par le profil ; aucune possibilité de forcer le grab.
- **AC-11-03** — Afficher audio/langue/HDR inconnus et stats sans faux dénominateur ; préserver l'isolation des instances.
- **AC-11-04** — Tester objectif atteint, modification externe du profil, planificateur et révocation ; aucune modification de définition de profil.

> Note de consolidation : le modèle de conformité et les dimensions d'analyse ont été retrouvés dans le cadrage. La granularité exacte des seuils propres aux recherches d'amélioration et les noms de certains outils ne sont pas intégralement récupérables ; les règles transversales validées priment, et ces paramètres devront être vérifiés avant codage.

---

<a id="chapitre-12"></a>

## 12 — Diagnostic intelligent, recommandations et incidents

<a id="dia-001"></a>

**DIA-001 — Finalité.** Expliquer pourquoi un contenu manque, une release est rejetée, une amélioration ne se produit pas, une commande échoue, un téléchargement stagne ou une importation est bloquée. ArrPilot rassemble les faits, applique des règles déterministes et fournit des éléments explicables ; Claude/ChatGPT peuvent reformuler. Aucun LLM local, aucune garantie de trouver une cause si les services ne la remontent pas.

<a id="dia-002"></a>

**DIA-002 — Niveaux de diagnostic.** Diagnostic rapide (état, surveillance, dates, profil, file, santé et erreurs accessibles), approfondi (corrélation avec historique, configurations et observations supplémentaires) et interactif (recherche de releases consultative sur demande explicite, analyse des motifs). Périmètres : film, épisode, saison, série, téléchargement, instance et synthèse multi-instances. Les diagnostics rapides et approfondis planifiés de santé restent sans effet de téléchargement. Respecter les quotas et isoler les instances non disponibles.

<a id="dia-003"></a>

**DIA-003 — Structure d'un constat.** Identifiant de règle, ressource/instance, catégorie, gravité, état, constat, source et date d'observation, éléments de preuve, niveau de certitude, conséquences, recommandation et limites. Normalisation proposée : information, avertissement, erreur, critique ; fait remonté, dérivé, probable/possible ou inconnu. Ne pas présenter une hypothèse comme certaine. Conserver le motif natif utile, traduit sans en modifier le sens, sans secret. Plusieurs causes peuvent coexister ; distinguer cause primaire et symptômes si preuve suffisante.

<a id="dia-004"></a>

**DIA-004 — Catalogue de règles.** Examiner disponibilité/date de sortie, surveillance globale/effective, épisode non suivi, fichier existant, qualité et formats/score, taille, profils et dossiers racines, indexeurs et clients signalés par Arr, absence de résultat compatible, rejet natif, commandes et téléchargements en cours, importation, stockage, droits, version et connectivité. Règles communes ou spécifiques à l'adaptateur ; pas d'interrogation directe d'un indexeur/client ni d'accès aux fichiers. Un résultat vide ne signifie pas que le média n'existe nulle part. Les observations obsolètes et sources inaccessibles sont indiquées.

<a id="dia-005"></a>

**DIA-005 — Recommandations et corrections.** Proposer des actions hiérarchisées et expliquer leurs conséquences. Actions autorisées : consultation, recherche interactive, lancement ciblé d'une recherche automatique si explicitement demandé, modification de surveillance dans les limites MON, et autres outils métier déjà autorisés. Ne jamais corriger automatiquement les profils, clés, indexeurs, clients de téléchargement ou stockage ni supprimer un fichier. Ne pas réessayer une écriture ambiguë ; la confirmation éventuelle est conversationnelle, pas un écran web. Les actions non supportées sont décrites comme interventions manuelles dans le service d'origine, pas exécutées.

<a id="dia-006"></a>

**DIA-006 — Incidents.** Centre d'incidents commun avec supervision : créer, regrouper/dédupliquer les problèmes récurrents sur une même instance/ressource/règle, conserver première/dernière observation, gravité, historique, statut et résolution observée. Ne pas multiplier les alertes identiques à chaque polling. Distinguer acquittement humain et résolution technique, et rouvrir si le problème revient. États de travail à normaliser dans les contrats : ouvert, acquitté/en traitement, résolu ; maintenance ou suspension si applicable. Respecter les droits sur les instances et le caractère administratif des actions de configuration.

<a id="dia-007"></a>

**DIA-007 — Rapports et collecte.** Rapports rapides, approfondis et synthèses périodiques ; accès web et MCP selon permissions. Réutiliser cache, planificateur et circuit breaker, diagnostics techniques rapides toutes les heures, approfondis toutes les 24 h par défaut (chapitre 14). Les diagnostics à la demande peuvent actualiser les observations dans les limites autorisées. Incidents et historique 12 mois par défaut ; statistiques 24 mois lorsqu'agrégées. Notifications de création, évolution importante et résolution, dédupliquées, configurables. Pas de données historiques prétendument complètes avant installation.

<a id="dia-008"></a>

**DIA-008 — Extensibilité et outils.** Règles typées et testées par adaptateur (`DiagnosticRule`, capacités requises, sortie normalisée). Surface MCP : diagnostiquer média/instance/téléchargement, expliquer les rejets, lister constats et incidents, consulter détail/historique, produire rapport et recommandations. `diagnose_media`, `diagnose_instance` et `get_release_rejections` sont des noms de travail ; le catalogue final regroupe les fonctions. Ne pas exposer de traces internes, URL sensibles ou clés ; données externes échappées et considérées non fiables.

<a id="acceptance-12"></a>

### Validation de chapitre

- **AC-12-01** — Simuler épisode non surveillé, film futur, profil restrictif, score insuffisant, indexeur indisponible, importation bloquée, stockage faible et panne partielle.
- **AC-12-02** — Vérifier que les faits et hypothèses sont séparés ; absence de résultat n'est pas une preuve d'absence universelle.
- **AC-12-03** — Créer puis dédupliquer un incident, acquitter sans prétendre résoudre, détecter récupération et récidive ; contrôler les notifications et droits.
- **AC-12-04** — Un diagnostic ne déclenche aucune recherche automatique ou téléchargement sans choix explicite ; test de masquage de secrets dans les erreurs externes.

> Note de consolidation : les textes intégraux de la partie 12 ne sont pas disponibles dans le contexte récupéré. Les niveaux de diagnostic, règles, recommandations, incidents, historique et séparation des effets sont confirmés par les chapitres connexes validés. Les libellés exacts des gravités/états, champs de rapport et noms détaillés des outils constituent une normalisation à confirmer, non une retranscription mot à mot.

---

<a id="chapitre-13"></a>

## 13 — File d'attente, téléchargements, importations et historique

<a id="dwl-001"></a>

**DWL-001 — Consultation.** Agréger la file des téléchargements visible dans Sonarr/Radarr, avec vue par instance et vue unifiée, sans connexion directe au client de téléchargement. Identifier film/série/épisode/pack, release, instance, état, qualité, date de demande, taille/taille restante, progression, protocole, client et messages natifs si disponibles. Filtres par instance, média, état, erreur, qualité, date ; pagination et tri. Éviter le double comptage des transferts observés dans plusieurs instances lorsque leur identité commune est vérifiable ; sinon présenter séparément et signaler l'incertitude.

<a id="dwl-002"></a>

**DWL-002 — Cycle de vie.** Distinguer commande de recherche, demande de grab acceptée, attente/file, transfert observé, transfert terminé, importation en attente/en cours, disponible (fichier déclaré), échec, bloqué et état inconnu. Une disparition de la file ne prouve ni succès ni échec ; rechercher les événements d'historique et l'état du fichier. Une commande Arr terminée ne garantit pas une release trouvée. États normalisés sans perdre le message natif utile.

<a id="dwl-003"></a>

**DWL-003 — Progression et estimations.** Utiliser les valeurs natives lorsqu'elles existent ; calculer le pourcentage à partir de la taille restante et totale seulement si cohérentes. Vitesse/ETA déclarées ou estimées à partir de plusieurs observations datées, en distinguant la provenance ; si données insuffisantes, indiquer inconnu. Aucun temps de fin inventé. Gérer transferts en attente, en pause signalée ou sans progression, packs et tailles manquantes. La file doit être actualisée ou indiquer la fraîcheur, avec SSE mutualisé pour les utilisateurs web autorisés et actualisation MCP à la demande.

<a id="dwl-004"></a>

**DWL-004 — Détection des blocages.** Seuil initial de stagnation 2 h (chapitre 14), configurable ; ne pas confondre attente normale, pause connue, limitation ou absence de données avec un transfert réellement bloqué. Expliquer messages d'erreur, client/indexeur signalé, espace disque, importation, permissions/dossiers lorsqu'observés. Utiliser moteur de diagnostic et centre d'incidents pour proposer des actions. Les messages Arr restent la source de vérité ; cause non confirmée indiquée comme hypothèse.

<a id="dwl-005"></a>

**DWL-005 — Historique.** Consulter historique natif Arr et historique propre d'ArrPilot (commandes/recherches, demandes, observations, importations, échecs et modifications). Filtres date, type d'événement, média, instance, qualité et résultat ; provenance, identifiant stable de l'événement et date. Relier demande, commande, transfert, importation et fichier lorsque les identifiants le permettent. Éviter les rapprochements incertains par simple égalité de titre. Distinguer historique exhaustif connu et fenêtre partielle de collecte ; pas de reconstruction inventée avant installation.

<a id="dwl-006"></a>

**DWL-006 — Statistiques.** Vue synthétique transferts actifs/en attente/en échec, importations, volumes déclarés, durées et taux de réussite observés, historique des erreurs et activité par instance/période. Les estimations de vitesse et délais sont présentées comme telles. Agrégats historiques selon politique générale 24 mois, événements techniques/incidents selon chapitres 14/17 ; la rétention fine spécifique des observations de téléchargement est à préciser dans le contrat de données. Le cache ne doit jamais servir à confirmer un état d'écriture non vérifié.

<a id="dwl-007"></a>

**DWL-007 — Actions.** V1 : consultation, diagnostic, recherche interactive ou commande de recherche ciblée, demande de grab conforme et explicitement sélectionnée (chapitre 7), suivi des commandes et opérations. Les commandes de gestion directe du client (pause/reprise globale, suppression de transfert, suppression de données ou fichiers, blocage automatique) ne sont pas ajoutées au périmètre sans validation explicite. Aucun accès direct au client ; pas de suppression de média. L'état « en pause » peut être lu, indépendamment de la capacité à le modifier. Les actions potentiellement destructrices ne doivent pas être déduites d'une demande de diagnostic.

<a id="dwl-008"></a>

**DWL-008 — Notifications et cohérence.** Notifier sur demande/configuration les changements importants : transfert démarré, terminé/échoué, importation et disponibilité, stagnation ou résolution. Dédupliquer les observations, utiliser événements Arr si configurés et polling de secours, respecter maintenance et droits. Fréquence d'observation détaillée à établir selon la charge et les capacités, distincte du TTL de la file. Les commandes ne sont pas rejouées après timeout sans réconciliation. Aucun événement de téléchargement n'implique par lui-même une autorisation d'écriture.

<a id="dwl-009"></a>

**DWL-009 — Surface MCP.** `get_download_queue`, `get_history`, consultation du détail d'un transfert et de son historique, recherches/commandes et état (`get_search_status`), importations, statistiques et diagnostics ; regroupement possible. Les opérations de lecture restent consultatives et les actions métier utilisent les outils déjà validés. Les résultats incluent warnings, source et horodatage.

<a id="acceptance-13"></a>

### Validation de chapitre

- **AC-13-01** — Simuler file multi-instances, packs, progression, taille inconnue, pause, importation échouée, transfert disparu et fichier disponible.
- **AC-13-02** — Vérifier calcul de progression et ETA inconnue quand nécessaire, stagnation de 2 h, non-duplication, notifications et suivi après redémarrage.
- **AC-13-03** — Tester historique partiel, source des événements, droits et absence d'accès direct au client.
- **AC-13-04** — Simuler timeout après grab ; aucun double transfert, aucun effacement de fichier ou action de pause non validée.

> Note de consolidation : les textes intégraux de la partie 13 n'ont pas été retrouvés. Consultation, états, blocages, historique, suivi des commandes et statistiques sont étayés par les autres chapitres validés. Fréquence d'observation, rétention spécifique et éventuelles actions sur la file via Arr restent à confirmer ; les exclusions de la V1 et la politique conservatrice priment. Ne pas implémenter d'action destructrice sur cette base.

---

<a id="chapitre-14"></a>

## 14 — Santé des services, supervision et sauvegardes

<a id="hlt-001"></a>

**HLT-001 — Périmètre et états.** Supervision directe Sonarr, Radarr, HTTP, MCP, OAuth, SQLite, cache, planificateur, notifications et sauvegardes ; indirecte des indexeurs, clients et volumes via Arr. Aucun agent sur les hôtes Arr. États : opérationnel, dégradé, inaccessible, authentification invalide, incompatible, configuration incomplète, maintenance, désactivé, brouillon, inconnu. Un statut API opérationnel ne masque pas un indexeur en panne. Tableau de bord global et par instance, données partielles/horodatage.

<a id="hlt-002"></a>

**HLT-002 — Collecte.** Fréquences configurables et mutualisées : connectivité/authentification/latence/alertes santé 60 s ; stockage et profils 5 min ; version 1 h ; mises à jour 24 h ; diagnostic rapide 1 h ; approfondi 24 h. Distinguer fréquence de collecte et cache consultatif (chap. 18). Mesures moyenne, médiane, p95, min/max et taux d'erreur ; appels ordinaires distincts des recherches longues. Seuils initiaux endpoints légers : <200 ms excellent, 200–500 normal, 500 ms–2 s ralentissement, 2–5 s dégradé, >5 s avertissement important, timeout échec ; configurables par instance.

<a id="hlt-003"></a>

**HLT-003 — Disponibilité et incidents.** Historique 24 h/7 j/30 j/12 mois, nombre/durée cumulée/moyenne/max des interruptions et dernière interruption. Définir la disponibilité comme observée pendant les intervalles couverts, distinguer dégradations, maintenance, périodes inconnues lorsque ArrPilot est arrêté ou incapable d'observer ; préciser la couverture et ne pas compter l'inconnu comme disponible. Détection progressive : premier échec retest, deuxième potentiel, troisième consécutif incident ; backoff, rétablissement vérifié ; erreurs explicites d'authentification/TLS signalables immédiatement. Seuils et temporisations configurables.
<a id="hlt-004"></a>

**HLT-004 — Versions et compatibilité.** Version installée, API, branche stable/bêta/dev si connue, mise à jour vérifiable, notes officielles, date de contrôle, version compatible. Ne pas recommander une bêta à la branche stable. Matrice officiellement supporté (testé), compatible partiel, limité, non testé, incompatible ; utiliser uniquement capacités établies. Détection et notification de mises à jour, pas de mise à jour/redémarrage automatique Arr, Docker ou ArrPilot. Aucun socket Docker. Documenter versions supportées par release.

<a id="hlt-005"></a>

**HLT-005 — Maintenances.** Fenêtres administratives ponctuelles/récurrentes, dates, durée, instances, suspension éventuelle des recherches planifiées et silence des alertes attendues ; collecte de santé maintenue. À la fin : vérification connectivité/auth/version/capacités/profils/stockage/santé, reprise progressive des tâches sans rafale, incident si panne persistante. Aucune modification MCP des maintenances ou seuils ; consultation autorisée.

<a id="hlt-006"></a>

**HLT-006 — Supervision ArrPilot.** Uptime du processus, mémoire, taille SQLite, état HTTP/MCP/OAuth/cache/notifications/scheduler/sauvegardes. Statistiques MCP par outil, utilisateur, client OAuth et période, erreurs, refus, latences ; identification client uniquement si fiable, sinon inconnu. Aucun enregistrement des conversations. Planificateur : identifiant, dernière/prochaine exécution, durée, état, erreur, verrous, reprise. SQLite : accessibilité, intégrité, requêtes lentes, espace volume, schéma/migrations, WAL, sauvegardes et rétention ; pas d'administration de l'hôte.

<a id="hlt-007"></a>

**HLT-007 — Sauvegardes natives.** Archives cohérentes SQLite à chaud, pas de simple copie du fichier ouvert. Inclure comptes, configuration, permissions, secrets chiffrés, préférences/listes/visionnage/objectifs, règles, statistiques et audit. Exclure fichiers média, bases Arr, clé principale en clair. Sauvegardes automatiques quotidiennes 03 h (fuseau installation), rétention 7 quotidiennes, 4 hebdomadaires, 6 mensuelles (configurable), manuelles web/CLI et avant migration. Destination distincte, permissions restrictives, vérification d'intégrité et alerte sur échec. Conserver séparément les clés historiques nécessaires ; recommander copie hors serveur. Chiffrement d'archive activable et recommandé (SEC-012).

<a id="hlt-008"></a>

**HLT-008 — Restauration.** Administrateur web avec procédure contrôlée ou CLI locale hors ligne ; aucune restauration MCP. Valider archive, intégrité, version, compatibilité du schéma et disponibilité des clés ; sauvegarder l'état actuel si possible. Suspendre les écritures et automatisations, restaurer, invalider sessions/grants OAuth et autres accès restaurés qui pourraient réactiver des autorisations révoquées (notamment abonnements privés et tokens d'invitation à vérifier), vérifier règles avant réactivation. Documenter restauration et migration serveur ; ne pas promettre un rollback binaire compatible avec un schéma plus récent.

<a id="hlt-009"></a>

**HLT-009 — Alertes.** Défauts initiaux : 3 échecs consécutifs ; latence >2 s ; disque <10 % avertissement/<5 % critique ; sauvegarde absente >48 h si activée ; SQLite inaccessible immédiatement ; job bloqué selon timeout ; téléchargement stagnant 2 h ; erreurs MCP >10 %/15 min avec minimum d'observations ; sécurité selon politique ; mises à jour quotidiennes. Configurable globalement/par instance. Événements indisponibilité/rétablissement, API/TLS, performance, disque, mises à jour/incompatibilité, sauvegarde/base/job/notifications, maintenance et incidents. Administrateurs par défaut, autres utilisateurs selon droit et préférences. Rapports quotidiens/hebdomadaires ou à la demande, réutiliser centre d'incidents et système de notifications.

<a id="hlt-010"></a>

**HLT-010 — Intégrations externes.** `/health/live` processus, `/health/ready` disponibilité locale, `/health/details` authentifié, `/metrics` protégé et désactivable, `/api/system/status` administration (aligner avec API versionnée). Healthcheck Docker, exemple Prometheus et dashboard Grafana en V1 ; OpenTelemetry/Zabbix ultérieurs. Métriques exemplaires : `arrpilot_instance_up`, `arrpilot_instance_response_seconds`, `arrpilot_instance_errors_total`, `arrpilot_mcp_requests_total`, `arrpilot_mcp_request_duration_seconds`, `arrpilot_mcp_auth_failures_total`, `arrpilot_download_queue_size`, `arrpilot_missing_movies`, `arrpilot_missing_episodes`, `arrpilot_disk_free_bytes`, `arrpilot_scheduler_jobs_failed_total`, `arrpilot_database_size_bytes`, `arrpilot_backup_last_success_timestamp_seconds`, `arrpilot_incidents_open`. Cardinalité bornée, pas de titre/nom/email/secret/release en label. Aucune dépendance Prometheus/Grafana. ArrPilot arrêté ne peut pas notifier sa propre panne ; supervision externe recommandée.

<a id="hlt-011"></a>

**HLT-011 — Rétention.** Mesures détaillées 7 j ; agrégats horaires 90 j ; quotidiens 24 mois ; indisponibilités et versions 12 mois ; jobs 90 j ; historique sauvegardes/incidents 12 mois ; statistiques MCP agrégées 24 mois ; logs techniques 30 j (distinct de rotation Docker). Purge automatique configurable ; pas de croissance illimitée. Audit sécurité selon chapitre 17.

<a id="hlt-012"></a>

**HLT-012 — Mode dégradé et surface MCP.** Une panne Arr n'empêche pas les autres services ou l'administration ; SMTP/webhook défaillant n'empêche pas notifications internes ; scheduler indisponible n'empêche pas opérations manuelles ; DB/authentication en panne bloque les opérations dépendantes en mode fail-closed. Outils consultatifs : `get_system_health`, `get_instance_health`, `get_instance_uptime`, `get_instance_performance`, `get_service_versions`, `get_available_updates`, `get_version_compatibility`, `get_maintenance_windows`, `get_arrpilot_health`, `get_mcp_statistics`, `get_scheduler_status`, `get_backup_status`, `get_supervision_history`, `get_active_health_alerts`, `get_supervision_report`. Les détails internes sensibles sont réservés aux administrateurs et scopes appropriés ; aucun outil de modification des paramètres techniques via MCP.

<a id="acceptance-14"></a>

### Validation de chapitre

- **AC-14-01** — Pannes temporaires/répétées, auth/TLS invalide, rétablissement, périodes inconnues et maintenance : état et incidents corrects.
- **AC-14-02** — SQLite WAL, intégrité, job bloqué/redémarré, sauvegarde cohérente, archive corrompue et restauration avec sessions révoquées.
- **AC-14-03** — Métriques sans secrets, healthcheck ArrPilot indépendant des pannes Arr, rétention et droits des rapports.
- **AC-14-04** — Mesurer disponibilité sans assimiler absence d'observation et succès ; vérifier compatibilité des versions et notifications dédupliquées.

---

<a id="chapitre-15"></a>

## 15 — Intégration MCP, Claude et ChatGPT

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

<a id="acceptance-15"></a>

### Validation de chapitre

- **AC-15-01** — Connexions OAuth réelles Claude et ChatGPT : initialisation, catalogue, lecture, écriture autorisée, confirmation native documentée, révocation.
- **AC-15-02** — Scénarios recherche ambiguë/saisons/pack/release rejetée, données partielles, expiration, double appel et métadonnées malveillantes.
- **AC-15-03** — Tester chaque schéma d'entrée/sortie, annotation et mapping scope, ressources et prompts autorisés, hôte sans MCP Apps et opérations longues.
- **AC-15-04** — Vérifier aucun secret dans ressources, outils, logs et interface ; pas de validation web supplémentaire.

---

<a id="chapitre-16"></a>

## 16 — Interface web, expérience utilisateur et design system

<a id="ui-001"></a>

**UI-001 — Identité.** Interface d'administration professionnelle et médiathèque, inspiration Linear (densité/navigation), Plex (affiches), Grafana (supervision), Radarr (organisation). Éviter style IA générique : pas d'empilement systématique de cartes, coins excessifs, gradients, titres démesurés, espaces vides. Palette bleu ardoise, thèmes clair/sombre/auto, accent bleu, couleurs fonctionnelles et contraste. Proposition de tokens : sombre fond `#111827`, surface `#1e293b`, bord `#334155`, texte `#f8fafc`, secondaire `#94a3b8` ; clair `#f1f5f9`, `#ffffff`, `#dce2e8`, `#172033`, `#64748b` ; accent `#2563eb`, succès `#16a34a`, avertissement `#d97706`, erreur `#dc2626`, à adapter pour WCAG. Inter ou système, Lucide, radius 4–8 px, ombres discrètes, animations fonctionnelles. Logo boussole/navigation, SVG/favicon/carré/monochrome et MCP. Palette/logo définitifs après prototype validé.

<a id="ui-002"></a>

**UI-002 — Navigation.** Sidebar desktop rétractable, barre supérieure recherche/notifications/compte, fil d'Ariane, titre/filtres/actions, contenu et panneau latéral contextuel. Sections : général (dashboard, calendrier, activité, notifications) ; médiathèque (films, séries, listes, manquants, qualité, objectifs) ; supervision (santé, diagnostics, incidents, automatisations) ; administration (instances, utilisateurs, MCP, sauvegardes, audit, paramètres, centre sécurité). Menu selon permissions mais backend protège routes même masquées. Recherche globale `Ctrl/Cmd+K` : médias locaux, historique, pages, incidents, instances et listes, navigation clavier et action distincte vers catalogue.

<a id="ui-003"></a>

**UI-003 — Dashboard et médiathèque.** Widgets affichables/masquables/réordonnables : statistiques, téléchargements, sorties, manquants, qualité, santé, incidents, objectifs, activité, stockage, séries en cours, stats MCP ; préférences persistantes et reset, alternative clavier au drag-and-drop. Vue affiches/liste/tableau mémorisée. Tableaux compacts, tri/filtres, pagination serveur, colonnes configurables/redimensionnables, en-tête fixe, multisélection, actions contextuelles, export, densité et clavier ; virtualisation si nécessaire. Fiches rapides en panneau, pages détaillées séries/diagnostics/configuration, modales pour actions importantes web ; préserver filtres, scroll et sélection lors de retour.

<a id="ui-004"></a>

**UI-004 — Administration.** Liste instances, état et défaut, assistant configuration et onglets connexion/défauts/profils/formats/permissions/santé/historique ; secrets masqués. Assistant premier démarrage : bienvenue, premier admin, première instance, défauts, MCP et finalisation ; étapes restantes sous authentification après bootstrap, SMTP/backup/autres instances facultatifs. Gestion comptes, invitations, rôles, matrice permissions, sessions, MFA, grants et révocation, historique. Page « Mes assistants connectés » avec client, date autorisation/dernière utilisation, scopes, révocation indépendante et guide de connexion. Centre sécurité et audit réservés selon droits.

<a id="ui-005"></a>

**UI-005 — Automatisations et notifications.** Centre unique des règles (surveillance temporaire/conditionnelle, recherches manquants/qualité, digests, objectifs et maintenance), statut, échéance, historique, modifier/suspendre/supprimer selon droits ; vue globale administrateur. Centre notifications avec compteur non lues, filtres catégorie/gravité/instance/période, marquer lu individuellement/tout, états vides. Liens vers l'objet autorisé, contrôle des droits même après création de notification.

<a id="ui-006"></a>

**UI-006 — Paramètres.** Personnels : thème/densité/sidebar/langue/fuseau/format dates, vues/filtres, instances/profils/dossiers/surveillance préférés, genres, notifications, iCal, sécurité/MFA/passkeys, connexions MCP et sessions. Synchronisés SQLite ; petits états de présentation locaux facultatifs. Installation : nom/URL/langue, sécurité, OAuth/MCP, SMTP, webhooks, quotas/scheduler, seuils, backups/rétention, logs/audit, apparence, version/licences. Aide contextuelle et défauts ; séparer paramètres d'environnement nécessitant redémarrage.

<a id="ui-007"></a>

**UI-007 — Responsive et PWA.** <640 px : une colonne et navigation mobile ; 640–1023 tablette ; 1024–1439 desktop ; >=1440 espace élargi. Toutes les fonctions admin restent accessibles ; listes compactes si tableau trop large. PWA installable desktop/Android/iPhone selon navigateur, manifest/icône/standalone, cache uniquement ressources statiques, écran hors connexion explicite. Pas de données authentifiées ou secrets en cache persistant, pas de consultation hors ligne complète, push natif ultérieur, pas d'app stores V1.

<a id="ui-008"></a>

**UI-008 — États et formulaires.** Chargement/squelette, vide, aucun résultat, erreur, instance indisponible, résultats partiels et fraîcheur, sans bloquer toute la page. Labels visibles, champs requis, validation client et serveur, erreurs proches des champs, valeurs par défaut, bouton inactif pendant exécution, avertissement modifications non enregistrées, feedback discret. Confirmations uniquement dans le web pour actions web sensibles ; jamais imposer une approbation web aux demandes MCP. Navigation accessible et contrôles de droits côté serveur.

<a id="ui-009"></a>

**UI-009 — Accessibilité et internationalisation.** Objectif WCAG 2.2 AA : contraste, navigation clavier, focus, lecteurs d'écran, labels, pas de couleur seule pour état, zoom 200 %, `prefers-reduced-motion`, alternatives graphiques, drag-and-drop au clavier, cibles tactiles. Contrôles axe-core et vérifications manuelles, sans prétendre qu'un test automatique suffit. Français/anglais UI, messages, diagnostics, emails, notifications, MCP Apps, setup et documentation utilisateur ; i18next/React, textes interface dans catalogues, formats selon locale ; données métier/noms propres non traduits arbitrairement.

<a id="ui-010"></a>

**UI-010 — Stack et composants.** React, TypeScript, Vite, React Router, TanStack Query/Table, Tailwind CSS, Radix UI (base accessible non stylisée), Lucide React, Apache ECharts, React Hook Form, Zod, i18next, Storybook, Vitest/Playwright. Choisir versions compatibles au démarrage. `packages/ui/tokens`, components/buttons/inputs/tables/dialogs/navigation/charts/notifications, media/movie-card/series-card/season-selector/release-table, layouts et stories. Partager avec MCP Apps une variante compacte. Storybook couvre états, variantes, erreurs, disabled, thèmes et responsive. `DESIGN.md` référencé dans `AGENTS.md` impose tokens, espacements, typographie, composants existants, pas de dégradés/emoji de navigation/arrondis excessifs, accessibilité et tests visuels. Aucun changement arbitraire d'identité visuelle par un agent.

<a id="ui-011"></a>

**UI-011 — Prototype obligatoire.** Phase 1 avec données fictives et adaptateur simulé : dashboard, films, séries, queue, admin instances, connexion MCP, supervision, mobile et MCP App recherche. Validation personnelle du mainteneur avant généralisation des écrans ; prototype réutilisable en production. Captures réelles et références visuelles approuvées, pas de maquettes présentées comme implémentation.
<a id="ui-012"></a>

**UI-012 — Performance et confidentialité.** Objectifs mesurés : LCP <2,5 s, INP <200 ms, CLS <0,1, JS initial compressé ~300 Ko max, routes et graphiques lazy, affiches progressives, pagination/virtualisation, SSE mutualisé pour téléchargements. Séparer latence externe et front. Pas de publicité, Google Analytics, polices distantes, CDN obligatoire ou télémétrie externe obligatoire ; rapports d'erreur externes facultatifs désactivés, ressources locales. Affiches via sources autorisées/proxy contrôlé, cache borné ; ne jamais transmettre les secrets Arr au navigateur.

<a id="ui-013"></a>

**UI-013 — Tests.** Tests React, Storybook, Playwright, snapshots visuels reproductibles, accessibilité, thèmes, responsive, langues, droits, performance et MCP Apps simulées. Chromium, Firefox, WebKit ; données fictives, polices/environnement stables, changement de référence justifié. Les tests de parcours doivent couvrir les erreurs et états partiels, pas seulement captures idéales.

<a id="acceptance-16"></a>

### Validation de chapitre

- **AC-16-01** — Prototype validé, navigation cohérente desktop/tablette/mobile, modes bibliothèque et préférences conservées.
- **AC-16-02** — Grande bibliothèque (10 000 films) fluide avec pagination ; résultat partiel et erreurs explicites.
- **AC-16-03** — Tester premier admin, permissions, révocation OAuth, formulaires, PWA sans cache sensible, thèmes/langues et clavier.
- **AC-16-04** — Toute modification significative respecte DESIGN.md et références visuelles ; vérifier l'absence de validation web supplémentaire des opérations MCP.

---

<a id="chapitre-17"></a>

## 17 — Sécurité, confidentialité et journalisation

### Modèle de menaces et identité

<a id="sec-001"></a>

**SEC-001 — Principes.** Moindre privilège, refus par défaut, défense en profondeur, isolation par utilisateur/instance/client, confidentialité des secrets, traçabilité, sécurité intégrée à la CI, aucune dépendance externe obligatoire. Documenter et maintenir `docs/security/threat-model.md` : vol de clés, compte/jeton compromis, accès horizontal/vertical, SQL/XSS/CSRF/SSRF, injection de prompt, déni de service, fuites de logs, chaîne logicielle/images, commandes arbitraires. Périmètres de confiance : Internet/clients non fiables → proxy HTTPS → serveur ArrPilot → DB et instances Arr ; authentification et contrôle à chaque franchissement. Claude/ChatGPT n'ont aucun privilège intrinsèque.

<a id="sec-002"></a>

**SEC-002 — Identité et permissions.** Appliquer intégralement AUTH-001 à AUTH-010 : Argon2id (coût calibré sur ARM64 et petits serveurs), mots de passe 12–128 caractères, TOTP/WebAuthn/récupération, MFA obligatoire admin par défaut, sessions et OAuth sécurisés, révocation immédiate. À chaque opération : identité authentifiée, compte actif, rôle, scope OAuth, instance, validation métier. Revalider avant effets externes, automatisations, export, ressources, iCal et SSE. Les comptes désactivés ne doivent plus exécuter de règles. Protection IDOR, aucun cache ne contourne une révocation. Réauthentification récente pour actions sensibles. Pas d'authentification SMS/SSO externe V1.

### Secrets et communications

<a id="sec-003"></a>

**SEC-003 — Classification.** Secrets réutilisables : clés API Arr, secrets TOTP, credentials SMTP, tokens webhooks, secrets OAuth applicatifs ; chiffrer au repos. Mots de passe/codes de récupération et jetons opaques à usage unique hachés ; refresh tokens hachés lorsqu'approprié ; jetons iCal hachés ; clé principale et secret de session hors DB, jamais en clair dans une sauvegarde applicative. Email, IP, historique personnel, bibliothèque, statistiques et noms de médias sont privés ou internes selon droits. Minimiser collecte et export.

<a id="sec-004"></a>

**SEC-004 — Cryptographie.** AES-256-GCM via primitives cryptographiques maintenues, nonce unique par chiffrement sous la même clé, authentification de l'intégrité, version de format/clé et contexte associé lorsque pertinent. Clé principale 32 octets générée aléatoirement, stockée hors SQLite (variable ou fichier Docker), distincte du secret de session. Déchiffrement à la demande ; jamais de clé dans une réponse MCP, navigateur, URL, logs ou rapport de diagnostic. Erreurs de déchiffrement explicites et sans secret ; refuser les écritures concernées. Configuration invalide/absence de clé en production : refus de démarrer. Ne pas générer une nouvelle clé silencieusement pour une DB existante.

<a id="sec-005"></a>

**SEC-005 — Cycle de vie des secrets.** `.env.example` sans vraie valeur secrète ; `.env`, fichiers de secrets exclus de Git, contexte Docker, images et artefacts CI. Support `_FILE`, refuser une double définition non vide. Générer séparément les secrets (`openssl rand -hex 32` ou CLI). Rotation administrative CLI : vérifier ancienne clé et nouvelle, sauvegarder, verrou exclusif, rechiffrer, vérifier, activer de façon cohérente et traiter rollback ; conserver anciennes clés pour restaurations pendant rétention. Aucune rotation via MCP. Documenter remplacement des clés Arr et renouvellement des certificats ; révoquer accès compromis.

<a id="sec-006"></a>

**SEC-006 — SSRF et egress.** Les destinations métier sont des URL HTTP(S) explicitement configurées par administrateur (Docker, LAN, services privés ou publics). Aucun outil ne prend une URL réseau arbitraire. Interdire protocoles file/ftp/etc., métadonnées cloud, destinations réservées non nécessaires, redirections vers cible non autorisée. Valider URL, ports, résolution DNS IPv4/IPv6, adresses finales, redirections et DNS rebinding ; vérifier la destination réellement connectée et ne pas transférer des credentials vers une autre origine. Politique stricte distincte pour ressources publiques (CIMD, versions, affiches/proxy, etc.) : pas d'accès privé/loopback/link-local par défaut. Webhooks sortants et SMTP validés par configuration et leur politique dédiée. Une instance interne explicitement autorisée n'autorise pas toutes les autres destinations privées.

<a id="sec-007"></a>

**SEC-007 — TLS et proxy.** HTTPS public obligatoire, TLS 1.2+, 1.3 privilégié ; validation de certificat par défaut, CA personnalisée, exception explicite et limitée par instance pour autosigné. HTTP privé Docker possible selon configuration. Clés API dans en-tête, pas en query string ; redirections désactivées ou strictes. Reverse proxy Traefik/Nginx/Caddy ; ne faire confiance qu'aux adresses/CIDR explicitement autorisés (pas de confiance universelle par défaut) pour forwarded headers, schéma HTTPS et IP. URL publique canonique validée, origine/Host attendus, métadonnées OAuth sans redirection ouverte. Timeouts configurables.

<a id="sec-008"></a>

**SEC-008 — Sécurité web et MCP Apps.** XSS par échappement, CSP, nettoyage des contenus HTML externes ; CSRF par jeton et validation origine ; clickjacking par `frame-ancestors` adapté ; CORS origines explicites, SQL paramétré Prisma, validation chemins/archives et tailles, cache contrôlé pour réponses authentifiées. CSP distincte des ressources MCP Apps intégrables uniquement dans hôtes autorisés ; sandbox et réseau restreint. Pas d'exécution de scripts/commandes utilisateur. Les métadonnées externes (titres, synopsis, releases, tags, erreurs) restent des champs non fiables et ne modifient jamais instructions/permissions/outils ; protéger CSV contre injections de formule. Les restrictions backend restent effectives même si un assistant suit une instruction malveillante.

<a id="sec-009"></a>

**SEC-009 — Limites et abus.** 5 échecs de connexion/15 min, 3 réinitialisations/h/compte, limiter DCR, requêtes IP/compte sans énumération, quotas MCP 120/min et 20 écritures/min, 2 recherches interactives/utilisateur et 3/instance, corps MCP 256 Ko, réponse 512 Ko ; limiter concurrence exports et taille d'archives importées. Timeouts, backoff, circuit breaker et limites globales pour protéger la mémoire/CPU. Pas de relance automatique d'écriture incertaine. Configurable mais valeurs sûres par défaut.

### Conteneur, chaîne logicielle et livraison

<a id="sec-010"></a>

**SEC-010 — Docker.** Non root (UID/GID de référence 10001), pas de privileged, socket Docker ou montage média, `cap_drop: [ALL]`, `no-new-privileges`, root filesystem lecture seule si compatible, `/tmp` tmpfs, volumes données/sauvegardes minimaux, image multi-stage minimale maintenue, outils dev exclus, healthcheck, rotation logs Docker. Pas de secret dans couches, ARG ou historique d'image. Builds AMD64/ARM64 et tests de l'image réelle avec ces restrictions.

<a id="sec-011"></a>

**SEC-011 — Supply chain.** Trivy images, Dependabot, npm audit, CodeQL, Gitleaks, OWASP ZAP, SBOM CycloneDX/SPDX et attestations de provenance. Bloquer publication critique avec correctif ; critique sans correctif et haute avec correctif bloquées sauf exception documentée, temporaire, responsable/justification/échéance ; haute sans correctif analyse obligatoire ; moyenne signalement, faible information. Scans périodiques des images déjà publiées. Branche principale et tags protégés, workflows modifiés sous contrôle renforcé, permissions `GITHUB_TOKEN` minimales, Actions tierces épinglées SHA, lockfile, pas de secrets de production CI, pas de publication depuis PR non autorisée. Publication GHCR seulement sur tag numérique valide, mêmes digests testés/scannés, SBOM/provenance (chap. 20).

<a id="sec-012"></a>

**SEC-012 — Sauvegardes.** Archives cohérentes et intègres, permissions restrictives, chiffrement d'archive recommandé et activable, aucune clé principale en clair dans archive. Accès admin web/CLI exclusivement, contrôle de taille/format/chemin et extraction sûre (pas de traversée/symlink non maîtrisé). Restauration hors opérations concurrentes, invalidation des accès restaurés, réactivation contrôlée des règles. Copie externe et conservation des clés séparées documentées. Une archive sur le même disque ne protège pas contre perte physique.

### Journalisation et audit

<a id="sec-013"></a>

**SEC-013 — Journaux techniques.** Pino JSON structuré, UTC, niveau `fatal/error/warn/info/debug/trace`, service, composant, requestId/correlationId, acteur pseudonymisé si utile, client, outil, durée et résultat. `info` en production ; debug/trace temporairement activables avec expiration, sans affaiblir masquage. Stdout Docker et rotation `10m` × `5` par défaut, indépendamment de l'objectif de conservation de 30 jours (la rotation peut réduire la durée effective). Ne pas journaliser corps complets, conversations, secrets, cookies, headers auth, TOTP, tokens d'invitation/récupération/calendrier, URL secrètes, messages externes non nettoyés. Tester redaction dans erreurs, logs et traces.

<a id="sec-014"></a>

**SEC-014 — Audit obligatoire.** Journal distinct dans SQLite : connexion succès/échec, déconnexion, création/désactivation compte, permissions, MFA, grant/révocation OAuth, création/modification/suppression configuration instance et clé, ajout film/série, changement surveillance, grab/recherche à effet, automatisations création/exécution/modification, paramètres, sauvegarde/restauration, rotation, exports, refus d'autorisation et purge. Lectures simples configurables. Chaque événement : ID stable, timestamp, acteur utilisateur/système (on behalf of si pertinent), canal web/MCP/CLI/scheduler, client identifié si fiable, instance, ressource/type/ID, action, avant/après si nécessaire et sans secret, résultat, correlationId. Distinguer action demandée/acceptée/observée/issue inconnue. Utiliser audit avant/après pour annulation de surveillance ; ne jamais stocker de secret même chiffré dans un diff d'audit si inutile.

<a id="sec-015"></a>

**SEC-015 — Intégrité et visibilité.** Audit non modifiable depuis les interfaces : consultation, filtre, export autorisé, purge selon politique, pas de suppression individuelle ni réécriture rétroactive. Chaînage cryptographique envisagé ; documenter qu'un administrateur contrôlant fichiers/SQLite peut falsifier le journal, export externe facultatif pour renforcement. Utilisateur voit activité propre autorisée, administrateur vue globale avec confidentialité ; droits filtrés y compris accès après révocation. Ne pas transformer la vue d'audit en moyen de découvrir une instance interdite.

<a id="sec-016"></a>

**SEC-016 — Centre sécurité et réponse à incident.** Tableau admin : MFA, sessions, grants, refus de connexion, HTTPS, chiffrement, sauvegarde/version et alertes ; recommandations explicables. Notifier utilisateur concerné des nouveaux grants/MFA, modification mot de passe, réinitialisation ; administrateurs des tentatives répétées, réutilisation refresh, révocations massives, déchiffrement échoué, restauration, vulnérabilité connue fiable ; permissions selon configuration. Événements importants non entièrement masquables par préférences ordinaires. Compte compromis : désactivation, révocation web/OAuth, suspension règles, audit, réinitialisation authentification, réactivation explicite ; revalider permissions et règles avant reprise.

### Confidentialité et rétention

<a id="sec-017"></a>

**SEC-017 — Minimisation et données personnelles.** Export et suppression du compte, listes/préférences/progression supprimables, sans supprimer médias Arr. Conservation/pseudonymisation des audits nécessaires selon politique et obligations applicables. Pas de télémétrie obligatoire, publicité, revente, hébergement imposé ni conversation complète stockée. Expliquer que les données communiquées aux assistants sont traitées par leurs fournisseurs et peuvent quitter le réseau local. Ne pas promettre une conformité RGPD universelle de toute installation ; fournir les mécanismes et documentation de confidentialité.

<a id="sec-018"></a>

**SEC-018 — Rétention.** Logs techniques objectif 30 j (rotation effective distincte), audit 12 mois, échecs auth détaillés 90 j, historique OAuth/incidents/rapports sécurité 12 mois, agrégats 24 mois, sessions révoquées selon besoin de sécurité, données personnelles jusqu'à suppression, secrets obsolètes supprimés lorsqu'inutiles et clés historiques selon rétention des archives. Configurable, purge elle-même auditée. Respecter contraintes de révocation même après purge des anciennes données.

<a id="sec-019"></a>

**SEC-019 — Documentation et divulgation.** `SECURITY.md` versions maintenues, signalement privé GitHub, informations attendues, correction et divulgation responsable. `docs/security/` : threat-model, authentication, authorization, secrets-management, network-security, docker-hardening, audit-logging, backup-security, incident-response, privacy. Référencer dans AGENTS.md ; revue renforcée sur changements sensibles. Ne pas signaler publiquement des secrets ou vulnérabilités non corrigées.

<a id="acceptance-17"></a>

### Validation de chapitre

- **AC-17-01** — Tester auth/MFA/OAuth PKCE/rejeu/révocation/IDOR, droits par rôle/scope/instance, CSRF, XSS, SQL, SSRF, DNS rebinding et redirections ; aucune donnée interdite via cache, export ou SSE.
- **AC-17-02** — Scanner réponses/logs/traces/archives et image Docker pour secrets ; clé absente ou incorrecte refusée, rotation/récupération testée.
- **AC-17-03** — Tester compte compromis et suspension des automatisations ; audit avant/après, refus, purge et consultation limitée.
- **AC-17-04** — Vérifier conteneur non root/lecture seule, CVE bloquante, tag invalide et permissions CI ; aucune publication en cas de contrôle bloquant.

---

<a id="chapitre-18"></a>

## 18 — Architecture technique et modèle de données

### Architecture et organisation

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

### Serveur, API et persistance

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

### Cache, planificateur et événements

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

### Résilience, configuration et exploitation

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

### Gouvernance technique

<a id="arc-024"></a>

**ARC-024 — Qualité du code.** TypeScript strict, `any` interdit sans justification, Zod externe, ESLint/Prettier, Dependency Cruiser (frontières/cycles), Knip (code/dépendances inutilisés), EditorConfig, Conventional Commits, CODEOWNERS sur modules sensibles, lockfile. Tests unitaires et intégration obligatoires selon fonctionnalité, Playwright parcours web ; pas de duplication ni accès direct secrets, Prisma/routes ou HTTP Arr/frontend. Nouvelle dépendance justifiée, contrat public documenté, CI bloque violations. Commandes `pnpm lint`, `format:check`, `typecheck`, `architecture:check`, `test`, `test:integration`, `test:e2e`, `build` et autres chap. 20.

<a id="arc-025"></a>

**ARC-025 — ADR et évolutivité.** `docs/architecture/overview.md`, `module-boundaries`, `data-model`, `event-catalog`, `api-contracts`, `scheduler`, `caching`, `lifecycle` ; ADR contexte/options/décision/conséquences (monolithe, monorepo, SQLite, conteneur unique, services partagés, adaptateurs, scheduler, outbox, MCP, sécurité). Évolutions possibles PostgreSQL, Redis, workers/broker, déploiement distribué, stockage objet, OIDC, autres adaptateurs, OpenTelemetry ; interfaces propres, aucune implémentation prématurée. Modifier une décision majeure uniquement via ADR et validation.

<a id="acceptance-18"></a>

### Validation de chapitre

- **AC-18-01** — Un même cas d'usage invoqué depuis REST/MCP/CLI respecte les mêmes règles et droits ; imports interdits/cycles détectés automatiquement.
- **AC-18-02** — SQLite WAL et migrations sauvegardées, crash entre appel Arr et audit réconcilié, outbox rejouée sans duplication, scheduler reprend et révoque droits.
- **AC-18-03** — Cache borné et invalidé, panne d'une instance isolée, résultat partiel et données périmées explicitement signalés.
- **AC-18-04** — Démarrage/arrêt propre sous restrictions Docker, image AMD64/ARM64, aucun Redis/PostgreSQL requis, benchmarks et CLI vérifiés.

---

<a id="chapitre-19"></a>

## 19 — Extensibilité et adaptateurs Arr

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

<a id="acceptance-19"></a>

### Validation de chapitre

- **AC-19-01** — Plusieurs instances du même adaptateur, sélection automatique, versions différentes et capacité indisponible avec message correct.
- **AC-19-02** — Réponse nouvelle/invalide, énumération inconnue, panne et quotas : mapping contrôlé, autres instances disponibles.
- **AC-19-03** — Webhook non authentifié/dupliqué refusé ou dédupliqué, aucune écriture directe ; fonctionnement sans webhook.
- **AC-19-04** — Suite commune et réelle Docker, règles diagnostics, découverte filtrée des capacités et workflow périodique vérifiés.

---

<a id="chapitre-20"></a>

## 20 — Stratégie de tests, intégration continue et publication

### Politique de tests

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

### Intégration continue et gouvernance Git

<a id="cicd-001"></a>

**CICD-001 — Workflows.** `.github/workflows/{ci,integration,e2e,security,performance,adapter-compatibility,docker,release,release-validation}.yml` ; workflows réutilisables pour PR/release, orchestration garantissant un contrôle global cohérent (un job ne peut pas utiliser `needs` d'un workflow indépendant ; regrouper via workflows réutilisables ou agréger de manière fiable les statuts attendus). `ci-gate` obligatoire, toujours évalué même si job échoue ; tout job obligatoire échoué/annulé/ignoré alors qu'attendu bloque. PR : install lockfile, lint/format/types/architecture/unitaires/couverture/security/build en parallèle, intégration/MCP/OAuth, Playwright/visuels/accessibilité, Docker smoke. CI ne publie pas d'image officielle.

<a id="cicd-002"></a>

**CICD-002 — Git Flow.** `main` stable protégée, branches `feature/*`, `fix/*`, `refactor/*`, `docs/*`, `dependabot/*`, `release/*` facultatif, pas de develop permanente. Toutes modifications via PR, squash merge, supprimer branche, auto-merge GitHub activé si CI, conflits résolus, branche à jour, conversations bloquantes résolues, revues requises respectées. CODEOWNERS/revue renforcée pour OAuth/chiffrement/droits/publication ; pas de bypass. Une fusion main ne crée ni tag ni release automatiquement. Les agents ne créent de tag production que sur demande explicite du mainteneur.

<a id="cicd-003"></a>

**CICD-003 — Dependabot.** JS/TS, Actions et images Docker hebdomadaire ; correctifs sécurité prioritaires. Groupes frontend, tests, backend, Prisma, MCP, dev, Actions, majeures/sécurité sensibles séparées. Patch auto-merge après CI, mineures non sensibles après CI, majeures validation explicite. SDK MCP contrat, Prisma migrations, OAuth/chiffrement revue renforcée, image base Trivy/smoke. Mêmes contrôles que PR ordinaire, aucune release déclenchée par Dependabot. Respecter permissions limitées des PR externes et ne pas exécuter leur code avec secrets/permissions d'écriture.

### Release et GHCR — exigence de distribution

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

### Maintenance de CI et critères de terminaison

<a id="cicd-009"></a>

**CICD-009 — Workflows périodiques.** Scan vulnérabilités images publiées quotidien, compatibilité Sonarr/Radarr, Playwright complet, benchmarks, liens docs, dépendances obsolètes, comparaison OpenAPI et restauration test hebdomadaires. Issues/rapports dédupliqués, aucune publication. Caches pnpm/Turbo/BuildKit, parallélisation, sharding, sélection tâches rapides, annuler anciennes CI de PR sans annuler release active. Objectifs indicatifs : contrôles rapides 3 min, CI PR 10 min, approfondis 20 min, release 25 min ; fiabilité prioritaire. Rapports unitaires/Playwright/traces/captures 14 j, couverture/Trivy 30 j, performance/compatibilité 90 j, SBOM/attestations et images stables avec release ; données de test uniquement, rétention configurable.

<a id="cicd-010"></a>

**CICD-010 — Définition de Done.** Conforme spécification et critères, code compilé/typecheck strict, architecture, tests unitaires/intégration/E2E selon périmètre et couverture, droits/sécurité, pas de secret/CVE bloquante, docs FR/EN, DESIGN.md/Storybook et visuels si concernés, CI réussie. AGENTS.md interdit affaiblir tests, couverture, contrôles ou snapshots sans justification, impose tests migrations/MCP/images et déclaration des limitations. Commandes : `pnpm install --frozen-lockfile`, `pnpm lint`, `format:check`, `typecheck`, `architecture:check`, `test`, `test:coverage`, `test:integration`, `test:mcp`, `test:e2e`, `test:security`, `test:performance`, `storybook`, `test:visual`, `build`, `ci:check`. Docker documenté. Aucun tag sans accord mainteneur, même après auto-merge.

<a id="acceptance-20"></a>

### Validation de chapitre

- **AC-20-01** — CI-gate bloque test instable obligatoire, couverture insuffisante, violation architecture, secret ou échec Playwright ; Dependabot suit mêmes règles.
- **AC-20-02** — Tags `v1.2.3`, `1.2.3-beta`, `01.2.3` ne publient pas ; `1.2.3` déclenche pipeline complet, `0.9.0` ne touche pas latest.
- **AC-20-03** — Échec ARM64, AMD64, scan ou migration bloque promotion ; digests testés = digests distribués ; pull public sans auth, Compose sans build et version correcte.
- **AC-20-04** — Vérifier promotion latest non rétrograde et reprise sûre d'une release incomplète ; notes et fichiers versionnés disponibles.
- **AC-20-05** — Tester sauvegarde/restore et mise à jour, code source sans accès installations personnelles, aucune publication automatique sur fusion ou workflow périodique.

---

<a id="chapitre-21"></a>

## 21 — Déploiement et exploitation en production

<a id="dep-001"></a>

**DEP-001 — Distribution.** Docker Engine/Compose V2 sur Linux, un conteneur ArrPilot, SQLite, images publiques GHCR AMD64/ARM64 (CICD-004–007), aucun Node/pnpm/Prisma/code source requis sur hôte, pas de Redis/PostgreSQL/Prometheus obligatoire. Sonarr/Radarr existants et privés. Serveur dédié/VPS support officiel ; Portainer compatible ; NAS Synology/QNAP/Unraid, Raspberry Pi 4/5 64 bits, VM Linux Proxmox selon validation ; Docker Desktop Windows/macOS tests ; Kubernetes, HA multi-réplica, synchro multi-ArrPilot, install native hors dev, SaaS et administration serveur hors V1. Minimum envisagé 1 vCPU/256 Mo/1 Go stockage, recommandé 2 vCPU/512 Mo–1 Go/5 Go, confirmer benchmarks ; ne comprend pas bibliothèques Arr. Profil léger 1 vCPU/512m, standard 2/1g, large 4/2g ; limites ajustables.

<a id="dep-002"></a>

**DEP-002 — Fichiers de production obligatoires.** À la racine du dépôt `docker-compose.yml` de production (image GHCR, aucune directive `build`) et `.env.example` complet avec variables commentées et aucun secret réel. Fichiers dev/test distincts. `docker/traefik/docker-compose.traefik.yml`, `docker/nginx/arrpilot.conf.example`, `docker/caddy/Caddyfile.example`, `docker/secrets/docker-compose.secrets.yml`. Release fournit ces fichiers et archive `arrpilot-deployment.zip` ; version exacte dans `.env.example` de release, `latest` possible après stable. Nom OWNER à remplacer lors création dépôt. Les fragments suivants décrivent le contrat attendu ; ils ne sont pas exécutables avant que l'image, healthcheck et chemins existent. CI doit tester les fichiers réels et leur fusion.

#### Exemple de référence — docker-compose.yml (production)

```yaml
name: arrpilot
services:
  arrpilot:
    image: ghcr.io/OWNER/arrpilot:${ARRPILOT_VERSION:-latest}
    restart: unless-stopped
    init: true
    environment:
      NODE_ENV: production
      TZ: ${TZ:-Europe/Paris}
      ARRPILOT_PUBLIC_URL: ${ARRPILOT_PUBLIC_URL:?Required}
      ARRPILOT_BIND_ADDRESS: 0.0.0.0
      ARRPILOT_PORT: 8080
      ARRPILOT_DEFAULT_LANGUAGE: ${ARRPILOT_DEFAULT_LANGUAGE:-en}
      ARRPILOT_ENCRYPTION_KEY: ${ARRPILOT_ENCRYPTION_KEY:-}
      ARRPILOT_SESSION_SECRET: ${ARRPILOT_SESSION_SECRET:-}
      ARRPILOT_TRUST_PROXY: ${ARRPILOT_TRUST_PROXY:-false}
      ARRPILOT_DATA_PATH: /app/data
      ARRPILOT_BACKUP_PATH: /app/backups
      ARRPILOT_LOG_LEVEL: ${ARRPILOT_LOG_LEVEL:-info}
      ARRPILOT_METRICS_ENABLED: ${ARRPILOT_METRICS_ENABLED:-false}
    ports:
      - "${ARRPILOT_BIND_IP:-127.0.0.1}:${ARRPILOT_PORT:-8080}:8080"
    volumes:
      - ${ARRPILOT_DATA_PATH:-./data}:/app/data
      - ${ARRPILOT_BACKUP_PATH:-./backups}:/app/backups
    read_only: true
    tmpfs:
      - /tmp:size=64m,mode=1777
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    mem_limit: ${ARRPILOT_MEMORY_LIMIT:-512m}
    cpus: ${ARRPILOT_CPU_LIMIT:-2.0}
    stop_grace_period: 60s
    healthcheck:
      test: [CMD, node, /app/dist/server/healthcheck.js]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 60s
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "5"
```

#### Exemple de référence — .env.example

```dotenv
# ArrPilot - Production environment (pin to release version before 1.0.0)
ARRPILOT_VERSION=latest
# Public HTTPS origin (replace with your own domain)
ARRPILOT_PUBLIC_URL=https://arrpilot.example.com
# Host-side published address/port; inside the container always 0.0.0.0:8080
ARRPILOT_BIND_IP=127.0.0.1
ARRPILOT_PORT=8080
# Set trusted proxy IPs/CIDRs explicitly for your installation
ARRPILOT_TRUST_PROXY=false
# Regional settings
TZ=Europe/Paris
ARRPILOT_DEFAULT_LANGUAGE=fr
# Generate each secret independently: openssl rand -hex 32
# Do not commit .env; see Docker secrets overlay for _FILE variants
ARRPILOT_ENCRYPTION_KEY=
ARRPILOT_SESSION_SECRET=
# Host-side persistent storage paths
ARRPILOT_DATA_PATH=./data
ARRPILOT_BACKUP_PATH=./backups
# Resource limits
ARRPILOT_MEMORY_LIMIT=512m
ARRPILOT_CPU_LIMIT=2.0
# Logs: fatal, error, warn, info, debug, trace
ARRPILOT_LOG_LEVEL=info
# Optional metrics; protected even when enabled
ARRPILOT_METRICS_ENABLED=false
```

<a id="dep-003"></a>

**DEP-003 — Port et chemins.** Interne conteneur `0.0.0.0:8080`, port hôte configuré et limité à `127.0.0.1` par défaut pour proxy hôte ; ne pas confondre `ARRPILOT_PORT` utilisé par Compose côté hôte et port interne fixé par environnement conteneur. Proxy Docker partagé : supprimer entièrement `ports` via overlay Compose compatible/testé, pas simplement ajouter des labels. Les chemins `.env` data/backup côté hôte sont bind mounts `./data`/`./backups` vers `/app/data`/`/app/backups` ; volumes nommés compatibles. Aucun montage média. `/tmp` mémoire. UID/GID fixe de référence 10001 non root dans image ; créer répertoires, `chown`/chmod adaptés, vérifier permissions au startup sans démarrer root. Documenter remappage/rootless/NAS et chemins absolus pour Portainer. Le proxy doit être déclaré de confiance par IP/CIDR spécifique, vérifier sa configuration avant exposition ; jamais `trust all` par défaut.

<a id="dep-004"></a>

**DEP-004 — Dockerfile.** Multi-stage dependencies (Node LTS/pnpm/lockfile), build TypeScript/React/MCP Apps/Prisma, production deps, runtime minimal non root et healthcheck. Debian Slim privilégié, Alpine étudié selon compatibilité native ; versions/base épinglées et mises à jour. Image finale sans TypeScript, Playwright, Storybook, Vitest, Git, compilateurs ni secrets ; inclut CLI/migrations/runtime et ressources statiques. Tests vrais AMD64/ARM64, système lecture seule, capacités supprimées, tmpfs, pas socket Docker. Init, arrêt gracieux 60 s, restart `unless-stopped`.

<a id="dep-005"></a>

**DEP-005 — Installation initiale.** Récupérer Compose et `.env.example` d'une release correspondante, jamais besoin de `git clone` ou compilation. Exemple :

```bash
mkdir arrpilot && cd arrpilot
# Récupérer docker-compose.yml et .env.example de la release choisie
cp .env.example .env
chmod 600 .env
mkdir -p data backups
sudo chown -R 10001:10001 data backups
sudo chmod 700 data backups
# Générer deux secrets indépendants et les reporter dans .env
openssl rand -hex 32
openssl rand -hex 32
# Renseigner URL publique, version et proxy ; vérifier les paramètres
# Configurer le reverse proxy et le DNS avant exposition publique
# Ne pas afficher une configuration résolue contenant des secrets dans des logs publics
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail=100 arrpilot
```

Récupérer jeton bootstrap local à usage unique via CLI, créer premier admin, MFA, première instance Sonarr ou Radarr, paramètres par défaut, autres instances, MCP, notifications/sauvegardes selon besoin. Aucun compte par défaut ; empêcher prise de contrôle du premier admin depuis Internet. L'assistant peut terminer après un seul service, l'autre ajouté plus tard. Configurer l'exposition publique seulement si nécessaire ; accès local sans Internet possible pour fonctions web/Arr locales, selon configuration HTTPS et certificats. Une coupure Internet n'entraîne pas de contrôle licence distant.

<a id="dep-006"></a>

**DEP-006 — Reverse proxies.** Exemple Traefik overlay pour réseau externe `proxy` existant, service port 8080, Host `${ARRPILOT_DOMAIN}`, entrypoint websecure, TLS/certresolver `${TRAEFIK_CERT_RESOLVER:-letsencrypt}`, label `traefik.docker.network=${TRAEFIK_NETWORK:-proxy}`, réseau externe et default. Variables documentées, suppression du port hôte et proxy de confiance dans version finale ; tester les règles de fusion selon Compose supporté. Fournir exemples Nginx et Caddy, guide Nginx Proxy Manager, Apache facultatif. Streamable HTTP, SSE sans buffering inadapté, timeouts compatibles 90 s et flux longs, endpoints OAuth et MCP Apps préservés, pas de modification des URI de redirection. HTTPS public obligatoire pour assistants distants ; pas de certificat autosigné public recommandé. Sonarr/Radarr non exposés publiquement. Tunnels HTTPS facultatifs, Secure MCP Tunnel OpenAI si compatible, VPN/Tailscale privé utile admin mais ne garantit pas accès cloud des assistants. Ne pas imposer fournisseur.

<a id="dep-007"></a>

**DEP-007 — Connexions Arr et diagnostic public.** URLs `http://sonarr:8989`/`http://radarr:7878` si réseau Docker partagé, IP LAN explicite, HTTPS privé ou sous-chemin ; `localhost` dans conteneur = ArrPilot. Documenter réseau commun ou accès réseau hôte autorisé. Vérifier DNS, TLS, endpoint MCP, métadonnées OAuth, proxy et dernières véritables connexions hôtes ; tests locaux ne prouvent pas accessibilité externe. Sans Internet : admin, bibliothèque locale, statistiques, backups et comptes restent disponibles si services locaux ; recherche catalogue et notifications dépendent des sources, Claude/ChatGPT distants et mises à jour non disponibles.

<a id="dep-008"></a>

**DEP-008 — Health et redémarrage.** `/health/live` processus, `/health/ready` disponibilité locale, détails auth et métriques facultatives. Healthcheck Docker ne dépend pas de tous les Arr. `unhealthy` n'implique pas redémarrage automatique ; `restart: unless-stopped` traite arrêt processus/serveur selon politique, respecte arrêt volontaire. Config invalide/secrets/migration : refuser mode opérationnel, logs clairs, éviter boucles destructrices. Délai grace 60 s, réconciliation des opérations après arrêt. CLI `doctor` fournit état environnement/clé/permissions/SQLite/schéma/URL/Arr/backups/SMTP sans secret.

<a id="dep-009"></a>

**DEP-009 — Mise à jour et rollback.** `docker compose pull && docker compose up -d` pour latest stable ou après changement `ARRPILOT_VERSION` exact. Lire notes de version et adapter Compose/.env si nécessaire ; vérifier backup, arrêt gracieux, migration sauvegardée, reprise et health. Version fixe recommandée pour stabilité ; Portainer/Watchtower ou équivalent/Diun/Renovate/scripts compatibles selon environnement, aucune mise à jour interne automatique. Retour version précédente uniquement si schéma compatible, sinon arrêt/restauration backup pré-migration/clé correspondante, redémarrer version compatible. Ne pas présenter simple downgrade comme restauration totale.

<a id="dep-010"></a>
**DEP-010 — Sauvegardes et récupération.** Quotidienne 03 h, 7/4/6 rétention selon HLT-007, manuelle et avant migration. `docker compose exec arrpilot arrpilot backup create` ; externaliser archives terminées via Restic/Borg/Rclone/rsync/NAS/disque/objet, pas de système cloud natif V1. Restaurer avec procédure hors ligne ou maintenance exclusive web : arrêter opérations, identifier archive/version/clé, vérifier intégrité, sauvegarder état actuel si possible, restaurer, démarrer compatible, invalider sessions/grants et vérifier règles avant réactivation. Documenter commandes hors ligne (conteneur de maintenance `docker compose run --rm --no-deps ...`, commande finale à tester) et empêcher double ouverture concurrente DB. Transfert serveur : Compose, `.env` sécurisé, clés, backup cohérent et éventuellement archives, pas de média, image récupérée GHCR ; AMD64 ↔ ARM64 validé, arrêt ancienne instance avant reprise pour éviter deux schedulers actifs.

<a id="dep-011"></a>

**DEP-011 — Secrets Docker.** Alternative `_FILE` via overlay, variables non-file mises à vide, fichiers `/run/secrets/encryption_key` et `/run/secrets/session_secret` en lecture seule, permissions utilisateur non root, refus double source. Ne pas commiter les fichiers. Exemple indicatif :

```yaml
services:
  arrpilot:
    environment:
      ARRPILOT_ENCRYPTION_KEY: ""
      ARRPILOT_SESSION_SECRET: ""
      ARRPILOT_ENCRYPTION_KEY_FILE: /run/secrets/encryption_key
      ARRPILOT_SESSION_SECRET_FILE: /run/secrets/session_secret
    secrets: [encryption_key, session_secret]
secrets:
  encryption_key:
    file: ./secrets/encryption_key
  session_secret:
    file: ./secrets/session_secret
```

<a id="dep-012"></a>

**DEP-012 — Exploitation et guides.** `docker compose up -d`, `stop`, `restart arrpilot`, `ps`, `logs -f arrpilot`, `logs --since=1h`, `logs --tail=100`, `pull`, `docker stats`, CLI version/health/doctor/backup. Stdout JSON, rotation 10 Mo ×5 ; audit SQLite. Uptime Kuma, Prometheus/Grafana/Alertmanager, Loki/Dozzle/Portainer facultatifs, métriques protégées. NAS : Compose, UID/GID, stockage, réseau, reverse proxy, ressources ; Pi 64 bits, SSD recommandé vs microSD, pas de 32 bits ; Portainer stack avec chemins absolus et variables. Dépannage : port, permissions, secrets, URL Docker, API auth, TLS/OAuth/clients, proxy timeout, SQLite verrouillé/migration, OOM, rapport anonymisé JSON/texte. Ne jamais inclure clés/jetons/URL secrètes dans support public.

<a id="dep-013"></a>

**DEP-013 — Fichiers de release et checklist.** Fournir Compose, `.env.example`, overlay Traefik/secrets, exemples Nginx/Caddy, SBOM, checksums, notes, archive déploiement et code source. Version exacte correspondant à release, checksums vérifiables. Checklist : Docker/Compose, fichiers, répertoires/droits, secrets, URL/DNS/HTTPS, proxy, pull/health, admin/MFA, instances disponibles, Claude/ChatGPT, backups/copie externe. Préproduction distincte, clés/comptes/DB/domaines et notifications de test ; aucune automatisation par défaut. Exclure installation automatique Arr/proxy, SSH/pare-feu, Docker socket, clusters, SaaS, mise à jour interne.

<a id="acceptance-21"></a>

### Validation de chapitre

- **AC-21-01** — Installer réellement depuis release GHCR publique sur AMD64/ARM64 sans compilation ; Compose root sans build, `.env.example` complet, startup refuse secret invalide, droits UID corrects et FS lecture seule.
- **AC-21-02** — Vérifier Traefik (sans port hôte), Nginx/Caddy, TLS/proxy et flux MCP/OAuth/SSE ; bootstrap protégé et instances privées accessibles.
- **AC-21-03** — Redémarrage, mise à jour, migration, backup/restore, rollback, migration de serveur et maintenance hors ligne ; données persistantes et aucune duplication d'automatisation.
- **AC-21-04** — Vérifier health malgré panne Arr, logs masqués, CLI et rapports ; fonctionnement sans Redis/PostgreSQL/Prometheus ; tag numérique sans v déclenche publication GHCR.

---

<a id="chapitre-22"></a>

## 22 — Documentation, roadmap et organisation du développement

### Référentiel documentaire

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

### Gestion GitHub et processus

<a id="doc-006"></a>

**DOC-006 — Gouvernance.** GitHub public repository/issues/milestones/Projects/pull requests/Actions/Discussions/Security Advisories/Releases/Packages ; pas de Jira/Trello obligatoire. États Backlog, Ready, In progress, In review, CI validation, Blocked, Done (fusionnée et critères vérifiés), dépendances et motif de blocage. Labels nature feature/bug/enhancement/refactor, domaine backend/frontend/mcp/adapter/sonarr/radarr/database/architecture/performance/security/authentication/permissions/testing/playwright/accessibility/docker/ci/deployment/documentation/i18n, priorité critical/high/normal/low, good first issue/help wanted. Milestones par phase.

<a id="doc-007"></a>

**DOC-007 — Issue et PR.** Issue : objectif, IDs d'exigences, documents, périmètre/hors périmètre, dépendances, critères d'acceptation, tests et contraintes AGENTS.md. PR : résumé, exigences couvertes, tests réellement exécutés, résultats, impact données/sécurité/déploiement et migration, captures desktop/mobile si UI, limitations/tests non exécutés/décisions hors cadrage. Cycle sélectionner issue prête → lire spécification → étudier réutilisation → branche → implémenter → tests → documentation → PR → CI → fusion/clôture. Auto-merge selon CI/revues, pas de release systématique. PR sensible revue renforcée. Les agents ne modifient pas un contrat ou design arbitrairement.

<a id="doc-008"></a>

**DOC-008 — Évolution et coordination.** Correction typo/clarification sans changement fonctionnel par PR ; détail technique non structurant documenté ; changement important ADR et validation ; règle métier modifiée ou fonction V1 supprimée = accord explicite ; nouvelle fonctionnalité importante cadrée ; contrainte externe signalée avec alternatives. Agents parallèles sur branches distinctes (core, adaptateurs, frontend, MCP, tests/sécurité), contrats définis avant travaux concurrents. Coordonner schéma Prisma, API/MCP, design tokens/config et workflows partagés. Pas de suppression de fonctionnalité parce que difficile. Validation mainteneur : cadrage, dépôt, prototype, premier MCP, expérience gestion contenus, automatisations, admin, préprod, V1 candidate et release.

### Roadmap — 12 phases vers 1.0.0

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

<a id="acceptance-22"></a>

### Validation de chapitre

- **AC-22-01** — Chaque issue/PR cite IDs et critères ; matrice permet de retrouver tests et statut sans déclarer une fonction terminée non validée.
- **AC-22-02** — Le prototype, la première connexion MCP réelle et les jalons mainteneur sont des portes explicites ; aucun changement métier majeur non approuvé.
- **AC-22-03** — Versions 0.x exactes sans latest, tous contrôles de release ; V1 complète avec checklist et accord du mainteneur.
- **AC-22-04** — Guides FR/EN et versions, README honnête, docs buildables, agents réutilisent règles et composants ; roadmap future distincte de V1.

---

<a id="annexe-a"></a>

## Annexe A — Arbitrages de consolidation et points à confirmer

### Statut du document

Cadrage : 22 parties validées le 6 décembre 2026. Ce référentiel consolide les décisions fonctionnelles et techniques disponibles ; il n'est pas une retranscription mot à mot de la conversation. Les identifiants d'exigences, la structure des chapitres et des critères d'acceptation ont été introduits pour le développement et la traçabilité. Aucun code applicatif, dépôt GitHub, pipeline, image Docker, test d'intégration ni publication n'est créé ou exécuté par cette rédaction.

La référence de maintenance est constituée des 22 fichiers de chapitre. Le fichier intégral `CAHIER_DES_CHARGES_ARRPILOT.md` est une compilation de lecture ; les deux représentations ne doivent pas évoluer indépendamment. Les valeurs proposées et validées sont des valeurs initiales configurables lorsque précisé ; les objectifs de performance ne sont pas des mesures réelles. Toute évolution fonctionnelle substantielle nécessite l'accord du mainteneur et, si pertinente, un ADR.

### Arbitrages transversaux retenus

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

### Éléments à vérifier ou à confirmer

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

---

<a id="annexe-b"></a>

## Annexe B — Paramètres de référence et valeurs initiales

Ce tableau sert de référence aux agents chargés de créer les schémas de configuration et fixtures. Les valeurs par défaut sont configurables lorsque la spécification le prévoit. Ne pas confondre objectifs mesurables, seuils métier, TTL et durées de rétention. Les chapitres normatifs priment si un cas nécessite une distinction supplémentaire.

### Authentification et sécurité

| Paramètre | Valeur initiale | Référence |
|---|---|---|
| Mot de passe | 12–128 caractères, Argon2id | AUTH-004 |
| MFA | Obligatoire administrateurs, facultatif autres | AUTH-004 |
| Session web inactive | 24 h | AUTH-005 |
| Session prolongée | 30 jours maximum | AUTH-005 |
| Invitation | 48 h | AUTH-006 |
| Réinitialisation | 30 min, usage unique | AUTH-006 |
| Échecs de connexion | 5 sur 15 min, limitation configurable | AUTH-006 |
| Réinitialisations | 3/h/compte | AUTH-006 |
| Access token | 15 min | AUTH-008 |
| Refresh token | 90 jours glissants, rotation | AUTH-008 |
| Chiffrement secrets | AES-256-GCM, clé externe 32 octets | SEC-004 |
| TLS public | 1.2+, 1.3 privilégié | SEC-007 |

### Recherche, pagination, quotas et automatisations

| Paramètre | Valeur initiale | Référence |
|---|---|---|
| Catalogue — page | 10, maximum 30 | MOV-002, SER-001 |
| Synopsis | 500 caractères | MOV-002 |
| Session catalogue | 30 min | MCP-004 |
| Session release | 15 min | REL-005 |
| Préparation opération | 15 min | MCP-004 |
| Releases — page | 10, maximum 30 | REL-005 |
| Bibliothèque — page | 20, maximum 100 | LIB-002 |
| Ajout films groupé | 50 | MOV-007 |
| Ajout séries groupé | 20 | SER-007 |
| Surveillance groupée | 100 | MON-003 |
| Recherche interactive groupée | 10 contenus | REL-007 |
| Recherche manquants groupée | 50, sous-limite interactive 10 | MIS-006 |
| Recherche planifiée manquants | 10/exécution, 50/jour, 24 h/contenu, 1 simultanée/instance | MIS-007 |
| Recherches interactives simultanées | 2/utilisateur, 3/instance | REL-007 |
| Appels MCP | 120/min/utilisateur | MCP-007 |
| Écritures MCP | 20/min/utilisateur | MCP-007 |
| Requête MCP max | 256 Ko | MCP-007 |
| Réponse structurée max | 512 Ko | MCP-007 |
| Timeout standard | 30 s | MCP-007 |
| Timeout recherche | 90 s | REL-007 |
| Contrôle échéance monitoring | 1 min | MON-004 |
| Contrôle condition monitoring | 15 min | MON-004 |
| Annulation changement monitoring | 30 jours, sous conditions | MON-006 |
| Horizon calendrier | 365 jours | CAL-007 |
| Horizon iCal | 30/90/180/365 jours | CAL-006 |
| Contrôle changement dates | 1 h | CAL-007 |
| Contrôle nouveaux fichiers | 5 min | CAL-007 |
| Début de semaine | Lundi | CAL-004 |

### Cache et supervision

| Paramètre | Valeur initiale | Référence |
|---|---|---|
| TTL version/capacités | 1 h | ARC-013 |
| TTL profils/formats/dossiers/tags | 5 min | ARC-013 |
| TTL bibliothèque/statistiques/disque consultatif | 60 s | ARC-013 |
| TTL santé | 30 s | ARC-013 |
| TTL calendrier | 5 min | ARC-013 |
| Permissions | Invalidation immédiate | AUTH-003 |
| File d'attente | Instantané récent/actualisation ; fréquence fine à confirmer | DWL-008 |
| Collecte connectivité/auth/latence/santé | 60 s | HLT-002 |
| Collecte stockage/profils | 5 min | HLT-002 |
| Contrôle version installée | 1 h | HLT-002 |
| Contrôle mises à jour | 24 h | HLT-002 |
| Diagnostic santé rapide | 1 h | HLT-002 |
| Diagnostic santé approfondi | 24 h | HLT-002 |
| Panne confirmée | 3 échecs consécutifs (erreurs explicites immédiatement) | HLT-003 |
| Latence endpoints légers | <200 ms excellent ; 200–500 normal ; 500 ms–2 s ralentissement ; 2–5 s dégradé ; >5 s avertissement important | HLT-002 |
| Disque faible/critique | <10 % / <5 % | HLT-009 |
| Sauvegarde absente | >48 h si activée | HLT-009 |
| Transfert stagnant | 2 h, contexte pris en compte | DWL-004 |
| Erreurs MCP inhabituelles | >10 %/15 min, minimum d'observations | HLT-009 |

### Rétention

| Donnée | Valeur initiale | Référence |
|---|---|---|
| Mesures détaillées | 7 jours | HLT-011 |
| Agrégats horaires | 90 jours | HLT-011 |
| Statistiques quotidiennes / MCP agrégées | 24 mois | HLT-011 |
| Indisponibilités, versions, incidents | 12 mois | HLT-011 |
| Historique jobs | 90 jours | HLT-011 |
| Historique sauvegardes | 12 mois | HLT-011 |
| Changements calendrier | 12 mois | CAL-007 |
| Tentatives recherches manquants | 12 mois | MIS-008 |
| Audit, historique OAuth et sécurité | 12 mois | SEC-018 |
| Échecs auth détaillés | 90 jours | SEC-018 |
| Logs techniques | 30 jours objectif, rotation 10 Mo × 5 distincte | SEC-013, SEC-018 |
| Sauvegardes | 03 h, 7 quotidiennes / 4 hebdomadaires / 6 mensuelles | HLT-007 |
| Données personnelles | Jusqu'à suppression, sous réserve audit | SEC-017 |

### Déploiement, tests et performance

| Paramètre | Valeur initiale / objectif | Référence |
|---|---|---|
| Architecture officielle | linux/amd64, linux/arm64 | DEP-001 |
| UID/GID image | 10001/10001 | DEP-003 |
| Port interne | 8080, 0.0.0.0 | DEP-003 |
| Port hôte par défaut | 127.0.0.1:8080 | DEP-003 |
| Mémoire Compose par défaut | 512m | DEP-002 |
| CPU Compose par défaut | 2 vCPU | DEP-002 |
| tmpfs | /tmp 64m (exemple) | DEP-002 |
| Healthcheck | 30 s / 5 s timeout / 3 retries / start period 60 s | DEP-002 |
| Arrêt gracieux | 60 s | ARC-020 |
| RAM repos / courante | <150 / <300 Mo si possible | ARC-023 |
| Image compressée | <300 Mo | ARC-023 |
| Démarrage sans migration | <15 s | ARC-023 |
| p95 cache / métier local | <100 / <500 ms | ARC-023 |
| LCP / INP / CLS | <2,5 s / <200 ms / <0,1 | UI-012 |
| JS initial compressé | Environ 300 Ko max | UI-012 |
| Couverture lignes / branches | 85 % / 80 % global | TST-002 |
| Couverture sécurité | 95 % | TST-002 |
| Couverture métier/scheduler | 90 % | TST-002 |
| Couverture adaptateurs/MCP | 85 % | TST-002 |
| Couverture infrastructure | 80 % | TST-002 |
| Couverture frontend | 75 % | TST-002 |
| Retries tests | 0 local, 1 CI ; flaky obligatoire bloquant | TST-006 |
| Durées CI indicatives | rapide 3 min, PR 10 min, approfondie 20 min, release 25 min | CICD-009 |
| Tags Git | MAJOR.MINOR.PATCH sans v ni suffixe | CICD-004 |
| Tag Docker latest | Stable >=1.0.0, jamais rétrograde | CICD-006 |

Les valeurs précises non récupérées pour les chapitres 10–13 sont listées dans l'annexe A ; elles ne sont pas inventées dans ce tableau.

---

<a id="annexe-c"></a>

## Annexe C — Matrice de traçabilité des exigences

**Statut initial : cadrage consolidé, implémentation non commencée dans ce référentiel.** Les phases ci-dessous désignent la ou les milestones envisagées. Les références `AC-XX-YY` correspondent à des groupes de scénarios d'acceptation déjà décrits dans les chapitres ; elles ne sont pas des tests exécutés. Chaque exigence devra être détaillée dans une issue avec des tests spécifiques, et les colonnes Issue, PR et Tests seront renseignées avec de véritables références lors du développement. Ne pas déclarer une exigence réalisée uniquement parce que son scénario de chapitre est couvert.

Les exigences des chapitres 10 à 13 marquées par les notes de consolidation nécessitent en outre la vérification des détails non récupérés (annexe A). La roadmap post-V1 n'est pas un engagement d'implémentation V1.


### 01 — Vision, périmètre et principes produit

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [VIS-001](#vis-001) | Finalité | P0 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-002](#vis-002) | Distribution | P0/P10 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-003](#vis-003) | Localisation | P1–P11 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-004](#vis-004) | Fonctions | P5–P11 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-005](#vis-005) | Sources de vérité | P2/P3 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-006](#vis-006) | Limites | P0–P11 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-007](#vis-007) | Confirmation conversationnelle | P4/P5 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-008](#vis-008) | Effets explicites | P5 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-009](#vis-009) | Qualité et intégrité des données | P3–P11 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |
| [VIS-010](#vis-010) | Architecture de référence | P0/P2 | [AC-01-01 à 04](#acceptance-01) | À créer | — | — | À planifier |

### 02 — Utilisateurs, authentification et autorisations

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [AUTH-001](#auth-001) | Comptes | P2 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-002](#auth-002) | Rôles | P2 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-003](#auth-003) | Instance et scope | P2/P3/P4 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-004](#auth-004) | Identifiants | P2 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-005](#auth-005) | Sessions | P2 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-006](#auth-006) | Invitations et récupération | P2 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-007](#auth-007) | OAuth intégré | P4 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-008](#auth-008) | Durées et révocation | P4 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-009](#auth-009) | Scopes | P4 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |
| [AUTH-010](#auth-010) | Données protégées | P2/P4 | [AC-02-01 à 04](#acceptance-02) | À créer | — | — | À planifier |

### 03 — Configuration et gestion des instances Arr

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [ARR-001](#arr-001) | Multi-instances | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-002](#arr-002) | Assistant | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-003](#arr-003) | Configuration Sonarr | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-004](#arr-004) | Configuration Radarr | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-005](#arr-005) | Résolution de destination | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-006](#arr-006) | Identité et doublons | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-007](#arr-007) | Connexions | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-008](#arr-008) | Détection et résilience | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-009](#arr-009) | Cache | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |
| [ARR-010](#arr-010) | Outils et administration | P3 | [AC-03-01 à 04](#acceptance-03) | À créer | — | — | À planifier |

### 04 — Recherche et gestion des films

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MOV-001](#mov-001) | Catalogue | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-002](#mov-002) | Résultats | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-003](#mov-003) | Sélection et préparation | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-004](#mov-004) | Modes d'ajout | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-005](#mov-005) | Doublons et existants | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-006](#mov-006) | Collections | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-007](#mov-007) | Groupes | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-008](#mov-008) | Résultats d'écriture | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |
| [MOV-009](#mov-009) | Surface MCP | P5 | [AC-04-01 à 04](#acceptance-04) | À créer | — | — | À planifier |

### 05 — Recherche et gestion des séries, saisons et épisodes

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [SER-001](#ser-001) | Catalogue | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-002](#ser-002) | Sélection des saisons | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-003](#ser-003) | Futures saisons | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-004](#ser-004) | Type et paramètres | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-005](#ser-005) | Modes de recherche | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-006](#ser-006) | Série existante | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-007](#ser-007) | Ajout groupé | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-008](#ser-008) | Consultation | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |
| [SER-009](#ser-009) | Surface MCP | P5 | [AC-05-01 à 04](#acceptance-05) | À créer | — | — | À planifier |

### 06 — Surveillance des contenus et règles temporaires

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MON-001](#mon-001) | États et portée | P5/P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-002](#mon-002) | Modes | P5/P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-003](#mon-003) | Groupes | P5/P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-004](#mon-004) | Automatisations persistantes | P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-005](#mon-005) | Sécurité des règles | P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-006](#mon-006) | Historique et annulation | P5/P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-007](#mon-007) | Tableau de bord | P5/P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |
| [MON-008](#mon-008) | Surface MCP | P5/P9 | [AC-06-01 à 04](#acceptance-06) | À créer | — | — | À planifier |

### 07 — Recherche interactive de releases et téléchargement explicite

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [REL-001](#rel-001) | Types d'opération | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-002](#rel-002) | Périmètres | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-003](#rel-003) | Résultats | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-004](#rel-004) | Respect des règles | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-005](#rel-005) | Sélection sécurisée | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-006](#rel-006) | Exécution | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-007](#rel-007) | Limites | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |
| [REL-008](#rel-008) | Outils métier à couvrir | P5 | [AC-07-01 à 04](#acceptance-07) | À créer | — | — | À planifier |

### 08 — Médiathèque, statistiques et préférences personnelles

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [LIB-001](#lib-001) | Vue unifiée | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-002](#lib-002) | Recherche locale | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-003](#lib-003) | Fiches | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-004](#lib-004) | Statistiques | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-005](#lib-005) | Préférences et recommandations | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-006](#lib-006) | Listes | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-007](#lib-007) | Visionnage | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-008](#lib-008) | Tableau de bord | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |
| [LIB-009](#lib-009) | Surface MCP | P6 | [AC-08-01 à 04](#acceptance-08) | À créer | — | — | À planifier |

### 09 — Calendrier, sorties et notifications personnelles

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [CAL-001](#cal-001) | Événements | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-002](#cal-002) | Consultation | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-003](#cal-003) | États | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-004](#cal-004) | Temps | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-005](#cal-005) | Notifications | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-006](#cal-006) | iCal | P6 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-007](#cal-007) | Collecte | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |
| [CAL-008](#cal-008) | Surface MCP | P6/P9 | [AC-09-01 à 04](#acceptance-09) | À créer | — | — | À planifier |

### 10 — Contenus manquants, priorités et recherches ciblées

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MIS-001](#mis-001) | Définition | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-002](#mis-002) | Éligibilité | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-003](#mis-003) | Complétude multi-instances | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-004](#mis-004) | Tableau et filtres | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-005](#mis-005) | Priorités et exclusions | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-006](#mis-006) | Recherches manuelles | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-007](#mis-007) | Recherches planifiées | P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-008](#mis-008) | Historique et statistiques | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |
| [MIS-009](#mis-009) | Surface MCP | P7/P9 | [AC-10-01 à 04](#acceptance-10) | À créer | — | — | À planifier |

### 11 — Qualité, conformité et objectifs d'amélioration

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [QUA-001](#qua-001) | Source de vérité | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-002](#qua-002) | Dimensions | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-003](#qua-003) | Conformité | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-004](#qua-004) | Comparaison et recherche | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-005](#qua-005) | Tableau de bord | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-006](#qua-006) | Objectifs personnels | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-007](#qua-007) | Améliorations planifiées | P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |
| [QUA-008](#qua-008) | Surface MCP | P7/P9 | [AC-11-01 à 04](#acceptance-11) | À créer | — | — | À planifier |

### 12 — Diagnostic intelligent, recommandations et incidents

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DIA-001](#dia-001) | Finalité | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-002](#dia-002) | Niveaux de diagnostic | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-003](#dia-003) | Structure d'un constat | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-004](#dia-004) | Catalogue de règles | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-005](#dia-005) | Recommandations et corrections | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-006](#dia-006) | Incidents | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-007](#dia-007) | Rapports et collecte | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |
| [DIA-008](#dia-008) | Extensibilité et outils | P9 | [AC-12-01 à 04](#acceptance-12) | À créer | — | — | À planifier |

### 13 — File d'attente, téléchargements, importations et historique

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DWL-001](#dwl-001) | Consultation | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-002](#dwl-002) | Cycle de vie | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-003](#dwl-003) | Progression et estimations | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-004](#dwl-004) | Détection des blocages | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-005](#dwl-005) | Historique | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-006](#dwl-006) | Statistiques | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-007](#dwl-007) | Actions | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-008](#dwl-008) | Notifications et cohérence | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |
| [DWL-009](#dwl-009) | Surface MCP | P8 | [AC-13-01 à 04](#acceptance-13) | À créer | — | — | À planifier |

### 14 — Santé des services, supervision et sauvegardes

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [HLT-001](#hlt-001) | Périmètre et états | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-002](#hlt-002) | Collecte | P3/P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-003](#hlt-003) | Disponibilité et incidents | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-004](#hlt-004) | Versions et compatibilité | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-005](#hlt-005) | Maintenances | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-006](#hlt-006) | Supervision ArrPilot | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-007](#hlt-007) | Sauvegardes natives | P2/P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-008](#hlt-008) | Restauration | P2/P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-009](#hlt-009) | Alertes | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-010](#hlt-010) | Intégrations externes | P2/P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-011](#hlt-011) | Rétention | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |
| [HLT-012](#hlt-012) | Mode dégradé et surface MCP | P10 | [AC-14-01 à 04](#acceptance-14) | À créer | — | — | À planifier |

### 15 — Intégration MCP, Claude et ChatGPT

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [MCP-001](#mcp-001) | Serveur unique | P4 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-002](#mcp-002) | Catalogue | P4–P11 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-003](#mcp-003) | Contrats | P4 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-004](#mcp-004) | Sélection et contexte | P4/P5 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-005](#mcp-005) | Interfaces graphiques | P1/P4–P11 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-006](#mcp-006) | Ressources et prompts | P4–P11 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-007](#mcp-007) | Optimisation | P4 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-008](#mcp-008) | Opérations longues | P4–P9 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-009](#mcp-009) | Erreurs et sécurité | P4 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |
| [MCP-010](#mcp-010) | Compatibilité, versionnement et tests | P4/P11 | [AC-15-01 à 04](#acceptance-15) | À créer | — | — | À planifier |

### 16 — Interface web, expérience utilisateur et design system

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [UI-001](#ui-001) | Identité | P1 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-002](#ui-002) | Navigation | P1 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-003](#ui-003) | Dashboard et médiathèque | P1/P6 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-004](#ui-004) | Administration | P2/P3/P4 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-005](#ui-005) | Automatisations et notifications | P6/P9 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-006](#ui-006) | Paramètres | P2–P10 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-007](#ui-007) | Responsive et PWA | P1/P10 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-008](#ui-008) | États et formulaires | P1–P11 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-009](#ui-009) | Accessibilité et internationalisation | P1–P11 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-010](#ui-010) | Stack et composants | P1 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-011](#ui-011) | Prototype obligatoire | P1 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-012](#ui-012) | Performance et confidentialité | P1/P11 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |
| [UI-013](#ui-013) | Tests | P1–P11 | [AC-16-01 à 04](#acceptance-16) | À créer | — | — | À planifier |

### 17 — Sécurité, confidentialité et journalisation

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [SEC-001](#sec-001) | Principes | P0/P2 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-002](#sec-002) | Identité et permissions | P2/P4 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-003](#sec-003) | Classification | P2 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-004](#sec-004) | Cryptographie | P2 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-005](#sec-005) | Cycle de vie des secrets | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-006](#sec-006) | SSRF et egress | P2/P3/P4 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-007](#sec-007) | TLS et proxy | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-008](#sec-008) | Sécurité web et MCP Apps | P1/P2/P4 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-009](#sec-009) | Limites et abus | P2/P4 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-010](#sec-010) | Docker | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-011](#sec-011) | Supply chain | P0/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-012](#sec-012) | Sauvegardes | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-013](#sec-013) | Journaux techniques | P2 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-014](#sec-014) | Audit obligatoire | P2–P11 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-015](#sec-015) | Intégrité et visibilité | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-016](#sec-016) | Centre sécurité et réponse à incident | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-017](#sec-017) | Minimisation et données personnelles | P2/P6 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-018](#sec-018) | Rétention | P2/P10 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |
| [SEC-019](#sec-019) | Documentation et divulgation | P0–P11 | [AC-17-01 à 04](#acceptance-17) | À créer | — | — | À planifier |

### 18 — Architecture technique et modèle de données

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [ARC-001](#arc-001) | Cible | P0/P2 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-002](#arc-002) | Structure | P0 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-003](#arc-003) | Frontières | P2 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-004](#arc-004) | Modules métier | P2–P10 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-005](#arc-005) | Contexte d'exécution | P2 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-006](#arc-006) | Fastify | P2/P4 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-007](#arc-007) | SQLite | P2 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-008](#arc-008) | Modèle conceptuel identités et configuration | P2/P3/P4 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-009](#arc-009) | Modèle conceptuel données personnelles | P6/P7 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-010](#arc-010) | Modèle conceptuel tâches et observations | P2/P8/P9/P10 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-011](#arc-011) | Identités | P2/P3 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-012](#arc-012) | Migrations | P2 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-013](#arc-013) | Cache | P2/P3 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-014](#arc-014) | Planificateur persistant | P2/P9 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-015](#arc-015) | Concurrence et idempotence | P2/P5 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-016](#arc-016) | Bus et outbox | P2/P9 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-017](#arc-017) | Cohérence externe | P2/P5 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-018](#arc-018) | Erreurs et réseau | P2/P3 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-019](#arc-019) | Configuration et stockage | P2/P10 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-020](#arc-020) | Lifecycle | P2/P10 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-021](#arc-021) | CLI | P2/P10 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-022](#arc-022) | Opérations longues et observabilité | P2–P10 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-023](#arc-023) | Dimensionnement | P2/P11 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-024](#arc-024) | Qualité du code | P0–P11 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |
| [ARC-025](#arc-025) | ADR et évolutivité | P0–P11 | [AC-18-01 à 04](#acceptance-18) | À créer | — | — | À planifier |

### 19 — Extensibilité et adaptateurs Arr

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [ADP-001](#adp-001) | Périmètre | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-002](#adp-002) | SDK | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-003](#adp-003) | Capacités spécialisées | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-004](#adp-004) | Manifeste et registre | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-005](#adp-005) | Capacités effectives | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-006](#adp-006) | Compatibilité et OpenAPI | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-007](#adp-007) | Modèles | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-008](#adp-008) | UI et diagnostic | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-009](#adp-009) | Webhooks entrants | P3/P8/P9 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-010](#adp-010) | Isolation et plugins | P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-011](#adp-011) | Simulation et conformité | P1/P3 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |
| [ADP-012](#adp-012) | Workflow et contributions | P3–P11 | [AC-19-01 à 04](#acceptance-19) | À créer | — | — | À planifier |

### 20 — Stratégie de tests, intégration continue et publication

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [TST-001](#tst-001) | Pyramide et outils | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-002](#tst-002) | Organisation et couverture | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-003](#tst-003) | Intégration | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-004](#tst-004) | Fixtures et horloge | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-005](#tst-005) | E2E | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-006](#tst-006) | Tests instables | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-007](#tst-007) | MCP/OAuth | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-008](#tst-008) | Migrations et sauvegardes | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-009](#tst-009) | Performance | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [TST-010](#tst-010) | Sécurité et Docker | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-001](#cicd-001) | Workflows | P0 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-002](#cicd-002) | Git Flow | P0 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-003](#cicd-003) | Dependabot | P0 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-004](#cicd-004) | Déclencheur obligatoire | P0/P10 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-005](#cicd-005) | Pipeline de publication | P2/P10 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-006](#cicd-006) | Tags et immutabilité | P2/P10 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-007](#cicd-007) | Permissions et artefacts | P10 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-008](#cicd-008) | Retour arrière | P2/P10 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-009](#cicd-009) | Workflows périodiques | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |
| [CICD-010](#cicd-010) | Définition de Done | P0–P11 | [AC-20-01 à 05](#acceptance-20) | À créer | — | — | À planifier |

### 21 — Déploiement et exploitation en production

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DEP-001](#dep-001) | Distribution | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-002](#dep-002) | Fichiers de production obligatoires | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-003](#dep-003) | Port et chemins | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-004](#dep-004) | Dockerfile | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-005](#dep-005) | Installation initiale | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-006](#dep-006) | Reverse proxies | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-007](#dep-007) | Connexions Arr et diagnostic public | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-008](#dep-008) | Health et redémarrage | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-009](#dep-009) | Mise à jour et rollback | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-010](#dep-010) | Sauvegardes et récupération | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-011](#dep-011) | Secrets Docker | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-012](#dep-012) | Exploitation et guides | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |
| [DEP-013](#dep-013) | Fichiers de release et checklist | P2/P10 | [AC-21-01 à 04](#acceptance-21) | À créer | — | — | À planifier |

### 22 — Documentation, roadmap et organisation du développement

| Exigence | Libellé | Phase(s) | Acceptation de chapitre | Issue | PR | Tests exécutés | Statut |
|---|---|---|---|---|---|---|---|
| [DOC-001](#doc-001) | Documentation versionnée | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-002](#doc-002) | README et guides | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-003](#doc-003) | Site | P0/P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-004](#doc-004) | Traçabilité | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-005](#doc-005) | Règles agents | P0 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-006](#doc-006) | Gouvernance | P0 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-007](#doc-007) | Issue et PR | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [DOC-008](#doc-008) | Évolution et coordination | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-001](#pln-001) | Principes | P0 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-002](#pln-002) | Dépendances | P0 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-003](#pln-003) | Versions intermédiaires | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-004](#pln-004) | Préproduction | P2–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-005](#pln-005) | Critères de publication V1 | P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-006](#pln-006) | Risques et indicateurs | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |
| [PLN-007](#pln-007) | Après V1 et communauté | Post-V1 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | Roadmap future |
| [PLN-008](#pln-008) | Livrables de cadrage et développement | P0–P11 | [AC-22-01 à 04](#acceptance-22) | À créer | — | — | À planifier |


---
