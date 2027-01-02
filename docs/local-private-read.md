# Première lecture locale privée / First private local read

## Français

Ce parcours développeur part d’un dépôt cloné et d’une base vide. Il n’est
pas la release Docker : rien n’est publié, et la page d’administration
écoute seulement la boucle locale. Il n’active ni ajout, ni téléchargement,
ni serveur MCP. Commence avec des sources de test dont tu contrôles
l’adresse, le certificat et la clé. Cette procédure vise un compte Linux
non-root et un répertoire local privé, pas le système de fichiers Windows
monté ni un volume Compose existant.

Depuis la racine du dépôt, utilise les versions épinglées de Node et pnpm.
Dans un terminal privé et non enregistré :

```sh
pnpm install --frozen-lockfile
pnpm build

umask 077
state=$(mktemp -d "$HOME/arrpilot-essai.XXXXXX")
state=$(cd "$state" && pwd -P)
export ARRPILOT_DATABASE_FILE="$state/arrpilot.sqlite"
node packages/database/tools/initialize-local-checkout.mjs
export ARRPILOT_ENCRYPTION_KEY_FILE="$state/installation.key"
(set -C; openssl rand -hex 32 > "$ARRPILOT_ENCRYPTION_KEY_FILE")
```

L’initialisation indique `initialized`. Elle ne crée ni compte ni clé et
ne remplace jamais une base. `already-initialized` signifie que la base
indiquée existe et a passé le contrôle ; pour un tout premier essai, crée
un nouveau répertoire privé si tu ne reconnais pas ce fichier. Conserve
le chemin et la clé si tu veux retrouver cet essai. Ne régénère pas la
clé d’une installation déjà configurée.

### Du compte aux deux catalogues

1. Lance les commandes suivantes une par une. Saisis le jeton et le mot
   de passe dans les invites, jamais dans les arguments ou dans un journal.
   `totp-terminal` te permet d’inscrire l’authentificateur avec la clé
   locale. Attends un nouveau code TOTP avant de te connecter au Web.

   ```sh
   node apps/server/dist/local-admin.js bootstrap-token
   node apps/server/dist/local-admin.js bootstrap-terminal
   node apps/server/dist/local-admin.js totp-terminal
   unset ARRPILOT_PRIVATE_ARR_APPROVAL_FILE
   node apps/server/dist/local-admin.js source-setup-serve
   ```

2. Ouvre l’adresse `127.0.0.1` imprimée et connecte-toi. Dans **Configurer
   une instance**, enregistre un brouillon Sonarr et un brouillon Radarr,
   chacun avec son URL HTTPS et sa clé. Note les deux identifiants de
   brouillon, puis arrête la commande avec Ctrl+C. À ce stade, aucune
   connexion Arr n’est faite, même si les deux brouillons sont enregistrés.
