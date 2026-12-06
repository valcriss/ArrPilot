# 21 — Déploiement et exploitation en production

<a id="dep-001"></a>

**DEP-001 — Distribution.** Docker Engine/Compose V2 sur Linux, un conteneur ArrPilot, SQLite, images publiques GHCR AMD64/ARM64 (CICD-004–007), aucun Node/pnpm/Prisma/code source requis sur hôte, pas de Redis/PostgreSQL/Prometheus obligatoire. Sonarr/Radarr existants et privés. Serveur dédié/VPS support officiel ; Portainer compatible ; NAS Synology/QNAP/Unraid, Raspberry Pi 4/5 64 bits, VM Linux Proxmox selon validation ; Docker Desktop Windows/macOS tests ; Kubernetes, HA multi-réplica, synchro multi-ArrPilot, install native hors dev, SaaS et administration serveur hors V1. Minimum envisagé 1 vCPU/256 Mo/1 Go stockage, recommandé 2 vCPU/512 Mo–1 Go/5 Go, confirmer benchmarks ; ne comprend pas bibliothèques Arr. Profil léger 1 vCPU/512m, standard 2/1g, large 4/2g ; limites ajustables.

<a id="dep-002"></a>

**DEP-002 — Fichiers de production obligatoires.** À la racine du dépôt `docker-compose.yml` de production (image GHCR, aucune directive `build`) et `.env.example` complet avec variables commentées et aucun secret réel. Fichiers dev/test distincts. `docker/traefik/docker-compose.traefik.yml`, `docker/nginx/arrpilot.conf.example`, `docker/caddy/Caddyfile.example`, `docker/secrets/docker-compose.secrets.yml`. Release fournit ces fichiers et archive `arrpilot-deployment.zip` ; version exacte dans `.env.example` de release, `latest` possible après stable. Nom OWNER à remplacer lors création dépôt. Les fragments suivants décrivent le contrat attendu ; ils ne sont pas exécutables avant que l'image, healthcheck et chemins existent. CI doit tester les fichiers réels et leur fusion.

### Exemple de référence — docker-compose.yml (production)

```yaml
name: arrpilot
services:
  arrpilot:
    image: ghcr.io/OWNER/arrpilot:${ARRPILOT_VERSION:-latest}
    restart: unless-stopped
    init: true
    environment:
      NODE_ENV: production
      TZ: ${TZ:-Europe/Paris}
      ARRPILOT_PUBLIC_URL: ${ARRPILOT_PUBLIC_URL:?Required}
      ARRPILOT_BIND_ADDRESS: 0.0.0.0
      ARRPILOT_PORT: 8080
      ARRPILOT_DEFAULT_LANGUAGE: ${ARRPILOT_DEFAULT_LANGUAGE:-en}
      ARRPILOT_ENCRYPTION_KEY: ${ARRPILOT_ENCRYPTION_KEY:-}
      ARRPILOT_SESSION_SECRET: ${ARRPILOT_SESSION_SECRET:-}
      ARRPILOT_TRUST_PROXY: ${ARRPILOT_TRUST_PROXY:-false}
      ARRPILOT_DATA_PATH: /app/data
      ARRPILOT_BACKUP_PATH: /app/backups
      ARRPILOT_LOG_LEVEL: ${ARRPILOT_LOG_LEVEL:-info}
      ARRPILOT_METRICS_ENABLED: ${ARRPILOT_METRICS_ENABLED:-false}
    ports:
      - "${ARRPILOT_BIND_IP:-127.0.0.1}:${ARRPILOT_PORT:-8080}:8080"
    volumes:
      - ${ARRPILOT_DATA_PATH:-./data}:/app/data
      - ${ARRPILOT_BACKUP_PATH:-./backups}:/app/backups
    read_only: true
    tmpfs:
      - /tmp:size=64m,mode=1777
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    mem_limit: ${ARRPILOT_MEMORY_LIMIT:-512m}
    cpus: ${ARRPILOT_CPU_LIMIT:-2.0}
    stop_grace_period: 60s
    healthcheck:
      test: [CMD, node, /app/dist/server/healthcheck.js]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 60s
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "5"
```

