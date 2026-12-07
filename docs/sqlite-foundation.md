# Socle SQLite / SQLite foundation

## Français

La première migration crée les réglages non sensibles de l’installation,
sans compte, secret, configuration Arr ou contenu média. Son exécution
n’est pas branchée au démarrage du serveur. L’état de disponibilité ne
change pas et aucune base en service ne doit être utilisée pour tester ce lot.

Le test crée une base temporaire, exécute la migration Prisma versionnée
puis la relance pour contrôler que les données ne sont pas modifiées.
Il vérifie aussi qu’une sauvegarde SQLite native capture les écritures
validées dans le journal WAL avant un changement ultérieur. Il ne valide
pas la procédure de sauvegarde ou de restauration de production.

## English

The baseline migration creates non-sensitive installation settings, without
users, secrets, Arr configuration or media content. It is not wired into
server startup or readiness. Do not exercise this slice against a live database.

The test creates a temporary database, deploys the versioned Prisma migration
and runs it again to check that data is preserved. It also checks that a
native SQLite backup includes committed writes in the WAL before a later
update. This is not a production backup or restore workflow.

```sh
pnpm --filter @arrpilot/database test:migrations
```

La CLI Prisma est épinglée à une version stable de la branche 7 ; les scripts
d’installation de Prisma et de son paquet moteur restent désactivés.
La CLI peut récupérer le moteur par le mécanisme officiel à la première
exécution. `node:sqlite` sert uniquement aux vérifications de ce lot et
n’est pas branché au serveur.

The Prisma CLI is pinned to a stable version of the 7.x series. Prisma and
engine install scripts stay disabled. On its first run the CLI may retrieve
its engine through the official mechanism. `node:sqlite` is used only by the
checks in this slice, not by the server.

L’override temporaire d’`effect` ne cible que la dépendance de
`@prisma/config@7.10.1` et doit être réévalué à la mise à jour de Prisma.
The temporary `effect` override only applies to the dependency of
`@prisma/config@7.10.1`. Reassess it when updating Prisma.
[Advisory / avis de sécurité](https://github.com/advisories/GHSA-7589-6fvf-x4pw).
