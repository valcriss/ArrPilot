# Socle Docker local / Local Docker foundation

## Français

Cette image de test ne publie aucun port. Le serveur ne quitte pas
`127.0.0.1`, même dans un conteneur. Ce lot ne fournit ni déploiement
de production, ni interface Web servie par le conteneur, ni accès aux
instances Arr. Ne pas ajouter de montage média ou de socket Docker.

```sh
docker build --pull --tag arrpilot-local:smoke .
docker build --target local-init --tag arrpilot-local:init .
bash tests/docker/smoke.sh arrpilot-local:smoke arrpilot-local:init
```

Le test utilise un volume neuf supprimé à la fin. Le serveur nu reste en
mode diagnostic. La cible séparée `local-init` applique ensuite hors ligne
les vraies migrations Prisma à un fichier temporaire privé et ne publie la
base qu’après validation du schéma et du WAL, sans écrasement. Une seconde
initialisation préserve la base, et un fichier incompatible est refusé.

Les essais tournent sans compte ni instance de production, sous UID/GID
10001, avec système en lecture seule hors volume
et `/tmp`, sans capacités et sans réseau externe. Il vérifie le processus,
l’arrêt sur SIGTERM, le redémarrage, la libération du verrou SQLite et
l’écoute temporaire de l’administration sur la seule boucle locale.
La configuration initiale n’apparaît pas sur le port du serveur courant.

Le test crée ensuite un administrateur fictif via ce port privé, vérifie
que le jeton d’installation est consommé et confirme le second facteur.
Après redémarrage, il teste la connexion avec mot de passe et nouveau
code TOTP. Le code déjà utilisé est refusé. Le point d’entrée de connexion
est monté uniquement par le banc de test, jamais par le serveur habituel.
Les preuves et secrets fictifs restent dans la mémoire du test ou le
volume jetable, sans affichage.

Le contrôle Docker appelle `/health/live`, pas `/health/ready`. L’état
Docker `healthy` signifie que le processus répond, pas que l’installation
est prête : `/health/ready` renvoie encore 503. Le serveur n’effectue
aucune migration au démarrage et le moteur de migration ne fait pas partie
de son image. Ne pas monter une base existante pour ces essais. L’installation
initiale de production, la publication GHCR et les fichiers Compose de
release restent hors de ce lot.

## English

This test image publishes no ports. The server stays on `127.0.0.1`, even
inside a container. This slice does not provide production deployment, a
container-served Web UI, or access to Arr instances. Do not mount media or
the Docker socket.

Use the commands above to build and smoke-test the image locally. The test
uses a new disposable volume. A normal boot starts in diagnostic mode. The
separate `local-init` target applies real Prisma migrations offline to a
private staging file, verifies the schema and WAL, and publishes without
replacement. Running it again preserves the database; an incompatible
file is refused.

The test uses no production accounts or instances and runs as UID/GID 10001. The filesystem is read-only except the volume and `/tmp`,
with no capabilities or external network. It verifies liveness, graceful
SIGTERM, restart, SQLite lease release, and the temporary admin listener
bound only to loopback. Initial setup is not served on the regular port.

The smoke test creates a fictitious first administrator on the private
listener, checks that the bootstrap proof is consumed, and confirms the
second factor. After restarting, it signs in with the password and a
fresh TOTP code and verifies that the consumed code is refused. The
login adapter runs only inside the test harness, never the regular
server. Fixture secrets and proofs are held in memory or on the
disposable volume, not logged.

Docker health checks call `/health/live`, not `/health/ready`. A `healthy`
container is responding, not operationally ready: `/health/ready` still
returns 503. The server does not migrate at startup and the migration
engine is not part of the server image. Do not mount an existing database
for these tests. Production first-run installation, GHCR publishing,
and release Compose files remain out of scope.

## Diagnostic local / Local diagnostics

`node apps/server/dist/local-admin.js version` affiche le nom et la version du
paquet. `node apps/server/dist/local-admin.js doctor` produit un rapport JSON
sans chemin, identifiant, secret ni erreur brute. Il accepte une sortie
redirigée, contrairement aux commandes de configuration sensibles.

La base peut être absente, invalide, déjà utilisée ou vérifiée. Le rapport
distingue l’administrateur actif et le second facteur manquant, en attente ou
confirmé. Arrêter le serveur pour obtenir un diagnostic de la base s’il la
verrouille. La clé est vérifiée uniquement pour son format et sa lisibilité,
pas pour sa capacité à déchiffrer une configuration existante. Le processus
est sondé séparément sur la boucle locale ; `readiness` reste
`not-assessed` et le code retour 0 signifie seulement que le rapport a été
émis. Le diagnostic ne migre pas, ne répare pas et ne modifie aucun réglage.

Run `version` for component metadata or `doctor` for a JSON report. Both can
be redirected; sensitive setup commands still require an interactive terminal.
The report contains no paths, account identifiers, keys or raw errors. The
process probe uses loopback only. Storage, active admin, second factor and
key format/readability are separate checks; stop the server if it holds the
storage lease and you need an offline inspection. Readiness is not assessed.
A zero exit status means a report was written, not that the service is ready.
No migration, repair or settings update is performed.

## Parcours Compose jetable / Disposable Compose walkthrough

Le fichier `docker/compose.local.yaml` démarre uniquement le socle de test.
Il n’ouvre aucun port, ne monte aucun fichier de l’hôte et ne réutilise
aucun volume externe. Il faut un démon Docker **local** et un nouveau nom
de projet. Ne pas utiliser un projet ni des données existantes.

Depuis la racine du dépôt, exemple avec le projet jetable
`arrpilot-essai-01` :

