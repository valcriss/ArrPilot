# ArrPilot · essai Docker privé / private Docker rehearsal

Ce dossier ne contient ni images, ni clé, ni base. Il s’utilise avec deux
images **déjà chargées**, de l’architecture du Docker Engine Linux local :
le serveur et son initialiseur. Il ne demande ni dépôt, ni Node/pnpm, ni
compilation, ni accès à un registre. Ce n’est pas une release. Docker
Desktop Windows/macOS et les démons distants ne sont pas validés.

## Recevoir le kit et les images depuis un autre hôte Linux

Si les images sont déjà préchargées et vérifiées, passe à la section
suivante. Pour un transfert privé, l’émetteur prépare trois fichiers
de la même révision : `private-read.zip`, `images.manifest.json` et
`images.tar`. Il communique **séparément**, par un canal de confiance,
les empreintes SHA-256 du ZIP et du manifeste. Ne prends pas comme
référence une empreinte trouvée uniquement dans le dossier reçu.
Ne transfère ni clés, ni fichiers d’approbation, ni volumes.

Sur un Docker Engine Linux local de la même architecture, utilise les
deux outils de la révision de confiance (Node pour le transfert d’images,
Python pour le ZIP ; pas de compilation ni de registre côté receveur).
Exécute ces commandes dans l’ordre et arrête au premier échec :

```sh
(
  set -eC
  node "$outil_images" preflight "$transfert" "$sha_manifeste" > images-verifiees.json
  revision=$(python3 -c 'import json; print(json.load(open("images-verifiees.json"))["revision"])')
  python3 "$outil_zip" "$transfert/private-read.zip" --revision "$revision" \
    --sha256 "$sha_zip" --extract-to "$nouveau_dossier"
  docker image load --input "$transfert/images.tar"
  node "$outil_images" verify-loaded "$transfert" "$sha_manifeste"
)
```

`outil_images` = `docker/test-kit/offline-images.mjs`,
`outil_zip` = `docker/build-private-read-kit.py`. Le premier contrôle
vérifie l’archive, l’architecture et l’absence de conflit sur les noms
d’images avant import ; le dernier contrôle confirme les identifiants,
les rôles et la révision après import. Garde le dossier de transfert
privé et sans écrivain concurrent jusqu’à la fin. Le ZIP vérifié est
extrait dans un nouveau dossier, sans écrasement. Ouvre ce dossier pour
la suite, avec les références `server.ref` et `initializer.ref` du
manifeste vérifié. Les empreintes vérifient le transfert, pas la
provenance d’une image provenant d’une source inconnue.

## Démarrer sur un volume neuf

Depuis le dossier extrait, vérifie les fichiers **avant** de les éditer :

```sh
sha256sum --strict -c SHA256SUMS
cat REVISION
cp -n .env.example .env
```

Dans `.env`, indique les références exactes des deux images locales, sans
secret. Vérifie que le label `org.opencontainers.image.revision` de chacune
correspond à `REVISION`. Un label n’est pas une signature d’image : utilise
uniquement une paire d’images provenant d’une source de confiance.

```sh
docker image inspect --format '{{.Id}} {{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' \
  RÉFÉRENCE_RUNTIME RÉFÉRENCE_INIT
```

Choisis un nom de **nouveau** projet local qui n’a ni conteneur ni volume.
Dans le terminal ci-dessous remplace `arrpilot-essai` si nécessaire et
conserve le même nom. Ne réutilise pas un projet de production.

```sh
arr() {
  docker compose -p arrpilot-essai --env-file .env \
    -f docker-compose.yml -f private-read.compose.yaml "$@"
}
arr run --rm --no-deps --pull never first-run
arr run --rm --no-deps --pull never operator bootstrap-token
arr run --rm --no-deps --pull never operator bootstrap-terminal
```

Utilise un terminal privé, sans redirection ni enregistrement. Saisis
le jeton, l’adresse et le mot de passe aux invites. Prépare ensuite
`/chemin/prive/installation.key`, hors de ce dossier : 32 octets aléatoires
codés en 64 caractères hexadécimaux, mode 0600, lisible par l’UID conteneur
10001 avec ton mappage de volumes. Ne régénère pas une clé déjà utilisée.
Par exemple, dans un répertoire privé existant :

```sh
(umask 077; set -C; openssl rand -hex 32 > /chemin/prive/installation.key)
```

La commande ne remplace pas un fichier existant. Ne rends pas le fichier
lisible par le groupe ou les autres utilisateurs pour contourner un souci
de montage. Pour inscrire l’authentificateur :

```sh
arr run --rm --no-deps --pull never \
  --volume /chemin/prive/installation.key:/run/arrpilot-key:ro \
  --env ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-key operator totp-terminal
```

## Enregistrer deux brouillons puis autoriser leur lecture

Le serveur ordinaire doit rester arrêté. Ouvre la session privée :

```sh
private_web() {
  arr run --rm --no-deps --pull never \
    --volume /chemin/prive/installation.key:/run/arrpilot-key:ro \
    --env ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-key \
    "$@" private-web source-setup-serve
}
private_web
```

