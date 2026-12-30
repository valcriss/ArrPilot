# Installation et premier essai privé

::: warning Candidat de développement
Aucune release stable de production n'est disponible. Le Compose racine prépare une configuration de production encore non qualifiée ; la recette de test privé utilise un fichier distinct. N'exposez pas l'écran temporaire local et ne connectez pas vos instances personnelles aux fixtures de test.
:::

## Prérequis

Pour un dépôt cloné, utilisez les versions Node de `.node-version` et pnpm de `package.json`, un répertoire Linux privé non-root et une base jetable. Pour Docker, choisissez les images runtime et initialiseur de même build et architecture CPU.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Suivez le [parcours de première lecture privée](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md) pour créer une base neuve et une clé d'installation indépendante de 32 octets. Conservez la clé séparément de la sauvegarde, lisible uniquement par l'opérateur. Ne la régénérez jamais pour rouvrir une installation configurée.

## Recette Docker (hors ligne)

Copiez `docker/installation-rehearsal.env.example` vers un nouveau fichier `.env` privé et sélectionnez les deux références d'images déjà chargées issues du même build. Le Compose de recette distinct ne télécharge aucune image et ne publie aucun port. Rendez et vérifiez le plan avec la [procédure preflight](https://github.com/valcriss/ArrPilot/blob/main/docs/docker-installation-preflight.md), puis uniquement sur la base de recette :

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile maintenance run --rm --no-deps --pull never first-run
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight up -d --no-deps --no-build --pull never server
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight ps
```

Un processus sain ne prouve pas la disponibilité fonctionnelle complète. Arrêtez-le avec le même projet et `docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight stop server`. Ne supprimez pas le volume nommé.

Le [guide du candidat GHCR](https://github.com/valcriss/ArrPilot/blob/main/docker/recette/README.md) décrit les packages distincts, digests exacts et preuves requises. N'utilisez pas un tag non vérifié ni ne présentez un candidat comme une release stable. Le proxy HTTPS et les clients externes nécessitent une recette séparée.

## Préparer une configuration sécurisée de production (hors ligne)

La commande `node apps/server/dist/local-admin.js preflight-production` vérifie, sans ouvrir de port ni de base, les paramètres d'une future installation derrière un seul proxy HTTPS. Elle s'exécute sous l'utilisateur Linux non root destiné au service, avec les chemins **internes** de données et de sauvegarde (`ARRPILOT_DATA_PATH`, `ARRPILOT_BACKUP_PATH`), absolus, séparés, détenus par cet utilisateur et de mode `0700`. Les secrets indépendants sont fournis chacun sous forme de 64 chiffres hexadécimaux minuscules ou dans un fichier privé (`_FILE`), hors des deux répertoires persistants. Ne fournissez pas simultanément la valeur et le fichier. Les fichiers doivent être lisibles uniquement par leur propriétaire, sans lien symbolique ou lien physique supplémentaire. Le contrôle compare leur contenu effectif sans l'afficher.

Indiquez une origine HTTPS canonique (nom DNS, sans chemin ni barre finale), les seules IP/CIDR du proxy effectivement autorisé (`ARRPILOT_TRUST_PROXY`), une publication loopback et le port hôte valide. Pour un réseau de proxy Docker partagé, la suppression réelle du port publié reste à vérifier séparément. N'utilisez jamais `true`, `*`, une famille d'adresses entière ou des en-têtes transférés depuis un client non approuvé.

Le code de sortie `0` et `configuration-and-local-access-checked` ne prouvent **ni le démarrage de production, ni TLS, ni le proxy, ni la base**. Le code `3` signale un contrôle bloqué. Le rapport est masqué et ne contient aucune valeur, clé ou chemin saisi. Le Compose à la racine reste celui de répétition isolée ; ne le redirigez pas vers Internet.

La capacité interne `assembleProductionWebRuntime` exige en plus `ARRPILOT_RUNTIME_MODE=production`, une base SQLite vérifiée, le MFA administrateur confirmé et le bundle Web empaqueté. Elle accepte un proxy HTTPS approuvé, lie les cookies à la clé admise et permet la lecture et la création authentifiées de brouillons d’instances **désactivées** (identifiants chiffrés, session administrateur exacte vérifiée dans la transaction). Aucune source n’est contactée ni activée. La déconnexion révoque la session persistée exacte. Le démarrage par défaut reste celui du socle en boucle locale. Le mode de production explicite sélectionne désormais le service Web sur le port interne 8080 ; une déclaration, une base ou une configuration invalide bloque le démarrage sans repli. Le fichier distinct `docker/production/compose.web-admission.example.yml` est réservé à la qualification d’une image exacte déjà chargée et publiée en boucle locale ; ne l’exposez pas publiquement. `/health/live` confirme l’écoute, pas la disponibilité fonctionnelle. MCP reste désactivé sauf activation explicite avec fichier des sources approuvées ; client externe et déploiement restent à qualifier. `/health/ready` reste négatif.

Le fichier facultatif `ARRPILOT_SOURCE_APPROVAL_FILE` constitue une approbation explicite de l’opérateur, et non une configuration fournie par le navigateur. Utilisez l’overlay de qualification Web sources séparé, avec un fichier régulier mode 0600 appartenant au service et distinct des données et sauvegardes. Le document v1 contient l’identifiant exact du brouillon, l’URL HTTPS canonique (ou l’option HTTP privé en lecture seule décrite ci-dessous), l’IP privée fixée et le SHA-256 de la clé API existante. Le service autorise les tests/activations en lecture seule et une liste explicite de consultations bornées du catalogue et des diagnostics ; l’activation ou désactivation modifie uniquement l’état local. Il refuse toute source non approuvée ou modifiée et n’effectue aucune écriture vers Arr. Les autres mutations, jobs et accès OAuth/MCP externes restent à qualifier. Ne placez aucune vraie approbation ou clé dans le dépôt ou les tests.

La production accepte HTTP privé uniquement avec approbation explicite de l'opérateur, IP privée canonique fixe et `allowPlainHttp: true` dans le fichier de source. Lecture seule, jamais un repli HTTPS ; la clé API circule sans chiffrement sur ce réseau privé isolé. Privilégiez HTTPS et refusez tout voisin non fiable ou exposition Arr. Le canal de lecture vérifie le pair avant de libérer la clé ; toute écriture reste refusée. Voir le [guide de déploiement candidat](https://github.com/valcriss/ArrPilot/blob/main/docker/production/README.md).

### Qualification du transport avant ouverture publique

Le banc de recette local combine un vrai proxy TLS à certificat vérifié et des routes HTTP internes. L'admission navigateur partage les gardes de transport entre les modes loopback et proxy HTTPS, conserve des cookies distincts et ne laisse une navigation externe qu'atteindre la page de connexion. Les en-têtes de transfert fournis par un client ne servent jamais d'identité ; la connexion et les données nécessitent encore l'authentification et les droits du compte.

Le banc OAuth/MCP utilise un nom DNS HTTPS fictif, une inscription statique de client et un callback exact, un véritable fournisseur OIDC avec PKCE et une approbation synthétique séparée. Le SDK lit le catalogue synthétique uniquement avec le jeton émis ; le retrait d'une source préserve l'autre, et la fin de la session d'approbation invalide le jeton. Les routes de recette ne sont **pas montées au démarrage normal**. Les clés et l'état OAuth sont temporaires, aucune inscription dynamique/production, aucun vrai client, ni données personnelles. Il reste à raccorder le stockage, l'authentification Web et le consentement persistants, à qualifier les proxies et l'installation réelle avant d'exposer le service.

### Recette de la session Web persistée

La composition de répétition `startPersistentWebRehearsal` utilise désormais une vraie base SQLite vérifiée sous bail exclusif. Elle refuse d'écouter si l'installation n'est pas initialisée, si l'administrateur n'est pas configuré avec MFA confirmé, si les paramètres sont inattendus ou si le nom d'hôte n'est pas fictif. Elle n'est montée ni par le serveur normal ni par une configuration de production publique.

La clé de chiffrement contrôlée n'est pas relue après admission ; une clé distincte issue du secret de session lie les cookies Secure à cette installation. Un second domaine HMAC protège le consentement contre les requêtes forgées. L'utilisateur de test passe le mot de passe et le vrai TOTP, peut retrouver sa session après redémarrage, et perd l'accès si la clé de session change ou s'il se déconnecte. La déconnexion révoque uniquement la session authentifiée dans la base.

Le banc optionnel relie cette vraie session Web, le consentement explicite protégé par CSRF et les droits SQLite de sources synthétiques au fournisseur OIDC de recette. Le SDK lit uniquement la source consentie, pas toutes les sources attribuées au compte. La déconnexion révoque le jeton et reste effective après redémarrage. Le fournisseur et les données de catalogue restent des fixtures locales : aucune source Arr personnelle, inscription dynamique ou persistance de l'état OAuth en production. La qualification native des images et le véritable démarrage derrière un proxy restent nécessaires.

### État OAuth durable (recette explicite)

La base de recette dispose d'un stockage d'état du fournisseur OAuth sous bail exclusif. Les identifiants sont indexés par HMAC dans le domaine de l'émetteur exact ; les charges utiles et les clés de signature sont chiffrées et authentifiées, sans jeton réutilisable en clair. L'expiration, la consommation atomique d'un code, les limites de capacité et la révocation par grant sont vérifiées dans SQLite. La restauration purge cet état et son lien aux clés ; un changement d'origine ou de clé refuse de rouvrir l'ancien état.

Le fournisseur OIDC ne reçoit cette capacité qu'avec le drapeau explicite du banc fictif. Le stockage de l'état seul ne constitue pas un consentement : sans la deuxième option explicite, la politique d'approbation en mémoire ne réautorise aucun bearer après redémarrage.

La deuxième option fictive `persistReadConsent: true`, utilisable uniquement avec `persistOAuthState: true`, conserve un consentement **lecture seule** associé au client/émetteur, à la session Web persistée et aux seules sources sélectionnées. Un redémarrage préserve le grant tant que sa session et ses droits actuels restent valides. Une autre approbation n'élargit pas un grant existant ; la suppression puis réattribution d'une source ne réactive pas son ancienne autorisation, et les autres sources approuvées restent accessibles. Les changements de rôle, d'activation, de connexion ou la déconnexion exacte invalident les accès concernés. La restauration purge les consentements. Les identifiants OAuth réutilisables ne sont pas stockés en clair.

Cette recette est volontairement limitée à un DNS fictif, deux sources synthétiques, une session et une durée courte ; elle ne qualifie ni l'inscription dynamique, ni la rotation/révocation de refresh tokens effectifs, ni les clients réels ou le démarrage public. Ne modifiez pas les secrets ou les données SQLite pour contourner un refus d'admission.

### Rotation de refresh token (recette explicite)

Le troisième drapeau `exerciseRefreshRotation: true` nécessite les deux capacités fictives de persistance d'état et de consentement. Il active une inscription statique de client et des durées courtes de recette, pas les durées ni l'inscription dynamique de production. L'échange de code et le renouvellement relisent le consentement exact, la session et les droits des sources. Le refresh token est consommé atomiquement et remplacé. Un rejeu clôture la famille concernée ; une barrière de révocation durable empêche aussi une émission tardive après un rejeu concurrent. Le banc HTTPS envoie également deux renouvellements simultanés du même jeton : au plus une réponse peut réussir, aucun jeton de cette famille n'est utilisable après les deux réponses, et l'autre famille reste indépendante, y compris après redémarrage. Un conflit de révocation renvoie `invalid_grant`, distinct d'une indisponibilité du stockage. Si la capacité de cette barrière est épuisée, le stockage se bloque au lieu d'autoriser une révocation oubliée. La restauration purge cet état et ne réactive pas un ancien jeton. L'interface de notifications de sécurité, CIMD, les durées de production et les essais des clients réels restent distincts.

### Inscription dynamique des clients (recette explicite)

Le quatrième drapeau `exerciseDynamicRegistration: true` nécessite aussi la recette de renouvellement. Il rend disponible l'inscription DCR réelle du fournisseur OIDC sur l'origine HTTPS fictive, exclusivement derrière le pair de proxy admis et en boucle locale. Le callback HTTPS fictif est fixé exactement par la recette. Seuls les clients publics autorisation-code/refresh, PKCE S256, une URI de retour exacte et le scope de lecture sont admis ; les champs de métadonnées réseau, secrets, identifiants choisis par le client et méthodes d'authentification alternatives sont refusés avant toute résolution. L'identifiant généré n'est pas une preuve d'identité Claude ou ChatGPT.

Le corps JSON est limité à 4 Kio, au maximum huit tentatives d'inscription par minute pendant un processus, avec un plafond durable de 32 clients immuables et une durée de 600 secondes. Aucune API de gestion de l'inscription ni jeton de gestion. Chaque client enregistré possède son propre domaine HMAC de consentement persistant; la session et les sources sont contrôlées indépendamment. Les jetons restent liés à un seul client et le rejeu/fin de session ne permettent pas de transférer ce droit. Ce banc DCR ne valide pas les métadonnées ou callbacks des clients réels, leurs durées de production ou un déploiement public.

### Découverte CIMD (recette explicite)

La capacité synthétique `clientMetadataFixture` exige l'inscription dynamique et la rotation déjà admises. Elle configure exactement un document HTTPS sous un DNS fictif, son certificat de confiance de recette et un callback du même domaine. Le fournisseur OIDC annonce le support du brouillon CIMD implémenté par la bibliothèque ; sa fonction de récupération est remplacée par un transport qui n'ouvre qu'une connexion loopback, valide le nom TLS et le CA, borne le délai à 2,5 s et le document à 4 Kio, ne suit jamais une redirection et ne transmet aucun en-tête d'identification. Le JSON est validé avant d'être remis au fournisseur : identifiant URL exact, callback et droits de lecture exacts, aucun secret, aucune URL secondaire ou clé distante. Les demandes concurrentes du même document partagent une récupération bornée ; les réponses sont reconstruites individuellement.

Le consentement présente l'URI exacte du client et reste lié à son domaine HMAC en base, avec les mêmes contrôles de session et sources que DCR. L'autorité du document est relue lors des accès et le résultat est contrôlé après lecture ; les contrôles de consentement concurrents sont sérialisés sous le bail avec une file bornée qui échoue de façon fermée. Un client de document et un client DCR distincts peuvent coexister, sans partager les droits ni la famille de renouvellement. Ce banc ne valide ni une résolution DNS publique ni les métadonnées des vrais clients, et ne doit pas servir de transport de production.

### Compatibilité des clients réels (préparation, non activée)

Les [instructions OpenAI pour l'authentification](https://developers.openai.com/plugins/build/auth) donnent, quand RFC 9207 est effectivement respecté, l'identifiant CIMD stable `https://chatgpt.com/oauth/client.json` et le callback stable `https://chatgpt.com/connector_platform_oauth_redirect`. La réponse d'autorisation doit contenir l'émetteur exact, y compris les erreurs où la redirection est permise. Les installations ne doivent pas décider qu'un client est ChatGPT sur le seul nom fourni. La métadonnée de méthodes d'authentification publiée par ChatGPT utilise une liste de méthodes ; ne sélectionner `none` que si elle est explicitement annoncée et admise par le serveur. Une préférence `private_key_jwt` n'autorise ni une clé secondaire arbitraire ni un contournement de la politique réseau. Les autres URI affichées par la configuration du connecteur ne sont pas interchangeables.

