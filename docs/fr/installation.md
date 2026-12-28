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

Suite : [administration](/fr/administration).
