# Recette isolée GHCR / Isolated GHCR candidate

## FR

Cette étape distribue des **candidats de recette**, pas une release
d'ArrPilot. Les deux packages dédiés
`ghcr.io/valcriss/arrpilot-candidate` et
`ghcr.io/valcriss/arrpilot-initializer-candidate` ne sont pas le package
officiel versionné. Les tags `sha-<commit>-run-<run-id>` servent à la
traçabilité. Aucun `latest`, tag numérique ou GitHub Release n'est créé.

### Publication contrôlée

Déclencher manuellement **Publish isolated candidate** depuis `main`
protégée, avec le SHA exact de la branche et l'identifiant de sa CI de
push réussie. Le workflow refuse une autre branche, un SHA différent, une
CI non réussie ou un dépôt différent. Il construit les images sur deux
runners natifs, teste le runtime/initialiseur et le Compose, scanne les
deux images avec Trivy (version et empreintes des binaires épinglées) et
produit les SBOM SPDX. Toute vulnérabilité haute ou critique ou secret
détecté bloque la publication ; les rapports des deux images sont
conservés même si l'une échoue. La base Node LTS Alpine est épinglée à
un digest multiarchitecture et ses paquets de sécurité sont mis à jour
depuis le dépôt stable signé. Les modules SQLite sont compilés nativement
pour musl, et le moteur de migration Prisma est préparé avant l'exécution
hors réseau. Ni le runtime ni l'initialiseur n'embarquent npm, pnpm ou les
outils de compilation et de test ; seul l'initialiseur conserve la CLI
Prisma. Les inventaires de paquets restent intacts pour les scans.
Les archives compressées sont conservées un jour (rapports et SBOM 30 jours). Elles sont vérifiées par SHA-256, chargées sans
reconstruction dans le job qui seul possède la permission packages write.
Les manifestes distants doivent pointer vers les configs testées ; les
index ne contiennent que linux/amd64 et linux/arm64. Un tag existant
n'est réutilisé que si les preuves correspondent, jamais écrasé par une
image différente. Si GHCR renvoie exactement `unknown blob` pendant un
push, ce même transfert peut être tenté au maximum quatre fois, avec
relecture du manifest distant avant une nouvelle écriture. Les erreurs
d'accès et les manifestes discordants restent bloquants.
Un nouveau déclenchement produit une référence distincte. Une reprise avec les mêmes archives est possible durant leur rétention ; passé ce délai, lancer un nouveau candidat.

L'attestation GitHub porte sur les deux index. Les images doivent être
pullables **sans identifiants** sur les deux architectures et refaire
la recette Compose ; seuls les runs terminés avec l'artefact
`isolated-candidate-verified-<attempt>/candidate-verified.json` peuvent
être utilisés sur l'hôte. Une visibilité GHCR non publique peut demander
une intervention de configuration des packages. Une publication
partielle ne constitue pas un candidat validé.

### Installer la stack de recette

Les deux valeurs de digest exactes sont dans le reçu validé. Prévoir un
projet neuf dédié `arrpilot-recette` sans volume ou stack existants. Ne
copier aucun secret dans GitHub, le Compose ou les logs. Le Compose
initial ne contient aucun service Arr, aucun port publié, aucune
connexion réseau. L'initialiseur prépare une nouvelle SQLite puis sort ;
le serveur démarre seulement après son succès. Son healthcheck valide la
**vie du processus**, pas la disponibilité fonctionnelle : l'endpoint de
readiness reste volontairement `not_ready` tant que le serveur ordinaire
n'expose pas le parcours Web authentifié. Aucun compte n'est créé et
aucune source n'est interrogée par ce déploiement.

Sur Infra Monserveur, prévisualiser le Compose complet
`docker/recette/compose.yaml` avec les deux variables de
`.env.example`, vérifier les images et le volume dédié, confirmer puis
déployer la révision précise. Vérifier opération, état du serveur et
sortie 0 de l'initialiseur. Ne pas modifier une autre stack ni ouvrir
de routage public. Pour une mise à jour ultérieure, vérifier sauvegarde
et compatibilité du schéma avant toute nouvelle révision ; un retour
d'image seul n'est pas sûr après une migration incompatible.

### Première configuration locale (étape opérateur séparée)

Une personne ayant un accès terminal explicite à cet hôte peut ensuite
utiliser l'overlay `operator.compose.yaml` avec le **même projet et les
mêmes digests**, serveur ordinaire arrêté. Ces profils manuels ne font
pas partie du déploiement Infra par défaut :