### Exemple de référence — .env.example

```dotenv
# ArrPilot - Production environment (pin to release version before 1.0.0)
ARRPILOT_VERSION=latest
# Public HTTPS origin (replace with your own domain)
ARRPILOT_PUBLIC_URL=https://arrpilot.example.com
# Host-side published address/port; inside the container always 0.0.0.0:8080
ARRPILOT_BIND_IP=127.0.0.1
ARRPILOT_PORT=8080
# Set trusted proxy IPs/CIDRs explicitly for your installation
ARRPILOT_TRUST_PROXY=false
# Regional settings
TZ=Europe/Paris
ARRPILOT_DEFAULT_LANGUAGE=fr
# Generate each secret independently: openssl rand -hex 32
# Do not commit .env; see Docker secrets overlay for _FILE variants
ARRPILOT_ENCRYPTION_KEY=
ARRPILOT_SESSION_SECRET=
# Host-side persistent storage paths
ARRPILOT_DATA_PATH=./data
ARRPILOT_BACKUP_PATH=./backups
# Resource limits
ARRPILOT_MEMORY_LIMIT=512m
ARRPILOT_CPU_LIMIT=2.0
# Logs: fatal, error, warn, info, debug, trace
ARRPILOT_LOG_LEVEL=info
# Optional metrics; protected even when enabled
ARRPILOT_METRICS_ENABLED=false
```

<a id="dep-003"></a>

**DEP-003 — Port et chemins.** Interne conteneur `0.0.0.0:8080`, port hôte configuré et limité à `127.0.0.1` par défaut pour proxy hôte ; ne pas confondre `ARRPILOT_PORT` utilisé par Compose côté hôte et port interne fixé par environnement conteneur. Proxy Docker partagé : supprimer entièrement `ports` via overlay Compose compatible/testé, pas simplement ajouter des labels. Les chemins `.env` data/backup côté hôte sont bind mounts `./data`/`./backups` vers `/app/data`/`/app/backups` ; volumes nommés compatibles. Aucun montage média. `/tmp` mémoire. UID/GID fixe de référence 10001 non root dans image ; créer répertoires, `chown`/chmod adaptés, vérifier permissions au startup sans démarrer root. Documenter remappage/rootless/NAS et chemins absolus pour Portainer. Le proxy doit être déclaré de confiance par IP/CIDR spécifique, vérifier sa configuration avant exposition ; jamais `trust all` par défaut.

<a id="dep-004"></a>

**DEP-004 — Dockerfile.** Multi-stage dependencies (Node LTS/pnpm/lockfile), build TypeScript/React/MCP Apps/Prisma, production deps, runtime minimal non root et healthcheck. Debian Slim privilégié, Alpine étudié selon compatibilité native ; versions/base épinglées et mises à jour. Image finale sans TypeScript, Playwright, Storybook, Vitest, Git, compilateurs ni secrets ; inclut CLI/migrations/runtime et ressources statiques. Tests vrais AMD64/ARM64, système lecture seule, capacités supprimées, tmpfs, pas socket Docker. Init, arrêt gracieux 60 s, restart `unless-stopped`.

<a id="dep-005"></a>

**DEP-005 — Installation initiale.** Récupérer Compose et `.env.example` d'une release correspondante, jamais besoin de `git clone` ou compilation. Exemple :

```bash
mkdir arrpilot && cd arrpilot
# Récupérer docker-compose.yml et .env.example de la release choisie
cp .env.example .env
chmod 600 .env
mkdir -p data backups
sudo chown -R 10001:10001 data backups
sudo chmod 700 data backups
# Générer deux secrets indépendants et les reporter dans .env
openssl rand -hex 32
openssl rand -hex 32
# Renseigner URL publique, version et proxy ; vérifier les paramètres
# Configurer le reverse proxy et le DNS avant exposition publique
# Ne pas afficher une configuration résolue contenant des secrets dans des logs publics
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail=100 arrpilot
```

