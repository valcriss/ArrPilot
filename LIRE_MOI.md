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