```sh
docker compose -p arrpilot-recette --env-file .env -f compose.yaml stop server
docker compose -p arrpilot-recette --env-file .env -f compose.yaml -f operator.compose.yaml \
  --profile operator run --rm --no-deps operator bootstrap-token
docker compose -p arrpilot-recette --env-file .env -f compose.yaml -f operator.compose.yaml \
  --profile operator run --rm --no-deps operator bootstrap-terminal
```

Terminer l'enrôlement TOTP via `totp-terminal`, avec une clé d'installation
privée mode 0600 lisible uniquement par l'UID 10001, montée en lecture
seule et jamais passée en argument ou log. Voir
[le guide opérateur](../../docs/docker-installation-preflight.md) et
[la procédure Web/MCP](../../docs/local-private-read.md). Le profil
`private-web` n'expose que les écoutes loopback existantes du serveur
local ; ne pas ajouter de proxy public ni de port. Depuis un poste
distinct, utiliser un tunnel SSH local explicite vers le port loopback
imprimé sur l'hôte. L'accès aux instances Arr personnelles exige une
approbation distincte. Ne pas désactiver TLS. Ce lot ne prétend pas avoir
validé l'installation sur un serveur utilisateur, le login distant ou
les sources personnelles.

### Web privé à port fixe (profil candidat manuel)

Après bootstrap et TOTP, sur un **hôte Linux de recette**, l'overlay
`private-web-service.compose.yaml` fournit un parcours Web privé sans
terminal interactif, sur une adresse **127.0.0.1 uniquement**. Arrêter
d'abord le service ordinaire qui détient le verrou de la même base.
Le profil utilise le digest runtime candidat déjà chargé, le même
volume et le fichier de clé privée en lecture seule. Fixer un port libre
non privilégié dans `ARRPILOT_PRIVATE_WEB_PORT` et le chemin absolu de la
clé dans `ARRPILOT_PRIVATE_WEB_KEY_FILE`. Vérifier que le port est libre
et qu’aucun proxy ou routage existant ne le cible. Ni la valeur de clé ni une URL de
source ne doivent être ajoutées à l'environnement. Les journaux du
conteneur sont désactivés ; le healthcheck indique la vie du serveur,
pas la réussite d'une connexion authentifiée ou d'une lecture Arr.
Le vérificateur de recette exige deux rendus JSON issus des mêmes fichiers
Compose : le modèle résolu et le modèle non interpolé, non normalisé et
sans résolution des chemins. Compose v2 peut omettre le booléen
`create_host_path: false` dans le modèle résolu, tandis que Compose v5
peut omettre `true`. Seul le rendu brut doit donc prouver explicitement
`false` pour chaque fichier privé. Un rendu brut absent ou ambigu est
refusé.

Depuis la copie de cette recette, avec le profil explicitement accepté :

```sh
docker compose -p arrpilot-recette --env-file .env -f compose.yaml stop server
docker compose -p arrpilot-recette --env-file .env -f compose.yaml \
  -f private-web-service.compose.yaml --profile private-web-service config
docker compose -p arrpilot-recette --env-file .env -f compose.yaml \
  -f private-web-service.compose.yaml --profile private-web-service up -d private-web-service
```

Ouvrir `http://127.0.0.1:<port choisi>` sur l'hôte de recette ; depuis
un autre poste, seul un tunnel SSH local séparément autorisé convient.
Le mode **setup** ne lit pas d'instance Arr et conserve le parcours
de configuration locale. Pour les sources **fictives** déjà préparées,
autorisées et épinglées, un opérateur peut arrêter ce service puis relancer
le même profil avec `-f private-web-active.compose.yaml` et
`ARRPILOT_PRIVATE_WEB_APPROVAL_FILE` pointant sur le fichier privé
d'approbation exact, monté en lecture seule. Le mode **active** réutilise
les mêmes contrôles de droits et de TLS ; aucune activation de source ou
autorisation n'est inventée. Les planificateurs, observateurs périodiques,
notifications externes et essai OAuth MCP ne sont pas activés par ce
service. Le choix de la cible et la confirmation explicite restent
obligatoires pour les écritures sur les fixtures.

