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
