# Socle Docker local / Local Docker foundation

## Français

Cette image de test ne publie aucun port. Le serveur ne quitte pas
`127.0.0.1`, même dans un conteneur. Ce lot ne fournit ni déploiement
de production, ni interface Web servie par le conteneur, ni accès aux
instances Arr. Ne pas ajouter de montage média ou de socket Docker.

```sh
docker build --pull --tag arrpilot-local:smoke .
bash tests/docker/smoke.sh arrpilot-local:smoke
```

Le test utilise un volume neuf supprimé à la fin, sans compte ni instance
de production, sous UID/GID 10001, avec système en lecture seule hors volume
et `/tmp`, sans capacités et sans réseau externe. Il vérifie le processus,
l’arrêt sur SIGTERM, le redémarrage, la libération du verrou SQLite et
l’écoute temporaire de l’administration sur la seule boucle locale.
La configuration initiale n’apparaît pas sur le port du serveur courant.

Le contrôle Docker appelle `/health/live`, pas `/health/ready`. L’état
Docker `healthy` signifie que le processus répond, pas que l’installation
est prête : `/health/ready` renvoie encore 503. Le test construit une base
jetable ; le serveur n’effectue aucune migration au démarrage. L’installation
initiale de production, la publication GHCR et les fichiers Compose de
release restent hors de ce lot.

## English

This test image publishes no ports. The server stays on `127.0.0.1`, even
inside a container. This slice does not provide production deployment, a
container-served Web UI, or access to Arr instances. Do not mount media or
the Docker socket.

Use the commands above to build and smoke-test the image locally. The test
uses a new disposable volume, no production accounts or instances, and
UID/GID 10001. The filesystem is read-only except the volume and `/tmp`,
with no capabilities or external network. It verifies liveness, graceful
SIGTERM, restart, SQLite lease release, and the temporary admin listener
bound only to loopback. Initial setup is not served on the regular port.

Docker health checks call `/health/live`, not `/health/ready`. A `healthy`
container is responding, not operationally ready: `/health/ready` still
returns 503. The test seeds a disposable database; the server does not
migrate on startup. Production first-run installation, GHCR publishing,
and release Compose files remain out of scope.