Récupérer jeton bootstrap local à usage unique via CLI, créer premier admin, MFA, première instance Sonarr ou Radarr, paramètres par défaut, autres instances, MCP, notifications/sauvegardes selon besoin. Aucun compte par défaut ; empêcher prise de contrôle du premier admin depuis Internet. L'assistant peut terminer après un seul service, l'autre ajouté plus tard. Configurer l'exposition publique seulement si nécessaire ; accès local sans Internet possible pour fonctions web/Arr locales, selon configuration HTTPS et certificats. Une coupure Internet n'entraîne pas de contrôle licence distant.

<a id="dep-006"></a>

**DEP-006 — Reverse proxies.** Exemple Traefik overlay pour réseau externe `proxy` existant, service port 8080, Host `${ARRPILOT_DOMAIN}`, entrypoint websecure, TLS/certresolver `${TRAEFIK_CERT_RESOLVER:-letsencrypt}`, label `traefik.docker.network=${TRAEFIK_NETWORK:-proxy}`, réseau externe et default. Variables documentées, suppression du port hôte et proxy de confiance dans version finale ; tester les règles de fusion selon Compose supporté. Fournir exemples Nginx et Caddy, guide Nginx Proxy Manager, Apache facultatif. Streamable HTTP, SSE sans buffering inadapté, timeouts compatibles 90 s et flux longs, endpoints OAuth et MCP Apps préservés, pas de modification des URI de redirection. HTTPS public obligatoire pour assistants distants ; pas de certificat autosigné public recommandé. Sonarr/Radarr non exposés publiquement. Tunnels HTTPS facultatifs, Secure MCP Tunnel OpenAI si compatible, VPN/Tailscale privé utile admin mais ne garantit pas accès cloud des assistants. Ne pas imposer fournisseur.

<a id="dep-007"></a>

**DEP-007 — Connexions Arr et diagnostic public.** URLs `http://sonarr:8989`/`http://radarr:7878` si réseau Docker partagé, IP LAN explicite, HTTPS privé ou sous-chemin ; `localhost` dans conteneur = ArrPilot. Documenter réseau commun ou accès réseau hôte autorisé. Vérifier DNS, TLS, endpoint MCP, métadonnées OAuth, proxy et dernières véritables connexions hôtes ; tests locaux ne prouvent pas accessibilité externe. Sans Internet : admin, bibliothèque locale, statistiques, backups et comptes restent disponibles si services locaux ; recherche catalogue et notifications dépendent des sources, Claude/ChatGPT distants et mises à jour non disponibles.

<a id="dep-008"></a>

**DEP-008 — Health et redémarrage.** `/health/live` processus, `/health/ready` disponibilité locale, détails auth et métriques facultatives. Healthcheck Docker ne dépend pas de tous les Arr. `unhealthy` n'implique pas redémarrage automatique ; `restart: unless-stopped` traite arrêt processus/serveur selon politique, respecte arrêt volontaire. Config invalide/secrets/migration : refuser mode opérationnel, logs clairs, éviter boucles destructrices. Délai grace 60 s, réconciliation des opérations après arrêt. CLI `doctor` fournit état environnement/clé/permissions/SQLite/schéma/URL/Arr/backups/SMTP sans secret.

<a id="dep-009"></a>

**DEP-009 — Mise à jour et rollback.** `docker compose pull && docker compose up -d` pour latest stable ou après changement `ARRPILOT_VERSION` exact. Lire notes de version et adapter Compose/.env si nécessaire ; vérifier backup, arrêt gracieux, migration sauvegardée, reprise et health. Version fixe recommandée pour stabilité ; Portainer/Watchtower ou équivalent/Diun/Renovate/scripts compatibles selon environnement, aucune mise à jour interne automatique. Retour version précédente uniquement si schéma compatible, sinon arrêt/restauration backup pré-migration/clé correspondante, redémarrer version compatible. Ne pas présenter simple downgrade comme restauration totale.

