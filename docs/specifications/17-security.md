# 17 — Sécurité, confidentialité et journalisation

## Modèle de menaces et identité

<a id="sec-001"></a>

**SEC-001 — Principes.** Moindre privilège, refus par défaut, défense en profondeur, isolation par utilisateur/instance/client, confidentialité des secrets, traçabilité, sécurité intégrée à la CI, aucune dépendance externe obligatoire. Documenter et maintenir `docs/security/threat-model.md` : vol de clés, compte/jeton compromis, accès horizontal/vertical, SQL/XSS/CSRF/SSRF, injection de prompt, déni de service, fuites de logs, chaîne logicielle/images, commandes arbitraires. Périmètres de confiance : Internet/clients non fiables → proxy HTTPS → serveur ArrPilot → DB et instances Arr ; authentification et contrôle à chaque franchissement. Claude/ChatGPT n'ont aucun privilège intrinsèque.

<a id="sec-002"></a>

**SEC-002 — Identité et permissions.** Appliquer intégralement AUTH-001 à AUTH-010 : Argon2id (coût calibré sur ARM64 et petits serveurs), mots de passe 12–128 caractères, TOTP/WebAuthn/récupération, MFA obligatoire admin par défaut, sessions et OAuth sécurisés, révocation immédiate. À chaque opération : identité authentifiée, compte actif, rôle, scope OAuth, instance, validation métier. Revalider avant effets externes, automatisations, export, ressources, iCal et SSE. Les comptes désactivés ne doivent plus exécuter de règles. Protection IDOR, aucun cache ne contourne une révocation. Réauthentification récente pour actions sensibles. Pas d'authentification SMS/SSO externe V1.

## Secrets et communications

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

## Conteneur, chaîne logicielle et livraison

<a id="sec-010"></a>

**SEC-010 — Docker.** Non root (UID/GID de référence 10001), pas de privileged, socket Docker ou montage média, `cap_drop: [ALL]`, `no-new-privileges`, root filesystem lecture seule si compatible, `/tmp` tmpfs, volumes données/sauvegardes minimaux, image multi-stage minimale maintenue, outils dev exclus, healthcheck, rotation logs Docker. Pas de secret dans couches, ARG ou historique d'image. Builds AMD64/ARM64 et tests de l'image réelle avec ces restrictions.

<a id="sec-011"></a>

**SEC-011 — Supply chain.** Trivy images, Dependabot, npm audit, CodeQL, Gitleaks, OWASP ZAP, SBOM CycloneDX/SPDX et attestations de provenance. Bloquer publication critique avec correctif ; critique sans correctif et haute avec correctif bloquées sauf exception documentée, temporaire, responsable/justification/échéance ; haute sans correctif analyse obligatoire ; moyenne signalement, faible information. Scans périodiques des images déjà publiées. Branche principale et tags protégés, workflows modifiés sous contrôle renforcé, permissions `GITHUB_TOKEN` minimales, Actions tierces épinglées SHA, lockfile, pas de secrets de production CI, pas de publication depuis PR non autorisée. Publication GHCR seulement sur tag numérique valide, mêmes digests testés/scannés, SBOM/provenance (chap. 20).

<a id="sec-012"></a>

**SEC-012 — Sauvegardes.** Archives cohérentes et intègres, permissions restrictives, chiffrement d'archive recommandé et activable, aucune clé principale en clair dans archive. Accès admin web/CLI exclusivement, contrôle de taille/format/chemin et extraction sûre (pas de traversée/symlink non maîtrisé). Restauration hors opérations concurrentes, invalidation des accès restaurés, réactivation contrôlée des règles. Copie externe et conservation des clés séparées documentées. Une archive sur le même disque ne protège pas contre perte physique.

## Journalisation et audit

<a id="sec-013"></a>

**SEC-013 — Journaux techniques.** Pino JSON structuré, UTC, niveau `fatal/error/warn/info/debug/trace`, service, composant, requestId/correlationId, acteur pseudonymisé si utile, client, outil, durée et résultat. `info` en production ; debug/trace temporairement activables avec expiration, sans affaiblir masquage. Stdout Docker et rotation `10m` × `5` par défaut, indépendamment de l'objectif de conservation de 30 jours (la rotation peut réduire la durée effective). Ne pas journaliser corps complets, conversations, secrets, cookies, headers auth, TOTP, tokens d'invitation/récupération/calendrier, URL secrètes, messages externes non nettoyés. Tester redaction dans erreurs, logs et traces.

<a id="sec-014"></a>