```sh
docker compose -p arrpilot-essai-01 -f docker/compose.local.yaml --profile maintenance build server first-run
docker compose -p arrpilot-essai-01 -f docker/compose.local.yaml run --rm --no-deps --pull never first-run
docker compose -p arrpilot-essai-01 -f docker/compose.local.yaml up -d --no-build --pull never server
docker compose -p arrpilot-essai-01 -f docker/compose.local.yaml exec -T server node /app/apps/server/dist/local-admin.js doctor
docker compose -p arrpilot-essai-01 -f docker/compose.local.yaml stop server
```

L’initialisation est une commande explicite ; `up server` ne migre pas un
volume vide. Arrêter le serveur avant une nouvelle vérification hors ligne.
Un simple `stop` conserve le volume. Une fois l’essai terminé, la
commande suivante supprime **uniquement ce projet jetable et son volume**.
Ne pas l’utiliser sur un autre projet :

```sh
docker compose -p arrpilot-essai-01 -f docker/compose.local.yaml --profile maintenance down --volumes
```

Le test `bash tests/docker/compose-smoke.sh` (Node.js local et images déjà construites)
rend la configuration seule puis avec la surcharge CI. Il vérifie
l’isolation résultante, une initialisation explicite suivie d’une
seconde exécution sans écrasement, le diagnostic dans le conteneur,
et la conservation d’un réglage après recréation du conteneur.

The commands above use a local Docker daemon and a fresh disposable
project. The Compose recipe exposes no ports, attaches no network and
mounts no host files or existing external volumes. Initialization is an
explicit one-shot service; starting the server alone never migrates an
empty volume. Stop the server before inspecting the database offline.
Stopping preserves data. The explicit `down --volumes` command removes
the disposable project and its volume; do not use it on another project.

The Compose smoke test renders the base file and the CI overlay, verifies
isolation, initializes the volume twice without replacing data, runs
`doctor` inside the server and proves that a setting survives container
recreation. This is not a production Compose file.

## Récupération sur volumes de test / Recovery on test volumes

Le test Compose inclut une sauvegarde hors ligne dans un volume d’archive
privé et une restauration vers un autre volume vide. La cible de maintenance
locale `local-init` exécute `local-recovery-image.mjs backup` ou `restore`,
avec des chemins fixes. Arrête le serveur avant la copie. Le test utilise
uniquement des volumes jetables ; n’y monte aucune installation existante.

La copie SQLite reste privée : elle contient les données de l’installation,
sans inclure la clé externe. Ne démarre pas le serveur directement sur
l’archive : l’invalidation des anciens accès se fait à la restauration.
La restauration refuse une archive non conforme
ou une destination qui existe. Elle conserve les comptes et réglages, efface
les sessions, les autorisations Arr et les preuves locales en attente, et
désactive les instances. Le serveur redémarre avec la base restaurée, mais
les anciens accès sont refusés. Il faut l’ancienne clé externe compatible
pour utiliser un facteur TOTP conservé ; ne pas la copier dans l’archive.
Cet essai n’authentifie pas les archives externes et ne prend en charge
ni la rotation effective, ni la planification, ni la restauration en place.

The Compose smoke test includes an offline SQLite snapshot on a private
archive volume and restoration on a different empty volume. The `local-init`
maintenance target runs `local-recovery-image.mjs backup` or `restore` with
fixed paths. Stop the server before copying. Use disposable test data only.

The snapshot includes installation data but not the external key. Never
start the server on the archive itself; invalidation happens at recovery. Recovery
rejects an incompatible snapshot or an existing destination. It preserves
accounts and settings, removes old sessions, Arr grants and pending proofs,
and disables Arr instances. The restored server starts, but old access
cannot be reused. A retained TOTP factor still requires its matching external
key, kept outside the snapshot. This test does not authenticate external
archives or implement scheduling, deletion or in-place restore.

### Vérification d’archive / Archive verification

Dans le conteneur de maintenance, la commande `local-recovery-image.mjs`
accepte aussi `verify`. Elle vérifie une archive `recovery.arrpilot` écrite
sans écrasement. Le format local v1 contient un en-tête borné, la longueur
et l’empreinte SHA-256 du fichier SQLite (512 Mio maximum). La vérification contrôle aussi le
schéma. Une archive tronquée, altérée, d’une version inconnue ou un ancien
fichier SQLite brut est refusé. La restauration vérifie les octets qu’elle
va utiliser avant de créer le nouveau fichier ; le test CI altère seulement
une copie jetable, puis montre que l’archive intacte peut toujours servir.

The maintenance command also accepts `verify`. Local archive format v1
contains a bounded header, payload size and SHA-256 checksum. The checksum
is checked on the actual extracted file before restoration, along with
SQLite schema compatibility. Truncated, modified, unknown-version and raw
legacy SQLite inputs are rejected. A checksum detects accidental changes;
it does not authenticate the publisher. Only use trusted local archives.

### Aperçu de rétention / Retention preview

Le conteneur de maintenance peut inventorier une collection locale de copies
d’archives de test et simuler la règle 7 jours, 4 semaines, 6 mois. Il ne faut
monter ni volume de base ni installation réelle. Ici `$ARCHIVE_VOLUME` est le
nom du volume **de test existant**, contenant le dossier `data` :

```sh
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=544m \
  --mount "type=volume,source=$ARCHIVE_VOLUME,target=/var/lib/arrpilot-archive,readonly" \
  --entrypoint node arrpilot-local:init \
  /workspace/packages/database/tools/local-recovery-image.mjs \
  retention-preview 2026-12-13T23:15:00Z Europe/Paris
```