<a id="dep-010"></a>
**DEP-010 — Sauvegardes et récupération.** Quotidienne 03 h, 7/4/6 rétention selon HLT-007, manuelle et avant migration. `docker compose exec arrpilot arrpilot backup create` ; externaliser archives terminées via Restic/Borg/Rclone/rsync/NAS/disque/objet, pas de système cloud natif V1. Restaurer avec procédure hors ligne ou maintenance exclusive web : arrêter opérations, identifier archive/version/clé, vérifier intégrité, sauvegarder état actuel si possible, restaurer, démarrer compatible, invalider sessions/grants et vérifier règles avant réactivation. Documenter commandes hors ligne (conteneur de maintenance `docker compose run --rm --no-deps ...`, commande finale à tester) et empêcher double ouverture concurrente DB. Transfert serveur : Compose, `.env` sécurisé, clés, backup cohérent et éventuellement archives, pas de média, image récupérée GHCR ; AMD64 ↔ ARM64 validé, arrêt ancienne instance avant reprise pour éviter deux schedulers actifs.

<a id="dep-011"></a>

**DEP-011 — Secrets Docker.** Alternative `_FILE` via overlay, variables non-file mises à vide, fichiers `/run/secrets/encryption_key` et `/run/secrets/session_secret` en lecture seule, permissions utilisateur non root, refus double source. Ne pas commiter les fichiers. Exemple indicatif :

```yaml
services:
  arrpilot:
    environment:
      ARRPILOT_ENCRYPTION_KEY: ""
      ARRPILOT_SESSION_SECRET: ""
      ARRPILOT_ENCRYPTION_KEY_FILE: /run/secrets/encryption_key
      ARRPILOT_SESSION_SECRET_FILE: /run/secrets/session_secret
    secrets: [encryption_key, session_secret]
secrets:
  encryption_key:
    file: ./secrets/encryption_key
  session_secret:
    file: ./secrets/session_secret
```

<a id="dep-012"></a>

**DEP-012 — Exploitation et guides.** `docker compose up -d`, `stop`, `restart arrpilot`, `ps`, `logs -f arrpilot`, `logs --since=1h`, `logs --tail=100`, `pull`, `docker stats`, CLI version/health/doctor/backup. Stdout JSON, rotation 10 Mo ×5 ; audit SQLite. Uptime Kuma, Prometheus/Grafana/Alertmanager, Loki/Dozzle/Portainer facultatifs, métriques protégées. NAS : Compose, UID/GID, stockage, réseau, reverse proxy, ressources ; Pi 64 bits, SSD recommandé vs microSD, pas de 32 bits ; Portainer stack avec chemins absolus et variables. Dépannage : port, permissions, secrets, URL Docker, API auth, TLS/OAuth/clients, proxy timeout, SQLite verrouillé/migration, OOM, rapport anonymisé JSON/texte. Ne jamais inclure clés/jetons/URL secrètes dans support public.

<a id="dep-013"></a>

**DEP-013 — Fichiers de release et checklist.** Fournir Compose, `.env.example`, overlay Traefik/secrets, exemples Nginx/Caddy, SBOM, checksums, notes, archive déploiement et code source. Version exacte correspondant à release, checksums vérifiables. Checklist : Docker/Compose, fichiers, répertoires/droits, secrets, URL/DNS/HTTPS, proxy, pull/health, admin/MFA, instances disponibles, Claude/ChatGPT, backups/copie externe. Préproduction distincte, clés/comptes/DB/domaines et notifications de test ; aucune automatisation par défaut. Exclure installation automatique Arr/proxy, SSH/pare-feu, Docker socket, clusters, SaaS, mise à jour interne.

## Validation de chapitre

- **AC-21-01** — Installer réellement depuis release GHCR publique sur AMD64/ARM64 sans compilation ; Compose root sans build, `.env.example` complet, startup refuse secret invalide, droits UID corrects et FS lecture seule.
- **AC-21-02** — Vérifier Traefik (sans port hôte), Nginx/Caddy, TLS/proxy et flux MCP/OAuth/SSE ; bootstrap protégé et instances privées accessibles.
- **AC-21-03** — Redémarrage, mise à jour, migration, backup/restore, rollback, migration de serveur et maintenance hors ligne ; données persistantes et aucune duplication d'automatisation.
- **AC-21-04** — Vérifier health malgré panne Arr, logs masqués, CLI et rapports ; fonctionnement sans Redis/PostgreSQL/Prometheus ; tag numérique sans v déclenche publication GHCR.