**SEC-014 — Audit obligatoire.** Journal distinct dans SQLite : connexion succès/échec, déconnexion, création/désactivation compte, permissions, MFA, grant/révocation OAuth, création/modification/suppression configuration instance et clé, ajout film/série, changement surveillance, grab/recherche à effet, automatisations création/exécution/modification, paramètres, sauvegarde/restauration, rotation, exports, refus d'autorisation et purge. Lectures simples configurables. Chaque événement : ID stable, timestamp, acteur utilisateur/système (on behalf of si pertinent), canal web/MCP/CLI/scheduler, client identifié si fiable, instance, ressource/type/ID, action, avant/après si nécessaire et sans secret, résultat, correlationId. Distinguer action demandée/acceptée/observée/issue inconnue. Utiliser audit avant/après pour annulation de surveillance ; ne jamais stocker de secret même chiffré dans un diff d'audit si inutile.

<a id="sec-015"></a>

**SEC-015 — Intégrité et visibilité.** Audit non modifiable depuis les interfaces : consultation, filtre, export autorisé, purge selon politique, pas de suppression individuelle ni réécriture rétroactive. Chaînage cryptographique envisagé ; documenter qu'un administrateur contrôlant fichiers/SQLite peut falsifier le journal, export externe facultatif pour renforcement. Utilisateur voit activité propre autorisée, administrateur vue globale avec confidentialité ; droits filtrés y compris accès après révocation. Ne pas transformer la vue d'audit en moyen de découvrir une instance interdite.

<a id="sec-016"></a>

**SEC-016 — Centre sécurité et réponse à incident.** Tableau admin : MFA, sessions, grants, refus de connexion, HTTPS, chiffrement, sauvegarde/version et alertes ; recommandations explicables. Notifier utilisateur concerné des nouveaux grants/MFA, modification mot de passe, réinitialisation ; administrateurs des tentatives répétées, réutilisation refresh, révocations massives, déchiffrement échoué, restauration, vulnérabilité connue fiable ; permissions selon configuration. Événements importants non entièrement masquables par préférences ordinaires. Compte compromis : désactivation, révocation web/OAuth, suspension règles, audit, réinitialisation authentification, réactivation explicite ; revalider permissions et règles avant reprise.

## Confidentialité et rétention

<a id="sec-017"></a>

**SEC-017 — Minimisation et données personnelles.** Export et suppression du compte, listes/préférences/progression supprimables, sans supprimer médias Arr. Conservation/pseudonymisation des audits nécessaires selon politique et obligations applicables. Pas de télémétrie obligatoire, publicité, revente, hébergement imposé ni conversation complète stockée. Expliquer que les données communiquées aux assistants sont traitées par leurs fournisseurs et peuvent quitter le réseau local. Ne pas promettre une conformité RGPD universelle de toute installation ; fournir les mécanismes et documentation de confidentialité.

<a id="sec-018"></a>

**SEC-018 — Rétention.** Logs techniques objectif 30 j (rotation effective distincte), audit 12 mois, échecs auth détaillés 90 j, historique OAuth/incidents/rapports sécurité 12 mois, agrégats 24 mois, sessions révoquées selon besoin de sécurité, données personnelles jusqu'à suppression, secrets obsolètes supprimés lorsqu'inutiles et clés historiques selon rétention des archives. Configurable, purge elle-même auditée. Respecter contraintes de révocation même après purge des anciennes données.

<a id="sec-019"></a>

**SEC-019 — Documentation et divulgation.** `SECURITY.md` versions maintenues, signalement privé GitHub, informations attendues, correction et divulgation responsable. `docs/security/` : threat-model, authentication, authorization, secrets-management, network-security, docker-hardening, audit-logging, backup-security, incident-response, privacy. Référencer dans AGENTS.md ; revue renforcée sur changements sensibles. Ne pas signaler publiquement des secrets ou vulnérabilités non corrigées.

## Validation de chapitre

- **AC-17-01** — Tester auth/MFA/OAuth PKCE/rejeu/révocation/IDOR, droits par rôle/scope/instance, CSRF, XSS, SQL, SSRF, DNS rebinding et redirections ; aucune donnée interdite via cache, export ou SSE.
- **AC-17-02** — Scanner réponses/logs/traces/archives et image Docker pour secrets ; clé absente ou incorrecte refusée, rotation/récupération testée.
- **AC-17-03** — Tester compte compromis et suspension des automatisations ; audit avant/après, refus, purge et consultation limitée.
- **AC-17-04** — Vérifier conteneur non root/lecture seule, CVE bloquante, tag invalide et permissions CI ; aucune publication en cas de contrôle bloquant.