Pour l’essai, utiliser des **copies privées** d’archives dans ce dossier,
étiquetées `AAAA-MM-JJTHH-mm-ssZ.arrpilot` en UTC. Le nom est fourni par
l’opérateur ; ce n’est ni une date authentifiée ni la date de modification du
fichier. `recovery.arrpilot` et les autres noms d’archive sans date valide sont
comptés à part et protégés. Donner l’instant de référence exact en UTC et le
fuseau civil de l’installation ; la semaine commence le lundi. Les fenêtres
incluent la période actuelle. La simulation retient l’union des archives
vérifiées les plus récentes de chaque jour, semaine et mois dans ces fenêtres,
et au moins la dernière archive vérifiée même si toutes sont anciennes.

`keep` donne les motifs de conservation. `outside-policy` indique seulement
qu’une archive vérifiée n’est sélectionnée par aucune de ces règles : ce
n’est pas une autorisation de la supprimer. `protected` couvre les dates
futures, liens, permissions trop larges, archives corrompues, non vérifiables
ou hors limites. Une archive peut être conservée pour des raisons que cet
aperçu ne connaît pas (clé externe, copie avant migration, etc.). Au-delà de
256 entrées, la commande refuse tout aperçu partiel. Elle limite la lecture
à 2 Gio au total et confirme le schéma SQLite dans une copie temporaire
privée, sans exposer de chemins ni de noms libres. L’état est indicatif, à
l’instant du contrôle. La commande ne crée, ne supprime, ni ne planifie
aucune sauvegarde.

Pour inclure les archives chiffrées dans le même classement, monte la **clé
d’archive de test**, pas la clé d’installation, en lecture seule et ajoute
`--verify-encrypted` à la fin. Garde le volume d’archives en lecture seule
et le `/tmp` en tmpfs. Sans ce choix explicite, elles restent protégées et
l’inventaire ne lit aucune clé d’archive.

```sh
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=544m \
  --mount "type=volume,source=$ARCHIVE_VOLUME,target=/var/lib/arrpilot-archive,readonly" \
  --mount "type=volume,source=$ARCHIVE_KEY_VOLUME,target=/run/arrpilot-archive-key,readonly" \
  --entrypoint node arrpilot-local:init \
  /workspace/packages/database/tools/local-recovery-image.mjs \
  retention-preview 2026-12-13T23:15:00Z Europe/Paris --verify-encrypted
```

Le nom UTC d’une archive chiffrée fait partie des données authentifiées :
un simple renommage la rend non vérifiable. Une clé absente, incompatible,
ou l’impossibilité de vérifier l’archive laisse l’entrée protégée. Seule
une archive chiffrée dont le tag et le schéma SQLite passent fournit un
objet `restorePreview`. Pour examiner son contenu sans le restaurer, passe
l’identifiant exact donné dans `archiveId` à `preview-encrypted`, avec
la même clé d’archive et la clé d’installation séparée si elle est requise.
Ne monte pas de destination pour cet aperçu. Le classement ne certifie pas
la clé d’installation, l’espace du volume cible ni le résultat d’une
restauration réelle.

The offline, read-only `retention-preview` command simulates 7 daily, 4
weekly and 6 monthly windows using the supplied UTC reference instant and
installation timezone. It retains the latest verified archive in each
window and always retains the latest verified archive if all are old.
Plain archive date labels are operator-supplied. With `--verify-encrypted`,
sealed archive names and SQLite snapshots are authenticated and checked
using a separate archive-key file and private tmpfs. Use a verified item's
exact `restorePreview.archiveId` for `preview-encrypted`, not for an
automatic restore. Unknown, future and unverifiable archives stay protected. Files outside
the policy are only reported; no archives are removed and no tasks are
scheduled. Mount only the disposable archive volume, read-only.

### Créer et restaurer une archive datée / Create and restore a dated archive

Sur des volumes **de test**, `backup-dated` sauvegarde la base de test
arrêtée et affiche l’identifiant complet, par exemple
`2026-12-13T23-10-00Z.arrpilot`. Il correspond à l’instant UTC où la commande
commence, à la seconde près. Une archive du même nom est refusée, et les
commandes historiques à fichier fixe restent disponibles. Aucun renommage
manuel n’est nécessaire : `retention-preview` affiche cet identifiant.

Utiliser le même conteneur de maintenance hors réseau que dans l’exemple
précédent. Adapter uniquement les volumes jetables et les arguments finaux :

| Arguments finaux                                      | Volumes nécessaires                                                                                  |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `backup-dated`                                        | Source de test arrêtée sur `/var/lib/arrpilot` et collection privée accessible en écriture.          |
| `retention-preview 2026-12-13T23:15:00Z Europe/Paris` | Collection seule en lecture seule. Choisir un instant de référence après la sauvegarde.              |
| `verify-dated 2026-12-13T23-10-00Z.arrpilot`          | Collection seule, accessible en écriture pour le verrou et l’extraction temporaire.                  |
| `restore-dated 2026-12-13T23-10-00Z.arrpilot`         | Collection accessible en écriture et **nouveau volume de destination vide** sur `/var/lib/arrpilot`. |

Recopier l’identifiant exact donné par la sauvegarde ou l’aperçu. Ces
commandes n’acceptent ni chemin ni choix implicite de la dernière archive.
Elles refusent une archive absente, altérée ou incompatible, et la
restauration n’écrase jamais un fichier existant. L’archive reste intacte ;
les anciennes sessions et autorisations Arr sont invalidées à la
restauration. Ce parcours ne lance aucune rotation ni tâche automatique.

`backup-dated` writes to the test archive collection and returns the UTC
filename. Supply that exact identifier, not a path or a “latest” alias, to
`verify-dated` or `restore-dated`. Restore only onto a new disposable
destination volume; the selected archive is checked again before the
destination can be created. Fixed-name commands remain supported.

### Contrôle préalable de la clé / Recovery key preflight

`preflight-dated <identifiant>` contrôle l’intégrité et le schéma SQLite de
l’archive sélectionnée, puis vérifie que la clé de l’installation peut
relire les facteurs TOTP confirmés et les clés API des brouillons Arr qui
seront conservés. Ne monter que l’archive de test (en lecture seule) et,
si nécessaire, la clé de test sur un volume séparé, également en lecture
seule. Aucune base de destination n’est nécessaire pour ce contrôle.

