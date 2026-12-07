# ArrPilot — Dossier de consolidation

- [Document intégral](CAHIER_DES_CHARGES_ARRPILOT.md)
- [Chapitres canoniques et annexes](docs/specifications/index.md)
- [Backlog](BACKLOG.md)

Les spécifications ne constituent pas une implémentation. Consulter les notes de consolidation avant développement.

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
L’assistant web et le paquet CLI de production ne sont pas encore disponibles.
