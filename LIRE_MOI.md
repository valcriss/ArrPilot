# ArrPilot

ArrPilot est un projet de serveur MCP et d’interface Web auto-hébergés pour
Sonarr et Radarr. La démo locale propose une connexion à deux facteurs, des
catalogues simulés et les mêmes lectures dans le Web et le MCP, selon les
droits du compte. Elle ne se connecte à aucune instance réelle. Il n’y a
ni version de production ni accès MCP public.

- [Essayer la démo Web et MCP](docs/local-demo.md#parcours-web-et-mcp-a-rejouer)

- [Document intégral](CAHIER_DES_CHARGES_ARRPILOT.md)
- [Chapitres canoniques et annexes](docs/specifications/index.md)
- [Backlog](BACKLOG.md)

Les spécifications décrivent la cible, pas l’ensemble des fonctions déjà disponibles.

## Démarrage développeur

Installe la version de Node.js indiquée dans `.node-version` et la version de pnpm indiquée dans `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test:coverage
pnpm exec playwright install chromium
pnpm test:e2e
pnpm dev
```

Le socle écoute sur `127.0.0.1:3000`. La route `/health/live` vérifie que le processus répond ; `/health/ready` reste indisponible tant que les dépendances de démarrage ne sont pas vérifiées. Il ne faut fournir ni clé Arr ni autre secret pour ces essais.

Le [test Docker local](docs/local-docker.md) vérifie l’image du serveur sans
droits root, sans publier de port ni connecter d’instance Arr.

Pour une première lecture depuis le dépôt plutôt que la démo simulée,
consulte le [parcours local privé Sonarr/Radarr](docs/local-private-read.md).

## Commande locale d’initialisation pour le développement

Sur une base **de développement** locale déjà migrée, avec WAL activé, arrête
le serveur et renseigne son chemin absolu dans `ARRPILOT_DATABASE_FILE`.
Depuis la racine du dépôt, après `pnpm build`, ouvre un terminal interactif
privé :

```sh
node apps/server/dist/local-admin.js bootstrap-token
```

Le jeton s’affiche une seule fois, expire après 15 minutes et remplace tout
jeton encore en attente. Seules son empreinte et son expiration sont stockées.
Ne redirige pas la sortie, n’utilise pas un terminal enregistré ou partagé,
et ne colle pas le jeton dans un journal, des arguments shell ou une discussion.
Cette commande sert à initialiser une base de développement. Le lanceur de démo utilise une base temporaire séparée. Aucun paquet CLI de production n’est publié.
