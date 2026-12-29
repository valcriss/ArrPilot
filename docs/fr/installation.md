# Installation et premier essai privé

::: warning Candidat de développement
Aucune release stable de production n'est disponible. Le Compose racine est une recette isolée et non un déploiement public. N'exposez pas l'écran temporaire local et ne connectez pas vos instances personnelles aux fixtures de test.
:::

## Prérequis

Pour un dépôt cloné, utilisez les versions Node de `.node-version` et pnpm de `package.json`, un répertoire Linux privé non-root et une base jetable. Pour Docker, choisissez les images runtime et initialiseur de même build et architecture CPU.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Suivez le [parcours de première lecture privée](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md) pour créer une base neuve et une clé d'installation indépendante de 32 octets. Conservez la clé séparément de la sauvegarde, lisible uniquement par l'opérateur. Ne la régénérez jamais pour rouvrir une installation configurée.

## Recette Docker (hors ligne)

Copiez `.env.example` vers un nouveau fichier `.env` privé et sélectionnez les deux références d'images déjà chargées issues du même build. Le Compose racine ne télécharge aucune image et ne publie aucun port. Rendez et vérifiez le plan avec la [procédure preflight](https://github.com/valcriss/ArrPilot/blob/main/docs/docker-installation-preflight.md), puis uniquement sur la base de recette :

```sh
docker compose --env-file .env --profile maintenance run --rm --no-deps --pull never first-run
docker compose --env-file .env --profile preflight up -d --no-deps --no-build --pull never server
docker compose --env-file .env --profile preflight ps
```

Un processus sain ne prouve pas la disponibilité fonctionnelle complète. Arrêtez-le avec le même projet et `docker compose --env-file .env --profile preflight stop server`. Ne supprimez pas le volume nommé.

Le [guide du candidat GHCR](https://github.com/valcriss/ArrPilot/blob/main/docker/recette/README.md) décrit les packages distincts, digests exacts et preuves requises. N'utilisez pas un tag non vérifié ni ne présentez un candidat comme une release stable. Le proxy HTTPS et les clients externes nécessitent une recette séparée.

## Préparer une configuration sécurisée de production (hors ligne)

La commande `node apps/server/dist/local-admin.js preflight-production` vérifie, sans ouvrir de port ni de base, les paramètres d'une future installation derrière un seul proxy HTTPS. Elle s'exécute sous l'utilisateur Linux non root destiné au service, avec les chemins **internes** de données et de sauvegarde (`ARRPILOT_DATA_PATH`, `ARRPILOT_BACKUP_PATH`), absolus, séparés, détenus par cet utilisateur et de mode `0700`. Les secrets indépendants sont fournis chacun sous forme de 64 chiffres hexadécimaux minuscules ou dans un fichier privé (`_FILE`), hors des deux répertoires persistants. Ne fournissez pas simultanément la valeur et le fichier. Les fichiers doivent être lisibles uniquement par leur propriétaire, sans lien symbolique ou lien physique supplémentaire. Le contrôle compare leur contenu effectif sans l'afficher.

Indiquez une origine HTTPS canonique (nom DNS, sans chemin ni barre finale), les seules IP/CIDR du proxy effectivement autorisé (`ARRPILOT_TRUST_PROXY`), une publication loopback et le port hôte valide. Pour un réseau de proxy Docker partagé, la suppression réelle du port publié reste à vérifier séparément. N'utilisez jamais `true`, `*`, une famille d'adresses entière ou des en-têtes transférés depuis un client non approuvé.

Le code de sortie `0` et `configuration-and-local-access-checked` ne prouvent **ni le démarrage de production, ni TLS, ni le proxy, ni la base**. Le code `3` signale un contrôle bloqué. Le rapport est masqué et ne contient aucune valeur, clé ou chemin saisi. Le Compose à la racine reste celui de répétition isolée ; ne le redirigez pas vers Internet.

### Qualification du transport avant ouverture publique

Le banc de recette local combine un vrai proxy TLS à certificat vérifié et des routes HTTP internes. L'admission navigateur partage les gardes de transport entre les modes loopback et proxy HTTPS, conserve des cookies distincts et ne laisse une navigation externe qu'atteindre la page de connexion. Les en-têtes de transfert fournis par un client ne servent jamais d'identité ; la connexion et les données nécessitent encore l'authentification et les droits du compte.

Le banc OAuth/MCP utilise un nom DNS HTTPS fictif, une inscription statique de client et un callback exact, un véritable fournisseur OIDC avec PKCE et une approbation synthétique séparée. Le SDK lit le catalogue synthétique uniquement avec le jeton émis ; le retrait d'une source préserve l'autre, et la fin de la session d'approbation invalide le jeton. Les routes de recette ne sont **pas montées au démarrage normal**. Les clés et l'état OAuth sont temporaires, aucune inscription dynamique/production, aucun vrai client, ni données personnelles. Il reste à raccorder le stockage, l'authentification Web et le consentement persistants, à qualifier les proxies et l'installation réelle avant d'exposer le service.

### Recette de la session Web persistée

La composition de répétition `startPersistentWebRehearsal` utilise désormais une vraie base SQLite vérifiée sous bail exclusif. Elle refuse d'écouter si l'installation n'est pas initialisée, si l'administrateur n'est pas configuré avec MFA confirmé, si les paramètres sont inattendus ou si le nom d'hôte n'est pas fictif. Elle n'est montée ni par le serveur normal ni par une configuration de production publique.

La clé de chiffrement contrôlée n'est pas relue après admission ; une clé distincte issue du secret de session lie les cookies Secure à cette installation. Un second domaine HMAC protège le consentement contre les requêtes forgées. L'utilisateur de test passe le mot de passe et le vrai TOTP, peut retrouver sa session après redémarrage, et perd l'accès si la clé de session change ou s'il se déconnecte. La déconnexion révoque uniquement la session authentifiée dans la base.

Le banc optionnel relie cette vraie session Web, le consentement explicite protégé par CSRF et les droits SQLite de sources synthétiques au fournisseur OIDC de recette. Le SDK lit uniquement la source consentie, pas toutes les sources attribuées au compte. La déconnexion révoque le jeton et reste effective après redémarrage. Le fournisseur et les données de catalogue restent des fixtures locales : aucune source Arr personnelle, inscription dynamique ou persistance de l'état OAuth en production. La qualification native des images et le véritable démarrage derrière un proxy restent nécessaires.

Suite : [administration](/fr/administration).