Ouvre l’adresse `127.0.0.1` imprimée et connecte-toi avec un nouveau code
TOTP. Dans **Configurer une instance**, enregistre un brouillon Sonarr
et un brouillon Radarr (URL HTTPS et clé de chacun). Aucun appel n’est
fait aux sources à ce stade. Pour chaque brouillon complet, ouvre
**Préparer l’approbation locale** et copie l’objet proposé dans la liste
`sources` du fichier privé. L’identifiant et l’URL y figurent déjà ;
l’adresse privée et l’empreinte de clé restent à vérifier et à remplir.
Le modèle incomplet ne donne aucun droit et ne lance aucune lecture.
Arrête ensuite la session avec Ctrl+C.

Dans un nouveau fichier privé 0600, lisible par l’UID 10001, mets une
entrée par brouillon. Pour chacune, vérifie indépendamment l’adresse
privée de la source, son URL exacte et l’empreinte SHA‑256 de la clé
exacte (octets de la clé, sans saut de ligne). Ne mets jamais la clé
elle-même dans ce fichier. Exemple fictif d’une entrée :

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

Relance en montant les approbations en lecture seule :

```sh
private_web \
  --volume /chemin/prive/arr-approvals.json:/run/arrpilot-approvals.json:ro \
  --env ARRPILOT_PRIVATE_ARR_APPROVAL_FILE=/run/arrpilot-approvals.json
```

Si le démarrage refuse le fichier d’approbation, le terminal indique
s’il manque, si son chemin est invalide, s’il est illisible ou non privé,
ou si son contenu est invalide. Vérifie le montage, le mode 0600 et les
champs à compléter selon le message. ArrPilot ne démarre pas la page
dans ces cas et n’affiche ni le chemin ni le contenu du fichier.

Si tes sources utilisent une autorité de test, ajoute deux options au
même appel : le montage du certificat **public** de cette autorité en
lecture seule et `--env NODE_EXTRA_CA_CERTS=/chemin/dans/le/conteneur.pem`.
Ne désactive pas la validation TLS.

Ouvre la nouvelle adresse et reconnecte-toi avec un nouveau code. Dans
chaque brouillon, clique sur **Lire la source approuvée**. Filtre les titres
déjà lus par nom et année, et parcours les pages de 20 titres, sans rappeler
la source. Tu peux aussi filtrer selon le suivi et les fichiers signalés.
Sonarr indique un nombre de fichiers d’épisodes quand il le fournit ;
Radarr signale si un fichier est associé au film. Une information absente
reste inconnue. ArrPilot ne vérifie ni les fichiers sur disque ni la
complétude d’une série. La lecture est limitée à 512 titres et 1 Mio de réponse JSON par source.
Les deux limites s’appliquent : une bibliothèque plus petite peut aussi
dépasser le volume maximal. Dans ce cas, ArrPilot n’affiche pas de
catalogue tronqué et n’en déduit pas qu’il est vide.
Pour les lire en une
fois, sélectionne les deux brouillons et clique sur **Lire les deux
sources sélectionnées**. La sélection seule ne lance rien et chaque
brouillon garde sa propre approbation et son propre résultat. La vue
groupée affiche l’origine de chaque titre et permet de filtrer par source
sans la rappeler. Deux titres identiques de sources différentes restent
deux lignes. Si une source échoue, l’autre peut rester consultable et la
vue indique que le résultat est partiel. Un catalogue vide n’est pas un
échec. Changer la sélection efface la vue groupée jusqu’à la prochaine
lecture explicite. Si une source est refusée ou indisponible,
vérifie son adresse, son certificat et son approbation sans élargir les
droits. Ctrl+C ferme la page et libère la base sans supprimer les données.

La session Web utilise le réseau de l’hôte, contrairement au kit hors
ligne. Le serveur écoute uniquement sur `127.0.0.1`, sans port publié
ni MCP. Utilise seulement des images de confiance et n’utilise pas ce
mode sur un hôte partagé. Aucun montage média, socket Docker, ajout de
film ou d’épisode, ni téléchargement.

## English summary

For a cross-host transfer, verify the ZIP and image manifest using trusted
SHA-256 values communicated separately, preflight the local Linux engine,
then load and verify the image pair before proceeding. See the French
section above for the exact commands.

Verify the archive checksums before editing it. Set the exact preloaded
runtime and initializer image references in `.env`; both image revision
labels must match `REVISION`. Labels are not image signatures. Choose a
new local Linux Docker Engine project. Run the first command blocks above
to initialize the volume, register the first admin and enroll 2FA with a
private key file readable by container UID 10001. Use a private terminal.

With the normal server stopped, run `private_web`, open the printed
loopback address and save one Sonarr and one Radarr draft. This makes no
Arr requests. Stop, prepare both exact approvals following the JSON
example, and restart with the approval file read-only. Mount any public
test CA certificate separately and set `NODE_EXTRA_CA_CERTS` to its
container path. Sign in with a fresh code and choose **Lire la source
approuvée** for each source. Browse pages of 20 and filter locally by title
or year, monitoring and reported files. File information comes from the
source; it neither checks the disk nor proves a series is complete.
Each source is limited to 512 titles and a 1 MiB JSON response. A smaller
catalogue may still exceed the byte limit. An oversized response is never
shown as a truncated or empty library.
Ctrl+C stops the UI and retains the data.

This opt-in UI shares the local host network but listens only on
loopback. There is no public port or MCP server. Use trusted images on a
private machine. The archive contains only configuration and instructions,
not images or secrets; Docker Desktop is not validated.
