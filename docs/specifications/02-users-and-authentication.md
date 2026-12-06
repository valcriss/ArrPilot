# 02 — Utilisateurs, authentification et autorisations

## Comptes et rôles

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

## Authentification web

<a id="auth-004"></a>

**AUTH-004 — Identifiants.** Email/mot de passe, Argon2id, longueur 12–128 caractères, phrases de passe permises sans règles arbitraires de composition ni rotation forcée. TOTP et WebAuthn/passkeys (clés matérielles incluses), codes de récupération à usage unique hachés. MFA obligatoire par défaut pour administrateurs, facultative autres ; politique configurable tous/facultative/admin. Authentification récente pour opérations sensibles, ajout/retrait des moyens MFA et changement de mot de passe. Impossible de retirer un moyen si cela viole la politique. Pas de SMS, SSO Google/Microsoft, LDAP ou OIDC externe en V1.

<a id="auth-005"></a>

**AUTH-005 — Sessions.** Cookies HttpOnly, Secure en production, SameSite Lax par défaut ; rotation à la connexion, inactivité 24 h, option prolongée max 30 jours. Liste des sessions, déconnexion individuelle ou globale, révocation immédiate. Protection CSRF, validation d'origine, aucune donnée de session dans localStorage. Désactivation du compte bloque sessions, grants et automatisations. Les réinitialisations sensibles révoquent les accès concernés.

<a id="auth-006"></a>
**AUTH-006 — Invitations et récupération.** Invitation valide 48 h, lien à usage unique ; réinitialisation 30 min, jetons aléatoires hachés et invalidés après utilisation ; SMTP facultatif, possibilité de transmettre une invitation de façon sûre par l'administrateur. Réponses neutres contre l'énumération d'emails. 5 échecs de connexion sur 15 min puis limitation configurable ; 3 réinitialisations par heure et compte, protection combinant IP et identité. CLI de secours protégée par l'accès hôte, pas d'accès MCP.

## Authentification MCP

<a id="auth-007"></a>

**AUTH-007 — OAuth intégré.** OAuth 2.1, Authorization Code avec PKCE S256, métadonnées d'autorisation et de ressource protégée, DCR et CIMD selon clients ; bibliothèque éprouvée, redirections strictes, validation d'audience, émetteur, expiration, scopes, codes à usage unique, protection contre rejeu et SSRF lors de la découverte. HTTPS public. L'utilisateur voit et consent aux scopes du client ; ceux-ci ne dépassent jamais ses droits. Un client inconnu n'est pas assimilé à Claude ou ChatGPT sans preuve.

<a id="auth-008"></a>

**AUTH-008 — Durées et révocation.** Access token 15 min, refresh token 90 jours glissants, rotation et détection de réutilisation ; stockage des jetons opaques sous forme hachée lorsque possible, jamais de jeton réutilisable en clair. Grant par utilisateur/client, liste et révocation indépendantes depuis le web. En cas de rejeu, révoquer la famille concernée et notifier. Le contrôle de révocation est effectué côté serveur même si les tokens ont encore une date de validité future. Aucun transfert des jetons MCP aux instances Arr.

<a id="auth-009"></a>

**AUTH-009 — Scopes.** Catalogue initial : `library:read`, `calendar:read`, `statistics:read`, `media:search`, `media:add`, `monitoring:write`, `releases:search`, `downloads:read`, `downloads:write`, `health:read`, `history:read`, `diagnostics:read`. Compléter avec les permissions nécessaires aux fonctions personnelles et automatisations sans élargir silencieusement un grant existant ; séparer lecture/écriture et exiger un consentement pour un élargissement. Le mapping outil/scope/permission/instance est documenté et testé. Aucun scope ne donne accès aux secrets ou à l'administration via MCP.

<a id="auth-010"></a>

**AUTH-010 — Données protégées.** Mots de passe et codes hachés ; secrets TOTP, clés API et autres secrets réutilisables chiffrés AES-256-GCM avec clé externe. Les journaux d'audit identifient l'acteur, le client et le résultat ; les lectures simples peuvent être journalisées selon configuration. Aucun secret, mot de passe ou jeton dans le navigateur, les réponses MCP ou les logs (sauf matériel strictement nécessaire à la cérémonie d'authentification elle-même, délivré par un canal prévu).

## Validation de chapitre

- **AC-02-01** — Tester création initiale concurrente, impossibilité de retirer le dernier administrateur, invitation/réinitialisation expirée et récupération CLI.
- **AC-02-02** — Tester MFA, WebAuthn, cookies, CSRF, rotation des sessions et révocation immédiate.
- **AC-02-03** — Tester les permutations rôle/instance/scope, y compris agrégats, caches, exports, SSE, automatisations, accès par identifiant et révocation pendant une opération.
- **AC-02-04** — Valider les connexions OAuth réelles Claude et ChatGPT, DCR/CIMD, PKCE invalide, audience erronée, refresh rejoué et compte désactivé.
