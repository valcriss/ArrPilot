# ArrPilot · essai Docker privé / private Docker rehearsal

Ce dossier ne contient ni images, ni clé, ni base. Il s’utilise avec deux
images **déjà chargées**, de l’architecture du Docker Engine Linux local :
le serveur et son initialiseur. Il ne demande ni dépôt, ni Node/pnpm, ni
compilation, ni accès à un registre. Le lanceur utilise Python 3 et le
plugin Docker Compose sur l’hôte. Ce n’est pas une release. Docker
Desktop Windows/macOS et les démons distants ne sont pas validés.

## Périmètre du premier essai

- **Linux Docker Engine AMD64/ARM64** : le scénario CI du kit transféré
  vérifie les images et utilise le `.env` produit par `ready-private-kit`
  ou par `resume-private-kit` dans le dossier réellement repris. Il y
  rejoue `check`, `init`, `token`, `admin`, `totp`, et la lecture
  Web après approbation des deux sources. Il est exécuté sur un moteur
  isolé initialement vide. Sur les deux architectures, Sonarr et Radarr
  natifs servent des catalogues fictifs : la session de configuration ne
  les contacte pas, puis la lecture groupée garde Radarr disponible quand
  Sonarr est arrêté.
- **MCP** : sur les deux architectures, le client Python du kit lit chaque
  catalogue natif avec un consentement distinct et ne lit pas une source
  non sélectionnée. Cela ne valide ni ChatGPT ni Claude, ni une configuration
  distante.
- **HTTPS dans l’image finale** : une recette CI distincte et isolée
  vérifie la connexion Web, le consentement, la lecture par le SDK MCP
  via HTTPS et la révocation sur AMD64 et ARM64. Ce n’est ni le mode
  de lancement du kit ci-dessous ni une validation d’un client externe.