Déposer la clé synthétique au format habituel de l’installation (64 chiffres
hexadécimaux minuscules, avec ou sans fin de ligne) dans le fichier privé
`data/encryption_key` d’un **volume de secrets de test**, lisible par l’UID de
maintenance (permissions `0400` ou `0600`, sans lien). Ajouter au conteneur
`--mount "type=volume,source=$KEY_VOLUME,target=/run/arrpilot-recovery,readonly"`.
Ne passer ni la clé ni un chemin à la commande et ne la copier ni dans
l’archive, ni dans l’image, ni dans le volume de données.

`keys-not-required` signifie que l’archive ne contient aucun secret conservé
par ce parcours ; la clé n’est alors pas lue. `keys-verified` signifie que les
deux types pris en charge ont été contrôlés pour les enregistrements présents.
Clé absente ou inutilisable : `RECOVERY_KEY_UNAVAILABLE`. Donnée chiffrée
incompatible avec la clé ou avec son enregistrement :
`RECOVERY_KEY_INCOMPATIBLE`. Ces réponses ne contiennent ni clé, ni valeur
déchiffrée, ni identité, ni chemin. Ce test local couvre uniquement la clé
`installation-v1`, pas un trousseau historique ni le chiffrement de
l’archive entière.

`restore-dated` répète impérativement ce contrôle sur la copie vérifiée
qu’elle va restaurer, avant de créer le fichier de destination. Les anciennes
commandes à fichier fixe restent des essais historiques qui ne font pas ce
contrôle. Les facteurs TOTP non confirmés sont écartés à la restauration ; les
anciennes sessions et autorisations restent invalidées.

The dated preflight reads the disposable archive only and verifies retained
TOTP and Arr draft secrets against the separate private installation key.
It reports a fixed status and never returns plaintext. Dated restore repeats
the check on the same extracted payload it will restore. Keep the key
outside the archive, image, logs, arguments and data volume.

### Transférer une archive datée / Transfer a dated archive

`export-dated <identifiant>` copie une archive **de test** précise sur un
second volume local. Monter l’archive source en lecture seule et un volume de
test distinct, déjà créé, vers `/var/lib/arrpilot-transfer`. Ne monter ni le
volume de base, ni celui qui contient la clé. Exemple avec l’image de
maintenance et deux volumes jetables :

```sh
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --mount "type=volume,source=$ARCHIVE_VOLUME,target=/var/lib/arrpilot-archive,readonly" \
  --mount "type=volume,source=$TRANSFER_VOLUME,target=/var/lib/arrpilot-transfer" \
  --entrypoint node arrpilot-local:init \
  /workspace/packages/database/tools/local-recovery-image.mjs \
  export-dated 2026-12-13T23-10-00Z.arrpilot
```

La commande vérifie l’empreinte et le schéma SQLite des octets copiés avant
de publier le fichier sous son identifiant d’origine, en mode privé. Elle
refuse un identifiant non exact, le même volume monté aux deux emplacements,
une archive invalide ou une destination déjà présente. Prévoir sur le volume
de transfert de la place pour l’archive complète et une copie de travail de
la base. L’original reste en place. Il n’y a ni envoi externe, ni suppression
automatique, ni copie de la clé.

Pour contrôler la copie, remonter ce second volume à la place du volume
d’archives et exécuter `preflight-dated` sur le même identifiant, avec la
clé fictive sur son volume séparé si elle est nécessaire. Le test CI restaure
ensuite la copie dans un troisième volume et vérifie que les anciens accès
restent invalidés. Deux volumes sur le même disque ne constituent pas une
sauvegarde hors site ; ce parcours ne chiffre pas l’archive entière.

`export-dated` copies a single fixture archive to a separate disposable
volume. It verifies the staged bytes before publishing the byte-identical
copy without overwriting anything. No database or key volume is mounted
during transfer. Remount the copy as the archive source to verify or restore
it later. Keep the installation key on its own separate volume.

### Lire l’impact d’une restauration avant d’agir

Dans le conteneur de maintenance du kit de test, utilise
`preview-dated <ID exact>` ou `preview-encrypted <ID exact>` à la place du
précontrôle correspondant. Garde le montage de l’archive en lecture seule
et les clés nécessaires montées séparément. N’ajoute pas de volume de
destination pour cette lecture. L’aperçu vérifie l’archive et les clés, puis
renvoie des nombres : comptes et facteurs confirmés conservés, sessions
à invalider, droits à retirer, sources à désactiver et préparatifs de
connexion à écarter. Le rapport ne révèle ni identifiant de compte ni
secret.

Cet aperçu décrit l’archive demandée, pas l’état de l’installation en
cours. Il ne valide ni le volume cible ni son espace disponible et ne
déclenche aucune restauration.

### Chiffrement optionnel de l’archive entière / Optional full archive encryption

La recette native restaure l’archive chiffrée transférée dans un volume
jetable neuf. Dans un processus privé de test, l’ancienne session est
refusée avant et après le contrôle. Une mauvaise clé ne permet pas de
créer une session. Avec la bonne clé, fournie séparément en lecture seule,
l’administrateur doit ressaisir son mot de passe et un code valides avant
d’obtenir une nouvelle session. Les anciens droits Arr ne sont pas
rétablis et les sources restent désactivées. Le volume d’origine conserve
son état ; cette recette ne remplace jamais une installation existante.