3. Dans un fichier privé distinct (mode 0600), crée deux entrées
   d’approbation au [format documenté](local-docker.md#préparer-une-instance-en-privé--private-source-setup).
   Pour chacune, indique l’identifiant exact, l’URL exacte, l’IP privée
   vérifiée indépendamment et l’empreinte SHA‑256 de la clé exacte (octets
   de la clé, sans saut de ligne). Ne mets jamais la clé dans ce fichier.
   Si le certificat vient d’une autorité de test, fournis son certificat
   public via `NODE_EXTRA_CA_CERTS` au lancement ; ne désactive pas TLS.
4. Exporte `ARRPILOT_PRIVATE_ARR_APPROVAL_FILE` avec le chemin absolu de
   ce fichier, puis relance `source-setup-serve`. Ouvre la **nouvelle**
   adresse imprimée et reconnecte-toi avec un nouveau code. Dans chaque
   brouillon, clique sur **Lire la source approuvée**. Un catalogue vide
   est un résultat valide, distinct d’une source refusée ou indisponible.

N’expose pas cette page via un proxy ou une publication de port. Si la
lecture échoue, vérifie le certificat, l’URL, l’IP et l’empreinte du
brouillon exact. N’élargis pas l’approbation et ne poursuis pas avec une
autre source à la place. Ctrl+C ferme la page et libère la base sans
supprimer les brouillons.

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

## English

This developer flow starts with a checkout and a fresh database. It is not
the Docker release. It exposes no public endpoint and enables no addition,
download, or MCP server. Use test sources with independently verified
addresses, certificates and keys, a non-root Linux account, and a private
local directory, not a mounted Windows filesystem or existing Compose volume.

Use the pinned Node and pnpm versions. From the repository root, run the
first command block above in a private, unrecorded terminal. The
initializer reports `initialized`; it creates neither an account nor a key
and never replaces a database. `already-initialized` refers only to the
database at the supplied path. Keep the path and key if you plan to return
to the installation; do not generate a fresh key for it.

1. Run the second command block one line at a time. Enter the bootstrap
   token and passwords in the prompts, not in command arguments or logs.
   Enroll your authenticator with `totp-terminal` and wait for a fresh code.
2. Open the printed loopback address, sign in, and save one Sonarr draft
   and one Radarr draft, each with its HTTPS URL and API key. Record their
   draft IDs and stop with Ctrl+C. Saving drafts does not contact Arr.
3. Make a separate private approval file (mode 0600) with two entries in
   the [documented format](local-docker.md#préparer-une-instance-en-privé--private-source-setup).
   Each names the exact draft ID, URL, independently verified private
   address, and SHA‑256 fingerprint over the key bytes without a newline.
   Never store the raw key in the approval file. If you use a test CA,
   set `NODE_EXTRA_CA_CERTS` to its public certificate at launch; do not
   disable certificate checks.
4. Set `ARRPILOT_PRIVATE_ARR_APPROVAL_FILE` to the absolute path and restart
   `source-setup-serve`. Open the new loopback address and sign in with a
   fresh code. Use **Lire la source approuvée** on each draft. An empty
   catalogue is distinct from a refused or unavailable source.

Keep the listener on loopback. If a read fails, check the exact draft and
approval without widening access or substituting another source. Ctrl+C
stops the private UI and releases SQLite without deleting the drafts.

## Essai MCP local en lecture seule

### Activation locale en lecture seule (opt-in)

Le parcours de brouillons approuvés reste inchangé par défaut. Pour tester
une source active persistante, arrêter le serveur local, conserver le fichier
d’approbation privé (URL HTTPS, adresse IP numérique et empreinte de la clé
exactes) et définir `ARRPILOT_ACTIVE_LOCAL_SOURCES=1` avant de lancer
`source-setup-serve`. Se connecter avec le compte administrateur et son
second facteur. Pour chacune des sources approuvées :

1. Cliquer sur **Tester pour activer en lecture seule**. La version native,
   les profils et les dossiers sont relus via HTTPS vérifié.
2. Confirmer l’activation (preuve valable cinq minutes, liée à la session,
   à la configuration et aux résultats). La confirmation vérifie à nouveau
   ces valeurs. Une modification entraîne un nouveau test.
3. La source apparaît comme active en lecture seule. La clé reste chiffrée
   et seul l’administrateur qui a confirmé reçoit un droit de lecture,
   sans reprendre les droits de démo ni accorder un droit d’écriture.
   **Lire le catalogue actif** vérifie de nouveau le droit et l’approbation.
4. **Désactiver (retour au brouillon)** supprime les droits et invalide
   la révision active, sans contacter ni modifier Sonarr/Radarr.

Pour une lecture MCP locale de sources **actives**, arrêter le serveur Web,
conserver `ARRPILOT_ACTIVE_LOCAL_SOURCES=1` et les paramètres MCP de la
section suivante ; relancer `mcp-trial-serve` avec les identifiants des
sources actives. Un nouveau consentement OAuth en lecture seule est
nécessaire. Une source désactivée ou dont le droit est retiré n’est plus lue.
La restauration ramène les connexions actives à l’état de brouillon, sans
droit ni activation automatique. Ce parcours ne configure pas encore
les défauts d’écriture, ne lance aucune commande native et ne lève pas
le gel du registre des commandes après restauration.

Le démarrage normal et `source-setup-serve` ne démarrent pas le MCP. Pour
essayer ce parcours depuis un checkout déjà compilé, termine d’abord la
préparation et la lecture privée ci-dessus. Arrête les autres processus
ArrPilot qui utilisent ce volume. Dans le même terminal, conserve le
fichier d’approbation et, si nécessaire, le certificat public de la CA d’essai.

Choisis l’identifiant exact du compte administrateur de l’installation
et un ou deux identifiants de brouillons approuvés. Utilise un client
OAuth **local** qui gère le code d’autorisation avec PKCE S256 et ouvre
son adresse de retour sur `127.0.0.1` avant la connexion. Le port et le
chemin de retour doivent correspondre à sa configuration. Pour trouver
l’identifiant du compte sans ouvrir SQLite, connecte-toi à l’interface
privée de configuration avec les deux facteurs et copie **Identifiant de
ton compte pour le MCP local** dans **Configurer une instance**.

```bash
export ARRPILOT_PRIVATE_MCP_ACCOUNT='<identifiant du compte administrateur>'
export ARRPILOT_PRIVATE_MCP_DRAFTS='<identifiant du brouillon Sonarr>,<identifiant du brouillon Radarr>'
export ARRPILOT_PRIVATE_MCP_CLIENT='arrpilot-local-test'
export ARRPILOT_PRIVATE_MCP_CALLBACK='http://127.0.0.1:48900/client-callback'
node apps/server/dist/local-admin.js mcp-trial-serve
```

Le terminal affiche l’adresse Web sur `localhost`, l’émetteur OAuth et la
ressource MCP sur `127.0.0.1`. Utilise les adresses exactes, sans les
remplacer les unes par les autres et sans proxy. Configure le client
avec la ressource affichée, l’identifiant choisi et la portée `library:read`.
Dans la demande OAuth, ouvre la page privée, connecte-toi avec les deux
facteurs et coche seulement les sources à partager. Reviens ensuite à la
demande OAuth et recharge sa page pour terminer.

L’unique outil, `read_local_arr_catalogue_page`, lit une page de 20 titres
d’une source autorisée à la fois. Il ne lance aucune modification ni aucun
téléchargement. Le jeton est de courte durée, sans renouvellement automatique.
La révocation de la session Web ou l’arrêt de la commande invalide les autorisations.
L’essai ne configure ni Claude ni ChatGPT à distance.

L’outil peut combiner `year` (année exacte), `monitoring` (`monitored`
ou `unmonitored`) et `fileState` (`reported`, `none` ou `unknown`)
avec le titre ou l’identifiant. Ces filtres s’appliquent avant la
pagination et n’élargissent jamais le consentement à une autre source.
Comme dans le Web, un fichier dont l’état est inconnu n’est pas considéré
comme manquant.

La lecture privée Radarr affiche les dates de sortie cinéma, numérique et
disque lorsqu’elles sont déclarées par la source. Une date manquante n’est
pas déduite des autres. Dans la vue groupée, les dates restent propres à
chaque exemplaire. Pour les lire via `read_local_arr_catalogue_page`,
demande `includeReleaseDates: true` : les champs connus de `releaseDates`
sont des dates seules, indépendantes de l’état du fichier. Aucun accès
supplémentaire à un calendrier ou à un fournisseur de métadonnées n’est
effectué. Pour ne voir que les films dont une date tombe dans une période,
ouvre « Filtrer les sorties Radarr par période » dans le catalogue Web,
ou envoie par exemple `releaseWindow: {from: "2026-12-01", to: "2026-12-31",
kind: "digitalOn"}` au même outil MCP. Les deux jours sont inclus et la
fenêtre est limitée à 366 jours. Le type est facultatif. Les résultats
sont ordonnés par première date correspondante ; le Web garde le
regroupement par identité des exemplaires correspondants. Le bilan Web
compte les exemplaires Radarr après les autres filtres et distingue les
sorties dans la période, hors période et les dates non renseignées pour le
type choisi. Une date non renseignée n’est pas une sortie hors période.
Avec une période Radarr, l’option MCP `includeReleaseCoverage: true`
renvoie les mêmes compteurs sur la source autorisée, avant pagination.
Changer les filtres dans le Web ne relit pas les sources. Ce n’est pas un agenda
Sonarr ni un indicateur de disponibilité.

Le kit Docker Linux extrait propose la même étape, sans changer l’instance
ou le volume déjà sélectionnés :

```bash
python3 arrpilot-local.py --project arrpilot-essai-local mcp \
  --key /chemin/prive/installation.key --approvals /chemin/prive/approvals.json \
  --account '<identifiant du compte>' --client 'arrpilot-local-test' \
  --callback 'http://127.0.0.1:48900/client-callback' \
  --draft '<identifiant Sonarr>' --draft '<identifiant Radarr>'
```

Ajoute `--ca /chemin/ca.pem` si l’essai utilise une CA privée. Le kit
ne publie pas de port ; ses trois écoutes restent sur la boucle locale.

## Essai Docker Linux, sans compiler / Linux Docker rehearsal without a build

Le kit de configuration autonome se construit avec
`python3 docker/build-private-read-kit.py private-read.zip --revision SHA`.
Indique la révision Git exacte des deux images préchargées. Ce ZIP ne contient
aucune image ni secret et n'est pas publié par la CI. Le test Docker ouvre le
ZIP en dehors du dépôt et utilise le [guide autonome](../docker/private-read-kit/README.md)
et les fichiers qu'il contient.

The configuration-only ZIP contains no images or credentials. CI builds it
locally, extracts it outside the checkout, and uses the packaged Compose
files with matching preloaded images. It does not publish the archive.

Une fois les deux images de **même révision** chargées localement, le
[Compose d’installation](../docker/installation-rehearsal.compose.yml), son
[exemple d’environnement](../docker/installation-rehearsal.env.example) et le
[fichier complémentaire](../docker/private-read.compose.yaml) suffisent
pour ce parcours. Le kit extrait conserve les noms `docker-compose.yml` et `.env.example`. Aucun clone, build, registre ou nouveau port publié.
Il ne s’agit pas d’une distribution : les fichiers n’obtiennent pas les
images pour toi. La validation vise Docker Engine Linux sur la machine
du navigateur, pas un contexte distant ni Docker Desktop.

Initialise un projet de test neuf et inscris son premier administrateur
selon le [guide du terminal opérateur](docker-installation-preflight.md).
Utilise les mêmes fichiers et le même nom de projet ci-dessous. Laisse la
commande ordinaire arrêtée, pour que le volume soit libre. Le fichier
contenant la clé locale doit être lisible par l’UID 10001 et privé ; ne
change pas une clé déjà utilisée pour créer ton compte.

```sh
docker compose -p arrpilot-essai -f docker-compose.yml -f private-read.compose.yaml \
  --env-file .env --profile private-web run --rm --no-deps --pull never \
  --volume /chemin/prive/installation.key:/run/arrpilot-installation.key:ro \
  --env ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-installation.key \
  private-web source-setup-serve
```

Ouvre l’adresse `127.0.0.1` imprimée, saisis un code TOTP neuf et crée les
deux brouillons. Ce premier lancement ne peut pas lire les sources. Pour
préparer une lecture ensuite, arrête-le et relance avec l’approbation
exacte des deux brouillons décrite plus haut. Ajoute au même appel, avant
`private-web source-setup-serve`, le montage en lecture seule du fichier
d’approbation et la variable
`ARRPILOT_PRIVATE_ARR_APPROVAL_FILE` pointant sur son chemin **dans** le
conteneur. Pour une autorité de test, monte séparément son certificat
public en lecture seule et renseigne `NODE_EXTRA_CA_CERTS` sur ce chemin
dans le conteneur. N’utilise ni montage média ni socket Docker.

**Portée du réseau :** ce complément utilise volontairement
[le réseau de l’hôte](https://docs.docker.com/engine/network/drivers/host/)
pendant la session Web. Il n’isole pas les sorties réseau du conteneur
comme le kit hors ligne. Le **serveur Web lui-même** reste lié à
`127.0.0.1`, sans écoute sur le LAN, sans port publié, sans proxy et
sans MCP. Utilise seulement des images de confiance et n’active pas ce
profil sur un hôte partagé. Ctrl+C ferme la page et libère SQLite.

### English notes

With two matching images already loaded, the three Compose files/settings
linked above let you use the private UI without a checkout, build or
registry pull. This is a local Linux Docker Engine rehearsal, not a release
and not a supported Docker Desktop procedure. Initialize a fresh project
and enroll its administrator with the operator guide; keep the regular
server stopped. The same UID-10001-readable private key and same project
are used in the one-shot command above. Create the two drafts before
mounting any approval. Stop and restart with the exact approval file
read-only and its container path in `ARRPILOT_PRIVATE_ARR_APPROVAL_FILE`;
mount any required trusted test CA separately and point
`NODE_EXTRA_CA_CERTS` to it. Do not mount media or the Docker socket.

This opt-in session shares the host network, unlike the offline kit.
The Web listener itself is bound only to loopback; no published port,
reverse proxy or MCP route is added. Only use trusted images on a private
host. Ctrl+C stops the session without deleting its data.

### Ce que vérifie la recette / What the rehearsal checks

Sur Docker Engine Linux AMD64 et ARM64, la CI utilise un Sonarr et un
Radarr natifs avec des données fictives, derrière deux sources HTTPS de
test. Elle rejoue le parcours depuis le kit extrait et un moteur vierge.
La préparation des brouillons et le contrôle exact du fichier
d’approbation ne contactent aucune source. Après redémarrage, la Web
lit les deux sources approuvées et garde Radarr lisible quand Sonarr est
arrêté. Le client MCP fourni consent à chaque source séparément ; le
banc vérifie qu’une source non sélectionnée ne reçoit pas de requête.
Ces tests ne valident ni des instances personnelles, ni des écritures,
ni le téléchargement ou le transfert de fichiers.

On Linux Docker Engine AMD64 and ARM64, CI runs native Sonarr and Radarr
with fictional catalogues behind two HTTPS test sources. It replays the
extracted kit on a fresh engine. Draft creation and the exact offline
approval-file check contact neither source. After restart the Web reads
both approved sources and still reads Radarr when Sonarr stops. The
bundled MCP client consents to each source separately; the harness
verifies that an unselected source receives no request. This does not
validate personal instances, write actions, downloads, or file transfers.

Dans le résumé GitHub Actions de chaque essai Docker natif, la section
**First private ArrPilot trial** donne la révision, l’architecture et les
contrôles passés. Elle n’est écrite qu’après la fin du parcours et le
nettoyage. Elle ne contient ni clé, ni adresse des sources ni catalogue
et ne constitue pas un rapport de compatibilité Docker Desktop.

### Transfert des images en CI

Dans chaque job Docker Linux natif, la CI exporte la paire serveur et
initialiseur, déplace l’archive et son manifeste dans un répertoire
récepteur et vérifie leur intégrité avant import. Un second moteur Docker
du même runner utilise un socket Unix privé et des répertoires neufs,
sans images, volumes ni conteneurs. Son réseau est séparé et ne contient
que sa boucle locale. Il vérifie et charge la paire hors registre, puis
exécute le parcours Web privé depuis le kit extrait avant d’être arrêté.
La CI vérifie ensuite que le pont réseau du moteur de construction est
toujours le même ; ce moteur ne perd aucune image. Cette
recette CI n’est ni un test sur une seconde machine, ni une validation
Docker Desktop. Aucun kit ni image n’est publié dans ce test. Voir
[la documentation Docker sur les moteurs séparés](https://docs.docker.com/reference/cli/dockerd/#run-multiple-daemons).

### Windows : contrôle préalable, pas un démarrage validé

Le diagnostic PowerShell `docker/diagnostics/Read-PrivateDesktopPreflight.ps1`
lit uniquement le contexte et les métadonnées du moteur Docker Desktop
Linux local. Il ne contacte pas un moteur distant, ne lance pas de
conteneur et ne modifie aucun réglage. `candidate-only` signifie que
le moteur et Compose ont répondu, pas que le parcours ArrPilot fonctionne
sur ce poste. Le diagnostic ne fait pas partie du ZIP Linux.

La recette Windows devra ensuite vérifier sur une machine isolée que
l’interface privée reste joignable seulement en boucle locale, que les
deux fichiers privés sont montés en lecture seule et que deux catalogues
HTTPS fictifs sont lisibles sans écrire ni télécharger. Le mode réseau
hôte de Docker Desktop a ses propres restrictions. Ne pas le confondre
avec le mode hôte d’un moteur Linux natif. Voir
[le guide Docker sur le réseau hôte](https://docs.docker.com/engine/network/drivers/host/).

### Recette Windows à exécuter sur un banc dédié

Utiliser une machine Windows cliente jetable avec Docker Desktop et un
réseau de recette distinct. Le runner PowerShell sous Windows Server ne
remplace pas ce banc. N’y copier ni base ni identifiants réels. Préparer
deux sources HTTPS de recette, une Sonarr et une Radarr, avec une clé
fictive par source et des journaux de requêtes.

Noter l’architecture, la version de Docker Desktop, le mode réseau et
la révision des images vérifiées. Avant de conclure à la compatibilité,
vérifier les points suivants sur **le même** essai :

1. Démarrer depuis le kit extrait et un projet/volume neufs. Le diagnostic
   PowerShell ne remplace ni le démarrage ni l’inscription 2FA.
2. Ouvrir l’interface via le `127.0.0.1` annoncé avec le navigateur
   Windows. Vérifier depuis un second hôte du réseau de recette que
   l’adresse LAN de la machine n’offre pas cette interface. Ne pas
   publier un port ou assouplir un réglage pour faire passer le test.
3. Vérifier que les fichiers factices de clé et d’approbation sont lisibles
   par l’UID conteneur 10001, mais montés en lecture seule. La clé reste
   hors du kit. Créer deux brouillons et vérifier l’absence de requête
   aux sources de recette avant l’approbation explicite.
4. Redémarrer avec les deux approbations, se reconnecter avec un nouveau
   code 2FA, puis sélectionner Sonarr et Radarr pour la lecture groupée.
   Vérifier qu’aucune lecture ne démarre tant que le bouton n’est pas
   activé. Filtrer un titre revu dans la liste sans nouvelle requête.
   Vérifier qu’une panne d’une source ne
   masque pas l’autre et ne laisse pas un catalogue ancien affiché.
5. Arrêter la session. Vérifier que le navigateur ne peut plus atteindre
   l’interface et qu’aucune requête d’écriture ou de téléchargement n’a
   atteint les sources de recette.

Une condition non exécutée reste **non vérifiée**. Ne pas reporter de clé,
d’adresse de source privée ou de jeton dans le compte rendu.

#### Compte rendu de recette Desktop

Consigner un résultat par ligne : **validé**, **bloqué** ou **non
vérifié**. Garder la première étape bloquée et noter ce qui manque.
Ne pas recopier une preuve Linux dans la colonne Desktop : la recette
doit porter sur le même poste, les mêmes images et le même projet.

| Point à consigner              | Ce qui vaut validation sur Desktop                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Précontrôle du moteur          | Le diagnostic PowerShell renvoie `candidate-only`, avec Docker Desktop actif en mode Linux. Cela ne valide que le moteur et Compose.                         |
| Démarrage depuis le kit        | Les deux images et leur révision sont vérifiées ; le projet neuf démarre sans modifier un projet existant.                                                   |
| Accès local et 2FA             | Le navigateur du poste ouvre le Web sur la boucle locale et demande la 2FA ; un autre hôte du banc ne peut pas y accéder.                                    |
| Montages privés                | Les deux fichiers factices sont montés en lecture seule et lisibles par l’UID conteneur 10001. Aucun parcours n’est validé avec un montage élargi.           |
| Deux lectures et consentement  | Avant approbation, aucune requête ; ensuite, Sonarr et Radarr lus. Une panne garde la source saine visible ; le scénario MCP reste distinct du scénario Web. |
| Arrêt et intégrité des sources | L’interface n’est plus joignable ; les journaux de recette n’indiquent ni écriture ni téléchargement.                                                        |

Un essai Web Desktop validé ne valide pas à lui seul le client MCP
du kit sur Desktop : consigner séparément les deux lectures MCP et la
source non sélectionnée si ces trois vérifications ont été exécutées sur
ce même banc. Le bilan JSON du kit peut compléter, mais pas remplacer,
ces constatations. Claude et ChatGPT restent deux validations distinctes.

#### Desktop test record (English)

Mark each item **passed**, **blocked**, or **not checked** on the same
Windows host, image revision, and private project. Use the rows above:
engine preflight, clean start, local Web access and 2FA, read-only
mounts, two separately approved catalogues and a partial outage, then
shutdown and no writes. `candidate-only` only confirms that the Desktop
Linux engine and Compose responded. Keep Web, the packaged MCP client,
Claude, and ChatGPT as distinct checks. Report the first blocked step
without private endpoints, keys, consent URLs or catalogue details.

## Titres communs dans la lecture groupée

Dans la bibliothèque des deux à quatre sources sélectionnées, les copies qui partagent
un identifiant TVDB pour une série, ou TMDB pour un film, forment une seule
ligne. Déplie « exemplaires » pour voir, pour chaque copie, le nom de la source,
le suivi et les fichiers qu’elle déclare. Deux homonymes ne sont pas regroupés
sur le titre. Une identité absente ou contradictoire laisse les copies séparées.

Le bilan filtré compte séparément les exemplaires et les titres identifiés.
Pour un titre, un fichier signalé sur un exemplaire retenu l’emporte.
Sans fichier signalé, une réponse inconnue empêche de conclure à l’absence.
Un exemplaire exclu par un filtre ou une source non lue ne compte pas.
Il s’agit des déclarations Arr, pas d’une inspection des fichiers.
Le filtre **Fichiers par titre identifié** s’applique après les filtres
d’exemplaires et exclut les identités non confirmées. La liste, les
compteurs et l’export suivent cette sélection sans relire Sonarr ou
Radarr.

Dans la vue groupée, tu peux combiner le type de titre avec les filtres
d’année, de source, de suivi et de fichiers. Le filtre « Exemplaires observés »
distingue les doublons confirmés, les titres avec un seul exemplaire identifié
et les identités non confirmées. Il se base sur les lectures disponibles,
avant les autres filtres : retrouver un seul exemplaire dans une source ne
change pas le nombre d’exemplaires observés dans la lecture groupée.

Déplie « Fiche du titre » ou « exemplaires » pour voir l’identifiant confirmé
et l’heure de réception locale de chaque exemplaire affiché. La fiche précise
combien d’exemplaires lus correspondent aux filtres, sans montrer les autres.
Une identité contradictoire reste non confirmée, une taille non fournie reste
inconnue, et une lecture partielle est signalée. Ouvrir la fiche ne déclenche
aucun appel supplémentaire vers Sonarr ou Radarr.

Sur un exemplaire Sonarr, « Lire les saisons et épisodes » consulte uniquement
la série choisie. L’ouverture de la fiche ne lance pas cette lecture. La liste
distingue les épisodes spéciaux, les saisons et les états de fichier signalés,
avec 20 épisodes par page. Les dates absentes restent inconnues. Le bouton
repose sur une lecture de catalogue encore valide dans cette session. Une
source refusée ou indisponible ne donne pas une liste vide. Ce parcours ne
change ni le suivi ni les fichiers.

« Disponibilité par saison » résume les épisodes effectivement lus, avant
pagination. Une absence déclarée est classée par rapport à l’heure de diffusion
UTC fournie : passée, à venir ou inconnue (y compris une date sans heure).
Un état de fichier non renseigné est compté séparément. Le bilan ne prouve ni
la diffusion effective ni la présence physique sur disque, et ne présume pas
que Sonarr connaît tous les épisodes à venir.

Dans l’essai OAuth local, un client MCP peut aussi demander
`includeEpisodeRefs: true` à `read_local_arr_catalogue_page` sur une source
Sonarr consentie. Il peut ensuite appeler `list_local_sonarr_episodes` avec
la même source, l’`episodeRef` choisie et, si utile, `season` (0 pour les
spéciaux) et `page`. La référence est opaque, temporaire, propre au jeton
et ne remplace jamais le consentement par source. Les pages sont des lectures
fraîches et non un historique. La réponse contient aussi `seasonCoverage`,
le même bilan pour les saisons observées, indépendamment de la page ou de la
saison affichée. Radarr n’émet pas de référence d’épisodes ; le
client Python fourni continue de lire le catalogue seulement.

Sur la page d’épisodes, l’option **Afficher le diagnostic rapide des épisodes**
présente les constats de la page courante sans nouvel appel Sonarr.
Pour le MCP, demande `includeDiagnostics: true` : chaque ligne de la page
filtrée reçoit un `diagnostic`, et `diagnosticsObservedAtMs` donne l’instant
commun de lecture. Les trois constats distinguent état de fichier déclaré,
surveillance de l’épisode déclarée et date/heure UTC annoncée passée, future ou
inconnue. Une heure passée sans fichier signalé suscite une recommandation de
vérification, pas une preuve de diffusion, de cause ni de manque physique.
La surveillance de la série et la compatibilité effective du profil ne sont
pas déduites. Les suggestions ne déclenchent aucune action. Une lecture
incomplète reste explicitement partielle. Le bilan `diagnosticSeasonSummary` et le détail Web par saison utilisent toutes les positions observées, avant filtres et pagination : suivi déclaré, date et fichier inconnus, positions sans fichier signalé après l’heure annoncée ventilées selon le suivi déclaré. Les épisodes spéciaux restent séparés ; aucune complétude de saison n’est présumée. L’option ne change ni l’autorisation,
ni la référence temporaire, ni la pagination et n'ajoute pas d'appel natif.

Le bilan de la lecture filtrée couvre toutes les pages. Il distingue les titres
uniques identifiés, les identités non confirmées et les exemplaires correspondant
aux filtres. Les états « avec fichier signalé », « aucun fichier signalé » et
« information non fournie » comptent les exemplaires, pas les œuvres. Si une
source n’a pas pu être lue, son absence est signalée dans le bilan, sans déduire
qu’elle ne contient rien. Aucun total de stockage n’est calculé.

Si Radarr joint au film le fichier correspondant, la fiche affiche sa
résolution et sa taille déclarées et permet de filtrer par résolution. Un
fichier uniquement signalé reste visible, avec une résolution inconnue.
Le profil cible, l’espace occupé par le dossier et les chemins ne sont pas
substitués aux informations du fichier. Sonarr ne donne pas une résolution
unique pour une série : la vue conserve le nombre de fichiers d’épisodes
déclaré. Aucun appel de détail n’est ajouté.

Les filtres portent sur les copies effectivement lues, puis la pagination
compte les lignes résultantes. Une source indisponible ne fournit ni copie ni
preuve d’absence ; son état reste visible. Aucun filtre ne relance de requête
et aucune lecture ne modifie les sources. La vue affiche combien de sources ont
répondu par rapport à la sélection. Elle en lit au plus deux en même temps ;
si la session n’est plus valide, les résultats sont effacés et les sources
restantes ne sont pas contactées.

Chaque source qui répond affiche l’heure de réception de la lecture dans
le navigateur, pas l’heure de dernière modification chez Sonarr ou Radarr.
Pendant cinq minutes à compter du lancement de la lecture groupée, tu peux
relancer les sources indisponibles sans rappeler celles qui ont répondu.
Un refus d’approbation ou un brouillon modifié demande une vérification
plutôt qu’une relance. La nouvelle tentative ne prolonge pas l’observation
initiale ; au bout de cinq minutes la lecture groupée et ses résultats sont
effacés jusqu’à une nouvelle lecture explicite.

## Recette MCP locale (intégration uniquement)

Le harnais OAuth local peut activer explicitement
`read_local_arr_catalogue_page` pour une source déjà approuvée. Il reçoit son
identifiant exact, un filtre `title` facultatif et un numéro de page.
Le filtre accepte un fragment de titre, sans distinction de casse ou
d’accents, ou un identifiant exact `tvdb:123` pour Sonarr et `tmdb:123`
pour Radarr. Le même filtre est disponible dans la bibliothèque Web et
avec `--title` dans le client Python du kit Linux. Il se limite aux
copies déjà présentes dans la source ; il ne cherche pas ailleurs. Chaque appel revérifie le consentement et
les droits, puis relit la source HTTPS. La réponse contient jusqu’à 20 titres,
le nombre de correspondances et la page suivante, sans chemin de fichier ni
identifiant fournisseur. Elle ne fige pas la bibliothèque entre deux appels.

Une lecture réussie sans correspondance n’est pas une source indisponible.
Une source qui n’est plus autorisée ne rend aucun titre. Les états de fichiers
sont des indications de Sonarr ou Radarr, pas une vérification du disque.
Le kit Docker garde son interface Web privée : cette recette ne monte pas de
route MCP dans le kit et ne configure ni Claude ni ChatGPT.

## Recherche de titres et limites du test isolé

### Retrouver une copie déjà présente

Dans « Rechercher une copie dans le catalogue », saisis un titre ou un
identifiant exact, par exemple `tvdb:123` pour Sonarr ou `tmdb:123` pour
Radarr. Le numéro est celui du fournisseur, pas l'identifiant interne
d'Arr. Le MCP de recette accepte la même forme dans `title` pour
`search_private_arr_fixture_catalogue`, et accepte aussi le filtre
facultatif `year`. Le préfixe doit correspondre à la source choisie.

Le résultat porte uniquement sur le catalogue déjà présent dans cette
source approuvée. Il ne consulte pas de fournisseur externe : une absence
de résultat ne veut pas dire que le titre est inconnu ailleurs.

### Recherche de nouveaux titres

La recherche de nouveaux titres (`series/lookup` et `movie/lookup`) ne
désigne ni une recherche de releases, ni la sélection d’un téléchargement.
La campagne de compatibilité appelle ces deux routes GET avec une clé absente
ou invalide, puis un identifiant explicitement mal formé avec une clé valable.
Elle vérifie aussi le cas où Sonarr retrouve directement une série fictive
déjà présente, par son identifiant TVDB exact, et où ArrPilot peut projeter
cette réponse dans son contrat de recette.

La campagne ne vérifie pas la recherche par nom auprès des fournisseurs de
métadonnées ni un résultat positif Radarr. Ces chemins utilisent des services
externes dans les versions épinglées ([Sonarr](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/MetadataSource/SkyHook/SkyHookProxy.cs),
[Radarr](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/MetadataSource/SkyHook/SkyHookProxy.cs)).
La campagne native n’utilise aucun de ces services et ne modifie aucun
catalogue. Le parcours **actif Radarr** expose désormais une recherche de
métadonnées explicite indépendante de la lecture du catalogue : dans la
configuration locale, « Rechercher de nouveaux films dans Radarr », ou dans
le MCP local l'outil `search_local_radarr_titles` sous le consentement
**distinct** `library:read media:search` (source Radarr active, session Web
MFA d'administrateur toujours valide). Un consentement `library:read`,
`releases:search` ou `downloads:write` existant ne donne pas cet outil. Le
formulaire de consentement précise que Radarr peut consulter son fournisseur
externe ; il faut choisir la source et cocher cette autorisation séparée.

La référence [MovieLookupController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Movies/MovieLookupController.cs)
confirme le GET `movie/lookup?term=…`; le transport vérifie d'abord le service
Radarr et la version **7.0.3.10918** sur TLS, puis effectue une seule requête
bornée de métadonnées. Nom avec année facultative ou ID TMDB/IMDb explicite ;
l'identité exacte, les titres et un court synopsis sont projetés, les URL,
chemins et champs de fichiers ignorés. La note TMDB signalée par Radarr
(votes positifs, dixièmes sur 10), le statut fournisseur et la collection
TMDB explicite sont projetés si valides, selon le [MovieResource épinglé](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Movies/MovieResource.cs).
Le Sonarr [SeriesResource épinglé](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Series/SeriesResource.cs)
rapporte sa note native sans la présenter comme TMDB. Métadonnées inconnues
restent nulles ; aucun statut de fournisseur ne prouve un fichier ou une
disponibilité commerciale. Résultats uniques, année filtrée,
Observation bornée à 128 réponses fournisseur, session de recherche en mémoire (30 minutes), pagination 10 par défaut et 30 maximum. Une page en cache exige source, requête exacte, `sessionId`, `page` et `pageSize` ; compte, consentement/session et révision active sont revérifiés sans appel réseau Arr. Expiration, éviction ou modification ne relancent jamais la recherche implicite. Une réponse vide ou un service
injoignable ne prouve pas l'absence du film hors de l'instance. L'identifiant
natif éventuellement signalé dans la réponse **n'est pas une preuve de
présence locale**. Le bouton « Vérifier la présence locale » ou `verifyPresenceId` dans la requête de page exacte effectue une vérification distincte pour un seul candidat visible via le GET local filtré par TMDB/TVDB après contrôle de la version et des droits. `presenceCheck` distingue inscription observée, inscription non observée dans cette seule source et vérification indisponible. Le champ historique `presence: not-checked` décrit les métadonnées de la page, jamais une vérification globale. Si inscrit, profil déclaré et surveillance sont rapportés ; Radarr peut déclarer une présence et une qualité de fichier, Sonarr ne déclare ici aucun état fichier. L’observation fraîche est horodatée séparément et n’est pas mise en cache. Pas de preuve du disque, de disponibilité commerciale ou de téléchargement, pas de requête fournisseur supplémentaire, pas de galerie d'images, aucun ajout ni recherche de release. Les tests de la nouvelle route utilisent un fournisseur fictif
injecté et un véritable serveur HTTPS isolé avec PKCE et SDK, sans appeler
le fournisseur externe ou une instance personnelle. La recette positive
native externe est encore à qualifier.

### Préparation consultative d’un ajout Radarr

Un résultat de recherche peut être sélectionné dans le Web via « Préparer
l’ajout de ce film », puis « Vérifier le film et les réglages ». Le MCP local
expose `prepare_movie_addition` sous **le même consentement explicite**
`library:read media:search`, avec `{source, tmdbId}`. L’opération vérifie le
statut et la version Radarr de référence, puis le GET exact
`/api/v3/movie?tmdbId=<id>` (contrat [MovieController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Movies/MovieController.cs)). Une copie existante
est retournée sans autre appel, avec les données déclarées par Radarr ;
plusieurs copies dans la même réponse ou une identité différente rendent
l’observation indisponible. Aucune présomption de présence physique.

En l’absence observée d’une copie, le GET de métadonnée est limité au TMDB
choisi. Une exclusion ou une identité contradictoire arrête le parcours.
Les GET `qualityprofile`, `rootfolder` et `tag` récupèrent les références
courantes, sans rendre les chemins racine : uniquement ID, libellé et
comparaison exacte. Le choix reste explicite. Pour prévisualiser, fournir
`selection: {profileId, folderId, tagIds, minimumAvailability, mode}`.
Disponibilité : `announced`, `inCinemas` ou `released` (pas une garantie de
release). Modes : `automatic-search`, `manual-later`, `monitor-only`,
`unmonitored`. Les trois premiers surveillent le film, seul le premier
sélectionne une recherche initiale. Un film surveillé peut faire l’objet
de recherches automatiques futures même sans recherche initiale. Les
références sont vérifiées de nouveau au clic ; les choix obsolètes ne sont
pas remplacés. Aucune écriture, aucun jeton de confirmation, aucun droit
d’ajout, aucun téléchargement. `authorization: "not-granted"` est constant
pour une prévisualisation. La revocation de la source/session arrête
immédiatement les lectures ; délai total borné à 25 s. L’ajout effectif,
les collections, le groupe multi-film et les autres instances restent à
qualifier séparément.

#### Socle interne de l’ajout (non exposé)

Le dépôt local prépare un journal TMDB indépendant, lié au compte et à
l’activation de la source. Une autorisation spécifique d’ajout existe comme
capacité interne, sans modifier ou réutiliser l’autorisation de recherche
ciblée. Elle ne s’active pas à la prévisualisation. Une confirmation exacte
et la vérification des références privées (y compris empreintes et chemin
résolu) doivent précéder toute réservation. Les intentions durables sont
réservées et revendiquées sous transaction SQLite ; le doublon inter-compte
est bloquant, l’admission ne peut se produire qu’une fois et les reçus restent
auditables. Une révocation, une interruption ou une restauration maintient
l’issue inconnue et interdit un rejeu automatique ; une présence native
ultérieure observée n’établit pas la causalité du POST ni un téléchargement.
L’adaptateur interne est borné au POST `movie` de Radarr, avec TLS, identité
et paramètres contrôlés ; seule une réponse 201 concordante peut représenter
une inscription acceptée, et la recherche demandée reste distincte d’une
recherche ou d’un transfert réellement observé. **Aucun endpoint Web ou MCP
d’ajout effectif n’est encore exposé, et aucun catalogue d’utilisateur n’a
été modifié.** Tests transport et journal sur fixtures exclusivement.

### Recherche, préparation et ajout Sonarr confirmé

La recherche explicite et la préparation consultative distinguent le TVDB
externe d'une série déjà présente. La préparation permet de choisir les
saisons, les épisodes spéciaux, la surveillance future et les paramètres
de série. Elle n'autorise jamais une écriture. Les intentions d'ajout
Sonarr utilisent une autorisation par source et activation séparée de
l'ajout Radarr et de la recherche ciblée. Le journal TVDB est indépendant.

Le transport d'ajout, accessible uniquement depuis le parcours actif Web/MCP confirmé, n'accepte qu'une
inscription explicitement non surveillée, toutes les saisons connues à
`monitored: false`, `monitorNewItems: none`, sans recherche initiale.
Le contrat correspond à Sonarr 4.0.20.3014. Le code de
[AddSeriesService](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Tv/AddSeriesService.cs)
désactive la surveillance globale pour `Monitor=None`, mais
[RefreshEpisodeService](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Tv/RefreshEpisodeService.cs)
peut surveiller un épisode d'une saison dont les métadonnées manquent. Un
plan surveillé ou partiel doit donc rester bloqué, et ne doit jamais être
converti silencieusement en un ajout non surveillé. Le futur parcours de
surveillance devra prouver les épisodes effectivement concernés après
l'inscription et obtenir sa confirmation propre.

Avant tout POST, la preuve fraîche lie TVDB, source, activation, révision,
liste exacte des saisons, qualité, chemin privé et tags. Le journal
réserve, revendique puis admet une seule tentative après une seconde
observation. Le transport vérifie la destination TLS, l'identité, les
droits et la réponse 201 concordante. L'inscription déclarée n'est pas
une preuve de surveillance effective des épisodes ou de téléchargement.
Une perte de réponse, révocation, interruption ou restauration bloque le
rejeu. Une relecture positive peut seulement constater la présence exacte
de la série. Les tests de ce socle utilisent SQLite et des fixtures HTTPS
isolées. La [qualification du binaire Sonarr épinglé](https://github.com/valcriss/ArrPilot/actions/runs/51425929978/job/158906131148)
confirme l'inscription 201, les épisodes initiaux et la future saison non
surveillés, sans recherche ni transfert. Elle ne qualifie pas les plans
surveillés, les épisodes individuels ou les autres versions.

Dans le Web, vérifier et autoriser séparément l'ajout de séries sur la source
Sonarr. Consulter la série TVDB et ses références, choisir **Non surveillé,
sans recherche**, **Aucune saison**, sans S00 ni surveillance future, puis
prévisualiser. Demander la confirmation d'ajout, vérifier les réglages
réaffichés et confirmer explicitement. Les plans surveillés consultatifs
ne proposent jamais de bouton de confirmation. Un reçu permet la relecture
sans réessayer la commande ; si l'issue demeure inconnue, vérifier la
présence exacte sans autre POST.

Le MCP local utilise exclusivement le consentement distinct
`library:read media:search series:add`. Il ne donne pas les outils Radarr
du scope `media:add`, ne réutilise pas les autorisations de recherche ou
téléchargement et ne vaut pas confirmation d'un ajout. Le formulaire de
consentement demande la source autorisée, la recherche de métadonnées et
l'ajout de séries non surveillées, chacun explicitement. Outils :
`review_series_addition` (revue sans écriture), `add_series` (preuve
opaque à usage unique après confirmation utilisateur),
`get_series_addition_receipt` (lecture du reçu) et
`reconcile_series_addition_receipt` (observation positive locale, sans rejeu).
Une révocation, réactivation de source ou modification de l'époque
d'autorisation invalide définitivement le consentement correspondant.
Après révocation, la lecture propriétaire peut encore être faite depuis
le Web si la session et la source sont autorisées.

### Surveillance exacte des épisodes d'une série Sonarr existante

Sur Sonarr **4.0.20.3014** uniquement, la qualification isolée
[de l'API native](https://github.com/valcriss/ArrPilot/actions/runs/51435834333/job/158940247996)
confirme l'ajout et le retrait des seuls drapeaux d'épisodes demandés,
l'inclusion explicite de S00, l'absence de changement des saisons, de la
politique future et des fichiers déclarés, sans recherche ni transfert.
Ce parcours n'active pas une série globalement désactivée, ne modifie pas
ses saisons et n'autorise pas un ajout initial surveillé.

Dans la configuration de la source active, vérifier puis autoriser
**la surveillance des épisodes** indépendamment des autres accès. Ouvrir
« Modifier la surveillance des épisodes Sonarr ». Fournir l'identifiant
local Sonarr et le TVDB de la série existante ; une correspondance signalée
par la recherche de métadonnées peut préremplir ces identifiants, mais
seule la lecture du catalogue exact les vérifie. Lire les épisodes,
sélectionner jusqu'à 100 positions précises, choisir ajout ou retrait de
surveillance et, si nécessaire, autoriser explicitement S00. Vérifier la
revue avant/après, puis confirmer une seule fois. Une sélection déjà
configurée n'envoie aucune écriture. Aucun lancement explicite de recherche
n'est effectué ; surveiller un épisode peut toutefois provoquer une
récupération ultérieure par Sonarr.

Le MCP local utilise **`library:read series:monitor`** : ni `media:search`,
ni `series:add`, ni `media:add`. Le consentement choisit les seules sources
Sonarr autorisées et doit être confirmé dans le Web avec la session MFA.
Outils :

- `inspect_series_episode_monitoring` : lecture exacte de la série et des
  positions, état de surveillance et fichier déclaré ;
- `review_episode_monitoring` : revue sans écriture (positions exactes,
  `add-only` ou `remove-only`, S00 explicite), preuve valable deux minutes ;
- `set_episode_monitoring` : confirmation explicite de cette même preuve,
  puis seconde lecture et admission durable, une seule requête native ;
- `get_episode_monitoring_receipt` : reçu propriétaire, sans appel natif ;
- `reconcile_episode_monitoring_receipt` : observation indépendante en
  lecture seule d'un reçu rapporté ou incertain, sans réessayer la commande.

La possession d'un jeton ou d'une revue n'autorise pas une confirmation
implicite. Un 202 natif est **rapporté**, non vérifié. ArrPilot ne marque
« changement exact observé » que si une nouvelle lecture complète concorde,
y compris les drapeaux non sélectionnés et preuves de fichiers déclarés.
Cela ne prouve ni la causalité de l'opération ni la présence physique d'un
fichier. Un reçu incertain bloque les reprises ambiguës. La révocation du
grant, le changement de révision ou d'époque invalide le consentement MCP ;
après révocation, une réconciliation Web reste possible avec la session
propriétaire et l'accès en lecture original toujours valide.

### Aperçu des saisons Sonarr

Dans la fiche d’une série, le filtre **Disponibilité des épisodes**
distingue les fichiers signalés, les épisodes à date passée sans fichier,
les épisodes à venir sans fichier, les diffusions non datées et les états
de fichier inconnus. Il ne relit pas Sonarr et ne vérifie pas le disque.
Les dates sont évaluées à l’instant de la lecture serveur, sans traiter
une date sans heure UTC comme une diffusion confirmée.

Le MCP local applique `availability` avant pagination
(`reported`, `noFileAired`, `noFileFuture`, `noFileDateUnknown` ou
`unknown`). Ce filtre peut se combiner avec `season`, y compris la
saison 0, sans modifier le bilan par saison ni l’aperçu.

Dans la fiche d'un exemplaire Sonarr du catalogue privé, lis ses saisons et
épisodes, puis ouvre « Prévisualiser les saisons ». Choisis toutes les saisons
observées, les dernières saisons régulières ou une liste exacte. Les spéciaux
(saison 0) ne sont inclus que sur demande. Si une saison choisie a disparu de la
nouvelle lecture, l'aperçu le signale sans valider le reste de la sélection.

Dans le MCP local, passe `seasonChoice` à `list_local_sonarr_episodes` avec la
référence d'épisodes du même compte, jeton et exemplaire. Modes :
`all-observed`, `latest` (avec `count`) ou `exact` (avec `seasons`). L'aperçu
porte sur l'observation complète qui alimente la page, pas sur les 20 lignes
paginées. La réponse ne garantit ni la complétude d'une saison ni la présence
d'un fichier sur disque ; elle n'ajoute, ne modifie et ne télécharge rien.

### Prévisualiser le profil et le dossier par identifiant

Dans la configuration de la source privée, fournis un identifiant TVDB
(Sonarr) ou TMDB (Radarr) et vérifie-le sur cette source. Si un exemplaire
existe déjà, ou si le catalogue ne permet pas de confirmer son absence, la
prévisualisation ne propose aucun profil ou dossier. Sinon, choisis les deux
références affichées. ArrPilot les relit avant d'afficher l'aperçu.

Le MCP local expose le même parcours avec `preview_local_arr_destination`.
Une première requête sans `choice` renvoie les références et une preuve.
La seconde reprend la source, le type et l'identifiant avec `choice`
(`proof`, `profile`, `folder`) dans la même session. Cet aperçu ne vérifie
pas l'identifiant chez le fournisseur et n'effectue ni ajout ni téléchargement.

### Journal des commandes (sources actives uniquement)

Après activation en lecture seule, l’écran des sources actives propose **Consulter le journal des commandes**. Le MCP privé expose également `read_local_arr_command_journal` avec une source explicite et le curseur `next` pour poursuivre. La lecture concerne uniquement les propres reçus locaux de la personne authentifiée, avec la permission courante sur la source ; une révocation ou une révision du binding invalide la lecture. La pagination est limitée à 20 reçus. Aucun contact avec Arr, aucune nouvelle commande, aucune reprise ni réconciliation implicite. Une commande acceptée ne prouve ni le transfert ni la présence du fichier ; ces deux observations restent non vérifiées. Les sessions de brouillons et les démos sans source active n’exposent pas cet outil.

### État natif d’une recherche ciblée enregistrée

Un nouveau reçu conserve l’identité de l’activation lors de sa réservation.
Les anciens reçus restent sans lien d’activation établi ; un changement ou une
restauration de la connexion ne leur attribue jamais les nouvelles preuves.
Depuis le détail d’un reçu admissible, le Web et `read_local_arr_command_status`
peuvent lire le seul identifiant de commande inscrit dans ce reçu. Ils vérifient
la même activation, le type de recherche, l’identifiant natif exact, la cible
unique et une date de mise en file compatible avec l’envoi enregistré. Une
commande non retrouvée ou une identité incertaine reste non vérifiée.

Même si Arr indique que la recherche est terminée, le transfert et le fichier
restent non vérifiés. Ce contrôle n’écrit rien, ne rejoue rien, ne débloque
aucune commande en attente de réconciliation et ne publie ni message ni
exception native. La consultation seule ne rapproche toujours pas le journal.

### Contexte consultatif d'un grab admis

Le même outil observe le contexte d'un reçu de grab accepté ou incertain.
Une empreinte positive unique et une identité native de transfert revalidée
peuvent donner un aperçu de la file et de l'historique associé (sans identifiant
brut). Une file partielle ou une ancre absente reste non vérifiée. Le fichier
déclaré pour le média peut être vérifié comme enregistrement natif distinct,
sans vérifier le disque ni attribuer un import au reçu. Aucun rapprochement
terminal ou nouvel envoi n'est proposé. Voir [le contrat dédié](release-grab-candidate.md#cycle-de-vie-consultatif-dun-transfert-signalé).

### Rapprocher explicitement un reçu accepté

Après observation d'une commande terminale (`completed`, `failed`,
`aborted` ou `cancelled`), le propriétaire de la recherche, administrateur
avec autorisation de recherche ciblée actuelle, peut choisir **Rapprocher le
reçu (preuve terminale)**. Le serveur relit la commande exacte sur la même
activation, vérifie son identité et sa date de mise en file, puis conserve
l'état initial accepté et les événements. La preuve terminale indépendante
est datée dans le journal ; elle ne prouve ni téléchargement, ni import,
ni présence de fichier. Aucun POST Arr, aucune reprise automatique.
Les états en attente, en cours, orphelins, inconnus, une activation changée
ou une réponse ambiguë ne sont jamais rapprochés par ce parcours.

Le MCP local expose `reconcile_local_arr_targeted_search` uniquement avec le
scope distinct de recherche ciblée, une source actuellement autorisée et
la confirmation explicite `confirmedByUser: true`. La requête contient
seulement `query: {source, operationId}` : aucune identité de commande native
n'est choisie par le client. Le journal reste la source de vérité en cas de
réponse non confirmée. Un reçu déjà rapproché reste inchangé.

Le conflit durable reste bloquant tant qu'une recherche acceptée n'a pas
de preuve terminale positive. Même après rapprochement, un délai local
minimal de 24 heures après l'acceptation bloque une nouvelle recherche sur
la même identité native indépendamment du propriétaire. La prochaine
recherche exige un nouveau plan et les contrôles de file, d'éligibilité,
d'exclusion, de profil et de droits habituels. Une issue incertaine ne
devient jamais réessayable par le seul écoulement du temps.

### Explicit reconciliation of an accepted search receipt

After a verified terminal native status, an administrator with current
targeted-search permission may explicitly record independent evidence for
their own accepted receipt. Web and local scoped MCP both re-read the
exact command on the same activation; the MCP tool
`reconcile_local_arr_targeted_search` takes `query: {source, operationId}`
and `confirmedByUser: true`. Only completed, failed, aborted or cancelled
states can qualify. Orphaned, unknown, changed, pending or ambiguous
identities remain blocking. No command is resent, and transfer and file
presence remain unverified. The accepted receipt and its events are
preserved. A durable 24-hour cooldown after acceptance applies across all
owners, even after reconciliation; any later dispatch needs a fresh
confirmed plan and admission. Replaying a reconciliation only returns
the existing evidence. The safety hold for restored or upgraded
installations remains independent.

### Consulter les événements d'un même transfert

Dans l'historique natif, ouvre **Voir les événements de ce transfert** sur
un événement de grab, import, échec ou mise à l'écart. ArrPilot relit la page
et son filtre d'origine. Si l'événement sélectionné est encore présent et
contient une identité de transfert native ainsi que l'identité exacte du film
ou de l'épisode, ArrPilot demande une nouvelle page à la source déjà autorisée.
Le filtre natif s'applique avant la pagination ; revenir à l'historique global
ne modifie aucune donnée.

Dans le MCP, `read_local_arr_download_history` reçoit le numéro de page souhaité
et `relatedTo: { page, eventId, filters? }` (page, événement et filtre de la
sélection d'origine). Ne pas fournir de filtre au niveau supérieur pour cette
lecture. La réponse `relatedHistory` confirme la sélection et les identifiants
du média, jamais l'identifiant brut du transfert. Si l'événement a changé de
page, si le lien est absent ou ambigu, ou si la source ne respecte pas le
filtre, la lecture est indisponible. Revenir à la page d'origine permet une
nouvelle sélection. La limite reste de 25 événements par page et 100 pages.

L'identité ne relie pas le transfert à une commande de recherche ArrPilot :
les ressources natives de commande ne fournissent pas cette correspondance.
Aucun événement ne prouve l'état final du transfert ni l'existence physique
d'un fichier. Les relectures sont indépendantes et peuvent changer avec le
temps. Aucune commande, téléchargement ou écriture ne sont déclenchés.

Depuis la **File de téléchargement**, le bouton **Voir l’historique de ce
transfert** ouvre le même parcours. Avec le MCP, utilise
`relatedTo: { page, queueId, filters? }` au lieu de l'ancre d'événement.
La page et ses filtres d'origine sont ceux de la file (statut/protocole).
L'entrée doit encore être présente, avec un identifiant natif exact et un
film ou épisode identifié. Deux entrées de même identité sur la page, une
entrée disparue, un pack sans épisode précis ou une identité manquante
rendent la lecture indisponible. On peut alors repartir de l'historique
général. La lecture cible l'historique déclaré, jamais le client de
téléchargement ni un fichier physique.

### Manquants et qualité cible par source

Dans les sources privées, ouvre **Manquants et qualité cible**, choisis
**Fichiers manquants** ou **Qualité cible non atteinte**, puis la surveillance.
La liste est une lecture native paginée (25 entrées, 100 pages au maximum),
filtrée par Arr avant pagination. Pour Sonarr, la surveillance effective
combine la série et l'épisode ; les spéciaux et dates futures/inconnues
restent distincts. Pour Radarr, la disponibilité déclarée vient du seuil
natif, sans supposer qu'une release est disponible. La cible non atteinte
est distincte de l'absence déclarée d'un fichier. Le profil de qualité
est identifié si rapporté, sans reclasser ni modifier les profils.

MCP : `read_local_arr_wanted_page` avec la source explicite, `mode`
(`missing` ou `cutoff`), `monitored` (par défaut true), `page`
(par défaut 1). Les nombres sont les entrées de la source et les
compteurs de la page actuelle, pas un nombre global d'œuvres uniques.
Une réponse incohérente, une source indisponible ou un accès révoqué
n'est pas une liste vide. Ce parcours ne contrôle pas les transferts
ou le disque, ne déduit pas l'actionnabilité et ne lance aucune recherche.

### Profils de qualité natifs

Le panneau **Profils de qualité natifs** liste les profils d'une source
explicitement approuvée. Choisir un profil puis **Lire le détail** affiche
les qualités et groupes dans l'ordre natif, les autorisations, le cutoff
lorsque son identité est résolue, et les scores de formats personnalisés
lorsque les données sont vérifiables. Depuis un média de la liste des
manquants/qualité cible, **Voir le profil de qualité** ouvre le même détail
pour l'identifiant déclaré par ce média. Le profil ne prouve pas l'éligibilité
d'une release ni la conformité du fichier. Aucun profil n'est modifié.

MCP : `read_local_arr_quality_profiles` avec `source` et, facultativement,
`profileId`. Sans ID, retour des résumés ; avec ID, détail revérifié auprès de
la même source, sans substitution. Si le profil n'est pas observé ou ses
groupes sont ambigus, l'état correspondant est renvoyé. Un profil de l'autre
source ne peut pas être emprunté. L'accès révoqué empêche la lecture.

Pour comparer le fichier déclaré à son profil assigné, choisir **Analyser
la qualité** sur un média de la liste native. Le serveur lit l'identité et
le profil réellement assigné, la surveillance (série **et** épisode pour
Sonarr), le pointeur du fichier, puis vérifie à nouveau l'assignation et
le profil. Les axes restent distincts : qualité autorisée, cible native
configurée et effective, score minimal et score cible configuré/effectif.
L'ordre de qualité est celui des groupes natifs, pas celui de la résolution.
Si les améliorations sont désactivées, la cible effective est la première
qualité autorisée et le score minimal, sans modifier la cible configurée.
Un fichier absent, partagé, ambigu, non vérifiable ou une qualité/score
inconnu ne devient pas une conformité affirmée. Aucun accès disque, aucune
recherche ni promesse de téléchargement.

MCP : utiliser `read_local_arr_quality_profiles` avec `source` et
`target` (film `{kind:"film",movieId}`, épisode
`{kind:"episode",seriesId,seasonNumber,episodeNumber,episodeId}`), **sans**
`profileId`. Le résultat contient `assessment` avec les preuves et les
axes déclaratifs du fichier ; une sélection de profil libre ne permet pas
de produire cette analyse.

### Parcours de lecture après activation

Les sources actives (en lecture seule par défaut) disposent également des panneaux de
manquants/qualité cible, analyse du fichier et profil assigné, file,
historique (y compris depuis une entrée de file), preuves média, recherche
interactive explicite de releases et pagination Radarr. Les panneaux ne
lancent aucune lecture ou recherche à leur ouverture : choisir la source
et utiliser le bouton de lecture/recherche. Une recherche interactive
peut interroger les indexeurs configurés par Arr ; sur cet écran local,
seul l’administrateur configuré avec second facteur confirmé peut la lancer.
Un droit de lecture observateur n’accorde aucune recherche interactive. La consultation,
préparation et confirmation de sélection ne déclenchent aucun téléchargement.

Ces vues utilisent exclusivement le binding actif et le droit courant,
y compris après redémarrage. Elles ne tentent jamais de réutiliser un
brouillon après révocation ou désactivation. L'écran ne modifie aucun
profil ni surveillance. Une recherche automatique ciblée exige l'autorisation
et la confirmation distinctes décrites ci-dessous.

### Priorités et exclusions personnelles (sources actives)

Sur une source activée, le panneau **Priorités et exclusions personnelles**
(ou le bouton **Priorité et exclusion** d’une ligne de manquants/cutoff)
permet de lire et modifier sa propre préférence locale : priorité basse,
normale ou haute ; aucune exclusion, exclusion indéfinie, ou report jusqu’à
une date/heure future ; motif facultatif (160 caractères). Le report expiré
reste visible mais n’est plus effectif. Un enregistrement est explicite et
réversible ; en cas de modification concurrente, relire avant d’enregistrer.
Seuls les administrateurs/utilisateurs avec droit courant sur la source et
session web valide peuvent enregistrer ; l’observateur est en lecture seule.

La préférence est liée au compte, à la révision exacte de la source active
et à l’identité native exacte du film/épisode. Elle persiste au redémarrage,
mais n’est jamais réattribuée à une nouvelle activation ou à un média dont
l’identité a changé. Elle ne modifie aucun monitoring, profil, fichier ou
commande Arr, ne masque pas automatiquement une ligne native et ne déclenche
aucune recherche. Les résumés personnels de la page Web actuelle permettent
un tri par priorité et des filtres d’exclusion explicites, sans modifier la
pagination native ni masquer les identités inconnues par défaut.

Dans l'essai OAuth local **sur sources actives uniquement**, le client peut
demander `library:read preferences:read` sur les sources choisies. La page de
consentement exige une seconde case explicite : elle indique que le motif
personnel sera lisible. Le jeton garde son scope exact, lié au consentement,
au compte, à la session Web d'origine et aux révisions des sources ; un jeton
`library:read` ancien ou créé sans cette demande n'expose pas l'outil.
`read_local_arr_personal_preference` lit la préférence du compte propriétaire
pour une identité native vérifiée, exclusivement sur une source consentie.
Aucun motif n'est transmis à un autre compte, aucune recherche native n'est
déclenchée. Sans scope d’écriture, `canEdit: false` et aucun outil d'écriture
n'est exposé. Le proxy et les brouillons restent exclus.

Le même essai local peut demander explicitement
`library:read preferences:read preferences:write`. La page exige les deux
cases personnelles (lecture, modification), indépendamment des sources
cochées. Ce scope ne donne aucun droit de changer les données Arr.
`write_local_arr_personal_preference` permet, après choix explicite de
l'utilisateur dans l'hôte MCP, d'enregistrer uniquement sa préférence
personnelle locale sur un média exact. Lire d'abord la préférence et
transmettre `expectedVersion` ; un conflit exige une nouvelle lecture et un
nouveau choix. Le serveur vérifie à nouveau le grant OAuth, son expiration,
le client, le compte, la source et sa révision, l'admission de la session Web
d'origine et sa validité réelle, le rôle et le droit courant, dans la même
transaction SQLite que l'écriture et son contrôle de version. Révocation ou
expiration avant COMMIT annule la transaction. Aucun jeton ni digest de
session n'est retourné. Si la réponse n'est pas confirmée, relire avant toute
nouvelle tentative. Aucun monitoring, fichier, profil, recherche ou
téléchargement natif. Le formulaire Web reste disponible.

### Triage des manquants (lecture explicite)

Dans la liste native des manquants/cutoff, cocher « Analyser aussi la première
page de la file » puis lire la liste. Le même paramètre optionnel
`triage: true` de `read_local_arr_wanted_page` demande une lecture
supplémentaire de la première page **non filtrée** de la file native.
Sans ce paramètre, la file n'est jamais consultée par cette vue. Le triage
classifie les métadonnées de cette seule page : non surveillé, amélioration
de qualité, spécial, futur, indisponibilité signalée, inconnu ou candidat
selon les métadonnées. L'âge d'un épisode diffusé est le nombre de jours
depuis sa date de diffusion connue, non sa durée sans fichier.

Un lien positif identifie une entrée native de file par film ou épisode
exact, ou une correspondance de série sans épisode attribuable (ambiguë).
Aucun lien observé sur la première page n'est **pas** une preuve d'absence
de transfert. La file peut aussi être indisponible. Les comptages et filtres
locaux de triage n'altèrent ni la pagination ni les totaux natifs, n'exposent
aucune URL, libellé de file, ID de téléchargement ou chemin, et n'établissent
jamais à eux seuls la possibilité de recherche. Aucun accès disque, aucune
commande et aucune recherche automatique.

L’option « Synthèse des quatre listes de cette source » (`sourceTotals: true`
dans MCP) observe explicitement les totaux natifs des listes manquants/cutoff,
surveillés/non surveillés. Elle réutilise le total de la page demandée, puis
lit successivement la première page des trois listes restantes sous la même
autorisation. Chaque total est daté et un échec reste inconnu, jamais zéro.
Les quatre totaux ne sont ni un instantané simultané, ni un nombre d’œuvres
dédupliqué, ni un décompte de recherches possibles. Sans demande explicite,
les trois lectures supplémentaires n'ont pas lieu.

### Statistiques du journal local des commandes

Sur une source activée, le journal des commandes peut être filtré par
opération (recherche ciblée ou sélection de release), avant pagination.
L'option « Statistiques du journal » / `summaryDays` (7, 30, 90, 365 ou 730)
calcule une synthèse du journal local **du compte courant uniquement**.
La période glissante UTC concerne les intentions **créées** pendant la
fenêtre, et leur état actuellement enregistré ; les intentions antérieures
restent consultables dans la liste. Les compteurs distinguent les admissions
d'envoi, les états du journal et le lien à l'activation actuelle, modifiée ou
inconnue. Les séries temporelles groupent par jour ou mois UTC. Aucun
historique d'avant l'installation n'est reconstitué. Une admission d'envoi
n'est pas une preuve de transport ; une acceptation ne prouve ni téléchargement
ni disponibilité du fichier. Aucun accès Arr supplémentaire ou écriture.

### Préparation explicite d’une sélection de manquants (sans recherche)

Depuis la liste native, choisir les identités exactes visibles puis utiliser
« Préparer la sélection (lecture seule) ». Le MCP accepte `triage: true`
et `selection` (1 à 25 identités uniques de films ou d'épisodes, limitées
à la page actuelle). La page est relue sous la même permission avec
la première page de file. Seules les identités sélectionnées sont
réobservées ; si un média a changé ou n’est plus visible sur la même page,
aucun remplaçant n'est choisi. Le résultat indique les métadonnées et le
lien de file observé, éventuellement inconnu, sans prétendre qu’une recherche
est techniquement possible. En Web actif, l'exclusion personnelle est
rappelée si elle est connue. La sélection est une préparation consultative,
pas une autorisation d'exécution ou un reçu de commande. Aucune recherche
interactive, automatique, commande native ou écriture n'est déclenchée.

### Explicit targeted missing search plan (no dispatch)

After selecting exact current-page Wanted identities, Web and MCP can request
`targetedSearch: {stage:"prepare"}` with `triage:true` and the explicit
`selection` (1–25 items). Do not combine with source totals. The plan describes
`MoviesSearch` or `EpisodeSearch` according to the verified native source;
it never sends either command, runs an interactive indexer search, changes
monitoring, or selects a native release.

Each selected item is reviewed against freshly read Wanted and queue data:
missing and monitored, eligible known metadata, known assigned profile,
exact identity, no matching transfer on a complete bounded queue observation
(with identities mapped), and no known native search within the last 24 hours.
An unknown last-search date remains unknown. Partial or ambiguous queue
identity, missing item, changed or insufficient metadata, existing file,
visible own unresolved command, or unavailable journal blocks the plan.
The SQLite probe returns only the current authenticated owner's own unresolved
intent status, without exposing other owners, receipts, or native IDs from
their operations; no match is not global conflict clearance.

When every item passes the advisory checks the response supplies a five-minute
process-local `preparationRef`. Only after explicit user confirmation request
`targetedSearch:{stage:"confirm",preparationRef:...}` with the same ordered
selection, mode, page, source and session. A fresh comparison catches changed
identity/profile/queue coverage/count/search timestamp and own journal conflicts;
wrong scope, expiry or revision changes block the previous reference. A
`confirmed-preview` is an ephemeral review receipt only, not a local
command intent, permission to execute, or proof of transfer absence. Effective personal exclusions are checked for visible identities when a current
Web session or separate MCP `preferences:read` grant authorizes that check.
An ignored/deferred item or an unavailable authorized preference read blocks
preparation; a library-only grant reveals no preference data and explicitly
reports not checked. No reasons or private preference text are returned. Global conflicts, any unverified exclusions, write authorization and atomic admission
are checked separately by the execution path. Preparation and confirmation
alone never dispatch; disabled drafts cannot pass the active journal check.

### Lancer une recherche automatique ciblée (autorisation distincte)

Les sources restent en lecture seule par défaut. Un administrateur avec second
facteur vérifié peut activer explicitement et révoquer indépendamment la
permission de recherche ciblée sur une source active. La confirmation possède
une durée courte, est liée à la session et à la révision, et ne déclenche
aucune commande en elle-même. La révocation annule les réservations non
envoyées, invalide les autorisations OAuth associées et ne relance jamais une
commande dont l'issue est incertaine. Une restauration ne réattribue pas ces
autorisations.

Pour lancer une recherche, choisir **un seul** film ou épisode surveillé et
manquant, préparer et confirmer l'aperçu, puis demander explicitement
**Lancer maintenant la recherche ciblée**. ArrPilot réobserve le média et
la file, vérifie l'exclusion personnelle, l'autorisation et la réservation
atomique avant le transport. Le seul appel natif possible est
`MoviesSearch` ou `EpisodeSearch` sur l'identité exacte. Arr peut ensuite
télécharger selon ses propres profils et réglages ; ArrPilot ne change ni
surveillance, ni qualité, ni fichier, et ne sélectionne aucune release.
L'acceptation n'est pas une preuve de téléchargement ou de présence du fichier.
En cas de réponse ambiguë, consulter le journal ; aucun renvoi automatique.
L'exécution groupée et la planification sont des parcours distincts.

Pour un client MCP local sur sources actives, demander explicitement le scope
`downloads:write library:read preferences:read releases:search`. Il exige
un consentement séparé et une source déjà autorisée pour la recherche ciblée.
L'outil `execute_local_arr_targeted_search` exige la même sélection unique
et la référence d'aperçu confirmé, ainsi que `confirmedByUser: true` après
le choix de l'utilisateur. Une révocation ou une nouvelle autorisation de
source invalide l'ancien grant. Les autres scopes, l'observateur, le proxy
et les brouillons ne disposent pas de cette action.

### Execute one targeted automatic search

Active sources are read-only by default. A verified administrator may
separately enable/revoke targeted-search access. The short-lived approval is
bound to the session, exact source revision and write epoch; it sends no
command by itself. After preparing and confirming exactly one eligible
monitored missing item, the user must explicitly request execution. ArrPilot
rechecks the item, complete queue identity coverage, personal exclusion and
durable conflict/admission controls. Only the exact native
`MoviesSearch` or `EpisodeSearch` command may be sent. Arr may start a
download according to its own configuration; no monitoring, profile, file
or selected-release changes are performed. Acceptance does not establish
download or file presence; uncertain outcomes are never blindly retried.

For the local active-source MCP, the exact scope
`downloads:write library:read preferences:read releases:search` requires
separate consent and an already write-approved source. The tool
`execute_local_arr_targeted_search` requires the confirmed plan, exact
single-item selection and affirmative `confirmedByUser: true`. Revocation
invalidates existing grants and cancels unsent reservations. No generic
write access, scheduled search or release grab is enabled by this singleton action.

### Lancer un lot explicite de manquants

Choisir de 2 à 25 identités exactes sur la même page et la même source,
préparer puis confirmer le plan, et enfin demander explicitement **Lancer
la recherche groupée**. La source doit avoir le droit dédié. Chaque élément
est relu séparément, puis réservé et admis dans le journal sous la même
activation et autorisation avant l'unique commande native. Les profils,
la surveillance, les fichiers et les releases ne sont jamais modifiés.
Le délai de requête est borné : chaque résultat individuel indique
acceptation, rejet, saut, non-envoi, résultat incertain ou non tenté.
Toute incertitude, expiration ou révocation arrête le reste du lot. Les
éléments non tentés ne sont jamais relancés automatiquement.

Dans le MCP local sur sources actives avec le scope séparé de recherche
ciblée, utiliser `execute_local_arr_targeted_search_batch` avec le plan
confirmé exact et `confirmedByUser: true`. La référence du plan est celle
du lot. Chaque tentative durable porte la référence, la position et la
taille du lot. En cas de perte de réponse, consulter
`read_local_arr_command_journal` avec `source` et `batchRef` (sans
`summaryDays`), utiliser le curseur pour poursuivre. La liste ne contient
que les propres reçus enregistrés, pas les éléments jamais tentés. Ne pas
réessayer un résultat incertain. Aucun téléchargement ni fichier confirmé.
Le délai local de 24 h et les contrôles de conflits restent applicables.

### Explicit missing-media batch

Choose 2–25 exact items from the same current Wanted page and source,
prepare and confirm the review, then explicitly launch the batch. The
local write approval and fresh, per-item eligibility and conflict checks
apply to each sequential singleton command. An uncertain outcome, expired
budget or revoked authorization stops the remainder; unattempted items
are never resumed automatically. The response distinguishes each item's
outcome and does not establish a download or a file. The native source may
download according to its own configuration; no monitoring or profile is
modified.

Local active-source MCP uses `execute_local_arr_targeted_search_batch`,
the exact previously confirmed query, and `confirmedByUser: true` under
the distinct targeted-search scope. The preparation reference identifies
the batch. Durable receipts retain their position and group reference.
Use `read_local_arr_command_journal` with `source` and `batchRef`
(without `summaryDays`) to retrieve the caller's own recorded attempts
and page through them. A lost response is not permission to resend.
Scheduled execution remains separate.

### Revue explicite du verrou de migration

Une installation mise à niveau peut conserver le verrou des commandes
même après activation d'une source. Dans la configuration locale, un
administrateur authentifié avec second facteur peut choisir **Vérifier le
verrou de commande**, puis **Préparer la revue de migration vide** et
confirmer la levée. Le serveur vérifie encore la session, le motif du verrou
et l'absence de tout reçu dans la même transaction SQLite ; le résultat est
audité. Aucun droit de source, lancement de recherche ou autre commande
n'est accordé. Une restauration ou un journal contenant un historique
reste bloqué : ce parcours ne peut jamais lever ces verrous.
L'action de maintenance est locale Web uniquement, pas un outil MCP.

### Explicit empty migration hold review

An upgraded installation may hold command writes even when a source is
enabled. A currently authenticated MFA administrator can inspect the local
command safety hold, prepare an empty migration review and explicitly
confirm it. The exact hold reason and absence of any command history are
checked atomically with the session; a durable witness records the review.
No source grant, search, scheduled task or native command is authorized
by this action. A restored installation or a nonempty migration journal
remains held and cannot use this workflow. The administrative review is
Web-local only.

### Brouillons de recherches planifiées

Dans la liste des manquants ou des qualités cibles non atteintes d'une source
active autorisée aux recherches ciblées, sélectionner explicitement les
éléments surveillés puis préparer un brouillon planifié. La cadence, les limites
et la priorité sont modifiables dans le formulaire. L'aperçu vérifie les
identités et profils déclarés par la source. Une deuxième vérification est
nécessaire pour enregistrer le brouillon désactivé : un profil ou une
autorisation modifiés nécessitent une nouvelle préparation. La liste des
brouillons permet de relire une configuration actuelle et d'annuler un brouillon
y compris lorsque son ancienne autorisation a été retirée. Il n'existe pas
encore d'activation, de recherche planifiée, ni de surface MCP pour ces
brouillons. Aucun téléchargement, commande ou changement de profil n'est lancé.

### Scheduled search drafts

Select explicit monitored items in the missing or cutoff-unmet list of an
active, targeted-search-approved source. Enter the proposed interval, limits
and priority and prepare a disabled draft. The review reads exact source
identity and native profile details. Saving explicitly rechecks that evidence;
changed profile or authorization requires a fresh review. The draft inventory
provides readback and cancellation, including cancellation after an earlier
approval has been withdrawn. No scheduler activation or MCP creation is
available yet. Drafts never dispatch, download or change profiles.

### Recherche planifiée explicitement autorisée

Le moteur reste désactivé par défaut. Dans le parcours local de recette,
avec une source active et un fichier d'approbation monté en lecture seule,
`ARRPILOT_SCHEDULED_SEARCH=1` installe une boucle sérialisée (une revue
toutes les 30 secondes après la précédente, sans rattrapage en rafale,
arrêt avant libération du verrou de base). Il ne crée ni n'active aucune
règle. Dans « Manquants et qualité cible », le brouillon reste inactif
jusqu'à une **seconde** confirmation explicite, liée à la session/MFA et
au profil natif exact. Ces recherches peuvent déclencher des
téléchargements selon la configuration native d'Arr. Aucun téléchargement,
transfert ou fichier n'est affirmé par l'acceptation d'une commande.

Le plafond global est 50 réservations sur 24 h, 10 par exécution, une
exécution simultanée par instance et au moins 24 h entre tentatives
par contenu. Les résultats incertains suspendent la règle sans nouvel
envoi. La révocation, la restauration ou une interruption de dispatch
ne sont jamais contournées. Les reçus acceptés sont lus indépendamment
par leur identifiant de commande natif exact et rapprochés uniquement
sur une preuve terminale ; le rapprochement ne supprime pas le délai
de sécurité.

Les fenêtres de maintenance par instance sont réservées à un
administrateur MFA et persistées en UTC. Une fenêtre est ponctuelle ou
répétée à intervalle UTC fixe (24 h ou 7 jours), avec fin explicite
et durée bornée. La date de fin est exclusive ; l'interface indique
les heures locales. Pendant la fenêtre, l'état natif reste consultable
mais la réservation/admission atomique des recherches est bloquée.
La reprise est progressive avec temporisation, statut natif/version,
profil, disponibilité, file, santé native et capacité de stockage réobservés ; une version différente de
celle activée bloque la recherche jusqu'à nouvelle validation.
L'annulation de règle n'annule pas une commande native déjà acceptée.
Aucune activation, configuration de maintenance ou commande planifiée
n'est exposée au MCP.

### Consultation MCP des règles et maintenances

Avec les sources actives dans la recette OAuth privée, les outils
`get_scheduler_status` et `get_maintenance_windows` acceptent uniquement
`{source}`. Une permission `library:read` et le consentement courant pour
cette source sont exigés avant et après lecture. La base vérifie également
le compte actif, la connexion approuvée et le droit de lecture actuel.
La consultation est locale à SQLite : aucun appel natif, aucune création,
annulation, exécution ni relance de règle via MCP.

`get_scheduler_status` présente exclusivement les règles de l'acteur,
leur état enregistré, le prochain instant prévu (sans garantie de
lancement) et la dernière exécution avec durée si terminée ; une liaison
`changed` ne représente pas un consentement courant.
`get_maintenance_windows` affiche les fenêtres de l'instance autorisée,
leur état actif à l'instant observé et la récurrence UTC. Les résultats
sont bornés à 100 lignes par inventaire, avec indication explicite de
troncature. Aucun profil exact, identifiant de liaison, jeton, secret,
empreinte ou propriétaire d'une autre règle n'est renvoyé. Les dates
sont des millisecondes UTC. La révocation retire immédiatement cette vue.

### Supervision observée des sources actives

`ARRPILOT_HEALTH_MONITOR=1` installe, uniquement dans la recette locale
avec sources actives et approbation épinglée, une boucle de collecte
indépendante des recherches planifiées. Les vérifications sont en lecture
seule (statut/version, santé Arr et stockage), sérialisées par source et
bornées par quatre observations simultanées ; aucun appel n'est effectué
pour une source non approuvée ou sans administrateur actif autorisé.
La maintenance suspend les recherches mais pas la collecte. Le cycle
attend 60 secondes après le précédent et ne rejoue pas les créneaux manqués.
Le moniteur s'arrête avant la libération de la base.

L'historique persiste au plus une mesure par minute et par activation.
Les périodes sans observation restent inconnues, la maintenance est
distincte, le taux de disponibilité ne porte que sur la durée réellement
observée hors maintenance. Le taux d’erreur compte les contrôles de statut en échec, pas toutes les requêtes HTTP ; les latences mesurent le contrôle de statut complet. Le journal ouvre un incident après trois
échecs consécutifs (authentification/incompatibilité immédiatement) et
ne le ferme qu'après rétablissement observé ou interruption explicite de
l'identité d'activation. La mesure détaillée actuelle couvre 24 h ou
7 jours ; les agrégats longue durée restent à implémenter.

La vue Web « Supervision observée » et `get_instance_health` consultent
les mêmes observations persistées, sans interroger Arr au moment de la
lecture. Les droits courants sont revérifiés ; aucune donnée brute du
fournisseur, clé ou URL ne quitte le canal de collecte.

### Agrégats longue durée

La maintenance SQLite finalise au plus 32 heures UTC closes par cycle
(avec une minute de marge après leur fin). Chaque contribution horaire
est insérée une seule fois et additionnée atomiquement au jour UTC
correspondant. Une mesure à cheval sur deux heures est découpée aux
frontières ; le nombre de contrôles et les latences ne sont comptés
qu'à son instant réel. Les heures/jours manquants demeurent inconnus.
Les mesures détaillées de plus de sept jours ne sont supprimées
qu'après persistance de toutes leurs contributions : en cas de retard
du traitement on conserve temporairement la preuve au lieu de la perdre.
Un plafond de protection (10 800 mesures par activation et 200 000 au
total) suspend la collecte si le traitement des preuves ne peut plus
suivre ; les nouveaux créneaux restent alors inconnus jusqu’à reprise.
Les heures sont conservées 90 jours et les jours 24 mois calendaires.
Aucun agrégat n'est inventé pour le passé antérieur à la collecte.

En plus des 24 h et 7 jours glissants, la vue Web et les outils MCP
consultent 30 ou 365 jours calendaires UTC (jour courant inclus). Ils
combinent les jours persistés et la tranche détaillée récente sans
chevauchement. Moyenne, min/max, effectifs et couverture sont exacts pour
les preuves retenues. Médiane/p95 longue durée sont explicitement
approximatives par histogramme de pas 100 ms ; les percentiles ne sont
jamais moyennés. Les durées d'incident écoulées (y compris les éventuels
trous d'observation) restent distinctes de la durée d'indisponibilité
observée. Les outils `get_instance_uptime`, `get_instance_performance`
et `get_supervision_history` sont des vues de ce même instantané autorisé,
le dernier proposant les heures/jours par pages de 31, de la plus récente
à la plus ancienne. Une période inconnue n'est jamais disponible par défaut.

### Alertes internes de supervision

Les incidents de connexion confirmés et les signaux natifs observés
(avertissement/erreur santé Arr, stockage sous 10 % ou 5 %, latence du
contrôle de statut supérieure à 2 s) ouvrent des alertes persistées,
dédoublonnées par code et activation. Une répétition actualise la dernière
preuve sans créer un nouvel événement. Un changement de sévérité vérifié,
un rétablissement observé ou l'interruption explicite de l'activation
clôturent l'alerte avec le motif exact. Maintenance et preuve inconnue ne
fabriquent pas de rétablissement. Les alertes actives de la source autorisée
sont visibles dans le Web et `get_active_health_alerts`, avec indication
de preuve ancienne. Le serveur ne transmet aucun message externe par ce
parcours ; le journal interne préserve les transitions, pas les messages
bruts du fournisseur. Les alertes clôturées et leurs événements sont purgés
après 366 jours.

### État local d'ArrPilot (administration)

La page « Supervision ArrPilot » et `GET /health/details` de la recette
locale exigent une session administrateur MFA en cours. Elles présentent
la durée de vie du processus, la mémoire, l’allocation et les pages libres
SQLite, le mode de journal et les migrations présentes, les compteurs
agrégés de sources et alertes, et l’état des boucles réellement installées.
Un cycle terminé signifie que le callback est revenu, pas que toutes les
instances sont opérationnelles ; l’état des sauvegardes reste inconnu tant
que leur vérification ne fait pas partie de cette recette. Aucun chemin
de fichier, identifiant de source, secret, compte ou message fournisseur
n’est publié. La vue ne contacte pas Arr au moment de la lecture.
Le contrôle public de vivacité n'expose pas ces données ; aucun nouveau
scope OAuth global n'est accordé par ce parcours.

### Accès MCP séparé à la supervision globale et statistiques

Dans le parcours OAuth privé actif uniquement, le scope
`library:read supervision:read` demande une confirmation distincte
de l'administrateur MFA et reste lié à la session Web d'origine, au client
OAuth et au jeton exact. Il n'est jamais implicite dans la lecture de
bibliothèque, incompatible avec les scopes d'écriture. La vérification
du jeton, du consentement et des droits de la session est refaite avant
et après la consultation. Les outils `get_system_health`,
`get_arrpilot_health` et `get_supervision_report` exposent uniquement
les agrégats globaux déjà disponibles localement. Un scope de bibliothèque
seul ne voit pas ces outils.

`get_mcp_statistics` et le panneau Web administrateur consultent
les agrégats UTC quotidiens des callbacks d'outils réellement exécutés :
nombre d'appels et d'erreurs de callback, min/max/moyenne de latence,
groupes par outil enregistré, compte et client OAuth vérifiés (sinon
« unknown »). Aucun contenu de conversation, paramètre, résultat, jeton,
message d'erreur ou URL n'est conservé. Les refus avant le callback ne
sont pas comptés, et les absences de données ne sont pas assimilées à
un succès. Rétention 24 mois, plafonds de protection en lignes et en
effectifs ; la télémétrie ne change jamais le résultat d'un outil.

### Métriques Prometheus locales (option opérateur)

Le point `GET /metrics` est désactivé par défaut. Il est disponible
dans cette recette privée locale avec les sources actives et
l'approbation opérateur existante. Le mode HTTPS dispose d'une
[option distincte](observability/README.md). Pour activer la recette locale, passer
`ARRPILOT_METRICS=1` et `ARRPILOT_METRICS_TOKEN_FILE` avec le chemin
absolu d'un fichier régulier privé (permissions 0600, sans lien symbolique).
Le fichier doit contenir un secret indépendant au format `mtr1_` suivi de
32 octets aléatoires encodés en base64url canonique, sans padding. Une fin
de ligne est admise. Ne jamais placer ce secret dans Git, une URL, une
configuration Grafana partagée ou les logs. Un fichier invalide empêche
le démarrage de cette option. Le point exige un seul en-tête
`Authorization: Bearer …` et refuse les intermédiaires non locaux ; une
session Web ou un jeton OAuth ne le remplace pas.

Exemple de configuration Prometheus, si le collecteur s'exécute dans le
même espace réseau local (adapter le port à la recette réelle et monter
le même secret en lecture seule) :

```yaml
scrape_configs:
  - job_name: arrpilot-local
    metrics_path: /metrics
    scrape_interval: 60s
    authorization:
      type: Bearer
      credentials_file: /run/secrets/arrpilot_metrics
    static_configs:
      - targets: ["127.0.0.1:8080"]
```

Ne pas publier le point sur Internet ni ouvrir un port pour cette
intégration. Grafana peut utiliser cette source Prometheus : exemples de
requêtes `arrpilot_sources{state="unknown"}`,
`arrpilot_health_alerts_open` et `arrpilot_mcp_callback_errors_today`.
Tous les labels sont bornés et fixes, sans identifiant de source, de
compte ou de client. Les compteurs quotidiens UTC sont des jauges qui
peuvent revenir à zéro à minuit ; ne pas en calculer un taux de compteur
monotone. Une durée non observée est omise plutôt que mise à zéro.
L'heure de fin d'un callback ne vaut pas preuve de disponibilité native.
Aucun appel à Sonarr/Radarr n'est provoqué par le scrape.

### Sauvegarde quotidienne SQLite à chaud (option locale)

Le parcours privé local permet d'activer une sauvegarde scellée
indépendamment du collecteur Arr. Rien n'est exécuté par défaut. L'opérateur
choisit quatre emplacements **privés**, absolus et canoniques, distincts
de la base, les uns des autres et de ses archives manuelles :

- `ARRPILOT_LIVE_BACKUP=1` dans le mode privé actif avec approbation ;
- `ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR` : répertoire dédié, 0700, idéalement
  sur un volume séparé ;
- `ARRPILOT_LIVE_BACKUP_SCRATCH_DIR` : répertoire privé 0700 sur tmpfs
  (aucun repli vers du stockage persistant pour le clair) ;
- `ARRPILOT_LIVE_BACKUP_JOURNAL_FILE` : fichier SQLite distinct dans un
  autre répertoire privé 0700, créé 0600 si absent ;
- `ARRPILOT_LIVE_BACKUP_KEY_FILE` : fichier régulier privé avec 64
  caractères hexadécimaux minuscules, clé d'archive indépendante de la clé
  d'installation. Conserver les clés requises séparément en lieu sûr.

Le paramétrage invalide ne démarre pas la recette, et aucune destination
ni clé n'est acceptée via HTTP/MCP. Le cycle sérialisé consulte le
fuseau enregistré de l'installation ; au plus une archive quotidienne
après 03 h locale, trois tentatives au maximum. L'intention est durable
avant publication. Un redémarrage peut reprendre une archive déjà
publiée mais non confirmée seulement après authentification et contrôle
des clés nécessaires. La copie utilise l'API native de backup SQLite,
cohérente avec les commits WAL ; elle ne relit pas une simple copie de
fichier ouvert. Une voie de lecture dédiée conserve le verrou de
maintenance serveur pendant le snapshot et laisse les opérations
ordinaires admises ; l'arrêt attend le backup.

La rétention par défaut garde 7 jours, 4 semaines et 6 mois calendaires
(`ARRPILOT_LIVE_BACKUP_KEEP_DAILY` 1–30,
`ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY` 1–12,
`ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY` 1–12). Elle ne s'applique qu'aux
archives vérifiées créées par ce journal, dont l'identité et l'empreinte
de métadonnées n'ont pas changé ; la dernière vérifiée est protégée.
Une archive manuelle, inconnue, modifiée ou occupée n'est jamais
supprimée. Le répertoire est borné et un manque de capacité provoque
un échec explicite, pas la suppression d'archives étrangères.

L'administration Web MFA et `get_backup_status` (scope distinct
`supervision:read`) affichent la date de dernière vérification
réussie, la preuve actuelle de présence/identité, l'échec ou le retard
de plus de 48 heures. Ces valeurs n'exposent ni chemins, ni noms
d'archives, ni clé ni contenu ; la présence d'un fichier seule
n'est pas une preuve de réussite. Prometheus local peut exploiter
`arrpilot_backup_last_success_timestamp_seconds`,
`arrpilot_backup_archive_verified` et `arrpilot_backup_overdue`.
Une archive modifiée après vérification est signalée comme telle. Au
redémarrage, la dernière archive est authentifiée avec les clés courantes ;
un échec reste signalé jusqu’à une nouvelle vérification réussie.
Ne pas confondre dernier succès historique et preuve actuelle.
Recette de restauration hors ligne toujours obligatoire avant production ;
aucune restauration automatique ou MCP. Ne pas monter ces volumes
sur la recette Arr personnelle sans décision explicite de l'opérateur.

### Versions observées et mises à jour Arr

Le collecteur indépendant conserve la version effectivement reçue du
`GET /api/v3/system/status` (produit attendu, version numérique bornée,
branche configurée parmi les valeurs connues). La version du dernier
test d'activation reste distincte. Un écart rend l'activation
incompatible pour ses opérations ; aucune reconfiguration ni mise à jour
automatique. La version réellement observée devient ancienne si le
dernier contrôle de santé n'est plus celui associé à cette observation
ou si elle dépasse deux minutes. Le collecteur de santé observe le statut
à sa cadence existante et conserve la dernière preuve de chaque heure
UTC, au plus 366 jours. Les changements entre deux observations horaires
ne sont pas reconstruits. L'historique consultable montre les 30 derniers
changements retenus, avec troncature explicite.

`get_service_versions`, `get_available_updates` et
`get_version_compatibility` consultent l'état déjà conservé pour une
instance actuellement autorisée, comme la section « Versions et mises à
jour » du Web. Ils ne contactent pas Arr. La référence de lecture
épinglée est Sonarr 4.0.20.3014 / Radarr 7.0.3.10918 ; une correspondance
n'est pas une garantie de toutes les fonctionnalités. Les autres versions
restent non testées par cette matrice. Une version différente de celle
approuvée à l'activation est explicitement signalée ; aucune capacité
non établie n'est utilisée.

Les mises à jour sont **désactivées par défaut**. L'opérateur peut activer
`ARRPILOT_VERSION_UPDATES=1` avec le collecteur privé actif et épinglé
`ARRPILOT_HEALTH_MONITOR=1` : c'est un GET natif borné `/api/v3/update`
sur une version de référence exacte déjà approuvée. Ce point Arr peut
interroger son fournisseur de versions ; ArrPilot n'effectue pas de
requête Internet directe. Un seul contrôle réellement tenté au plus par
24 heures pour cette activation est conservé, y compris un échec.
Un résultat vide, refusé, mal formé, d'une autre branche, obsolète ou
contradictoire est inconnu, jamais « à jour ». Une candidate doit être
uniquement celle déclarée dernière, installable et strictement supérieure
à la version observée, sur la branche configurée exacte ; une bêta ne
sera pas proposée à une branche stable. Les dates de contrôle et
d'observation sont distinctes, et les candidats périmés sont masqués.
Les liens fixes vers les pages officielles de releases Sonarr/Radarr ne
proviennent pas de la réponse native ; la présence de notes pour une
candidate particulière n'est pas affirmée. Aucun URL de téléchargement,
fichier, hash, notes brutes, identifiant de compte ou chemin n'est
persisté ou transmis ; aucune commande de mise à jour, redémarrage ou
installation n'est exposée.

Le contrat de l'update GET est contrôlé à partir des sources épinglées
officielles [Sonarr UpdateController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Update/UpdateController.cs)
et [Radarr UpdateController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Update/UpdateController.cs)
(déclarations latest/installable/installed) ; la branche configurée
provient de leur SystemController au même tag. La compatibilité native
isolée observe le statut réel ; les réponses de mise à jour sont
testées sur fixtures sans accès au fournisseur amont. L'absence de
preuve reste affichée comme telle.

### Centre interne de notifications et résumés à la demande

Les transitions réellement observées des alertes de santé et les nouvelles
versions signalées alimentent des événements normalisés et durables ; une
alerte répétée ne recrée pas d'événement. Les notifications de sauvegarde
globale distinguent échec, retard et preuve absente/modifiée, et ne déclarent
un rétablissement que lorsque la preuve appropriée revient. Une absence de
preuve ne constitue pas un rétablissement. Les événements sont bornés et
retirés après 366 jours ; la saturation ne déclenche ni envoi ni donnée
inventée. Aucun contenu de conversation, chemin, URL, clé, email ni message brut n'est conservé dans les événements normalisés de santé et de versions. Les détails calendrier privés suivent les règles décrites ci-dessous.

Le Web privé affiche les notifications de la source, leur compteur non lu,
les résumés du jour et de la semaine (calendrier du fuseau de l'installation,
semaine débutant lundi). Le marquage lu et les modes personnels distincts
santé/versions (individuel, résumé quotidien, hebdomadaire, aucun) utilisent
la session MFA actuelle, le compte exact et son droit courant sur la
source. Les valeurs sont persistées ; l'opération ne modifie aucun service
Arr. Par défaut, les administrateurs voient les événements, les autres
rôles ne les voient qu'après activation de leur préférence ; retirer un
droit ou remplacer une activation rend immédiatement ses anciens
événements non consultables.

Le MCP de lecture autorisée par source fournit `get_notifications` (les
30 premiers événements de la période demandée et compteur), `get_daily_digest`,
`get_weekly_digest` et `get_notification_preferences`. Les résultats
proviennent uniquement des observations conservées, les résumés sont à la
demande et bornés à 100 événements, et aucun envoi ni changement de
préférence n'est autorisé par le simple scope de lecture. La supervision
administrateur MFA globale peut lire les événements système via
`get_supervision_notifications` avec le scope global séparé. Aucun
identifiant de compte ni événement d'une source non autorisée n'est
diffusé.

Dans **Centre de notifications**, sélectionnez explicitement 1 à 16 sources
actives et une période glissante de 1, 7, 30 ou 365 jours. La lecture prend
un instantané SQLite unique des notifications internes visibles par source
et des avis de vos propres objectifs dont toutes les sources sont incluses
et encore autorisées. Les compteurs non lus par source respectent la
période choisie ; les avis d’objectif ont leur propre rétention de 366 jours
et leurs compteurs distincts. La liste chronologique est limitée aux 20
événements les plus récents, avec indication de troncature ; les détails
et pages plus anciennes restent dans les vues par source et des objectifs.
Une source inaccessible refuse l’ensemble de la lecture plutôt que de
faire passer un résultat partiel pour une liste vide. Le marquage d’un avis
utilise exclusivement l’action existante de sa catégorie. Aucun événement
système ou de sécurité, aucune livraison externe ni mutation Arr.

Le même aperçu est disponible via `get_notification_overview` (scopes
`library:read` et `preferences:read` ; consentement actuel pour chaque source),
avec `{sources:[...], days:7}`, et retourne des compteurs distincts ainsi que
les éléments discriminés `source` et `goal`. Cet outil est en lecture seule.
Les autres vues et leurs propres mécanismes de marquage restent disponibles.

### Première alerte du centre sécurité

Le garde des tentatives de connexion signale uniquement le franchissement
réel du seuil de vérifications refusées du mot de passe ou du second
facteur (cinq par défaut, pas les réservations concurrentes ni les
requêtes ensuite bloquées). Les preuves sont dédupliquées par facteur et
quart d'heure UTC, avec volume et rétention bornés. Aucun compte, email,
IP, code, secret ou cause brute ne quitte le limiteur. Un échec de
l'enregistrement de télémétrie ne transforme jamais le refus générique
en succès. Les alertes apparaissent uniquement dans la supervision
administrateur MFA Web/MCP globale, sans filtre utilisateur par source ;
elles sont conservées dans une table interne séparée et ne peuvent pas
être transmises par une ancienne route SMTP/webhook. Elles signalent
une limitation observée, pas l'identité ni la malveillance d'un acteur.
Les confirmations MFA réussies et les activations/retraits de droits Arr
produisent une preuve personnelle dans la même transaction que le changement.
Le propriétaire (session locale MFA encore valide) voit les 30 derniers
événements conservés sur 30 jours dans « Sécurité de mon compte », en français
ou anglais. Ni un autre utilisateur ni la supervision administrative globale
ne peut les consulter ; il ne s'agit pas de données exportables par une
route SMTP/webhook ou par consentement de lecture MCP. Aucun identifiant Arr,
email, IP, secret ou empreinte de jeton n'est projeté. 256 événements au plus
par compte et 20 000 en tout, rétention 366 jours, sans retour sur l'historique
antérieur à la migration. Les refus et répétitions ne produisent pas de faux
événements. La modification/réinitialisation de mot de passe n'est pas encore
proposée par ce runtime ; le client OAuth local n'émet pas de refresh token.
Les notifications correspondantes, les révocations massives et les autres
incidents explicites restent à compléter avec leur preuve effective.

### Notifications calendrier à partir d'observations natives

Le collecteur indépendant `ARRPILOT_CALENDAR_MONITOR=1` est **désactivé
par défaut**. Il exige le mode privé avec sources actives, la politique
d'admission IP/TLS existante, un administrateur MFA encore autorisé et la
version réellement observée correspondant à la référence native épinglée.
Il ne s'active pas par une consultation de calendrier ou une connexion
MCP. Aucun appel de mutation ou de recherche de release n'est réalisé.

Toutes les cinq minutes, par source épinglée (16 sources maximum, quatre
collectes parallèles), deux requêtes GET bornées observent une fenêtre
proche (J-7 à J+23 UTC) et une fenêtre lointaine rotative de 29 jours
maximum. Les douze créneaux lointains couvrent le reste de l'horizon initial
365 jours si toutes les lectures réussissent. Une réservation SQLite
durable par source/activation/créneau empêche le rejeu après redémarrage.
Le Web/MCP distinguent la dernière fenêtre proche et la dernière page
lointaine réellement observées, anciennes, partielles ou indisponibles ;
elles ne représentent pas une preuve de couverture exhaustive. Les dates
sont UTC pour les épisodes et calendaires (sans conversion locale) pour
les sorties Radarr.

Les champs sont contrôlés dans les versions officielles épinglées
[Sonarr CalendarController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Calendar/CalendarController.cs),
[EpisodeResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Episodes/EpisodeResource.cs),
[Radarr CalendarController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Calendar/CalendarController.cs)
et [MovieResource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Movies/MovieResource.cs).
La projection exige une identité locale exacte, refuse un doublon ambigu,
conserve distinctement les dates cinéma/numérique/physique et l'heure
d'antenne, et ne considère un fichier présent que si le booléen natif et
l'identifiant de fichier concordent. La première observation établit un
état de référence silencieux. Un nouvel événement signifie un changement
de date déclarée entre deux observations, une nouvelle date numérique
déclarée, un fichier réellement signalé présent après absence explicite,
ou une finale nouvellement déclarée par Sonarr. Une réapparition sans
preuve ne constitue pas un changement ; une absence de ligne, un résultat
malformé ou un jour passé ne signifie ni suppression, ni diffusion,
ni disponibilité commerciale. Aucune saison complète ou nouvelle saison
n'est déduite d'une fenêtre partielle. Les fichiers d'anciens contenus
hors fenêtres, la preuve de diffusion réelle, les nouvelles saisons,
la saison complète et l'expiration de règles restent des travaux distincts.

L'historique interne conserve le libellé et les identifiants natifs
strictement nécessaires, liés à la source et à son activation exacte,
avec rétention de 366 jours. La maintenance SQLite s’exécute au démarrage
et chaque minute même lorsque les collecteurs et la diffusion sont
désactivés ; elle ne sollicite aucune instance Arr, ne crée aucune
notification et ne réalise aucune écriture si rien n’est expiré. Les
curseurs des anciennes activations sont retirés sans effacer l’historique
récemment observé ; le curseur actif reste protégé contre le rejeu.
Le filtre de droit est vérifié à la
consultation et au marquage : une révocation ou une nouvelle activation
ne divulgue pas l'historique de l'ancienne. `get_notifications` inclut les
événements calendrier et `get_calendar_changes` présente les changements
de dates observés (30 premiers dans la période, selon la préférence
interne). Les préférences par code et canal sont consultables via MCP ;
leur modification nécessite la session MFA Web et le droit actuel.
Les modes santé/versions existants ne sont pas modifiés. Le mode
calendrier du centre est configurable ; un événement peut hériter de
ce mode ou le surcharger. **SMTP et webhook sont toujours désactivés
par défaut pour chaque code**, même si une ancienne route est déjà
approuvée. Le choix explicite d'un mode ne diffuse pas d'historique
antérieur. La route et le droit sont revérifiés avant départ ; le wire
payload ne contient que le code et l'horodatage normalisés, sans titre,
identifiant média, date ou source. La restauration suspend les préférences
externes et les réservations de collecte interrompues.

Les tests SQLite et TLS locaux et les fixtures vérifient ces transitions,
les migrations préservant les anciennes notifications et leurs liens
de livraison, la déduplication et la révocation. Le harnais natif isolé
prévoit deux GET calendrier bornés pour chacun des deux services et
vérifie l'absence de nouvelle commande POST et de notification au premier
passage ; son exécution CI native reste à confirmer.

### Diffusion externe optionnelle : SMTP et webhook, digests planifiés

La diffusion externe est **désactivée par défaut**. Elle ne s'active ni
par la connexion MCP, ni par une préférence de notification, ni par le
simple démarrage du conteneur. L'opérateur local peut sélectionner le mode
privé avec sources actives et politique d'admission, ajouter
`ARRPILOT_NOTIFICATION_DELIVERY=1` et définir
`ARRPILOT_NOTIFICATION_DELIVERY_FILE` sur un fichier JSON monté en lecture
seule, chemin absolu, fichier régulier privé (0600 ou 0400), sans lien
symbolique ou lien physique multiple. Le mode privé exige la clé
d'installation privée habituelle. Le fichier est limité à 64 Kio et 16
routes ; JSON inconnu ou invalide suspend la diffusion. Voici une pure
illustration (identifiants, IP, adresse et domaine fictifs à remplacer par
les valeurs approuvées de l'installation ; pas de secret dans l'exemple) :

```json
{
  "version": 1,
  "routes": [
    {
      "id": "bbb00000-1000-4000-8000-000000000001",
      "actorId": "fixture-account",
      "source": null,
      "channel": "smtp",
      "mode": "daily",
      "timeZone": "Europe/Paris",
      "hour": 9,
      "host": "smtp.example.invalid",
      "address": "10.10.10.10",
      "port": 465,
      "from": "arrpilot@example.invalid",
      "to": "admin@example.invalid"
    }
  ]
}
```

`source` est l'identifiant local exact d'une source Arr (ou `null` pour
les événements système, uniquement administrateur). Une route SMTP vise
l'identité e-mail normalisée du compte destinataire. Une route webhook
utilise `channel: "webhook"`, `path: "/events"`, `credentialEnvelope`,
sans champs `from`/`to`. L'adresse IP épinglée et le nom TLS sont tous
deux obligatoires. Le connecteur ne résout pas le DNS, ne suit pas les
redirections, n'accepte pas les adresses de métadonnées, link-local,
loopback ou réseaux réservés. Une IP privée RFC1918/ULA explicitement
choisie est permise ; la politique Arr n'autorise jamais implicitement
une destination de notification.

Pour SMTP avec authentification, ou pour tout webhook, générer
`credentialEnvelope` au terminal privé de l'installation avec :

```sh
node apps/server/dist/local-admin.js notification-seal
```

Indiquer l'UUID de la route et le compte destinataire, puis le canal. Le
terminal sans écho saisit soit identifiant/mot de passe SMTP, soit clé
HMAC aléatoire de 32 octets encodée en 64 caractères hexadécimaux. Seul
le ciphertext lié exactement à ce compte, cette route et ce canal sort
du terminal. Pas de secret en argument, dans le JSON en clair, dans la
base ou dans les journaux. SMTP prend en charge TLS implicite, AUTH PLAIN
sur TLS si une enveloppe est fournie ; pas de SMTP sans TLS ni de STARTTLS
dans cette implémentation.

Dans la supervision Web privée, l'administrateur MFA courant examine
le compte, la source, la destination, le mode et l'empreinte exacte de
la configuration, coche l'accord et approuve la route. La modification
du fichier, du destinataire, de la préférence ou de l'activation Arr
impose une nouvelle vérification ; on peut désactiver la route sans
supprimer l'historique. Une route ne remplace pas un droit de lecture.
Les modes `individual`, `daily`, `weekly` de la source doivent correspondre
à la préférence de la catégorie d'événement ; le mode `none` ne diffuse
rien. Les routes système ont leur mode propre. Une approbation ne
rediffuse pas les événements antérieurs. Aucun agent MCP ne peut établir
ou approuver cette route par un simple scope de lecture.

Le travailleur local vérifie chaque minute le dernier jour terminé ou la
dernière semaine terminée (lundi à l'heure locale choisie), avec gestion
des passages heure d'été/hiver, sans rattrapage de tous les anciens
digests. Une route/empreinte/période ou événement individuel ne crée
qu'une livraison durable ; maximum 100 événements par digest, 4
tentatives par cycle, 3 tentatives au plus par livraison et délai maximum
de 7 jours. Le JSON webhook minimal est signé HMAC-SHA256 sur ses octets
exacts via `X-ArrPilot-Signature: sha256=<hex>`, avec
`Idempotency-Key` égal à l'UUID de livraison. Les identifiants compte et
source, chemins privés, réponses brutes et données médias ne sortent pas.
Un SMTP 250 après DATA ou HTTP 2xx indique l'acceptation par le transport,
pas la réception finale. Une réponse ambiguë, une interruption après
admission ou un arrêt durant l'envoi ne permet pas de rejouer
automatiquement. Les refus certains peuvent être retentés de façon
bornée. La restauration d'une sauvegarde désactive les routes et met
en quarantaine toutes les livraisons non terminées ; aucune diffusion
automatique au redémarrage d'une copie restaurée.

Une route déjà approuvée propose séparément une case de confirmation et
un bouton « Mettre le test en file ». L'envoi n'est pas automatique à
l'approbation. Le test unique est un message synthétique explicite
`delivery-test` (objet SMTP « ArrPilot delivery test »), sans incident ni
donnée Arr, et ne crée pas de faux événement interne. Son reçu est conservé
dans la file, visible dans la revue de la route ; un test par dix minutes
au maximum et expiration après dix minutes ; aucun nouvel essai
automatique sur un échec. La réception éventuelle reste distincte de
l'acceptation du transport. Si le fichier de destinations est invalide,
la diffusion optionnelle reste suspendue, y compris au démarrage, sans
bloquer le centre interne ; la configuration sera relue au prochain cycle.

Les tests utilisent une base SQLite isolée et des services TLS SMTP/HTTPS
de boucle locale avec certificat temporaire, pour vérifier l'enveloppe,
la signature, la réponse d'acceptation, la perte de connexion, la
révocation et l'absence de redirection. Aucun message réel ni webhook
externe n'est envoyé. Le harnais `tests/docker/mailpit-notification-smoke.sh`
ajoute dans les jobs Docker AMD64/ARM64 une vérification concrète avec
[Mailpit v1.35.1, image officielle épinglée](https://github.com/axllent/mailpit/pkgs/container/mailpit),
[configuration TLS implicite et destinataire limité](https://mailpit.axllent.org/docs/configuration/runtime-options/)
et [API de lecture du seul courrier capturé](https://mailpit.axllent.org/docs/api-v1/).
Il crée un réseau Docker interne neuf, sans port publié, sans relay ni
forwarder, et un certificat éphémère. Le conteneur runtime n'obtient que
le certificat public ; le test vérifie l'identité TLS, l'authentification,
le refus d'un destinataire fictif non autorisé, l'annulation avant envoi,
et exactement un message synthétique capturé au destinataire fictif
autorisé, sans secret. La preuve réelle de ce harnais Docker reste à
exécuter en CI ; la validation locale porte uniquement sur les fixtures
TLS/SQLite et la syntaxe du harnais.

### Collections connues de Radarr : lecture locale et sélection

Sur une source Radarr active et compatible (version épinglée 7.0.3.10918),
le Web peut demander la liste des collections connues puis choisir une
collection par son identifiant **TMDB de collection**, distinct de
l'identifiant natif et des identifiants TMDB de ses films. Le MCP local
propose `read_local_radarr_collections` avec `library:read` et consentement
courant sur la source exacte, en mode `known` ou `tmdb`. Le serveur relit
le statut de la version et effectue un GET TLS borné sur `collection` ou
`collection?tmdbId=…`. Aucun droit de recherche ou d'écriture n'est
nécessaire. Ce parcours n'est pas activé dans le proxy de recette.

La réponse distingue la collection connue, l'identité non rapportée,
l'observation indisponible et la version incompatible. Les limites
sont explicites : 1 Mio, 100 collections, 200 films par collection et
2 000 films observés au total ; un dépassement ou des identités
contradictoires ne deviennent pas un catalogue vide.

Le statut d'inscription, l'exclusion, l'état de sortie, la surveillance
et la recherche après ajout sont ceux rapportés par Radarr. L'inscription
n'est pas une preuve de fichier, et la liste connue ne démontre ni
l'exhaustivité externe ni l'absence globale d'une collection. Les chemins,
images, URL, profils et données natives non nécessaires ne sont pas
exposés. Le Web permet de transférer l'identité d'un film non inscrit,
non exclu, vers le formulaire de préparation d'ajout existant : aucune
requête d'ajout ou de recherche n'est lancée implicitement.

Ce lot ne crée pas de collection inconnue, ne rafraîchit pas de métadonnées,
ne modifie pas la surveillance d'une collection et ne lance pas un lot
de films. Ces opérations exigent des qualifications et confirmations
distinctes. La recette binaire utilise exclusivement une bibliothèque
SQLite fictive dans l'espace réseau loopback, avec un film inscrit et
une métadonnée future non inscrite.

### Ajout groupé explicite de films Radarr

Un lot porte sur 2 à 50 identités (source active précise et TMDB exact)
avec profil, dossier, tags, disponibilité et mode d'ajout explicitement
choisis par film. La reprise d'une même identité sur une autre source
doit être explicite. Le transport JSON du plan est borné à 12 ko.
Dans le Web, après une prévisualisation individuelle, le bouton d'ajout
à la sélection groupée conserve les réglages choisis sans aucune écriture.
Le MCP local propose `review_movie_addition_batch`, `add_movies`
et `get_movie_addition_batch_receipts`, uniquement sous la combinaison
`library:read media:search media:add` et consentement courant pour
chaque source. Le proxy de recette ne propose pas ces opérations.

La revue relit les droits, la version et les preuves de chaque film :
prêt, inscription existante rapportée, refus ou fin non tentée.
Seuls les films prêts peuvent être ajoutés après confirmation distincte
du lot exact (référence aléatoire et empreinte du plan ordonné).
Les preuves d'enfant sont conservées séparément des confirmations
individuelles ; une identité d'enfant ne permet jamais d'exécuter
`add_movie` sans revue individuelle. Modifier la sélection impose une
nouvelle revue. L'annulation Web invalide la revue côté serveur.

Chaque enfant utilise le journal SQLite durable d'ajout de film,
son identité de désambiguïsation dérivée du lot, et une nouvelle
vérification de la liaison active, des droits, des doublons et des
réglages avant émission. Les résultats restent indépendants, sans
transaction inter-instance. Une incertitude sur une émission arrête
le reste du lot. Les délais bornés peuvent aussi laisser des entrées
non tentées ; aucun lot n'est automatiquement repris ou réémis.

La revue du lot est éphémère. Le Web fournit une référence de
récupération contenant le plan explicite et l'identité du lot ;
le MCP doit retenir ces deux éléments avant confirmation.
En cas de réponse perdue ou de redémarrage, la relecture retrouve
uniquement les reçus durables visibles de chaque enfant, sans
écriture ni reprise automatique. Un reçu invisible ne prouve ni
absence ni échec. La réconciliation positive d'un enfant inconnu
utilise le parcours individuel existant, sans réémission.

### Qualification du changement exact de surveillance Radarr

Pour Radarr 7.0.3.10918, la nouvelle capacité interne de qualification
utilise exclusivement `PUT /api/v3/movie/editor` avec un seul identifiant
natif, le drapeau `monitored` et `moveFiles: false`. Elle ne soumet ni
profil, ni chemin, ni tags, ni commande de recherche. Une réponse 200 du
serveur ne remplace jamais la relecture exacte du film par son TMDB et son
identifiant natif : la preuve compare le drapeau et l'empreinte des
réglages (profil, disponibilité, chemins, tags), sans exposer les chemins.
La [qualification native isolée](https://github.com/valcriss/ArrPilot/actions/runs/51457937982/job/159015624160)
confirme les deux sens de modification et l'absence de changement sur
l'autre film du jeu de données. Le grant par source active, indépendant
de l'ajout, est lié à une session MFA, une activation et une époque.

Dans le Web, autoriser séparément la surveillance des films Radarr,
inspecter le couple identifiant natif/TMDB et choisir le drapeau cible.
Vérifier l'avant/après puis confirmer la revue à usage unique (deux
minutes). Aucun changement ne part si le drapeau demandé est déjà actif.
Activer la surveillance peut déclencher une acquisition automatique
ultérieure par Radarr ; ArrPilot ne demande aucune recherche immédiate.

Le MCP local utilise exclusivement **`library:read movie:monitor`**,
avec consentement Web MFA, choix de sources Radarr et case dédiée.
Ce consentement ne donne ni recherche de métadonnées ni ajout de film,
ni surveillance Sonarr, ni téléchargement. Outils :

- `inspect_movie_monitoring` : lecture exacte `source`, `nativeMovieId` et `tmdbId` ;
- `review_movie_monitoring` : mêmes identifiants et `monitored` cible, sans écriture ;
- `set_movie_monitoring` : `source`, `proof` inchangée et `confirmedByUser: true` seulement après confirmation explicite ;
- `get_movie_monitoring_receipt` : relecture du reçu par `source` et `operationId`, sans appel natif ;
- `reconcile_movie_monitoring_receipt` : observation indépendante du reçu rapporté ou incertain, sans réémission.

Le journal SQLite réserve puis admet une seule tentative après relecture
fraîche. Un 200 est rapporté, pas observé : une nouvelle lecture exacte
concordante peut confirmer l'état, pas la causalité du changement ou la
présence physique du fichier. Une issue incertaine bloque une action
conflictuelle ; ne pas rejouer le PUT. La révocation du grant, le changement
de révision ou d'époque invalident le consentement MCP. La lecture et
réconciliation propriétaire Web restent possibles si la session et la
source en lecture l'autorisent.

Le suivi natif d'une collection n'est pas une règle « futurs films
uniquement ». Le contrôleur Radarr épinglé
[CollectionController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Collections/CollectionController.cs)
programme un rafraîchissement lors de la mise à jour groupée ; le
[RefreshCollectionService](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Movies/RefreshCollectionService.cs)
inscrit aussi les films connus éligibles encore absents, hors exclusions,
et peut demander leur recherche selon `SearchOnAdd`. Cette fonction
native ne sera pas substituée à une demande de suivi futur uniquement.
La sélection explicite des membres connus reste un ajout groupé distinct ;
une éventuelle autorisation plus large doit en montrer tous les effets.

### Historique réel et annulation de la surveillance d’un film

La source Radarr active en lecture permet au propriétaire de consulter ses
propres intentions effectivement enregistrées, avec les états avant/après,
le canal, la date et les transitions du journal, sans appel natif ni accès
aux chemins. Les opérations d’autres comptes ne sont jamais affichées.
Dans le Web, ouvrir le panneau de surveillance d'un film puis **Lire
l’historique de surveillance des films**. Une action observée peut proposer
une revue d'annulation, mais seule la nouvelle revue confirme l'éligibilité.

La fenêtre est de 30 jours à partir de la création de l'intention originale ;
une nouvelle décision locale sur la même identité (même d’un autre compte
ou refusée avant émission), une autorisation révoquée/réactivée, une révision
changée ou une observation native discordante bloquent l'inverse. ArrPilot
compare à nouveau le drapeau et l'empreinte des réglages, vérifie le journal
à la réservation puis à l'admission. La confirmation explicite crée une
nouvelle intention liée au reçu original, jamais un effacement d'historique.
Une annulation ne peut annuler un téléchargement déjà initié ni prouver
qu'un changement natif antérieur est imputable à ArrPilot.

MCP : avec le consentement exact `library:read movie:monitor`, appeler
`get_movie_monitoring_history` avec `source`, `limit` (1–50) et `before:null`
pour la première page ; reprendre le curseur `next` tel quel.
`prepare_movie_monitoring_undo` prend `source` et le `operationId` du reçu
original observé. Présenter cette revue d'inverse et obtenir la confirmation
distincte, puis `set_movie_monitoring` avec la **nouvelle** preuve et
`confirmedByUser: true`. Lire les reçus et, si nécessaire, les réconcilier
sans jamais rejouer une écriture ambiguë. La révocation du scope bloque le
MCP ; l'historique Web propriétaire reste accessible si l'accès en lecture
et la session restent valides.

### Historique réel et annulation de la surveillance des épisodes Sonarr

Dans la source Sonarr active, le propriétaire peut lire son historique
d'actions réelles, avec identités, positions sélectionnées, identifiants
des positions réellement modifiées, canal, date, événements et lien
éventuel à une intention originale. La lecture ne contacte pas Sonarr.
L'annulation est une **nouvelle action inverse** : seuls les épisodes
effectivement changés dans le reçu original sont proposés, même si
d'autres positions avaient été sélectionnées. Le changement de la
série, d'une saison, des fichiers déclarés ou d'un autre épisode dans
l'observation complète peut rendre l'inverse non vérifiable.

La fenêtre de 30 jours, le droit distinct, l'activation, la révision,
l'époque et l'absence de décision plus récente sur la série sont
revérifiés. Aucun changement de série global, de saison, de politique
future, ni recherche ou annulation de téléchargement n'est demandé.

Pour MCP, sous `library:read series:monitor` uniquement :
`get_episode_monitoring_history` reçoit `source`, `limit` (1–50),
`before:null` au départ, puis le curseur `next` tel quel.
`prepare_episode_monitoring_undo` reçoit `source` et le
`operationId` d'un reçu observé. Montrer la revue de l'inverse,
obtenir une nouvelle confirmation, puis appeler
`undo_episode_monitoring` avec `source`, la nouvelle preuve et
`confirmedByUser: true`. Une preuve d'inverse ne peut pas être
utilisée par `set_episode_monitoring`. Après réponse perdue, relire
le reçu et réconcilier sans réémettre.

### Surveillance groupée de films Radarr

Depuis le panneau de surveillance d'un film existant, lire les deux
identifiants (natif et TMDB), choisir le drapeau souhaité puis **Ajouter à la
sélection groupée de surveillance**. Jusqu'à 100 films, éventuellement
issus de plusieurs sources Radarr autorisées. Le lot ne permet ni ajout de
film ni suivi de collection et refuse les doublons d'identité sur une
même source. La revue relit les droits et chaque état ; elle récapitule
les changements avant/après, les éléments déjà configurés et les exclusions.
Une confirmation unique porte sur le plan ordonné exact. Une sélection
modifiée ou expirée impose une nouvelle revue.

Chaque film prêt possède une intention durable distincte ; une réponse
rapportée mais non vérifiée ou inconnue arrête les suivantes. Les refus
avant émission et les films déjà configurés sont indépendants. Aucun
déplacement, suppression, recherche explicite ou téléchargement vérifié.
Activer la surveillance peut permettre une acquisition automatique
ultérieure par Radarr. Un délai borné peut laisser une fin de lot non
tentée. Le lot parent est éphémère, mais ses reçus restent lisibles après
redémarrage via la référence de récupération (plan + batchRef) ; une
absence de reçu visible n'établit ni échec ni absence d'action. Ne jamais
réémettre un lot ambigu. Réconcilier individuellement les reçus incertains.

Le MCP utilise le consentement exact `library:read movie:monitor` et
expose `review_movie_monitoring_batch` (plan `items` : source,
nativeMovieId, tmdbId, monitored), `set_movie_monitoring_batch` (batchRef,
planDigest et `confirmedByUser: true` après validation),
`get_movie_monitoring_batch_receipts` (batchRef et plan original),
`cancel_movie_monitoring_batch_review` (batchRef et planDigest d'une
revue non confirmée). Les preuves enfants ne sont pas exécutables par
la commande singleton ; chaque autorisation de source est revérifiée.

### Surveillance groupée d'épisodes Sonarr / Sonarr episode monitoring batch

Depuis le panneau **Modifier la surveillance des épisodes Sonarr**, lire une
série existante, choisir le mode additif ou retrait et les positions exactes,
puis **Ajouter les épisodes à la sélection groupée**. Une seule entrée par
série/identité native et TVDB dans chaque source ; jusqu'à 100 épisodes au
total, sur plusieurs séries et sources autorisées. Les épisodes S00 exigent
l'autorisation explicite. Le récapitulatif compte les épisodes par source et
montre les drapeaux configurés avant/après, les fichiers déclarés, les séries
non surveillées globalement (suivi effectif inactif), et les exclusions. La
revue n'effectue aucune écriture. Une seule confirmation couvre le plan
ordonné exact, non modifié, avant son expiration.

Each selected series has its own durable exact episode operation. An
already-configured series is rechecked; a denied series is independent.
Reported-but-unobserved or unknown outcomes stop the rest of the batch;
a bounded deadline may leave later items unattempted. No series activation,
season or future-policy changes, explicit search or download cancellation.
Configured monitoring can permit a later automatic acquisition. Only changed
positions are written (not every selected episode). The ephemeral group
cannot be retried after restart. Keep the original plan and `batchRef` for
receipt recovery. Not visible establishes neither absence nor failure.
Reconcile each ambiguous receipt by independent observation without a retry.

MCP scope: `library:read series:monitor` uniquement / only. Tools:

- `review_episode_monitoring_batch`: `items` entries with `source`, `seriesId`,
  `tvdbId`, `operation` (`add-only` or `remove-only`), `includeSpecials`, and
  `positions` (`seasonNumber`, `episodeNumber`).
- `set_episode_monitoring_batch`: `batchRef`, `planDigest`, and
  `confirmedByUser: true` after displaying the full review and receiving
  confirmation.
- `get_episode_monitoring_batch_receipts`: `batchRef` and unchanged original
  `plan`; use `reconcile_episode_monitoring_receipt` for an ambiguous child.
- `cancel_episode_monitoring_batch_review`: `batchRef`, `planDigest` of the
  unconfirmed review, never an undo of a durable write.

Le droit par source et le consentement courant sont revérifiés. Une preuve
enfant ne fonctionne pas avec les commandes de surveillance singleton ou
annulation inverse. Neither film nor whole-series monitoring is included.

### Politique de suivi global et des futures saisons Sonarr / series policy

La politique est indépendante de la surveillance précise des épisodes. Sur
une source Sonarr active et compatible, ouvrir **Vérifier l’autorisation de
politique de suivi**, puis confirmer le droit séparé. Ce droit ne modifie
aucune série. Dans **Politique de suivi de la série**, renseigner l'identifiant
Sonarr natif et l'identifiant TVDB, lire l'état, choisir une seule modification :

- suivi global actif/inactif (`{kind: "series", monitored: true/false}`) ;
- suivi des futures saisons (`{kind: "future-seasons", monitorNewItems:
"all"/"none"}`).

La revue affiche les drapeaux et les nombres d'épisodes configurés et effectifs
avant/après. Désactiver le suivi global n'efface pas les drapeaux individuels.
Modifier la politique des futures saisons ne réactive pas la série. Aucun
drapeau de saison existante, épisode, fichier, profil, dossier ou tag n'est
changé par l'opération et aucune recherche explicite n'est déclenchée ; la
surveillance peut permettre à Sonarr de télécharger ultérieurement du contenu.

MCP scope: **`library:read series:policy`** only, never combined with
`series:monitor`, `movie:monitor`, search, registration or other write scopes.
The local consent explicitly selects the approved source and its current
MFA-bound grant. The tool set is all-or-nothing and is not exposed through
an external proxy:

- `inspect_series_monitoring_policy`: `source`, `seriesId`, `tvdbId`.
- `review_series_monitoring_policy`: same identity and one exact `change`.
  Display the before/after flags and observed counts; an already-configured
  result needs no write.
- `set_series_monitoring_policy`: unchanged `source` and review `proof`, with
  `confirmedByUser: true` only after the user explicitly confirms.
- `get_series_monitoring_policy_receipt` and
  `reconcile_series_monitoring_policy_receipt`: `source`, `operationId`.
  A reported or uncertain native result is not a verified change. Reconcile
  using only read operations; never replay the write. After grant revocation,
  receipt/history and read-only reconciliation remain available to the owner
  through Web when the original active source is still verified.
- `get_series_monitoring_policy_history`: `source`, `limit` (1–50), and `before`
  (null or the returned page cursor).
- `prepare_series_monitoring_policy_undo`: `source`, `operationId`; available
  for an observed original operation within 30 days and exact unchanged
  surrounding source context. `undo_series_monitoring_policy`: new unchanged
  `source` and inverse `proof`, with `confirmedByUser: true` after displaying
  and confirming the inverse. The audit retains both decisions; it does not
  cancel downloads. A later policy or episode decision can block the inverse.

Pending global/future policy and episode monitoring writes on the same series
conflict in both directions, independently of the actor. Source revision,
activation, write epoch, original login and authorization are checked again.
One reviewed write can issue at most one native request; restart or restore
must not turn uncertainty into a new submission. Season-level editing is a
separate future capability.

### Drapeau de suivi d’une saison existante Sonarr / season policy

Ce parcours est distinct de la politique globale/futures saisons et du suivi
précis des épisodes existants. Sur une source active compatible, vérifier puis
confirmer **l’autorisation du suivi de saison** ; cela ne change encore aucun
média. Dans **Drapeau de suivi de saison**, indiquer les identifiants natif
Sonarr et TVDB, le numéro de saison et lire les drapeaux. Le numéro 0 exige
une case d'inclusion explicite des spéciaux lors de la revue. Choisir le
drapeau de saison actif/inactif, vérifier les états configurés/effectifs et
les nombres d'épisodes existants avant/après, puis confirmer.

Aucun épisode déjà présent dans le catalogue, drapeau global ou politique des
futures saisons n'est modifié par ce parcours. Le drapeau de saison concerne
notamment le suivi de ses nouveaux épisodes. Un épisode déjà configuré comme
suivi peut rester suivi même lorsque le drapeau de sa saison est désactivé ;
le suivi effectif des épisodes dépend du suivi global. La modification ne
réactive pas une série désactivée. Le suivi d'un ensemble d'épisodes
existants relève du parcours séparé de surveillance exacte ou groupée.
Aucun fichier n'est déplacé ou supprimé, aucune recherche immédiate n'est
lancée ; Sonarr peut acquérir ultérieurement du contenu selon sa configuration.

MCP scope: **`library:read season:policy`** only, never combined with
`series:policy`, `series:monitor`, movie monitoring, search or registration.
The consent is independent, source-specific, and tied to the current
MFA-bound login, source activation, revision and grant epoch. Local only;
no external proxy. The eight tools must be available together:

- `inspect_season_monitoring_policy`: `source`, `seriesId`, `tvdbId`,
  `seasonNumber`.
- `review_season_monitoring_policy`: `source`, `seriesId`, `tvdbId`, and
  `change` containing `seasonNumber`, `monitored`, and `includeSpecials`
  (true exactly for S00). Display before/after; already configured means
  no write.
- `set_season_monitoring_policy`: unchanged `source` and review `proof`,
  with `confirmedByUser: true` only after explicit user confirmation.
- `get_season_monitoring_policy_receipt` and
  `reconcile_season_monitoring_policy_receipt`: `source`, `operationId`.
  A 202 alone does not establish a change; reconcile with independent GET
  observations, never a repeated write. Web receipt lookup/reconciliation
  may remain available after grant revocation under the original readable
  active source.
- `get_season_monitoring_policy_history`: `source`, `limit` (1–50), `before`
  (null or cursor).
- `prepare_season_monitoring_policy_undo`: `source`, `operationId` for a
  verified change in the initial 30-day window, with context unchanged.
  `undo_season_monitoring_policy`: exact new `source`, inverse `proof`, and
  `confirmedByUser: true` after displaying and confirming the inverse.
  An inverse records a new decision and does not cancel a download.

All three Sonarr monitoring capabilities serialize pending commands affecting
the same source and native or TVDB series identity across actors. A later
season, global/future or episode decision can prevent inverse execution even
if the final flags match. Uncertain native outcomes are never submitted again
after restart or restoration.

### Modes de surveillance des épisodes existants Sonarr

Dans **Appliquer un mode de surveillance Sonarr**, utiliser les identifiants
Sonarr/TVDB d'une série enregistrée et une source active avec l'autorisation
de surveillance précise des épisodes. Choisir un mode et une stratégie.
Les modes concernent seulement les épisodes connus et bornés, pas la politique
de futures saisons. Tous, fichiers manquants/présents, futurs (date UTC de
référence et décision explicite pour les épisodes sans date), pilote,
saison courante (plus haute saison régulière avec une diffusion datée avant
ou à la référence), dernière saison connue, N saisons récentes, positions
personnalisées, aucune. Les S00 restent intacts sauf inclusion explicite.
L'ajout conserve la surveillance existante, le remplacement cible exactement
les épisodes choisis en retirant d'abord les autres drapeaux éligibles.
Une série désactivée ne peut pas être activée par ce parcours ; les retraits
restent possibles. Les changements configurés/effectifs et le nombre total de
changements sont vérifiés avant confirmation. Au-delà de 100 changements ou
données non vérifiables, aucune revue exécutable n'est créée.

Le périmètre est celui des épisodes existants. Un remplacement peut nécessiter
deux commandes natives **non atomiques**. Il n'y a pas de recherche demandée,
de modification de drapeau global/saison/politique future, ni de suppression
de fichier ou interruption de téléchargement. Sonarr peut malgré tout
acquérir ultérieurement un épisode surveillé.

MCP: same independent **`library:read series:monitor`** source-specific consent
as exact episode monitoring; this mode cannot use a series-policy or
season-policy grant. No write-capable proxy route. Three additional tools:

- `review_episode_monitoring_mode`: `source`, `seriesId`, `tvdbId`,
  `strategy` (`additive` or `replacement`), explicit `includeSpecials`,
  `mode`. For `future` provide `includeUndated`; for `recent-seasons` provide
  `count` (1–128); for `custom` provide 1–100 unique
  `{seasonNumber,episodeNumber}` positions. Other modes need only `kind`.
  Show the full exact changed positions, counts, UTC reference and planned
  receipt IDs, including the non-atomic nature. No need to confirm an
  already-configured, blocked or too-large review.
- `set_episode_monitoring_mode`: unchanged `source`, `reviewId`,
  `planDigest`, and `confirmedByUser: true`, only after the user explicitly
  approves those changes. The review is one-use and expires after 120 seconds.
  The caller must not submit an individual child ID as a confirmation proof.
  The result distinguishes each step and the final full observation.
- `cancel_episode_monitoring_mode_review`: unchanged `source`, `reviewId`
  and `planDigest`, discards only the unconfirmed ephemeral review.
- Read a child using existing `get_episode_monitoring_receipt` and
  `reconcile_episode_monitoring_receipt`, with original source and the
  reviewed `operationId`. An invisible receipt proves neither absence nor
  failure. If a command is uncertain, reconcile with GET only; never retry a
  mode or infer permission to execute a stopped second step. After process
  restart the parent review is gone, while durable child receipts persist.

The journal binds each child to the same decision fence across all three
Sonarr monitoring ledgers (all actors, native or TVDB identity). Any later
decision, including a refusal or a change that returned the flags, blocks a
stale second step. A missing or changed full observation (including airing
dates), uncertain acknowledgement, expired/revoked access or source change
stops subsequent commands. This is not a transaction across Sonarr calls.
Existing per-child history and exact undo remain available under their usual
conditions; no whole-mode undo is claimed. A new review and explicit
confirmation may be necessary to restore a partial state.

### Règles persistantes de surveillance (candidat, opt-in)

`ARRPILOT_MONITORING_AUTOMATION=1` installe le moteur de règles distinct des
recherches planifiées, uniquement avec les sources actives et le fichier
d’approbation TLS exact. Désactivé par défaut. Le panneau privé de la source
permet la revue d’un film Radarr ou d’une série Sonarr globale, une date de début,
une restauration à date/durée après observation ou condition de présence de
fichiers ou seuil qualité configuré du profil (positions explicites Sonarr, S00 explicite, intervalle 15 à 1440 minutes). Le seuil suit l’ordre natif et les groupes autorisés, pas la résolution, le seuil effectif des améliorations ni le score des formats personnalisés. Le profil exact est lié à la revue ; un profil changé suspend la règle. Une preuve absente ou un fichier partagé reste inconnue. Le MCP expose `manage_persistent_monitoring_rule` sous le droit
indépendant correspondant ; il faut présenter la revue et obtenir un accord
explicite pour une exécution différée. Le journal distingue enregistrement,
départ/restauration observés, résultat inconnu et suspension. Une pause ou
annulation ne restaure rien. En cas de perte de réponse, consulter le reçu
natif et refaire une revue si nécessaire, sans réémettre aveuglément. Voir
[contrat de sécurité](monitoring-automation-candidate.md).

Une règle à venir (ou mise en pause par son propriétaire avant tout contrôle
du moteur) peut être modifiée par une nouvelle revue. Elle reste inchangée
jusqu'à confirmation du remplacement atomique ; les deux reçus immuables
restent liés. Une tentative du moteur, même reportée, bloque la modification.
Le MCP utilise `replacesRuleId` dans prepare et dans la confirmation de la
nouvelle preuve et du nouvel identifiant. Afficher l'ancienne et la nouvelle
planification ; une réponse incertaine exige de relire la liste, jamais de
réessayer. Aucune restauration ou recherche implicite.

### Synthèse consultative de surveillance

La synthèse active (Web et MCP `get_monitoring_summary`) lit une seule
source autorisée, avec une observation complète et bornée du catalogue :
les compteurs portent sur les copies de la source, pas sur des œuvres
dédupliquées. Les lectures trop volumineuses ou non vérifiables ne sont
jamais assimilées à zéro copie. Le catalogue Radarr paginé utilise la voie
de lecture en flux existante, sans repli après rejet.

Pour Sonarr, on peut sélectionner au plus cinq séries avec leurs identifiants
natifs et TVDB exacts. La lecture parent/épisodes/parent, dans la même
révision autorisée, refuse les identités ou états contradictoires. Les
compteurs d'épisodes couvrent uniquement l'échantillon vérifié, indiquent
les états configurés et effectifs (parent désactivé), les inconnus, la
couverture et la politique native déclarée pour les futures saisons.
Ils ne décrivent pas une bibliothèque entière ni une présence physique.

Les recommandations sont consultatives et plafonnées à vingt candidats
délibérés : film déclaré manquant et non suivi, épisode diffusé déclaré
manquant et dont la surveillance effective est inactive. Elles requièrent
le droit de lecture des préférences personnelles (consentement
`preferences:read` en MCP). Les exclusions ignorées et différées sont
filtrées ; une préférence manquante, inaccessible ou contradictoire ne
devient pas un conseil. La politique de futures saisons est une observation,
pas une recommandation pour des épisodes futurs inexistants. Ne pas
interpréter un résultat borné ou partiel comme une absence de problème.

Le panneau de règles, et son inventaire MCP soumis à l'autorisation
correspondante, donnent séparément le nombre exact des règles du propriétaire
pour cette source : planifiées, suspendues, terminées, annulées. Les
compteurs sont issus d'une même lecture SQLite, distincts de la page
courante. Aucune activation, recherche, téléchargement, changement de règle
ou d'état média ne découle de la synthèse.

### Webhooks entrants facultatifs (recette locale)

Voir [la recette privée FR/EN](arr-inbound-webhook-recipe.md).
Un secret par source et activation autorise uniquement des signaux
de rafraîchissement, jamais une écriture Arr. La vérification native
reste distincte du signal et la collecte indépendante continue sans
webhook. La route est désactivée par défaut et non exposée par le
démarrage normal.

### Collecte indépendante des téléchargements (recette locale)

Voir [la recette FR/EN](download-observation-recipe.md) : agrégats locaux
bornés par activation, historique de couverture sur 24 h/7 j, consultation
Web/MCP sans GET natif au moment de la lecture, distincte du webhook et
du journal de commandes.