Le [guide Claude pour les connecteurs distants](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) décrit CIMD, DCR et inscription manuelle, avec callback `https://claude.ai/api/mcp/auth_callback` pour le client configuré manuellement et le besoin de renouvellement. Ne pas déduire une URI CIMD Claude non vérifiée. Ces références définissent les exigences d'interopérabilité à qualifier ; le banc précédent utilise exclusivement des noms fictifs. L'accès public et les clients réels ne sont pas encore validés.

### Qualification OAuth/MCP explicite en lecture de production

L’overlay distinct `compose.web-mcp.example.yml` active `ARRPILOT_PRODUCTION_MCP=1` uniquement avec une installation admise et le fichier privé d’approbation des sources par l’opérateur. Ce n’est pas une release publique. Le fournisseur exige `library:read` et admet les scopes `calendar:read`, `statistics:read`, `downloads:read` et `history:read` après consentement explicite. Un ancien grant bibliothèque ne gagne pas de droits au renouvellement ; les champs et outils complémentaires exigent leur scope exact. Les scopes explicites `health:read` et `diagnostics:read` permettent de lire les observations stockées des sources approuvées. L’option `ARRPILOT_PRODUCTION_OBSERVATIONS=1` active la collecte de santé, téléchargements et tendance de bibliothèque, désactivée par défaut ; recherche externe et écriture restent non admises. Le fournisseur sélectionne les liaisons réelles courantes après le consentement Web mot de passe/MFA et conserve des grants indépendants par utilisateur/client. Le jeton d’accès dure 15 minutes ; la famille de rafraîchissement a une échéance glissante de 90 jours prolongée uniquement après rotation vérifiée. Une simple lecture ne renouvelle aucune autorisation. Déconnexion explicite, changements du compte/de sécurité/de liaison, rejeu et révocation utilisateur retirent l’autorité concernée ; l’expiration passive de la session Web seule ne prolonge ni n’élargit un grant OAuth. La restauration purge tous les identifiants et grants OAuth. Le rejeu produit un événement de sécurité privé du compte, aucun envoi externe. Les identifiants et l’état OAuth sont protégés en base ; les clés API ne quittent jamais ArrPilot.

L’unique URI CIMD exacte de ChatGPT est lue via DNS public IPv4 prudemment vérifié et TLS direct épinglé (2,5 s et 4 Kio, aucune redirection ni URI secondaire). L’inscription dynamique immuable accepte uniquement les URI de callback documentées et reste libellée « client enregistré », sans assimiler son identité à Claude ou ChatGPT. Un client manuel facultatif exige les deux valeurs exactes. Un banc local de forme production vérifie PKCE, MFA persisté, consentement, initialisation MCP opaque et rejeu sans contacter un vrai fournisseur ni un Arr privé. Les vrais clients et le déploiement conteneur/proxy restent à qualifier séparément.

Suite : [administration](/fr/administration).

### Installation PWA et mode hors connexion

La route HTTPS de production fournit un manifest et des icônes locaux. Après l’ouverture de connexion ou du tableau de bord, un service worker réseau uniquement permet l’installation selon le navigateur. En cas de perte du réseau, seules les navigations exactes / et /login peuvent afficher un écran statique hors connexion. Aucun contenu authentifié, API, jeton, cookie ou requête OAuth/MCP n’est mis en cache ou rejoué. Les autres chemins restent indisponibles. L’installation iOS/Android et les navigateurs réels restent à qualifier.