Ce parcours est réservé aux installations de test. L’enveloppe chiffrée
`.arrpilot.enc` a un en-tête fixe et versionné, un sel aléatoire par archive et
une longueur bornée à 512 Mio. Elle utilise
[AES-256-GCM (RFC 5116)](https://datatracker.ietf.org/doc/html/rfc5116#section-5.2)
via `node:crypto`, avec un nonce de 12 octets et un tag de 16 octets.
[HKDF-SHA-256 (RFC 5869)](https://datatracker.ietf.org/doc/html/rfc5869) dérive
la clé de chaque fichier avec un contexte dédié. L’en-tête et le nom UTC
exact font partie des données authentifiées. Un renommage casse donc la
vérification, même si les octets du fichier restent intacts.

Pour l’essai, utiliser une **autre clé aléatoire de 32 octets** que celle de
l’installation. Elle est au même format hexadécimal et conservée dans un
volume privé distinct, monté en lecture seule avec
`--mount "type=volume,source=$ARCHIVE_KEY_VOLUME,target=/run/arrpilot-archive-key,readonly"`.
Le fichier est `data/encryption_key`. Ne pas passer sa valeur dans le shell,
dans l’environnement, ni monter ce volume comme volume d’archive.
Aucune clé n’est inscrite dans le fichier chiffré.

Tous les modes chiffrés exigent un `/tmp` en tmpfs, par exemple
`--tmpfs /tmp:rw,noexec,nosuid,nodev,size=544m`. Une extraction en clair
ne va ni dans le volume d’archive, ni dans le volume de transfert ; elle reste
dans un répertoire privé temporaire sur ce tmpfs. Le format, le tag entier
et le schéma SQLite sont contrôlés avant publication d’une copie ou avant
restauration. Le système hôte doit aussi protéger ou désactiver son espace
d’échange si l’on veut exclure des pages mémoire écrites sur disque.

| Arguments finaux                    | Volumes à monter en plus du tmpfs et de la clé d’archive                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backup-encrypted`                  | Base de test arrêtée et volume d’archive en écriture. Affiche l’identifiant `.arrpilot.enc`.                                                              |
| `export-encrypted <identifiant>`    | Archive source en lecture seule et second volume en écriture, selon les mêmes points de montage que `export-dated`. Pas de base ni de clé d’installation. |
| `preflight-encrypted <identifiant>` | Archive en lecture seule ; clé d’installation séparée uniquement s’il faut contrôler des secrets conservés.                                               |
| `restore-encrypted <identifiant>`   | Archive en lecture seule, nouvelle destination vide et clé d’installation séparée si nécessaire.                                                          |

Conserver le nom exact, y compris `.enc`. Une erreur de tag, une mauvaise
clé ou un format inconnu arrête l’opération sans créer la destination.
`keys-not-required` au contrôle préalable signifie uniquement que la clé
d’installation n’est pas nécessaire : la clé d’archive l’est toujours.
L’inventaire ordinaire affiche les archives chiffrées comme protégées.
L’option explicite `--verify-encrypted` les classe uniquement après
vérification, sans rotation ni changement de données. Les commandes
`.arrpilot` historiques restent explicites et ne sont jamais utilisées comme
solution de repli. Aucun transfert en ligne, aucune rotation de clés ni
aucune planification ne sont activés par ce parcours local.

Encrypted test archives are opt-in. Mount the dedicated archive key
read-only and provide a private tmpfs for temporary plaintext. Export
preserves the original filename and the exact authenticated ciphertext.
Restore still requires the separate installation key if retained TOTP or
Arr draft secrets exist. No plaintext database is written to the archive
or transfer volume, and neither key is included in the archive.

### Diagnostic avant mise à niveau (volumes de test)

Arrêter ArrPilot et les autres processus qui accèdent à la base. Exécuter
`upgrade-readiness` avec l’image d’initialisation **de la version cible**,
sur un volume de test existant, sans monter d’archive ni de clé :

```sh
docker volume inspect arrpilot-essai-01_fixture-data >/dev/null &&
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --mount type=volume,source=arrpilot-essai-01_fixture-data,target=/var/lib/arrpilot \
  --entrypoint node arrpilot-local:init \
  /workspace/packages/database/tools/local-recovery-image.mjs upgrade-readiness
```

Utiliser le nom du volume et le tag de votre recette locale. Le diagnostic
ne modifie ni les données ni le schéma. Le volume doit rester accessible en
écriture pour le verrou temporaire et les fichiers auxiliaires WAL de SQLite.

- **Code 0, `ready`** : schéma et journal de migrations correspondent à
  l’image cible. Cela ne vérifie pas les accès ni les clés d’installation.
- **Code 3, `migration-required`** : le JSON contient le nombre de migrations
  appliquées et les identifiants `pending` à appliquer dans l’ordre. Le
  schéma correspond à un ancien préfixe connu. Ce résultat n’applique rien
  et ne remplace pas une sauvegarde vérifiée avant migration.
- **Code 1** : diagnostic bloqué, avec un code d’erreur sans chemin ni détail
  de la base. Un journal troué, modifié, interrompu ou plus récent, une base
  corrompue et un verrou sont distingués. N’effacer ni le journal ni le verrou
  pour faire passer le contrôle. **Code 2** : arguments invalides.

La version courante refuse toujours de démarrer sur un ancien schéma. Ce
diagnostic ne constitue ni une migration en place, ni un mécanisme de retour
arrière, ni une garantie de succès des migrations sur les données présentes.

For local test volumes, run the target initializer image with
`upgrade-readiness` and only the stopped database volume mounted. Exit 0
means the target schema is present; exit 3 lists the known missing migrations
as JSON; exit 1 reports a stable blocker code. The volume lease and any WAL
sidecars are temporary; no migration is run and no database data changes.

### Répétition hors ligne sur une copie de test

`rehearse-upgrade` utilise une **ancienne base de test arrêtée** et un
volume privé distinct pour les sauvegardes. L’image `local-init` de la version
cible garde `pre-upgrade.sqlite` (mode 0600) avant de lancer Prisma sur une
seconde copie temporaire. Elle vérifie le nouveau schéma, puis retire cette
copie temporaire. Seul le fichier au schéma d’origine reste disponible.
Ne lancer ni le serveur ni le client Arr sur les copies utilisées ici.

Exemple pour deux volumes jetables déjà préparés :

```sh
docker volume inspect arrpilot-essai-ancien_fixture-data arrpilot-essai-pre-upgrade >/dev/null &&
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m \
  --mount type=volume,source=arrpilot-essai-ancien_fixture-data,target=/var/lib/arrpilot \
  --mount type=volume,source=arrpilot-essai-pre-upgrade,target=/var/lib/arrpilot-archive \
  --entrypoint node arrpilot-local:init \
  /workspace/packages/database/tools/local-recovery-image.mjs rehearse-upgrade
```

Le JSON `rehearsed` confirme les migrations testées, pas une mise à niveau
de l’original. Si Prisma échoue, l’original et la sauvegarde restent
intacts. Une base déjà à jour, un ancien journal incompatible ou une
destination existante ne déclenchent pas de migration. Un arrêt brutal
peut laisser un verrou et des fichiers temporaires privés à inspecter hors
ligne ; ne les utilise pas comme sauvegarde.

`verify-upgrade-snapshot` vérifie séparément le schéma historique et l’intégrité
SQLite de `pre-upgrade.sqlite` avec le seul volume d’archive monté. Le
verrou nécessite un montage accessible en écriture. C’est une copie SQLite
privée, pas une archive chiffrée ni authentifiée. Elle peut contenir des
données sensibles de l’installation avant migration : ne pas la partager,
ne pas la démarrer et n’utiliser que des données fictives pour ce test.
Il n’y a ni restauration en place ni retour arrière automatique.

`rehearse-upgrade` is an offline test only. It preserves a separately
verified private copy with the old schema, migrates disposable scratch data,
and never publishes or starts the migrated database.

#### Espace à prévoir

Pour ajouter la répétition du retour arrière, remplace la fin de la même
commande par `rehearse-upgrade --verify-rollback <dernière-migration>`,
en indiquant le nom exact de la dernière migration de la version de recette
à retrouver (par exemple `20261207114500_installation_settings` pour la
fixture à une seule migration). Un préfixe différent est refusé avant
d’écrire. Après la migration du candidat sur une copie, l’outil supprime
ce candidat, relit la sauvegarde et vérifie l’intégrité et le schéma historique
d’une nouvelle copie privée, identique octet pour octet. Cette dernière
copie est aussi supprimée. Le résultat `historical-copy-verified` ne démarre
pas d’ancienne image et ne prouve ni sa compatibilité applicative ni la
validité d’une clé de restauration. Rien n’est servi ou réactivé ; ne pas
utiliser cette commande pour faire un downgrade ou une restauration réelle.

Avec les deux mêmes volumes de test, remplace `rehearse-upgrade` par
`plan-upgrade-space` pour voir l’espace disponible avant de lancer
l’essai. Le JSON donne la taille logique SQLite, le minimum estimé et les
octets disponibles sur le volume d’archive, sous forme de chaînes décimales
pour conserver la précision. Il ne crée aucune sauvegarde. Code 0 :
espace suffisant selon cette estimation ; code 4 : insuffisant ; code 1 :
diagnostic impossible ou autre blocage.

Le minimum représente deux copies, une taille équivalente à la base pour
le journal de travail et 16 Mio de marge. Le calcul utilise les pages
visibles dans la lecture SQLite, y compris les pages validées du WAL, et
les blocs disponibles pour l’utilisateur non privilégié sur la destination.
La taille de ces blocs est la taille fondamentale `frsize`, pas la taille
de transfert `bsize` ([Node.js : StatFs](https://nodejs.org/docs/latest-v24.x/api/fs.html#statfsfrsize)).

La commande de répétition revérifie l’espace avant de créer les copies.
Ce seuil ne réserve rien et ne garantit ni les quotas, ni la place dans le
`/tmp` du moteur, ni la croissance des données pendant les migrations.

## Relire une configuration de déploiement sans l’appliquer

Le CLI local accepte l’action en lecture seule `review-deployment` en plus
de `doctor`. Lance-la dans l’environnement qui contient les variables à
contrôler, sans les afficher dans le terminal, avec
`node apps/server/dist/local-admin.js review-deployment`. Elle vérifie la
forme de l’origine HTTPS, du port publié, de l’adresse de publication, de
la liste de proxys autorisés et des deux déclarations de clés. Un accès
non local, une liste trop ouverte, une déclaration en double ou une clé
réutilisée restent à corriger. Aucune valeur saisie ni chemin de clé
n’apparaît dans le rapport.

`syntax-checked` signifie que les déclarations seules ont passé le contrôle.
Les fichiers de clés ne sont pas ouverts et ni TLS, ni le proxy, ni la base,
ni l’accessibilité de l’installation ne sont vérifiés. Cette commande
n’active aucune option du serveur. `needs-review` renvoie le code de sortie
3 pour que le contrôle puisse aussi servir dans un script de préparation.

## Prévisualisation privée de l’interface empaquetée

Après création et inscription du second facteur d’un administrateur de test,
arrête le serveur normal pour libérer le verrou SQLite. Dans un terminal
privé de l’environnement local de test, utilise
`node apps/server/dist/local-admin.js preview-serve` avec le chemin absolu
de la base de test et sa clé d’installation dans un fichier privé, via
`ARRPILOT_ENCRYPTION_KEY_FILE`. La clé n’est pas acceptée en clair dans la
variable d’environnement de valeur. La commande affiche une adresse
`127.0.0.1` sur un port temporaire, sans identifiant ni secret dans l’URL.

La page exige une nouvelle connexion à deux facteurs, même si le navigateur
avait un cookie d’une autre séance. Elle présente uniquement l’interface
et des données fictives : aucune API de catalogue ou MCP n’est activée.
`Ctrl+C` ferme la prévisualisation et libère SQLite. Le démarrage ordinaire
reste inchangé et un conteneur du kit sans port publié n’est pas accessible
depuis le réseau hôte. Ne publie pas son port pour faire fonctionner le test.

## Fichiers de l’interface dans l’image locale

L’image serveur embarque les fichiers compilés de l’interface, séparés de
la compilation et de ses dépendances. Les essais natifs vérifient que le
document principal référence bien ses fichiers JavaScript et CSS locaux.
Le démarrage du serveur de test ne les sert pas : sur le conteneur,
la racine HTTP et l’adresse du fichier JavaScript restent non disponibles.
Le kit ne publie toujours aucun port. La présence des fichiers n’atteste
ni la mise en service de l’interface, ni la préparation du déploiement.

## Préparer une instance en privé / Private source setup

`source-setup-serve` utilise le même terminal interactif, volume SQLite,
fichier de clé privé et lien de boucle locale que `preview-serve`. Arrête
d’abord le serveur habituel, puis remplace le dernier argument de la
commande de l’aperçu par `source-setup-serve`. Après une nouvelle connexion
à deux facteurs, un administrateur actif peut ouvrir **Configurer une
instance**.

Le brouillon est enregistré sur le volume et reste désactivé. La clé
saisie est chiffrée et ne réapparaît jamais dans l’interface. Changer
l’adresse retire l’ancienne clé ; une édition basée sur l’adresse ou le
nom précédent ne remplace pas une version plus récente.

Par défaut ce mode ne contacte aucune adresse. L’opérateur peut monter
un fichier d’approbation distinct, en lecture seule et en mode `0600`,
puis passer son chemin absolu dans `ARRPILOT_PRIVATE_ARR_APPROVAL_FILE`.
Le fichier contient jusqu’à seize entrées avec l’identifiant exact
affiché pour le brouillon, son URL HTTPS canonique, une seule IP privée approuvée et
l’empreinte SHA-256 de la clé (pas la clé elle-même). Exemple fictif :

```json
{
  "version": 1,
  "sources": [
    {
      "draftId": "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      "baseUrl": "https://sonarr.fixture.invalid/",
      "address": "192.168.10.11",
      "keySha256": "1111111111111111111111111111111111111111111111111111111111111111"
    }
  ]
}
```

La commande ne lit la source qu’à la demande d’un administrateur local
connecté, avec correspondance exacte de l’adresse et de la clé du brouillon,
et après vérification du certificat TLS. Le lecteur ne suit pas les
redirections. Il renvoie une projection bornée, pas un inventaire de
production ou un cache : un catalogue vide est distinct d’un refus.
Modifier le brouillon invalide l’ancienne approbation si son adresse ou sa
clé ne correspond plus. Le brouillon reste désactivé et aucun droit de
source n’est ajouté. Si le fichier d’approbation change, relance ce mode
pour prendre en compte sa nouvelle version. Le serveur habituel, le mode
`preview-serve` et le MCP distant restent inchangés.

La recette automatisée ajoute un client MCP local à ce parcours, sans
l'activer dans `source-setup-serve`. L'opérateur approuve la destination,
le compte doit avoir un droit de lecture SQLite explicite, puis il
sélectionne les sources à partager avec le client sur l'écran de
consentement OAuth. Un cookie Web ne fait pas office de jeton MCP.
Le SDK MCP lit exactement le même catalogue que le Web sur une source
HTTPS jetable. Le test vérifie le refus, la source non sélectionnée,
le catalogue vide, la panne, la révocation du consentement et le retrait
d'un droit pendant la lecture. Il n'y a pas de serveur OAuth de production,
d'activation de source ou d'ouverture vers un client distant.

La recette se rejoue après le build avec
`pnpm --filter @arrpilot/server test:arr-tls`.

Le job mixte **Arr compatibility** exerce aussi le mode Web empaqueté avec
les deux binaires natifs. Il crée les deux brouillons dans le Web privé
sans approbation, vérifie qu’aucune source n’est contactée, puis relance
le serveur sur la même base avec le fichier d’approbation. La nouvelle
session nécessite une nouvelle authentification.
Seul l'espace réseau jetable de la CI possède l'adresse privée de test,
sur sa boucle locale. Il n'a aucune interface externe. Le navigateur
n'est pas nécessaire pour cette vérification HTTP : le test fait une vraie
connexion à deux facteurs, demande les deux catalogues sur des clés et
canaux TLS distincts, puis vérifie que Radarr reste lisible quand Sonarr
s'arrête. Le relais de test ne relaie que les deux GET natifs attendus par
source. Aucun secret utilisateur, téléchargement ni écriture Arr.

Ce contrôle ne publie pas d'image ni de route MCP, et ne change pas le
Compose hors ligne. Le [parcours développeur depuis le dépôt](local-private-read.md)
reste distinct de l’installation Docker à distribuer.

La même approbation permet de lire les profils et dossiers racines du
brouillon avant un aperçu d’ajout. Sélectionne un titre fictif par année
et identifiant, puis le profil, le dossier et, pour une série, les saisons
souhaitées. L’aperçu relit les références sans en choisir d’autres et
vérifie la présence d’une copie sur la source exacte. Un identifiant
externe manquant, une panne ou plusieurs copies ne prouvent pas que le
titre est absent. Aucun réglage ni média n’est enregistré, aucune recherche
n’est lancée. Le client de recette MCP reproduit l’aperçu uniquement sur
les sources qu’il a été autorisé à lire.

Après un aperçu complet et non ambigu, **Simuler cette demande** relit
les références, la présence du média et les droits. Si une observation
a changé, il faut refaire l’aperçu. Une demande strictement identique
retrouve le même reçu pendant dix minutes, au sein du même processus et
de la même autorisation. Le reçu tient en mémoire et ne prétend pas
indiquer un ajout, une recherche ou un téléchargement. L’aperçu seul
ne crée aucun reçu.

La recherche de copies déjà présentes filtre les titres du catalogue de
la source approuvée. Le texte cherché reste local à ArrPilot : aucun
catalogue de métadonnées externe ni recherche de versions n’est sollicité.
Les homonymes présentent année et identifiants séparément. Après sélection,
l’aperçu vérifie la copie exacte, les références actuelles et les saisons
observées, sans modifier la copie. Un catalogue indisponible est distinct
d’une recherche sans résultat, et les éléments sans identifiant sont
signalés plutôt que sélectionnés par défaut. Cette recette lit au plus
128 entrées par catalogue et présente au plus 20 correspondances.
Elle ne remplace pas la recherche native de titres absents de la bibliothèque.

Un banc jetable peut également fournir des métadonnées fictives au format
Sonarr/Radarr, indépendantes du catalogue installé, pour tester les titres
absents. Le Web et le MCP utilisent les mêmes résultats bornés : titres
et variantes, homonymes séparés par année et identifiant, absence de
résultat distincte d’une panne. L’aperçu relit le titre sélectionné, le
profil, le dossier et la présence de la copie ; il n’invente aucune saison.
Cette recherche n’est activée que par injection dans le banc de recette :
le démarrage standard et la configuration privée ordinaire ne la proposent
pas. Ni service de métadonnées externe, ni API de recherche native Arr,
ni ajout ou téléchargement ne sont déclenchés.

La recette permet aussi une recherche exacte avec un identifiant
`tvdb:<numéro>` ou `tmdb:<numéro>`. Les résultats d’une recherche sont
paginés (10 par défaut, au plus 30) et disponibles au maximum 30 minutes.
Le Web et le MCP ne peuvent sélectionner qu’un résultat déjà affiché
dans leur propre session, avec la même source et la même révision. Une
session expirée ou modifiée demande de relancer la recherche ; elle ne
sélectionne pas un autre titre. L’aperçu, le lot et sa validation simulée
revalident le choix et les droits. Les sessions restent en mémoire.

Dans ce même banc, le lot temporaire mélange au plus huit titres choisis
explicitement, avec profil, dossier et saisons propres à chaque ligne.
Le Web et le MCP renvoient le résultat dans l’ordre des choix : une source
indisponible, une identité en conflit, un titre devenu obsolète ou un
doublon ne bloquent pas les autres titres. Une source devenue invisible
ne renvoie aucun détail, même si sa lecture avait commencé. Après un aperçu,
la validation explicitement confirmée ne simule que les lignes inchangées
et prêtes. Une répétition identique retrouve le même reçu pendant dix
minutes dans le même processus, pour le même compte ou consentement,
seulement si les observations restent valides. Aucun ajout, recherche de
versions ou téléchargement ne se produit ; les reçus restent en mémoire.

## Kit Compose de test autonome / Standalone offline kit

La recette native du kit vérifie un parcours continu sur le même volume
Compose jetable : démarrage sans initialisation implicite, initialisation
explicite, premier administrateur et inscription du second facteur, puis
recréation du conteneur et nouvelle connexion privée. Le compte peut alors
lire dans le Web et via le gestionnaire MCP du banc les mêmes catalogues,
obtenus par deux serveurs HTTP fictifs distincts. Le Web peut lire le profil
de qualité et le dossier de chaque source même si les identifiants natifs
coïncident. Une réponse Sonarr indisponible ne rend pas Radarr indisponible.
Une réponse Sonarr valide mais vide est distincte d’une panne, et un droit
retiré masque Sonarr sans le contacter ni couper Radarr. Après retour au
démarrage normal sur le même volume, les routes de cette recette restent
inaccessibles, malgré les droits de lecture enregistrés.

La CI exécute ce client éphémère à l’intérieur de conteneurs sans réseau
externe, sans port publié. Cette preuve ne connecte ni instance Sonarr ou
Radarr réelle, ni client MCP distant. Les API supplémentaires appartiennent
au banc seul, pas au mode standard ni à la prévisualisation privée.

Le [kit hors ligne](../docker/test-kit/README.md) fonctionne sans checkout,
sans build et sans registre. Son fichier optionnel `recovery.yaml` permet de
vérifier une archive chiffrée et de restaurer un volume de recette distinct.
Il exige deux images locales préchargées du même build, chacune avec un tag
explicite. La CI extrait ces fichiers seuls dans un répertoire vide, lance
l’initialisation puis vérifie la persistance après recréation, sur AMD64
et ARM64. Ce n’est ni le Compose de production, ni une release GHCR.

### Recette de restauration Compose sur un second hôte

La CI teste le transfert **AMD64 vers ARM64** avec deux moteurs natifs. Le
premier projet Compose, jetable, est arrêté avant de produire l’archive
chiffrée. L’artefact ne contient que le chiffré et un reçu avec l’identifiant
exact et l’empreinte SHA-256. Aucune clé ni fichier SQLite n’est transféré :
les deux hôtes utilisent les clés publiques et fictives de la recette,
générées localement dans des volumes séparés. Ne jamais utiliser ces clés
pour une installation réelle.

Le second hôte vérifie le reçu, authentifie l’archive avec le kit hors
réseau, puis restaure dans un nouveau volume. Il démarre et arrête deux fois
le serveur sans port publié. La recette vérifie une nouvelle connexion 2FA
ainsi que la révocation des anciens accès ; les règles restaurées restent
suspendues. L’archive et le reçu restent inchangés. Cette recette ne valide
pas un déploiement de production ni un retour Compose ARM64 vers AMD64.