Le service est manuel, sans redémarrage automatique ni ports publiés.
Il utilise le réseau hôte Linux pour l'écoute loopback, pas un proxy
public. Ne pas intégrer cet overlay à la recette Infra par défaut sans
accord distinct, ne pas l'utiliser comme Compose de production et ne pas
le pointer sur des sources personnelles. La CI native AMD64/ARM64 et la
vérification après pull anonyme du candidat incluent un essai du service
sur un volume jetable, avec clé synthétique, écoute loopback exacte,
refus de l'en-tête Host forgé et des accès non authentifiés, arrêt et
libération du volume. Cet essai ne tourne que sur les runners Linux
GitHub hébergés, pas sur un hôte utilisateur. Pour arrêter, utiliser
`stop private-web-service` avec les mêmes fichiers/projet ; ne jamais
supprimer le volume existant. Ce lot ne valide ni Docker Desktop, ni
l'exposition HTTPS, ni les vrais clients Claude/ChatGPT.

## EN

Manually dispatch **Publish isolated candidate** on protected main with
its exact revision and successful push CI run. Native AMD64/ARM64 lanes
build, test and scan the exact runtime/initializer pair, retain checksummed
archives and SPDX SBOMs, and only then publish to the two candidate GHCR
packages. The registry indexes bind the tested configs; existing tags
must match before reuse. An `unknown blob` from GHCR permits at most
four attempts on that same image, checking for a committed manifest
before another write. Access errors and mismatched manifests remain fatal.
No latest, release tag or automatic publication.
The final verified artifact requires anonymous pulls, provenance
verification and an isolated Compose smoke on both native architectures.
A partial publish is not a verified candidate. Both scan reports are
retained even when either image is blocked. The Node LTS Alpine base is
pinned by its multiarchitecture digest and security packages are updated
from the signed stable repository. SQLite modules are built natively
for musl and the Prisma migration engine is staged before offline use.
Neither final image contains npm, pnpm or build/test tools; only the
initializer retains the Prisma CLI. Package inventories remain intact
for vulnerability scanning.

Use `compose.yaml` with the two verified index digests and a fresh
`arrpilot-recette` project. The stack initializes a dedicated SQLite
volume and checks process liveness; it does not create an administrator,
open ports or contact Arr. It explicitly does not claim user readiness.
Later, use the manual operator overlay with the same project and digests,
stop the ordinary server, follow the linked terminal/TOTP guide and keep
the installation key in a private read-only file. The private Web UI
remains on host loopback; a remote browser needs an explicit SSH tunnel,
not a public proxy. Never attach personal Arr sources without approval.

### Fixed-port private Web service (manual candidate profile)

After terminal bootstrap and TOTP, the optional Linux-only
`private-web-service.compose.yaml` overlay runs the candidate Web
service without an interactive terminal on **127.0.0.1 only**. Stop the
ordinary server first; the existing installation volume, verified runtime
digest and private read-only key file are shared. Set a free non-privileged
`ARRPILOT_PRIVATE_WEB_PORT` and absolute
`ARRPILOT_PRIVATE_WEB_KEY_FILE`. Verify that the port is free and no
existing reverse proxy routes to it. Never pass key contents. With the
explicitly approved manual profile, render the Compose and start only
`private-web-service` (see the commands above). Container logs are disabled
and the healthcheck is process liveness, not successful login or Arr IO.
The candidate verifier requires the resolved JSON and a second rendering
from the same Compose files without interpolation, normalization or path
resolution. Compose v2 may omit `create_host_path: false` in the resolved
JSON, while Compose v5 may omit `true`. The raw rendering must explicitly
prove `false` for each private file; a missing or ambiguous raw proof is
refused.

Setup mode does not contact Arr sources. For explicitly approved pinned
synthetic sources, stop it and add the `private-web-active.compose.yaml`
override with an absolute private `ARRPILOT_PRIVATE_WEB_APPROVAL_FILE`.
Existing permission and TLS admission still apply. No scheduler, periodic
collector, external notification or OAuth trial is enabled; explicit
selection and confirmation still apply to fixture writes. The profile uses
Linux host networking with a fixed loopback listener, no published ports,
no automatic restart and no production ingress. A separate workstation
requires a separately authorized local SSH tunnel. Do not include this
overlay in the default Infra deployment or use personal sources. Native
AMD64/ARM64 CI and the anonymous candidate pull verification include a
real service smoke on a disposable volume, with a synthetic key, the
exact loopback listener, rejection of a forged Host and unauthenticated
access, shutdown and volume release. It runs only on GitHub-hosted Linux
runners, not on user hosts. This does not qualify production Compose, Docker Desktop, public HTTPS or
real Claude/ChatGPT connections. Stop the service without removing the
installation volume.