- **Windows/macOS** : l’installation et la lecture avec Docker Desktop
  ne sont pas validées. Une réussite Linux ne vaut pas validation du
  réseau hôte, des montages ou de l’UID conteneur sur Desktop.
  Le [protocole Desktop séparé](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md#recette-windows-à-exécuter-sur-un-banc-dédié)
  décrit ce qu’il reste à valider sur un banc Windows isolé,
  pas une procédure d’installation prise en charge.

## Consulter la file de téléchargement d’une source approuvée

Dans la fiche Sonarr ou Radarr, ouvre **File de téléchargement** et
clique sur **Lire la file**. L’ouverture seule ne lance aucune requête.
Les états et tailles proviennent uniquement de la file native de la
source : transfert terminé signalé, importation signalée et fichier
présent ne sont pas synonymes. Une progression est calculée uniquement
si la taille et la taille restante sont cohérentes. Une file vide
n’implique pas que les demandes ont réussi ; une panne efface les anciens
résultats. Les pages sont des lectures distinctes, pas un instantané.

Côté MCP, `read_local_arr_download_queue` reçoit le brouillon exact et
une page de 1 à 100 (25 entrées maximum, limite signalée au-delà).
L’autorisation reste distincte pour chaque source. La vue **Files de téléchargement sélectionnées** regroupe deux sources
choisies explicitement et indique combien ont répondu. Une source en panne
ou dont l’accès a été retiré ne compte pas comme vide. Les entrées sont
conservées par source, même avec des identifiants ou libellés identiques ;
le total n’est pas un nombre de téléchargements uniques. Les pages sont
indépendantes, avec une nouvelle lecture des deux sources à chaque demande.
Le même résultat est disponible via `read_local_arr_download_queues`
(identifiants firstSource/secondSource, firstPage/secondPage facultatives).
Ce périmètre reste consultatif, sans historique ni déduplication globale,
connexion au client de téléchargement, modification ou suppression.

## Consulter l’historique natif d’une source approuvée

Dans la fiche d’une source, ouvre **Historique des téléchargements** puis
**Lire l’historique**. Le MCP expose la même consultation par
`read_local_arr_download_history` (source exacte et page de 1 à 100,
25 événements maximum par lecture). Les événements sont ceux déclarés par
Sonarr/Radarr, par date native décroissante. Une demande, une importation ou
un échec enregistré ne prouve ni présence actuelle du fichier ni lien
avec une demande ArrPilot. Les titres ne proviennent que du média natif
dont l’identifiant correspond à celui de l’événement. Les chemins,
identifiants de téléchargement et données textuelles natives sont omis.
Aucune opération d’écriture ou de vérification du disque.

Contrat de lecture des versions épinglées :
[Sonarr v4.0.20.3014](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/History/HistoryController.cs)
et [Radarr v7.0.3.10918](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/History/HistoryController.cs).
Les pages sont des lectures distinctes, pas un instantané ni l’historique
propre d’ArrPilot.

## Valider le premier essai local

Suis les étapes du guide dans le même projet privé. Arrête-toi à la
première étape qui ne correspond pas au résultat attendu, sans ouvrir de
port, désactiver la 2FA ni donner un accès plus large aux sources.

| Étape                                     | Résultat attendu                                                                                                                   | En cas de blocage                                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Préparer le kit et lancer `arr check`     | Le kit et les deux images locales correspondent à la révision retenue ; le contrôle ne démarre aucun service.                      | Vérifie d’abord l’architecture, le contexte Docker local et la révision des images. Ne remplace pas une image manquante par un tag non vérifié. |
| Démarrer et ouvrir le Web                 | L’interface locale demande la connexion puis la 2FA.                                                                               | Exécute `arr status` pour savoir si le projet est neuf, à reprendre ou en cours d’exécution.                                                    |
| Relire les deux sources après approbation | Sonarr **et** Radarr sont lus. Un catalogue vide peut réussir ; une source indisponible ne valide pas cette étape.                 | Reviens à la configuration et à l’approbation de cette seule source. Ne déduis pas son état de celui de l’autre.                                |
| Vérifier le client MCP du kit             | Deux lectures séparées confirment les types Sonarr et Radarr ; n’autoriser que l’autre source ne donne pas accès à celle demandée. | Suis [le bilan de première lecture](#faire-le-bilan-de-la-première-lecture) et garde chaque consentement distinct.                              |

Pour signaler un blocage, indique l’architecture et la première étape
non validée. Tu peux partager `arr status --json` ou le JSON du bilan
MCP, pas la sortie complète du terminal. Ne joins ni clés, ni URLs de
consentement, ni fichiers d’approbation, ni détails du catalogue.
Ce parcours ne valide pas Docker Desktop, Claude, ChatGPT ou une
installation accessible à distance.

## Construire les images d’essai sur Linux

Si tu disposes du dépôt sur un hôte Linux AMD64 ou ARM64, place-toi
sur la révision Git que tu veux essayer. Depuis le dépôt :

```sh
bash docker/build-private-read-images.sh
revision=$(git rev-parse HEAD)
python3 docker/build-private-read-kit.py private-read.zip --revision "$revision" --from-git
```

Le constructeur utilise exactement les fichiers suivis de cette
révision. Il laisse les changements locaux et fichiers non suivis hors
du contexte Docker. Il construit les deux images dans le moteur local et
affiche les références à recopier dans le fichier `.env` du kit. Il
refuse les références déjà présentes ; il ne publie rien et ne lance
aucun conteneur. Le premier build peut télécharger les bases et les
dépendances : c’est l’utilisation du kit, une fois les images chargées,
qui ne nécessite pas de registre.

Sur ce même hôte, relève l’empreinte au moment de la production et
utilise-la pour extraire le kit dans un dossier neuf :

```sh
sha_zip=$(sha256sum < private-read.zip)
sha_zip=$(printf '%s\n' "$sha_zip" | cut -d ' ' -f 1)
python3 docker/build-private-read-kit.py private-read.zip \
  --revision "$revision" --sha256 "$sha_zip" --extract-to essai-local
cd essai-local
```

Pour un transfert, communique l’empreinte séparément et suis la section
suivante.

## Recevoir le kit et les images depuis un autre hôte Linux

Si les images sont déjà préchargées et vérifiées, passe à la section
suivante. Pour un transfert privé, l’émetteur prépare trois fichiers
de la même révision : `private-read.zip`, `images.manifest.json` et
`images.tar`. Il communique **séparément**, par un canal de confiance,
les empreintes SHA-256 du ZIP et du manifeste. Ne prends pas comme
référence une empreinte trouvée uniquement dans le dossier reçu.
Ne transfère ni clés, ni fichiers d’approbation, ni volumes.

Sur un hôte Linux privé, si les deux images n’existent pas encore,
place-toi sur la révision Git de confiance et utilise le constructeur
avec l’export explicite :

```sh
bash docker/build-private-read-images.sh --export-to /chemin/prive/transfert \
  --revision "$revision"
```

Avant de proposer une machine de construction, rejoue les contrôles du
producteur sans construire les images ni créer le dossier de transfert :

```sh
bash docker/build-private-read-images.sh --check-export /chemin/prive/transfert \
  --revision "$revision"
```

Le JSON `producer-preflight-only` confirme la révision, le moteur Docker
Linux local de la bonne architecture et l’absence de conflit sur les
tags ou le dossier. Il ne valide ni le build ni le kit : les champs
`built` et `exported` restent à `false`. Le moteur n’est pas modifié.

La commande vérifie la révision du checkout avant de construire et
imprime uniquement le reçu JSON sur la sortie standard. Le dossier doit
être neuf. Garde le reçu à part ; ni publication ni démarrage n’ont lieu.
Si l’export échoue après le build, les deux images locales peuvent rester :
n’écrase pas les tags pour recommencer.

Si les deux images locales sont déjà construites et vérifiées, assemble-les
et produis le ZIP correspondant sans refaire le build :

```sh
node docker/test-kit/offline-images.mjs export-private-kit /chemin/prive/transfert \
  linux/amd64 "arrpilot-local:trial-$revision-server" "arrpilot-local:trial-$revision-init" "$revision"
```

Utilise `linux/arm64` pour la paire ARM64 et remplace les deux références si
tu as choisi d’autres noms. La destination doit être neuve ; la
commande n’importe ni ne démarre rien et ne contacte pas de registre. Le ZIP
est construit depuis les fichiers suivis de la révision Git, pas depuis les
fichiers de travail. Elle
affiche `manifestSha256` et `kitSha256`, à transmettre séparément des trois
fichiers par le canal de confiance. Elle refuse une paire de révision différente.

Sur un Docker Engine Linux local de la même architecture, utilise les
deux scripts de réception de la même révision de confiance. Il n’est
pas nécessaire de cloner le dépôt sur l’hôte récepteur. Depuis le dépôt
de confiance, le préparateur peut fournir uniquement ces fichiers, en
conservant leur arborescence :

```sh
(set -C; git archive --format=tar "$revision" -- \
  docker/test-kit/offline-images.mjs docker/build-private-read-kit.py > arrpilot-receiver-tools.tar)
```

Transmets cette archive par le canal de
confiance **séparément des trois fichiers à vérifier**. Extrais cette
archive de confiance dans un dossier privé neuf. Sur le récepteur, définis
`outil_images` avec le chemin absolu de
`docker/test-kit/offline-images.mjs` dans ce dossier. Node et Python sont
nécessaires ; aucune dépendance du dépôt n’est à installer. Ne lance pas
un script extrait d’un transfert non vérifié.

Pour vérifier les trois fichiers reçus et le moteur avant de décider
d’importer, utilise les deux empreintes reçues séparément :

```sh
node "$outil_images" preflight-private-kit "$transfert" "$sha_manifeste" "$sha_zip"
```

Pour savoir quelle commande convient à un dossier de destination, ajoute
son chemin comme quatrième argument du contrôle. `next: "receive-new"`
indique qu’aucune entrée n’a été observée à cet emplacement ;
`next: "resume-extracted"` que le dossier correspond exactement au ZIP
vérifié, sans `.env`. `next: "destination-occupied"` (code de sortie 4)
signale un dossier configuré ou modifié, un fichier ou un lien : ne
réutilise pas cet emplacement. Ce diagnostic ne renvoie pas le chemin et
ne garantit ni l’écriture ni l’état futur du dossier. Les commandes de
réception et de reprise refont leurs propres contrôles.

Ce contrôle vérifie la révision du ZIP, l’intégrité des images et les
références locales. Il n’extrait ni n’importe rien et ne crée ni
conteneur ni volume. Il ne valide pas le démarrage du kit ni les
sources. Pour importer, relance les vérifications avec cette commande :
le receveur ne compile rien et n’accède à aucun registre.

```sh
node "$outil_images" receive-private-kit "$transfert" \
  "$sha_manifeste" "$sha_zip" "$nouveau_dossier"
```

La commande vérifie l’archive des images, les références locales et le
ZIP avant de charger les images. Elle contrôle ensuite les identifiants,
les rôles et la révision des deux images chargées avant de créer le
`.env` privé. Elle ne démarre aucun conteneur et refuse un dossier de
destination existant. Si le chargement échoue, elle ne crée pas le
`.env` ; le dossier extrait ou des images partielles peuvent rester.
Ne supprime ou ne remplace rien sans avoir identifié ce qui a été chargé.

Si le ZIP a bien été extrait avant l’interruption, tu peux reprendre
dans le même dossier avec les mêmes empreintes :

```sh
node "$outil_images" resume-private-kit "$transfert" \
  "$sha_manifeste" "$sha_zip" "$dossier_extrait"
```

La reprise refuse un dossier modifié, un fichier ajouté (y compris un
`.env`) ou une référence Docker qui pointe vers une autre image. Elle
ne supprime ni n’écrase les fichiers. Après `private-kit-resumed`,
le dossier est prêt pour les mêmes étapes que lors d’une réception neuve.

Garde les dossiers de transfert et d’extraction privés ; n’utilise pas
le même moteur Docker pour un autre import pendant l’opération. Les
empreintes vérifient le transfert, pas la provenance d’une image
inconnue. Après `private-kit-received` ou `private-kit-resumed`,
ouvre ce même dossier pour la suite : les références sont déjà dans
`.env`. N’extrais pas une seconde copie et ne recopie pas ce fichier
dans un autre dossier.

## Démarrer sur un volume neuf

Depuis le dossier extrait, vérifie les fichiers **avant** de les éditer :

```sh
sha256sum --strict -c SHA256SUMS
cat REVISION
```

Si tu as préparé les images manuellement et qu’aucun `.env` n’existe,
crée-le à partir de `.env.example` et indique les références exactes
des deux images locales, sans secret. Si une commande de réception, de
reprise ou `ready-private-kit` a déjà créé le fichier, conserve-le.
Vérifie que le label `org.opencontainers.image.revision` de chacune
correspond à `REVISION`. Un label n’est pas une signature d’image : utilise
uniquement une paire d’images provenant d’une source de confiance.

```sh
docker image inspect --format '{{.Id}} {{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}}' \
  RÉFÉRENCE_RUNTIME RÉFÉRENCE_INIT
```

Choisis un nom de **nouveau** projet local qui commence par
`arrpilot-essai-`. Conserve ce nom d’une étape à l’autre :

```sh
arr() { python3 ./arrpilot-local.py --project arrpilot-essai-local "$@"; }
arr check
arr init
arr token
arr admin
```

Le contrôle vérifie les fichiers du kit, le moteur Linux, le plugin
Compose et les deux images déjà chargées. Il ne démarre aucun service, ne
crée aucun volume et ne contacte pas les sources. Exécute `arr check`
seul avant de poursuivre :

- **Moteur inaccessible** : vérifie que le moteur local tourne et que ton
  compte peut accéder à son socket Unix. Ne bascule pas sur un démon
  distant pour contourner ce refus.
- **Compose indisponible** : vérifie `docker compose version` sur l’hôte.
- **Image inaccessible ou incompatible** : vérifie dans `.env` le rôle
  indiqué (serveur ou initialisation) et recharge la paire vérifiée de la
  même révision et architecture. Le kit ne télécharge rien pour toi.
- **Volume d’essai existant reconnu** : reprends uniquement ton projet
  d’essai connu, sans relancer `init`. Si le volume n’est pas reconnu,
  choisis un autre nom sans supprimer ni adopter le volume existant.

L’initialisation refuse un projet qui a déjà un volume ou un conteneur.

Pour reprendre l’essai ou situer un blocage, exécute `arr status`, même
pendant qu’un conteneur du projet tourne. Il distingue un volume absent
d’un volume d’essai reconnu et signale si un conteneur est en cours
d’exécution. Tu peux aussi lui demander de vérifier le format des
fichiers que tu comptes utiliser :

```sh
arr status --key /chemin/prive/installation.key \
  --approvals /chemin/prive/approvals.json
```

N’ajoute `--ca /chemin/ca.pem` que si tu utilises un certificat
personnalisé. Omet les fichiers qui ne sont pas encore prêts : le contrôle
les indiquera comme non fournis. Il ne révèle aucun chemin ni secret,
ne démarre rien, ne monte rien et ne contacte ni Sonarr ni Radarr.

Pour un diagnostic concis à transmettre, utilise `arr status --json`.
Le JSON distingue un projet neuf, un essai à reprendre et une session
en cours. La liste `notChecked` signale notamment que les montages,
le compte, les droits et la lecture ne sont pas prouvés. Le contrôle
n’affiche aucun nom de projet, chemin, identifiant ni contenu de fichier.
S’il échoue, il ne produit pas de JSON de réussite.

Pour vérifier aussi que Docker peut ouvrir les fichiers comme ArrPilot avant
`arr read`, lance explicitement :

```sh
arr check-mounts --key /chemin/prive/installation.key \
  --approvals /chemin/prive/approvals.json --ca /chemin/ca-publique.pem
```

Omet `--ca` si tu n'en utilises pas. Le contrôle lance un conteneur temporaire
de l’image locale vérifiée, sans réseau ni volume de projet, sous UID 10001.
Les trois fichiers sont montés en lecture seule ; aucun contenu n’est affiché
et aucune permission n’est modifiée. Si un montage est illisible, vérifie
l’identité effective attendue par le moteur sans rendre les fichiers publics.
Le contrôle ne valide ni le contenu de la clé, ni le 2FA, ni les approbations
actives. Vérifie la connexion à l’interface privée puis la lecture de chaque
source séparément. Si un fichier n’est pas lisible par ton compte hôte, ne
change pas ses permissions pour le diagnostic.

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
arr totp --key /chemin/prive/installation.key
```

Pour remplacer un authentificateur déjà confirmé, uniquement si le mot de passe administrateur actuel et la clé d’installation privée restent disponibles, arrête les conteneurs de ce projet puis utilise le même kit et le même volume existant :

```sh
arr rotate-totp --key /chemin/prive/installation.key
```

La confirmation explicite et le code du nouvel authentificateur sont demandés dans le terminal privé. Le facteur précédent n’est pas modifié en cas d’annulation avant commit. Le remplacement confirmé invalide les sessions Web et les grants OAuth de ce compte ; utilise un code frais à la connexion suivante. Il ne faut pas relancer `init` ni régénérer la clé. Cette opération ne récupère pas un mot de passe ou une clé perdus.

Pour créer ou désactiver un autre compte sur le volume existant, le même opérateur local peut utiliser `arr create-account --key /chemin/prive/installation.key` ou `arr disable-account --key /chemin/prive/installation.key`. Le projet doit être arrêté ; mot de passe et code TOTP actuels d'un administrateur sont nécessaires. Le destinataire du nouveau compte choisit son mot de passe et enregistre son authentificateur en privé. Aucun accès aux sources n'est attribué par défaut. La désactivation révoque les sessions/grants OAuth de la cible et protège le dernier administrateur. Pas d'inscription publique.

Pour récupérer localement le mot de passe d'un compte actif avec son authentificateur confirmé et la clé d'installation existante, arrêter le projet et utiliser `arr reset-password --key /chemin/prive/installation.key` dans le terminal privé. Le nouveau mot de passe et le code ne sont jamais fournis en argument. La confirmation consomme le code, révoque les sessions et grants OAuth de ce compte et conserve le facteur et les droits source. En cas d'authentificateur ou de clé perdus, cette voie ne suffit pas.

Pour générer dix codes de secours pour son propre compte, arrêter le projet et utiliser `arr recovery-codes --key /chemin/prive/installation.key`, avec mot de passe, TOTP actuels et confirmation. Les codes sont affichés une fois, hachés au repos et consommés à l'usage après la preuve du mot de passe. Ne colle pas les codes dans les logs.

Pour un lien de réinitialisation à usage unique (30 min), arrêter le projet et utiliser `arr issue-password-reset --key /chemin/prive/installation.key`, puis transmettre en privé `https://<hôte>/password-reset#<jeton>`. Le destinataire prouve son TOTP actuel. `arr cancel-password-reset --key /chemin/prive/installation.key` annule le lien ; aucune session créée ni envoi SMTP.

Pour créer une invitation locale à usage unique (48 h), arrêter le projet et utiliser `arr issue-invitation --key /chemin/prive/installation.key` ; `arr cancel-invitation --key /chemin/prive/installation.key` l'annule et `arr accept-invitation --key /chemin/prive/installation.key` permet au destinataire de saisir le jeton dans le terminal privé. Le jeton est affiché une fois et stocké haché ; il fixe identité et rôle, sans créer de compte tant que le nouvel authentificateur n'est pas confirmé. Aucun secret en argument, aucun envoi SMTP. Pour une inscription par navigateur sur l'installation démarrée, transmettre manuellement `https://<hôte>/invitation#<jeton>` en privé. Une restauration invalide les invitations de l’archive ; l’aperçu indique le nombre de jetons invalidés.

## Enregistrer deux brouillons puis autoriser leur lecture

Le serveur ordinaire doit rester arrêté. Ouvre la session privée :

```sh
arr setup --key /chemin/prive/installation.key
```

Ouvre l’adresse `127.0.0.1` imprimée et connecte-toi avec un nouveau code
TOTP. Dans **Configurer une instance**, enregistre un brouillon Sonarr
et un brouillon Radarr (URL HTTPS et clé de chacun). Aucun appel n’est
fait aux sources à ce stade. Pour chaque brouillon complet, ouvre
**Préparer l’approbation locale** pour relever l’identifiant du brouillon
et son URL exacte. Le modèle incomplet ne donne aucun droit et ne lance
aucune lecture.
Arrête ensuite la session avec Ctrl+C.

Dans un terminal privé non enregistré, prépare le fichier de deux
sources sans éditer le JSON ni calculer les empreintes à la main :

```sh
python3 arrpilot-local.py prepare-approvals --count 2 \
  --output /chemin/prive/arr-approvals.json
```

Le dossier doit t’appartenir et être privé (0700). Pour chaque source,
recopie l’identifiant et l’URL exacte du brouillon, confirme l’IP privée
que tu as vérifiée indépendamment, puis saisis la clé API dans l’invite
masquée. L’outil ne résout pas le nom, ne contacte aucune source, ne
stocke que les empreintes et ne remplace jamais un fichier existant. Il
ne lance pas Docker. Assure-toi que le fichier 0600 reste lisible par
l’UID 10001 avec ton mappage de volumes.

Tu peux aussi préparer le fichier manuellement : une entrée par
brouillon, sans jamais y mettre la clé. L’empreinte SHA‑256 correspond
aux octets exacts de la clé, sans retour à la ligne. Exemple fictif :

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

Avant de relancer, vérifie les fichiers depuis ton compte Linux, tant
qu’il peut encore les lire. Tu peux vérifier un seul fichier à la fois :

```sh
python3 arrpilot-local.py check-files \
  --key /chemin/prive/installation.key \
  --approvals /chemin/prive/arr-approvals.json \
  --expect-draft "$ID_SONARR" --expect-draft "$ID_RADARR"
```

Remplace les deux variables par les identifiants relevés dans l’interface
privée, sans les copier dans un journal partagé. Avec `--expect-draft`,
tout brouillon manquant, différent ou en trop fait échouer le contrôle ;
l’ordre n’a pas d’importance. Omet ces options pour le seul contrôle de
format. Ajoute `--ca /chemin/ca-publique.pem` si tu utilises un certificat
d’autorité local. Ce contrôle ne révèle aucun identifiant, chemin ou
secret et ne lance pas Docker. Il ne valide pas le montage pour l’UID
10001, la correspondance avec la base, ni la connexion TLS aux sources.

Relance ensuite en montant les approbations en lecture seule :

```sh
arr read --key /chemin/prive/installation.key \
  --approvals /chemin/prive/arr-approvals.json
```

Si le démarrage refuse le fichier d’approbation, le terminal indique
s’il manque, si son chemin est invalide, s’il est illisible ou non privé,
ou si son contenu est invalide. Vérifie le montage, le mode 0600 et les
champs à compléter selon le message. ArrPilot ne démarre pas la page
dans ces cas et n’affiche ni le chemin ni le contenu du fichier.

Si tes sources utilisent une autorité de test, ajoute
`--ca /chemin/ca-publique.pem` à la commande `arr read`. Le lanceur
monte le certificat **public** en lecture seule. La validation TLS reste
obligatoire.

Ouvre la nouvelle adresse et reconnecte-toi avec un nouveau code. Dans
chaque brouillon, **Vérifier l’approbation locale** vérifie que le brouillon
correspond toujours au fichier monté, sans contacter la source. Une
approbation valide ne prouve pas que le catalogue est accessible. Pour
le savoir, clique ensuite sur **Lire la source approuvée**. En cas d’échec,
le Web indique quoi vérifier : clé et approbation, service et chemin de base,
accès réseau et certificat, ou lecture du catalogue. Ce diagnostic ne
révèle ni réponse brute ni clé, et ne déclenche pas de lecture supplémentaire. Filtre les titres
déjà lus par nom et année, et parcours les pages de 20 titres, sans rappeler
la source. Tu peux aussi filtrer selon le suivi et les fichiers signalés.
Sonarr indique un nombre de fichiers d’épisodes quand il le fournit ;
Radarr signale si un fichier est associé au film. Une information absente
reste inconnue. ArrPilot ne vérifie ni les fichiers sur disque ni la
complétude d’une série. La lecture est limitée à 512 titres et 1 Mio de réponse JSON par source.
Les deux limites s’appliquent : une bibliothèque plus petite peut aussi
dépasser le volume maximal. ArrPilot indique alors « Catalogue trop
volumineux » dans le Web et dans le client MCP local, sans afficher
de catalogue tronqué ni le considérer comme vide. Les autres sources
accessibles restent lisibles.
Pour les lire ensemble, sélectionne de deux à quatre brouillons, chacun avec
son approbation. **Vérifier les approbations sélectionnées** indique
combien correspondent, avec le détail sur chaque brouillon. Cette vérification
ne contacte ni Sonarr ni Radarr ; elle ne garantit pas la disponibilité
de leur catalogue. Chaque approbation vérifiée propose un raccourci vers le
bouton de lecture Sonarr ou le formulaire paginé Radarr, sans lancer de
requête. La lecture ou la recherche suivante vérifie de nouveau l’accès.
Dans le catalogue paginé Radarr, tu peux filtrer sur une période de sortie
inclusive de 1 à 366 jours et choisir cinéma, numérique ou disque. Le
bilan distingue les films dans la période, hors période ou qui n’ont
pas de date connue pour le type choisi. Les dates affichées sont celles
signalées par Radarr, pas une preuve de présence du fichier.

Le filtre **Résolution du fichier** s’applique aux fichiers signalés par
Radarr, avant pagination. « Fichier signalé, résolution inconnue » exclut
les films sans fichier signalé. La résolution est déclarée par Radarr ;
le kit ne vérifie ni le fichier ni le disque.

Pour une vue commune de catalogues qui tiennent dans la limite ci-dessus,
clique sur **Lire les sources sélectionnées**.
La sélection seule ne lance rien ; deux lectures au plus sont faites en
parallèle. La vue regroupe les copies dont l’identité TVDB (série) ou TMDB
(film) est confirmée, garde leur provenance et leurs états, et ne fusionne
pas les homonymes. Si Radarr fournit le fichier correspondant, elle affiche
sa résolution et sa taille déclarées, sans vérifier le disque.

La vue indique combien de sources ont répondu. Une panne n’efface pas les
catalogues des autres sources. Un catalogue vide n’est pas un échec.
Changer la sélection efface la vue groupée jusqu’à la prochaine lecture
explicite. Si la session n’est plus valide, la vue et les résultats des
brouillons sont vidés et les sources restantes ne sont pas contactées.
En cas de refus, vérifie l’adresse, le certificat et l’approbation de cette
source sans élargir les droits. Ctrl+C ferme la page et libère la base sans
supprimer les données.

L’heure affichée par source est celle de réception dans ton navigateur.
Le bouton **Relancer les sources en échec** ne contacte que celles qui
n’ont pas répondu ; une source refusée doit être corrigée. Au bout de cinq
minutes, la lecture groupée est effacée, même après une relance. Une nouvelle
lecture se déclenche uniquement par un clic.

La session Web utilise le réseau de l’hôte, contrairement au kit hors
ligne. Le serveur écoute uniquement sur `127.0.0.1`, sans port publié
ni MCP. Utilise seulement des images de confiance et n’utilise pas ce
mode sur un hôte partagé. Aucun montage média, socket Docker, ajout de
film ou d’épisode, ni téléchargement.

## Essayer la lecture MCP locale

Cette étape facultative concerne le moteur Docker natif sous Linux,
sur un hôte privé. L’essai de bout en bout avec deux binaires Arr isolés
a été vérifié sur Linux AMD64 et ARM64. Il ne valide ni Docker Desktop,
ni un accès distant depuis Claude ou ChatGPT.

1. Avant de commencer, vérifie que les deux brouillons répondent avec
   `arr read` et garde le même projet, la même clé et les mêmes approbations.
   Dans **Configurer une instance**, copie **Identifiant de ton compte pour le MCP local**
   et les identifiants des brouillons approuvés. Cet écran est accessible
   après la connexion à deux facteurs, sans ouvrir SQLite.
   Arrête la session Web avec Ctrl+C.
2. Pour utiliser le client d’essai inclus (Python 3, aucune dépendance
   à installer), garde l’identifiant client et le chemin de retour de
   l’exemple. Si le port 48900 est pris, change-le à la fois dans la
   commande serveur et dans l’option `--callback-port` du client.
3. Démarre MCP explicitement. Les options `--draft` correspondent à un
   ou deux brouillons distincts, qui doivent déjà être approuvés :

```sh
arr mcp --key /chemin/prive/installation.key \
  --approvals /chemin/prive/arr-approvals.json \
  --account '<identifiant du compte administrateur>' \
  --client 'arrpilot-local-test' \
  --callback 'http://127.0.0.1:48900/client-callback' \
  --draft '<identifiant Sonarr>' --draft '<identifiant Radarr>'
```

Si tu avais utilisé une autorité de test avec `arr read`, ajoute aussi
`--ca /chemin/ca-publique.pem`. Le terminal indique l’adresse Web sur
`localhost`, l’émetteur OAuth et la ressource MCP sur `127.0.0.1`.
Configure le client avec les adresses exactes, le même identifiant client
et la portée `library:read`. Ne remplace pas `localhost` par `127.0.0.1`
pour la page Web et n’ajoute ni proxy ni publication de port.

Dans un deuxième terminal, depuis le dossier vérifié du kit, reporte
les adresses imprimées. Les ports suivants sont fictifs :

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --source '<identifiant Sonarr>'
```

Ajoute `--title 'tmdb:123'` pour retrouver une copie Radarr précise, ou
`--title 'tvdb:123'` pour une série Sonarr. Un fragment de titre fonctionne
aussi. Le client ne lit que la source autorisée et ne modifie rien.

Ouvre le lien imprimé par le client, puis le lien de la page
d’autorisation. Connecte-toi avec les deux facteurs et coche seulement
la source à partager. Reviens à la demande initiale et recharge-la.
Le client affiche la page 1 dans le terminal (ou la page demandée avec
`--page`) et s’arrête. Pour lire l’autre source, relance une demande en
indiquant son identifiant ; aucun jeton n’est enregistré.
Le résultat contient jusqu’à 20 titres par page ; une source non autorisée
doit être refusée. L’essai ne modifie aucun média et ne lance aucun
téléchargement. Le jeton expire sans renouvellement automatique.
Déconnecte le Web pour révoquer la session, ou arrête la commande avec
Ctrl+C pour fermer l’essai. Les brouillons et le volume sont conservés.

Avec `--work-catalogue --work-counts --summary`, le client résume les
groupes du résultat filtré avant pagination, sans titres ni identifiants :
au moins un exemplaire filtré signale un fichier, tous signalent qu’ils
n’en ont pas, ou l’information est insuffisante. Une identité incertaine
reste un groupe séparé. En cas de lecture partielle, seuls les catalogues
lus contribuent ; si aucun ne répond, les compteurs sont absents.
Ce n’est ni un inventaire du disque ni un total de la bibliothèque.

Ajoute `--source-limits` pour savoir si une source autorisée a dépassé
le plafond de lecture (512 titres ou 1 Mio par source). Ce résultat
n’est pas tronqué : le catalogue concerné est indisponible et ne
contribue pas aux compteurs. Une valeur `null` n’indique aucune cause
confirmée. Ce plafond reste distinct du test de charge de la V1.

### Faire le bilan de la première lecture

1. Dans le Web, vérifie que Sonarr et Radarr sont tous les deux indiqués
   comme lus. Un catalogue vide peut réussir ; une source indisponible
   ne valide pas cette étape.
2. Relance le client Python avec `--summary --expect-kind sonarr`,
   puis `--summary --expect-kind radarr` pour l’autre source, en ne
   consentant qu’à celle demandée. Le client vérifie le type renvoyé par
   le serveur, même pour une page vide. Le champ `sourceKind` indique
   le type confirmé, sans identifier ton instance. Le JSON affiche
   `state: observed`, le nombre de lignes de la page (`rowCount`)
   et l’existence d’une page suivante (`hasNextPage`). Une page vide
   retourne zéro ; un accès refusé ou indisponible ne produit aucun
   JSON de réussite.
3. Pour vérifier le périmètre, recommence en demandant une source et en
   n’autorisant que l’autre : la lecture doit être refusée. N’accorde
   pas les deux droits si tu veux vérifier ce cas. Pour conserver un
   résultat expurgé, ajoute `--check-hidden-source > source-masquee.json`
   à la commande de catalogue sans autre option de résultat. Le code de
   sortie reste 2. Le fichier indique seulement que le serveur a masqué
   la source, pas pourquoi ; vérifie les deux lectures positives et le
   choix de consentement. Une erreur de transport ou d’authentification,
   une réponse inattendue ou un catalogue lisible ne produit pas ce JSON.
4. Si tu fais un retour, indique l’architecture, l’étape, et seulement
   le JSON de synthèse ou le message d’erreur utile. Ne partage pas le
   reste du terminal : il affiche notamment le lien de consentement.
   Ne joins ni clés, ni fichiers d’approbation, ni détails du catalogue.

Après avoir conservé uniquement la sortie JSON des deux commandes
(`> sonarr.json` et `> radarr.json`, sans rediriger le lien de consentement
affiché sur stderr), assemble un seul bilan partageable, sans Docker ni
contact avec les sources :

```sh
python3 arrpilot-local.py review-first-reads --sonarr sonarr.json --radarr radarr.json
```

Si une seule lecture a produit un résumé valide, exécute seulement la
commande qui correspond au fichier obtenu :

```sh
python3 arrpilot-local.py review-first-reads --sonarr sonarr.json
python3 arrpilot-local.py review-first-reads --radarr radarr.json
```

N’envoie pas un fichier vide produit par une lecture qui a échoué.
La source manquante est notée `not-supplied`,
jamais comptée comme un catalogue vide ou présumée hors ligne. Le champ
`nextRead` indique la lecture qu’il reste à fournir. Une synthèse présente
mais invalide est refusée ; la commande n’effectue aucune relance.

Pour joindre le contrôle réalisé lors de la réception, enregistre son
JSON et passe `--transfer transfert.json`. Le bilan reprend uniquement
la plateforme et le résultat du contrôle de destination, pas la révision
ni les chemins. C’est une observation passée : ce n’est ni une autorisation
d’import ni une preuve que les lectures viennent de ce transfert.

Pour rapprocher les contrôles côté fabrication et réception, utilise
`review-first-reads --producer fabrication.json --transfer transfert.json`.
Le premier fichier est le JSON de `--check-export`, sans construction ni
export. Si les révisions ou les plateformes diffèrent, le bilan indique
`verify-producer-and-transfer-metadata` avant tout autre conseil. Sinon,
`matching-metadata-only` compare uniquement ces deux champs : cela ne
prouve pas que le transfert a été produit par ce contrôle. Avec le seul
fichier de fabrication, `prepare-private-export` indique l’étape à
préparer, sans lancer l’export. Le bilan ne réaffiche ni les révisions ni
les chemins.

Depuis le dossier extrait que tu comptes utiliser, ajoute
`--check-local-kit` à `review-first-reads --transfer transfert.json`.
Le bilan contrôle les fichiers du dossier par rapport à leur manifeste
local et compare sa révision à celle du diagnostic de réception. Si
elles diffèrent, `verify-local-kit-revision` demande de vérifier le
dossier avant tout démarrage. Ce contrôle n’ouvre pas Docker, ne lit pas
le fichier `.env` et ne remplace pas la vérification des empreintes
reçues séparément. Il ne prouve pas l’origine des fichiers.

Pour joindre le diagnostic local au même bilan, conserve d’abord
`arr status --json > installation.json`, puis ajoute
`--installation installation.json` à la commande ci-dessus. Seuls
l’architecture, l’état du projet et l’étape proposée sont repris. Le
bilan n’ouvre ni Docker ni les sources et ne prouve pas que les fichiers
viennent du même essai.

Si l’essai s’arrête avant toute lecture Sonarr ou Radarr, tu peux aussi
lancer `review-first-reads --installation installation.json` (ou
`review-first-reads --transfer transfert.json`) sans fournir de catalogue.
Tu peux joindre les deux diagnostics. Le bilan indique
`stage: before-source-reads` et marque les deux sources `not-supplied`.
Le champ `nextCheck` indique le premier point à vérifier, pas une action
lancée par le kit. Si les architectures diffèrent
(`verify-diagnostic-platforms`), vérifie d’abord que tu compares les bons
diagnostics. Une destination déjà occupée
(`inspect-transfer-destination`) est prioritaire sur le démarrage :
inspecte le dossier sans l’effacer ni l’écraser. Sinon, le bilan reprend
l’étape d’installation observée. Si le volume existe mais que le service
est arrêté (`verify-existing-installation`), vérifie le volume existant
avant de redémarrer, plutôt que de réinitialiser. Si le service tourne
(`verify-web-first-reads`), ouvre la session Web locale et vérifie chaque
source. Un conteneur démarré ne confirme ni la connexion Web ni l’accès
à Sonarr ou à Radarr.
Avec un seul diagnostic de transfert, il oriente vers la réception, la
reprise ou le diagnostic local. Des architectures identiques ne prouvent
pas que les deux diagnostics viennent du même essai.

Ajoute `--hidden-source source-masquee.json` pour joindre ce résultat au
bilan. Ne partage ni le terminal ni les liens : le bilan indique
`hiddenSource.state: not-visible` et garde la cause non confirmée.
Il ne vérifie pas que les résumés viennent de la même installation.

Le bilan refuse les fichiers incomplets, inversés ou qui contiennent
les résultats détaillés. Il résume les deux premières pages fournies,
même si l’une est vide. Il ne prouve pas qu’elles viennent de la même
installation et ne remplace ni la vérification Web ni celle du refus
d’accès.

Pour éviter de saisir deux dates, le Web propose Aujourd’hui, Demain,
7 jours ou 31 jours. Les périodes sont en UTC, et 7 ou 31 jours incluent
aujourd’hui. Un raccourci remplit seulement les dates ; il faut toujours
cliquer sur **Lire l’agenda commun**. Avec le client, utilise
`--agenda --period today|tomorrow|next-7-days|next-31-days` à la place de
`--from` et `--to`. Aucun droit ou filtre ne change.

Dans l’agenda, `--event-kind` filtre avant pagination : `episode`,
`movie-release` (toutes les sorties de films), `theatricalOn` (cinéma),
`digitalOn` (numérique) ou `physicalOn` (disque). Il se combine avec
`--file-state`. Le Web et son export ponctuel appliquent le même filtre.
Une source indisponible reste signalée et l’export ne produit toujours
pas de fichier si la lecture est partielle.

`--summary` s’applique aussi à l’agenda. Il conserve son état et celui
des deux sources, sans titres, dates, identifiants ni termes recherchés.
Il ne change ni le consentement ni la requête exécutée. Sans cette option,
le client affiche les résultats habituels.

Dans le Web, après une lecture des épisodes, ouvre **Disponibilité par
saison**. Si Sonarr signale des épisodes déjà diffusés sans fichier, le
bouton de la saison applique le filtre et revient à la première page.
Les épisodes à venir ou dont la date ou le fichier est inconnu ne sont
pas comptés par ce raccourci. Il utilise la lecture affichée sans
recontacter Sonarr.

### Filtrer le catalogue lu

Le client du kit applique les mêmes filtres de base que le Web :
`--year 2025`, `--monitoring monitored|unmonitored` et
`--file-state reported|none|unknown`. Ils se combinent avec le titre ou
un identifiant exact et s’appliquent avant la pagination. `unknown`
signifie que la source n’a pas donné l’information, pas qu’un fichier
manque. Avec ces filtres, `--summary` fournit aussi le total correspondant,
sans nom de titre ni valeur des filtres. Pour le bilan des deux premières
lectures, utilise les synthèses non filtrées de la page 1.

Ajoute `--file-counts --summary` pour séparer le nombre de lignes de la
page du total filtré. `fileCounts` distingue les fichiers signalés, les
absences signalées et les états inconnus sur l’ensemble de la lecture
autorisée, avant pagination. Ces compteurs portent sur une seule source,
pas sur des titres dédupliqués entre instances. Ils ne nécessitent ni
lecture supplémentaire ni vérification sur disque. Le bilan
`review-first-reads` continue d’attendre les synthèses sans cette option.

### Chercher des films et des séries en une lecture MCP

Indique un brouillon Sonarr et un brouillon Radarr distincts. Accorde
uniquement les accès souhaités dans le navigateur, comme pour une lecture
simple. Si les deux sources sont autorisées, les films et séries ont
leurs propres pages et compteurs. Si une seule est lisible, le résultat
est partiel : le client ne confond pas l’autre source avec un catalogue
vide.

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --mixed-catalogue \
  --sonarr-source '<identifiant Sonarr>' --radarr-source '<identifiant Radarr>' \
  --title 'étoile' --series-page 1 --films-page 1 --summary
```

Les filtres titre, année, surveillance et état de fichier sont communs.
Un identifiant TVDB exact ne matche que Sonarr ; un identifiant TMDB exact
ne matche que Radarr. Les compteurs de chaque groupe portent sur tous ses
résultats filtrés, avant pagination, sans déduplication entre instances.
Les fichiers sont déclarés par Arr, pas vérifiés sur disque. Le résumé
n’affiche ni titres, ni recherche, ni identifiants. Il ne remplace pas
les deux synthèses attendues par `review-first-reads`.
Le Web garde sa vue par œuvre et ses filtres appliqués à la lecture
affichée ; la recherche MCP lit à nouveau les deux sources autorisées et
ne fige pas de catalogue entre pages.

### Regrouper les exemplaires par œuvre

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --work-catalogue \
  --first-source '<premier brouillon>' --second-source '<second brouillon>' \
  --title 'étoile' --page 1 --summary
```

Deux sources distinctes et autorisées, éventuellement du même type.
Ce mode compte séparément les œuvres et les exemplaires qui correspondent
aux filtres. Un titre commun ne suffit pas pour fusionner deux exemplaires :
il faut une identité TVDB ou TMDB sans contradiction. Une page présente au
plus 20 œuvres ; sans `--summary`, leurs exemplaires sont indiqués par
position de source, de 1 à 2. Un résultat partiel couvre uniquement la
source observée, et les pages ne figent pas l’état des sources. Le résumé
n’affiche aucun titre ni identifiant.

Retire `--summary` et ajoute `--include-resolution` pour voir la
résolution déclarée pour chaque fichier Radarr, par exemple `2160` pour
2160p. `null` signifie qu’un fichier est signalé, mais que sa résolution
n’est pas renseignée. Les copies sans fichier déclaré et les séries
Sonarr n’ont pas ce champ. La valeur n’est pas déduite du nom du titre
ou vérifiée sur disque, et aucun chemin de fichier n’est renvoyé.

Pour un grand catalogue Radarr, tu peux aussi lire directement une seule
source approuvée avec le client MCP du kit (jusqu’à 10 000 films, 20 par
page) :

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --source '<brouillon Radarr>' \
  --extended-radarr --resolution 2160 --file-counts --page 1
```

Le filtre de résolution porte uniquement sur les fichiers signalés. Pour
lire les fichiers signalés dont la résolution n’est pas déclarée, utilise
`--resolution unknown`. Sans filtre de résolution, `--include-resolution`
est facultatif ; aucun chemin n’est renvoyé. `--summary` masque les lignes
et conserve seulement les compteurs. Le consentement reste lié à la
source et à la session : ce mode ne peut pas lire Sonarr ni les sources
non approuvées.

Ajoute `--resolution 2160` pour filtrer les exemplaires plutôt que
simplement afficher leur résolution. `--resolution unknown` sélectionne
les films pour lesquels Radarr signale un fichier sans en indiquer la
résolution. Il ne sélectionne ni les films sans fichier ni les séries.
Le filtre s’applique avant les compteurs et la pagination, et fonctionne
avec `--summary` sans révéler les titres.

Ajoute `--copies multiple` pour ne garder que les œuvres qui ont au moins
deux exemplaires correspondant aux filtres actifs, même sur une seule
source. Avec `--copies multiple-sources`, il faut un exemplaire dans
chacune des deux sources. Par exemple, deux Radarr peuvent déclarer le
même film en 1080p et en 2160p ; filtrer sur 2160p avant de demander
plusieurs sources peut donc faire disparaître ce film de la sélection.
Si une source manque, l’état reste partiel même si aucun résultat ne
correspond. Avec `--summary`, seuls les compteurs et l’état sont affichés.
Ce filtre repère des entrées de catalogue, pas des doublons sur disque.

Remplace `--summary` par `--compare-files` pour comparer les versions :
résolution, taille en octets déclarée par Radarr et heure UTC de lecture
de chaque source. La première date correspond à `--first-source`, la
seconde à `--second-source`. Une source indisponible n’a pas de date.
Une taille inconnue reste `null`. Ne pas additionner ces tailles pour
estimer le stockage : plusieurs exemplaires peuvent partager les mêmes
données sur disque.

### Consulter les dates de sortie des films Radarr

Avec une source Radarr autorisée, `--release-dates` ajoute les dates
connues au résultat, sans interroger un calendrier externe. Pour limiter
la lecture à une période inclusive (366 jours au plus) et à un type :

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --source '<identifiant Radarr>' \
  --release-dates --from 2027-01-01 --to 2027-01-31 --release-kind digital
```

Les types sont `cinema`, `digital` et `physical`. Sans période, les
films aux dates inconnues restent visibles ; dans une période, seules
les dates qui correspondent sont affichées. `--summary` conserve le
nombre total de films correspondants, ainsi que le nombre de films
considérés, hors période ou sans date applicable, sans transmettre les
dates ni les titres. Il s’agit du catalogue existant, pas d’une recherche de films à
ajouter.

### Lire les épisodes d’une série Sonarr

Dans la même session locale, demande la source Sonarr (et n’autorise
qu’elle). L’identifiant TVDB désigne une série déjà présente, pas une
recherche externe. Par exemple pour les spéciaux :

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --source '<identifiant Sonarr>' \
  --episodes-tvdb 401 --season 0 --summary
```

Sans `--season`, la page couvre toutes les saisons ; sans `--summary`,
elle montre le titre de l’épisode, sa saison, son numéro, sa surveillance
et la présence déclarée d’un fichier. Une valeur inconnue n’est pas
assimilée à un fichier absent. La référence interne reste dans le client,
et une série non trouvée ou ambiguë ne déclenche pas la lecture d’épisodes.
Il n’y a ni modification de surveillance ni recherche de téléchargement.

Ajoute `--season-status` pour savoir si une saison est incomplète.
Le bilan couvre toute la saison, même si les épisodes occupent plusieurs
pages. Il sépare les fichiers déclarés, les épisodes déjà diffusés sans
fichier, les épisodes à venir sans fichier, les épisodes sans fichier
dont la date est inconnue et les cas où Sonarr ne connaît pas la
présence du fichier. Une saison qui n’est pas observée donne une liste
vide, pas un bilan à zéro. Combiné à `--summary`, le bilan ne contient
ni titres, ni dates, ni chemins et n’effectue aucune requête supplémentaire.

Pour retrouver les épisodes déjà diffusés sans fichier, ajoute
`--missing-aired` à la commande de lecture des épisodes. Le filtre est
appliqué par ArrPilot avant la pagination ; `totalMatches` compte tous
les épisodes qui correspondent. Les épisodes à venir, les dates
inconnues et les fichiers dont la présence est inconnue n’y figurent
pas. Si tu ajoutes aussi `--season-status`, les compteurs restent ceux
de la saison entière, pas ceux de la page filtrée.

### Lire une page de l’agenda via le client MCP

Avec les deux brouillons et les mêmes ports locaux, lance le client en
mode agenda. Les dates, inclusives, sont exprimées en UTC. Choisis une
fenêtre de 31 jours maximum :

```sh
python3 arrpilot-mcp-check.py --issuer 'http://127.0.0.1:49101' \
  --resource 'http://127.0.0.1:49102/mcp' --agenda \
  --sonarr-source '<identifiant Sonarr>' --radarr-source '<identifiant Radarr>' \
  --from 2027-01-02 --to 2027-01-09
```

Indiquer les deux brouillons ne donne aucun droit supplémentaire. Si tu
n’autorises qu’une source, le résultat `partial` montre ses événements et
marque l’autre source `unavailable`. Relance une demande distincte pour
essayer l’autre source. Un agenda vide dont la lecture a réussi est
distinct d’une source indisponible. `--page` effectue une nouvelle lecture
de 20 lignes maximum ; ce n’est ni un export ni un instantané conservé.
Le sélecteur Web « État du fichier » et l’option client
`--file-state reported|none|unknown` filtrent les événements avant pagination.
Une date de sortie, même passée, ne prouve pas qu’un fichier existe.
`unknown` signifie que la source n’a pas donné l’information.
Les sorties de films restent des dates sans heure. Aucune écriture, aucun
téléchargement ni notification n’est déclenché. Pour voir les deux sources
ensemble lors de ce premier essai, utilise la vue Web de l’agenda mixte.

Dans l’agenda Web, une lecture complète permet **Exporter la période
(.ics)**. Le bouton relit les deux sources et vérifie leurs droits avant
de produire un fichier local de toute la période filtrée, pas seulement la
page visible. Une source devenue indisponible bloque l’export plutôt que
de produire un fichier incomplet. Les épisodes gardent leur heure UTC
et les sorties de films restent des journées entières. Ce fichier est
ponctuel, sans abonnement ni envoi : un calendrier tiers peut conserver
une copie après import.

### Exporter les titres filtrés

Après une lecture groupée, **Exporter les résultats filtrés** produit
un CSV (une ligne par exemplaire) ou un JSON (œuvres et exemplaires).
L’export couvre toutes les pages du filtre courant, avec des numéros
de source locaux à cette lecture et l’heure de réception disponible.
Une lecture partielle est signalée. Ni nom de brouillon, ni identifiant
interne de source, URL, chemin de fichier ou clé ne sont exportés.
Le navigateur revérifie la session et les versions exactes des
brouillons auprès d’ArrPilot, sans faire de nouvelle lecture Arr.
Si la vérification échoue ou si la lecture a expiré, relis les sources.
Le fichier enregistré sur ton appareil reste privé et n’est pas effacé
automatiquement par ArrPilot.

## English summary

The optional `--summary` flag prints only page counters and fixed
read statuses, not catalogue rows or query terms. Share the JSON only,
not the terminal's consent link. The isolated final-image HTTPS test
does not validate Docker Desktop or a remote client. Save only stdout from
the two first-page catalogue commands (`--summary --expect-kind sonarr`
and `--summary --expect-kind radarr`) and leave consent links on stderr.
Run `python3 arrpilot-local.py review-first-reads --sonarr sonarr.json
--radarr radarr.json` to combine both summaries offline. It cannot confirm
the same installation or Web access. Before either catalogue read, use
`review-first-reads --installation installation.json` or
`review-first-reads --transfer transfert.json` with the corresponding
status or preflight summary. Neither source is counted as read.
`verify-existing-installation` points to the existing volume, not a clean
initialization. `verify-web-first-reads` points to the local Web session;
a running container does not confirm Web login or source access.
For the controlled negative check
(ask for one source, grant only the other), use `--check-hidden-source`
without catalogue result options and save stdout to `hidden.json`.
Exit status remains 2. Optionally add `--hidden-source hidden.json`
to the offline review. Only the exact masked response produces a
summary. It does not show why the source was hidden; use both positive
reads and confirm the actual consent choice.
For a focused catalogue read, `--year`, `--monitoring` and `--file-state`
can be combined before paging. Unknown file status is not a missing file;
a filtered summary reports the total without publishing titles or filter values.
For a UTC date shortcut, use `--period today|tomorrow|next-7-days|next-31-days`
instead of `--from` and `--to`. The two longer periods include today.
In the Web, shortcuts only fill the dates and do not start a read.
In the combined agenda, use `--event-kind` for `episode`, all
`movie-release` events, or only `theatricalOn`, `digitalOn` or
`physicalOn`. It combines with `--file-state` before paging. The Web
and its one-time export use the same filter. An unavailable source is
still reported and partial data cannot be exported.

For a cross-host transfer, verify the ZIP and image manifest using trusted
SHA-256 values communicated separately, preflight the local Linux engine,
then load and verify the image pair before proceeding. See the French
section above for the exact commands.

Run `arr check` before initialization. It checks the local Unix Docker
engine, Compose plugin, both verified local image references and the
project volume without creating a container or volume or contacting
sources. If it reports a missing image, check the indicated role in
`.env` and load the verified pair for this revision and architecture.
If it recognizes an existing trial volume, do not run `init` again; if
it does not recognize a volume, choose a fresh project name instead of
deleting or adopting it.

Verify the archive checksums before editing it. Set the exact preloaded
runtime and initializer image references in `.env`; both image revision
labels must match `REVISION`. Labels are not image signatures. Choose a
new local Linux Docker Engine project. Run the first command blocks above
to initialize the volume, register the first admin and enroll 2FA with a
private key file readable by container UID 10001. Use a private terminal.

With the normal server stopped, run `arr setup --key /absolute/key`, open the printed
loopback address and save one Sonarr and one Radarr draft. This makes no
Arr requests. Stop, prepare both exact approvals following the JSON
example, or run `python3 arrpilot-local.py prepare-approvals --count 2
--output /absolute/approvals.json` in a private, unrecorded terminal.
Confirm the independently verified private IP for each draft and enter
its key at the hidden prompt. Only key fingerprints are written. Then
run `arr read --key /absolute/key --approvals /absolute/approvals.json`.
The launcher mounts the key and approvals read-only. Use `--ca` for a public test CA. Sign in with a fresh code and choose **Lire la source
approuvée** for each source. Browse pages of 20 and filter locally by title
or year, monitoring and reported files. File information comes from the
source; it neither checks the disk nor proves a series is complete.
Each source is limited to 512 titles and a 1 MiB JSON response. A smaller
catalogue may still exceed the byte limit. An oversized response is never
shown as a truncated or empty library.
To group two to four approved drafts, select them and click **Lire les
sources sélectionnées**. Up to two readings run at once. The result can
be partial without hiding the sources that responded. Rows merge only
on confirmed TVDB or TMDB identities and retain each copy. The filtered
summary counts all matching pages, separates identified works from unresolved
identities and matching copies, and marks incomplete source coverage. An
unknown file status is not a missing file. Expand a title’s details to see its
confirmed ID, matching copies, and local receipt times without new requests. Ctrl+C stops the UI and retains
the data.

For a Sonarr copy, expand its title and choose **Lire les saisons et
épisodes** to read that exact series. Episodes are shown by season, with
specials separate and reported file state distinguished from unknown data.
The season overview separates reported files, no file after the announced
airing time, no file before that time, missing timing, and unknown file state.
This button requires a fresh catalogue read in the same Web session. It
does not check the disk or modify Sonarr. A compatible local MCP client can
also ask the Sonarr catalogue tool for `includeEpisodeRefs: true`, then use
`list_local_sonarr_episodes` with that source and reference under the same
OAuth authorization. The bundled Python client does not read an
individual series’ episodes.

On a configured Sonarr draft, expand **Agenda Sonarr**, choose an inclusive
UTC period of up to 31 days, then select **Lire l’agenda**. This reads the
approved source only and defaults to monitored episodes of monitored
series. Empty results and an unavailable source are shown separately.
A local MCP client can call `read_local_sonarr_calendar` with that approved
`source`, a `window` containing ISO days `from` and `to`, optional
`window.includeUnmonitored`, and an optional `page`. Each page is a new
observation of up to 20 results, not a saved snapshot. These are dates
reported by Sonarr, not confirmed broadcasts, downloads, or disk checks.
No agenda or notification is written to either source.

When both types of draft are configured, **Agenda Sonarr et Radarr**
combines their reported events in chronological order. Select both sources
explicitly and choose up to 31 inclusive UTC days. Film releases keep their
reported calendar day without an invented time. A partial agenda identifies
the unavailable source type without treating an unread source as empty.
The local MCP tool `read_local_arr_agenda` accepts `sonarrSource`,
`radarrSource`, the same `window`, and optional `page`. Each source
needs its own active approval; MCP also needs its own OAuth consent. Paging
is a fresh read, not a cursor or a snapshot. The bundled Python client
can request this view with `--agenda`, both source IDs, and `--from`/`--to`.
The Web **File status** selector and optional MCP `fileState` / client
`--file-state` filter (`reported`, `none`, `unknown`) apply before pagination.
A release date is not evidence that a file is available.
After a complete Web read, **Export period (.ics)** rechecks both sources
and saves the entire filtered period locally. An unavailable source blocks
the export. This is a one-time file, not a calendar subscription.
A grant for only one source produces a partial result. For a combined
first look, use the Web agenda. No notifications or source changes are made.

This opt-in UI shares the local host network but listens only on
loopback. The Web-only steps start no MCP server. The separate `arr mcp`
step above includes an optional Python OAuth/PKCE client and still requires
source-specific consent;
it has no published port and is read-only. Use trusted images on a
private machine. The archive contains configuration, instructions and the local launcher,
not images or secrets; Docker Desktop is not validated.

The separate CI artifact `arrpilot-native-index-N` contains only the OCI index
metadata assembled from both verified Docker archives. The candidate must match
the actual checked-out revision and CI run on both architectures. A targeted
rerun may give the two lanes different attempt numbers; a missing proof from
the latest attempt in either lane stops assembly. The index is not an importable
image layout or a published release.

When both original native archives are available locally, use
`build-saved-layout` with their two receipts and the independently recorded
index digest. It reconstructs a new local OCI layout containing the two
runtime manifests, configurations and layers. Shared layers are stored once.
The command neither loads images into Docker nor contacts a registry. It does
not include the initializer images or prove a production launch.

The separate production Compose review fixture is not part of this kit.
`bash tests/docker/production-compose-review-smoke.sh` renders only fictional
settings using `docker compose config`, with no reachable daemon. It checks
a loopback host port, immutable image reference, mounts, declared secret
files, and rejection of a public wildcard bind. It is not a production
Compose file or proof of readiness, and it does not cover shared proxy
networks.

**Producer preflight:** Run the same command with `--check-export` instead
of `--export-to` to validate the native Linux engine, checkout and fresh
destination before building. It does not create images or export files.

### Suivi d’un média natif

Dans le catalogue privé, **Choisir ce média** préremplit la fiche
sans lancer de lecture. Tu peux aussi ouvrir **Suivi d’un média** et saisir l’identifiant natif du film Radarr ou de la série Sonarr
(visible dans le catalogue de cette source), puis demande explicitement
la lecture. Les pages de la file et de l’historique sont indépendantes.
Le MCP expose aussi `read_local_arr_media_download_evidence` avec
`source`, `kind` (`radarr`/`sonarr`), `nativeId`, `queuePage` et
`historyPage` (1 par défaut, au maximum 100). Demande
`includeNativeIds: true` dans `read_local_arr_catalogue_page` pour identifier
le média. Ne confonds pas cet identifiant natif avec un TMDB ou TVDB.

La fiche présente l'état du fichier **déclaré** par Arr et les observations
natives filtrées avant pagination. Si une lecture échoue, elle est distincte
d'une page vide. Les identifiants sont vérifiés dans la même source ;
une ligne hors périmètre invalide la page. Pour une série, le nombre de
fichiers d'épisodes est déclaré par Sonarr et ne signifie pas que tous les
épisodes sont disponibles. Les deux pages peuvent désormais indiquer un lien
natif exact entre une entrée de file et un événement, à partir de l'identité
du transfert et du film ou de l'épisode sur la même source. Aucun rapprochement
par titre, aucune clé brute renvoyée ; les liens sont limités aux deux pages.
Une identité absente ou ambiguë ne permet pas de lien. Cela ne prouve ni une
commande ArrPilot, ni une disponibilité sur disque, ni une absence de
transfert. Aucune écriture ou commande de téléchargement.

English: open **Media download evidence**, select the source-local native
movie/series ID, and explicitly read. The MCP tool reports the declared file
state and independently paged queue/history observations for the same
source media. `nativeTransferLinks` gives exact reported identity links
between current queue and history page row IDs, never raw download IDs.
A missing link proves neither absence nor a command or disk availability;
unavailable pages are separate from empty pages.

### Progression, estimation et statistiques de la page

La file affiche les états natifs normalisés, y compris importation bloquée,
échec en attente, client indisponible et avertissement signalés. Le protocole,
la résolution et la date d'ajout sont uniquement ceux déclarés par Arr.
Une fin estimée est affichée si Arr fournit une date future cohérente pour
un transfert actif avec une taille restante positive et valide ; sinon
l'estimation est inconnue. Aucune vitesse ni stagnation n'est inférée à
partir d'une seule lecture. Les messages du client ne sont pas reproduits,
mais leur présence et la gravité déclarée sont signalées quand disponibles.

Dans le Web et les réponses MCP de file, historique et suivi par média,
les statistiques portent sur la **page courante uniquement** : nombre
d'entrées par état ou d'événements par type, sommes des tailles déclarées
avec le nombre de valeurs disponibles, dates extrêmes des événements datés.
Les volumes inconnus ou non sommables restent inconnus. Le total de la
source est distinct et les entrées ne sont pas dédupliquées entre sources.
Aucun taux de réussite ni volume global n'est extrapolé d'une page.

English: native queue telemetry uses explicit reported states, protocol,
quality, added time and a coherent future native ETA only. Page statistics
cover displayed entries/events and known byte values; they never imply
whole-queue statistics, unique transfers, observed speed or success rates.

### Filtres natifs de file et d’historique

Sur la file d'une source, les deux files groupées ou le suivi d'un média,
choisis le **statut natif** et/ou le **protocole natif**, puis lance une
lecture explicite. Pour l'historique, choisis le type d'événement.
Modifier un filtre efface l'observation précédente et revient à la première
page. Arr applique les filtres à la source avant pagination ; ArrPilot
vérifie que chaque ligne retournée correspond au filtre. Une réponse
indisponible reste distincte d'une page vide. Les compteurs de la source
portent sur les résultats filtrés et les statistiques de page restent
limitées aux lignes visibles.

Pour MCP, passe par exemple `filters: {"nativeStatus":"downloading","protocol":"torrent"}`
aux outils de file (même filtre pour les deux sources), ou
`filters: {"event":"ignored-recorded"}` à l'historique. Dans
`read_local_arr_media_download_evidence`, les paramètres sont
`queueFilters` et `historyFilters`. Le résultat observé indique
`appliedFilters` pour chaque page filtrée. Le statut filtré est celui
d'Arr, pas une déduction d'ArrPilot. Aucun filtre implicite par date ni
aucune lecture non bornée de l'historique.

English: native queue status/protocol and history event filters are
sent before pagination; the returned observed page records applied filters.
Changing a control clears old data until an explicit read. A count is
the native filtered total, and page summaries remain page-local.

### Événements liés dans l'historique natif

L'historique et le suivi média regroupent sur la page courante les événements
qui indiquent une même identité native exacte, même lorsque la file est vide
ou indisponible. Le groupe affiche les identifiants des événements visibles,
leurs types et l'écart entre horodatages si tous sont connus. Cet écart n'est
pas la durée du téléchargement. Un import et un échec peuvent être tous deux
signalés ; l'état final et la présence du fichier ne sont pas déduits. Les
compteurs d'identités connues et d'événements éligibles concernent exclusivement
la page filtrée consultée, sans déduplication globale ni corrélation à une
commande ArrPilot. Aucun nouvel appel à Arr, aucune écriture.

English: `nativeEventGroups` on history pages describes exact reported identity
matches, coverage, visible event IDs, observed event types and date range.
The interval is between events, not transfer duration. History remains useful
when the queue is unavailable; no final outcome or file presence is inferred.

### Comparer deux lectures de la file

Dans **File de téléchargement**, choisis **Prendre une référence**, puis
**Comparer avec la référence** lors d'une lecture ultérieure de la même page
et des mêmes filtres. La référence chiffrée reste en mémoire dans le panneau ;
le changement de page, de filtre, la fermeture, la perte d'accès ou l'oubli
volontaire l'effacent. Les lignes visibles expirent indépendamment de la
référence. Aucun polling ni historique serveur durable. Le rythme de lecture
reste à l'utilisateur. Une progression nette permet d'estimer un débit
moyen et le temps restant au même débit ; une absence de progrès net entre
deux observations actives séparées d'au moins deux heures signale un risque
(et non une stagnation continue prouvée). Les pauses, changements de taille,
compteurs incohérents et identités incertaines ne sont pas interprétés.

Le MCP accepte `comparison: {}` avec `read_local_arr_download_queue`, puis
`comparison: { baseline: "<observationRef>" }`. La référence n'est pas une
preuve d'autorisation ; chaque lecture vérifie les droits à nouveau. Le grant
OAuth de recette dure cinq minutes : il permet la comparaison rapprochée,
pas le seuil de deux heures. Il n'est ni prolongé ni contourné. Le Web peut
faire une comparaison volontaire plus espacée dans une même session valide.
Un ancien jeton non valide n'empêche pas de lire la file fraîche.

English: capture a baseline, then explicitly compare a later queue page on
the same approved binding and session/grant. The opaque encrypted reference
is client-held, not a credential or durable server observation. Rate and
remaining time are estimates from two samples, possible stagnation only
means no net movement across the two-hour interval. The local five-minute
OAuth trial does not establish a two-hour risk; no consent extension.

### Interactive release search / Recherche interactive de releases

The approved source's **Interactive release search** panel and private MCP
`search_local_arr_release_page` tool search explicitly by native movie ID or
series/season/episode. Arr may consult its configured indexers; ArrPilot does
not call indexers or download clients directly, grab releases or change
monitoring. The default compatible view excludes packs and rejected/unverified
rows; filters and pages reuse a bounded redacted session (up to 15 minutes,
subject to the shorter verified Web/OAuth access lifetime). Empty results do
not prove indexer health; the session is not a download token.

Le panneau **Recherche interactive de releases** de la source approuvée et
l'outil MCP privé recherchent explicitement par identifiant natif du film ou
série/saison/épisode. Arr peut interroger ses indexeurs configurés, mais
ArrPilot n'appelle pas directement les indexeurs/clients et ne lance aucun
téléchargement ni changement de surveillance. Le filtre compatible exclut les
packs et les lignes rejetées/non confirmées. Pagination et filtres réutilisent
une observation limitée et expurgée (15 min maximum, selon la durée plus courte
des droits Web/OAuth). Un résultat vide ne confirme pas la santé des indexeurs.
La session ne permet pas de sélectionner une release pour téléchargement.

**Compare / Comparer :** select two distinct native ranks in the same
non-expired observation, or pass `compareRanks: [first, second]` with the
session ID to the private MCP tool. Native decisions and original rank remain
unchanged; signed size, format-score and resolution differences are purely
informational. Arr-reported language/group/date/source metadata are not file
inspection. Only exact allowlisted static rejection messages are displayed
(with translated Web labels); other reasons are counted without exposing
untrusted text.

Choisir deux rangs natifs distincts de la même observation via le panneau
ou `compareRanks: [premier, second]` avec l'identifiant de session MCP.
Les écarts signés (second moins premier) ne modifient ni l'ordre ni les
décisions d'Arr. Langues, groupe, date et source signalés ne constituent pas
une inspection du fichier. Les motifs de rejet statiques autorisés sont
traduits avec l'original, les autres seulement comptés.

**Compare with current file / Comparer au fichier actuel :**
select a release rank from the same observation in Web, or use
`compareFileRank` with its session ID in MCP (not together with
`compareRanks`). ArrPilot explicitly reads the exact current Arr-declared
file and rechecks the media's file association before returning metadata.
It refuses to equate a wider pack or shared episode file to one episode.
Size, quality resolution, native score and languages are informational;
media-info resolution is shown separately. No disk access, download or
new release search. The earlier release decision is not a new permission.

Sélectionner un rang natif de la même observation : ArrPilot lit le fichier
déclaré par Arr et revérifie son association au même média. Pack, fichier
partagé, absent ou identité incertaine ne sont pas assimilés à un fichier
unique. Les écarts ne constituent ni un contrôle du disque ni une décision
de remplacement. Une amélioration native peut remplacer le fichier existant.

**Prepare exact selection / Préparer une sélection exacte :** explicitly
choose one approved individual-release rank in the same still-valid
observation, or send `prepareRank` with that session ID via MCP.
This is mutually exclusive with both comparison actions. It may query
Arr's configured indexers again; the exact native identity and media
mapping must match uniquely. No replacement by title or new permission.
The outcome explicitly says that duplicates are not proven absent and
execution is not authorized. No download or command is issued.

Choisir un rang individuel approuvé, puis « Rechercher à nouveau et
préparer ». Cette recherche explicite peut interroger les indexeurs
configurés. ArrPilot retrouve l'identité native exacte, pas un titre
similaire. Si le résultat a disparu, changé ou est ambigu, il ne propose
pas de substitution. Une préparation réussie n'autorise aucun
téléchargement : les droits, la confirmation et les doublons restent à
vérifier.

**Confirm this selection / Confirmer cette sélection :** after the user
explicitly selects the prepared result, use the button or
`confirmPreparationRef` plus the original session ID. The reference is
ephemeral (up to five minutes, and never beyond the viewing session).
The kit reads the first queue/history pages and returns a session receipt,
including whether a matching native reference was observed. A matching
reference blocks the selection; no match is not proof of no duplicate.
Repeated calls for the same valid reference reuse its receipt. This is
not an Arr command, durable command history, or permission to download.

Après une préparation valide, confirmer explicitement le résultat exact.
Le reçu de session affiche les pages de file et d'historique effectivement
consultées, voire indisponibles, et les correspondances natives éventuelles.
Une correspondance bloque la sélection ; l'absence de correspondance ne
prouve pas l'absence de doublon. La référence expire au plus tard dans
cinq minutes, sans prolonger l'observation. Aucun téléchargement, aucune
commande envoyée.

**Command journal / Registre des commandes :** the read-only kit does
not dispatch downloads. The internal SQLite command ledger distinguishes
local intent, one-time dispatch admission, adapter acknowledgement and
unknown outcome. Restoring an installation quarantines any unresolved
reserved/dispatching records and holds command writes, even after
source/grant reactivation, until a separate reconciliation review.
The restore preview reports `commandsQuarantined` and
`commandWritesHeld`. No native transfer is implied by a receipt.

Le kit en lecture seule n'envoie aucune commande. Le registre local
distingue l'intention, l'admission avant envoi et le résultat connu ou
inconnu. Après restauration, les tentatives non résolues sont mises en
quarantaine et les écritures restent suspendues jusqu'à une revue
distincte, même en cas de réactivation des droits.
