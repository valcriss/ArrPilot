# ArrPilot · Kit Compose de test hors ligne

Ce kit sert à vérifier l’installation sur un volume jetable. Il ne contient pas
les images et n’est pas destiné à la production. Garde ensemble les fichiers
du kit, dont `recovery.yaml` pour la restauration et `target-check.yaml`
pour le contrôle facultatif de la destination. Il faut seulement un moteur Docker
local, Docker Compose v2 et **deux images déjà chargées**, du même build et
de l’architecture du poste : serveur et initialisation. Pas de dépôt, de
compilation, de registre ni de service Arr. La clé de test n’est nécessaire
que si tu suis l’étape facultative d’activation de la 2FA ci-dessous.

Copie `images.env.example` dans `images.env`. Indique un dépôt et un tag exact
pour chaque image locale. N’utilise pas `latest`. Les valeurs d’exemple sont
les alias du banc de CI ; elles ne désignent pas des images distribuées.
Les tags sont obligatoires et ni Compose ni le kit ne téléchargent d’image
pour ce parcours. Les variables de même nom déjà exportées dans ton terminal
priment sur le fichier ; retire-les si elles ne sont pas volontaires.

Choisis un **nouveau nom de projet jetable**. Avec les valeurs et le nom
d’exemple :

```sh
docker image inspect arrpilot-local:smoke arrpilot-local:init
docker compose --env-file images.env -p arrpilot-essai-01 --profile maintenance --profile operator config --images
docker compose --env-file images.env -p arrpilot-essai-01 --profile maintenance run --rm -T --no-deps --pull never first-run
docker compose --env-file images.env -p arrpilot-essai-01 up -d --no-build --pull never server
docker compose --env-file images.env -p arrpilot-essai-01 ps
docker compose --env-file images.env -p arrpilot-essai-01 exec -T server node /app/apps/server/dist/local-admin.js doctor
```

Si tu modifies les alias, adapte leur vérification avec `docker image inspect`.
Si une image manque ou ne correspond pas à la bonne architecture, corrige les
images locales avant de démarrer. Ne change pas les réglages réseau pour faire
passer l’essai. L’initialisation est une commande distincte : démarrer le
serveur seul ne crée pas de base. Le serveur ne publie aucun port et reste
dans son espace réseau privé. `healthy` indique que le processus répond,
pas qu’un compte ou une interface sont prêts. Avec le serveur actif, le
diagnostic peut afficher `busy` pour la base, car le serveur détient le verrou.

```sh
docker compose --env-file images.env -p arrpilot-essai-01 stop server
```

## Créer le premier administrateur et activer la 2FA

Une fois la base initialisée et le serveur arrêté, reste dans le dossier du
kit et conserve le même nom de projet. Utilise un terminal privé qui
n’enregistre pas sa session. Le service ponctuel `operator` ne publie aucun
port et ne conserve pas de logs Docker.

```sh
docker compose --env-file images.env -p arrpilot-essai-01 --profile operator run --rm --no-deps --pull never operator bootstrap-token
docker compose --env-file images.env -p arrpilot-essai-01 --profile operator run --rm --no-deps --pull never operator bootstrap-terminal
```

Saisis le jeton à usage unique, une adresse fictive et un mot de passe de
test quand le terminal les demande. Ne mets aucune de ces valeurs dans la
commande. Les réponses ne s’affichent pas.

Pour la 2FA, prépare dans un **nouveau fichier privé** 32 octets aléatoires
en hexadécimal. Par exemple, sur Linux, utilise
`(umask 077; set -C; openssl rand -hex 32 > /chemin/prive/arrpilot-essai.key)`
avec un chemin de test qui n’existe pas encore. Le fichier doit rester
accessible à l’utilisateur du conteneur (10001 sur un moteur Linux sans
remappage), mais pas au groupe ni aux autres utilisateurs. N’élargis pas
ses droits si le montage ne fonctionne pas. Remplace le chemin ci-dessous
par celui du fichier privé, monté en lecture seule :

```sh
docker compose --env-file images.env -p arrpilot-essai-01 --profile operator run --rm --no-deps --pull never \
  --volume /chemin/prive/arrpilot-essai.key:/run/arrpilot-operator.key:ro \
  --env ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-operator.key \
  operator totp-terminal
```

Entre l’adresse fictive et son mot de passe. Importe l’URI affichée dans
ton application d’authentification locale, ou saisis manuellement le
paramètre `secret` (TOTP, SHA-1, 6 chiffres, 30 secondes). Ne transmets pas
l’URI à un générateur de QR en ligne. Termine en saisissant le code affiché
par ton application. Si tu annules après l’affichage de l’URI, attends
l’expiration de l’inscription en cours avant de réessayer. Ce parcours ne
réinitialise pas un facteur déjà confirmé.

Le kit ne rend pas la connexion Web ou MCP publique après cette étape.
Tu peux relancer le serveur ou recréer le conteneur avec le même projet :
le compte et son facteur restent dans le volume. Ne réutilise pas la clé
ou le mot de passe d’essai ailleurs.

## Sauvegarder et restaurer dans un autre projet de test

Ce parcours se fait depuis les fichiers extraits et avec les mêmes images
vérifiées. Coupe le serveur de test source avant de sauvegarder. Choisis un
nom de volume d’archives **distinct** des volumes de données. Le volume
d’archives est externe à Compose : il n’est pas créé par le kit, et le
`down --volumes` du kit ne le supprime pas. Garde aussi une clé de chiffrement
d’archives différente de la clé d’installation utilisée pour la 2FA.
Crée-la sous les mêmes contraintes de format, de lecture et de permissions
que la clé de 2FA. Ne transporte pas les clés avec l’archive.

Exemple pour un moteur Linux local, uniquement avec des volumes et des
clés fictifs. Adapte les deux chemins de fichiers privés et choisis des
noms de projet et de volume qui n’existent pas déjà pour l’archive et la
destination. N’exécute pas la restauration sur le projet d’origine.

```sh
source_project=arrpilot-essai-01
restore_project=arrpilot-restauration-01
export ARRPILOT_KIT_ARCHIVE_VOLUME=arrpilot-archives-essai-01
archive_key=/chemin/prive/archive-essai.key
installation_key=/chemin/prive/arrpilot-essai.key

test -f "$archive_key" && test -f "$installation_key"
docker compose --env-file images.env -p "$source_project" stop server
docker volume create "$ARRPILOT_KIT_ARCHIVE_VOLUME"

recette() {
  projet=$1
  shift
  docker compose --env-file images.env -p "$projet" \
    -f compose.yaml -f recovery.yaml --profile recovery "$@"
}

recette "$source_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  backup-rehearsal backup-encrypted
```

La dernière commande écrit une archive et affiche son identifiant exact.
Copie cet identifiant, extension `.arrpilot.enc` comprise, sans le remplacer
par « latest ». Lance l’aperçu : il authentifie l’archive et vérifie que la
clé d’installation ouvre les secrets conservés. Il ne monte même pas le
volume de destination. La vraie restauration doit rester une commande
explicite, après un aperçu réussi.

```sh
archive_id='COLLER_ICI_L_IDENTIFIANT_EXACT'
recette "$restore_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  --volume "$installation_key:/run/arrpilot-recovery/data/encryption_key:ro" \
  preview-recovery preview-encrypted "$archive_id"
```

Lis l’aperçu avant de poursuivre : compte et facteur confirmés sont
conservés, mais sessions et droits Arr sont réinitialisés et les instances
désactivées. N’exécute **pas** `first-run` sur la destination. Si l’identifiant,
la clé ou le chemin sont erronés, corrige-les ; ne contourne pas le refus
d’écrasement. Les deux commandes montent l’archive en lecture seule.

```sh
recette "$restore_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  --volume "$installation_key:/run/arrpilot-recovery/data/encryption_key:ro" \
  restore-rehearsal restore-encrypted "$archive_id"
docker compose --env-file images.env -p "$restore_project" up -d --no-build --pull never server
docker compose --env-file images.env -p "$restore_project" ps
```

Le serveur de test ne publie toujours pas de port ni de page de connexion.
La CI vérifie une nouvelle connexion 2FA dans son client local isolé,
refuse l’ancienne session et vérifie que la source et le contenu de l’archive
n’ont pas changé. Après reconnexion, le catalogue de test reste vide jusqu’à
ce que le scénario réautorise explicitement une seule source fictive. Le Web
et le client MCP de recette lisent alors la même source ; le retrait de cette
autorisation la masque de nouveau sur les deux surfaces. Ce scénario ne
publie aucun endpoint et ne configure aucune instance réelle. La CI teste
aussi une mauvaise clé et une destination déjà occupée. Le kit ne planifie ni rotation, ni sauvegarde, ni restauration. La CI
rejoue une échéance quotidienne de 03 h locale avec horloge contrôlée,
sans programmer de tâche réelle. Le scénario vérifie l’archive du jour
avant de la déclarer terminée, borne les tentatives et ne rattrape pas
les jours manqués. Il ne supprime aucune archive.

Un scénario séparé de rotation en recette sélectionne une archive chiffrée
hors rétention 7/4/6, puis la met à l’écart seulement après confirmation de
son identifiant exact et nouvelle vérification. La copie vérifiée est
conservée et peut être restaurée dans un emplacement séparé. Ce scénario
n’est pas une commande du kit et n’effectue aucune purge.

### Rejouer une sauvegarde quotidienne sur un jeu de recette

Utilise une base de recette arrêtée, un volume d’archives chiffrées dédié
et un journal persistant distinct des deux autres volumes. Ne réutilise
aucun volume de production. Les trois volumes Docker doivent déjà
exister. Renseigne leur nom exact et les deux fichiers de clés propres
au jeu de recette :

```sh
ARRPILOT_REHEARSAL_SOURCE="$fixture_source" \
ARRPILOT_REHEARSAL_ARCHIVES="$fixture_daily_archives" \
ARRPILOT_REHEARSAL_JOURNAL="$fixture_daily_journal" \
docker compose --env-file images.env -f daily-rehearsal.yaml \
  run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  --volume "$installation_key:/run/arrpilot-recovery/data/encryption_key:ro" \
  daily-backup daily-backup-rehearsal 2026-03-29T01:00:00Z Europe/Paris
```

L’instant est une horloge de recette explicite. À Paris, dans cet
exemple, 01 h UTC correspond à 03 h locale après le passage à l’heure
d’été. Avant 03 h locale, le résultat est `not-due`. Une nouvelle
invocation dans la même journée garde le nom réservé par le journal.
Si une archive a déjà été publiée avant une interruption, elle est
vérifiée avant d’être adoptée sans réécriture (`verified`). Une
journée déjà validée renvoie `already-verified` : c’est un état
du journal, pas une nouvelle vérification du fichier. Ne supprime
ni le journal ni l’archive pour forcer une reprise.

Un résultat bloqué ou en échec ne prouve aucune sauvegarde. Aucun
service ne tourne en arrière-plan, aucun horaire réel n’est activé,
et cette commande n’effectue ni restauration ni rotation.

### Comparer deux politiques de conservation sans supprimer d’archive

Sur le volume d’archives chiffrées sélectionné pour la recette, lance le
même inventaire à la même date et avec le même fuseau :

```sh
as_of="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
recette "$restore_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  retention-recovery retention-preview "$as_of" Europe/Paris
recette "$restore_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  retention-recovery retention-preview "$as_of" Europe/Paris --keep 21/4/6
```

Le rapport affiche les fenêtres appliquées, dans l’ordre jour, semaine,
mois. Sans option, il conserve la règle 7/4/6. Les trois nombres sont
obligatoires si l’option est utilisée : de 1 à 90 jours, de 1 à 52
semaines et de 1 à 36 mois. Les semaines commencent le lundi ; ce sont
des fenêtres calendaires dans le fuseau choisi, pas des quotas de fichiers.
Compare les motifs de conservation de chaque archive, pas seulement
les totaux. La dernière archive vérifiée reste protégée même si elle
est en dehors des fenêtres. Une archive dont la vérification échoue ne
devient jamais candidate à la rotation.

Ce service lit uniquement le volume d’archives, sans volume de
destination. L’aperçu ne modifie pas le réglage de l’installation,
ne lance aucune rotation et ne supprime rien.

### Diagnostiquer une archive chiffrée hors ligne

Avec les mêmes volumes de clés en lecture seule et l’identifiant exact,
sans `latest` ni montage du volume de destination :

```sh
recette "$restore_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  --volume "$installation_key:/run/arrpilot-recovery/data/encryption_key:ro" \
  doctor-recovery doctor-encrypted "$archive_id"
```

Si l’archive authentifiée ne correspond pas au schéma du kit, le rapport
reste bloqué. `schemaDetails` distingue les migrations attendues mais
absentes, une migration inconnue du kit et un historique ou un schéma
non vérifiable. `kitMigration` est la dernière migration du kit local, pas
la version détectée de l’archive. Une migration inconnue ne veut pas
forcément dire que l’archive est plus récente ; une migration manquante
ne prouve pas qu’elle constitue une version ancienne valide.

Utilise la révision du kit documentée au moment de la sauvegarde et
refais le diagnostic avant toute recette. Si l’historique, la structure
ou la référence locale sont incertains, conserve l’archive intacte et
examine l’écart. Ce contrôle n’exécute aucune migration.

Pour vérifier un kit candidat, utilise la paire serveur/initialiseur de la
révision consignée. Garde le même identifiant et compare le SHA-256 du
même fichier chiffré avant et après le diagnostic. Monte l’archive et les
clés en lecture seule, sans monter le volume de destination. Ne recrée
pas une archive pour contourner le refus. Si le candidat renvoie
`verified` et `compatible`, tu as confirmé la lisibilité et la
compatibilité de cette archive avec ce kit, pas que le serveur démarre.
Si le candidat bloque avec la bonne clé, conserve l’archive et arrête-toi.

La CI exécute ce parcours sur AMD64 et ARM64 : le kit courant refuse
l’archive historique, le kit historique refuse une mauvaise clé puis
vérifie les mêmes octets avec la bonne clé, sans destination montée.

Le rapport sépare l’intégrité, le schéma et les clés de l’âge déclaré par
l’identifiant. Le code de sortie est 0 si l’archive est vérifiée et date de
36 h au plus, 4 si elle est vérifiée mais ancienne ou future, et 1 si la
vérification est bloquée. Une archive altérée et une mauvaise clé
d’archive peuvent produire le même échec d’authentification ; une clé
d’installation incompatible est signalée séparément. Un résultat
`verified` ne prouve ni le démarrage du serveur ni l’état de l’installation.
Aucune restauration ni planification n’est lancée.

### Repérer une fenêtre sans sauvegarde vérifiée

Le bilan de couverture examine les sept dernières fenêtres de recette
ayant commencé à 03 h locale, y compris celle en cours. Avant 03 h,
elle appartient encore à la veille. Seuls les identifiants des archives
chiffrées authentifiées sont affichés, au plus un par fenêtre ; la clé
d’archive est lue séparément. Les archives en clair sont ignorées.

```sh
recette "$restore_project" run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  coverage-recovery backup-coverage "$(date -u +%Y-%m-%dT%H:%M:%SZ)" Europe/Paris
```

Le code est 0 si les sept fenêtres ont une archive vérifiée, 4 si une
fenêtre est sans archive observée ou reste non vérifiée, et 1 si
l’inventaire est bloqué. Une archive peut couvrir une fenêtre sans
prouver que l’ordonnanceur a tourné ; son identifiant déclare une date,
pas un horodatage indépendant. L’état d’une fenêtre ouverte peut
encore évoluer. Le bilan ne choisit pas une archive à restaurer,
ne vérifie pas la clé d’installation et ne monte pas la destination.
Pour préparer une reprise, choisis l’identifiant exact puis utilise
`doctor-recovery` et l’aperçu existants.

### Vérifier un volume de destination déjà créé

Si le volume dédié existe déjà, contrôle-le avant une reprise. La
commande accepte uniquement ce volume externe, le monte en lecture seule
et ne crée pas de destination si le nom n’existe pas. Elle ne monte ni
archive ni clé et ne démarre pas le serveur.

```sh
ARRPILOT_KIT_TARGET_VOLUME='nom-exact-du-volume-de-destination' \
  docker compose --env-file images.env -p arrpilot-controle-cible \
  -f target-check.yaml run --rm -T --no-deps --pull never check-target
```

Le rapport `observed-empty` signifie que le volume était vide ou ne
contenait qu’un répertoire `data` vide au moment du contrôle (code 0).
Tout autre contenu, y compris une base, un journal ou un verrou,
bloque le contrôle (code 1). Ne supprime rien pour contourner ce refus :
choisis une autre destination. Cette lecture ne prend pas de verrou et
ne garantit pas qu’un autre processus ne peut pas écrire plus tard.
Arrête les processus concernés, vérifie séparément l’archive et laisse
la commande de restauration effectuer ses propres contrôles exclusifs.

### Préparer une reprise après transfert sur un autre hôte

Utilise deux empreintes relevées **sur la source avant le transfert** :
celle du manifeste d’images et celle du fichier d’archive chiffré.
Ne les remplace pas par les empreintes calculées sur la copie reçue.

1. Après avoir chargé les deux images locales de l’architecture cible,
   exécute `node offline-images.mjs verify-loaded <dossier-des-images> <sha256-manifeste>`.
   Cette commande confirme que les deux tags locaux pointent vers les
   identités du manifeste. Elle ne charge aucune image et ne crée pas
   de fichier. Vérifie que le fichier `images.env` reprend ces tags
   sans surcharge dans le terminal, ou prépare un fichier neuf avec
   `ready-kit`.
2. Avec la copie chiffrée, les clés apportées séparément et un volume de
   destination déjà créé pour cette recette, lance le bilan suivant :

```sh
ARRPILOT_KIT_ARCHIVE_VOLUME='volume-archive-existant' \
ARRPILOT_KIT_TARGET_VOLUME='volume-cible-existant' \
  docker compose --env-file images.env -p arrpilot-plan-reprise \
  -f recovery-plan.yaml run --rm -T --no-deps --pull never \
  --volume "$archive_key:/run/arrpilot-archive-key/data/encryption_key:ro" \
  --volume "$installation_key:/run/arrpilot-recovery/data/encryption_key:ro" \
  plan-recovery plan-recovery "$archive_id" "$source_archive_sha256"
```

Le bilan compare l’empreinte sur les mêmes octets que ceux authentifiés.
Il vérifie le schéma et la clé d’installation, puis observe la
destination en lecture seule. `checks-passed` (0) confirme ces contrôles
uniquement ; une archive ancienne ou future donne `attention` (4) et
un contrôle bloqué donne 1. Aucun redémarrage ni restauration n’est
lancé et aucun verrou n’est acquis. Un changement de tag, de volume
ou d’archive après ce contrôle demande une nouvelle vérification.

### Répéter un transfert vers un volume distinct

Le test Docker démarre et contrôle la source fictive, puis vérifie son
arrêt propre avant d’exporter l’archive chiffrée choisie vers un autre
volume. Il compare les empreintes des deux copies et diagnostique celle
de destination en lecture seule. La cible démarre uniquement après
restauration de cette copie et sans redémarrer la source. Une ancienne
session reste inutilisable et les droits des sources doivent être
réattribués explicitement après la nouvelle connexion 2FA.

Cette répétition utilise des volumes distincts sur un seul moteur
Docker. Elle ne prouve ni un transfert entre hôtes ni la coordination
d’ordonnanceurs réels.

### Vérifier la portabilité de l’archive entre architectures

La CI distingue cette recette SQLite du test Docker ci-dessus. Un runner
AMD64 génère une archive chiffrée à partir d’une base créée pour le test.
Seuls le fichier chiffré et son empreinte transitent par l’artefact de la CI.
Un runner ARM64 séparé vérifie l’empreinte, refuse une copie altérée, puis
authentifie et restaure le fichier original dans une base neuve. Le compte
et son facteur 2FA configuré sont conservés ; sessions et droits sont
supprimés et la source est désactivée.

Le runner ARM64 fabrique ensuite une autre archive fictive. Un troisième
runner, AMD64, restaure celle-ci et démarre puis arrête deux fois le serveur
compilé sur la boucle locale. Il vérifie l’ouverture de la base restaurée,
l’état vivant du serveur, la libération du verrou SQLite entre les deux
démarrages et l’absence de routes d’installation ou MCP sur ce serveur.

Les clés publiques du scénario ne servent qu’à cette fixture. Aucun
fichier de configuration, média, secret ni archive d’une installation
n’est transféré. Le scénario valide les octets et le schéma entre
architectures et le démarrage local du serveur compilé sur AMD64. Il ne
valide ni une reprise Compose inter-hôtes, ni l’état prêt en production,
ni la coordination des ordonnanceurs.

### Répéter une reprise Compose entre deux machines

Le parcours Compose complète le test SQLite ci-dessus dans les deux sens
(AMD64 vers ARM64, puis ARM64 vers un autre AMD64). Le retour utilise
une nouvelle sauvegarde d’une installation fictive indépendante, pas un
redémarrage de l’ancien serveur ni une conversion de son volume.

Ordre à suivre pour cette recette :

1. Prépare deux moteurs Docker de test. Sur chaque hôte, vérifie le kit
   du même commit et les deux images locales de son architecture.
   Choisis un nouveau projet et un volume de destination vide.
2. Sur la source de test, arrête le serveur avant de créer l’archive
   chiffrée. Note l’identifiant exact, la version du kit et l’empreinte.
   Laisse la source arrêtée pendant la validation de la cible.
3. Copie uniquement le fichier chiffré et son reçu. Vérifie la copie
   en la comparant à l’empreinte de confiance de la source. Ne copie
   ni volume vivant, ni base en clair, ni fichier de configuration.
   Pour une reprise hors recette, les clés compatibles se préparent
   séparément et ne voyagent pas avec l’archive.
4. Sur la cible, vérifie l’archive avec l’identifiant exact et la clé,
   puis lis l’aperçu. En cas d’écart, arrête-toi avant de restaurer.
   Ne lance pas `first-run` et ne remplace jamais une base existante.
5. Restaure dans le projet neuf, puis démarre le serveur. Vérifie un
   arrêt suivi d’un second démarrage et le retrait des anciennes
   sessions et autorisations. Une nouvelle 2FA ne réactive ni les
   instances ni les règles suspendues. Conserve l’archive d’origine.

La [recette CI](../../.github/workflows/ci.yml) applique cet ordre avec
`tests/docker/compose-cross-host-recovery.sh`. Le script est réservé aux
données fictives : il crée ses propres projets et volumes jetables, utilise
des clés de fixture et vérifie que la mauvaise clé est refusée avant la
création de la destination. Ne l’utilise pas sur une installation réelle.
Le kit de test ne publie aucun port et cette recette ne démontre ni la
mise en production ni la reprise d’un ordonnanceur opérationnel.

### Vérifier la frontière entre deux schémas en recette

La CI reconstruit le serveur et l’initialiseur de la version précédente
depuis le même commit Git exact. Le serveur historique refuse une copie
restaurée au schéma courant ; son volume est monté en lecture seule et
son empreinte est comparée avant et après. Le kit historique distinct
crée et restaure ensuite une archive chiffrée neuve de son propre schéma,
démarre et arrête l’ancienne image et vérifie une nouvelle connexion 2FA.
Aucun registre de migrations n’est modifié pour ces tests.

Garde l’archive pré-migration et la version des outils qui l’a créée.
Un retour d’image utilise un volume neuf restauré depuis cette archive
avec les outils compatibles, pas un volume plus récent ni une conversion
descendante du schéma.

Les intentions datées de suivi sont conservées dans la copie restaurée.
L’aperçu indique combien de règles planifiées seront suspendues ; elles
le sont ensuite avec le motif de restauration, sans changer les
brouillons, les annulations ou les motifs de suspension déjà présents.
Aucun ordonnanceur, réactivation ou appel Sonarr/Radarr n’est ajouté.

### Examiner une règle restaurée avant toute décision

Sur un volume de recette restauré et arrêté, consulte une règle par son
identifiant exact avec l’image d’initialisation compatible :

```sh
docker run --rm --pull never --network none --user 10001:10001 --read-only \
  --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=volume,source=$FIXTURE_DATA_VOLUME,target=/var/lib/arrpilot" \
  --entrypoint node "$LOCAL_INIT_IMAGE" \
  /workspace/packages/database/tools/local-recovery-image.mjs \
  review-monitoring-rule fixture-dated-rule
```

La commande prend le verrou de maintenance puis ne lit que cette règle.
Le volume doit permettre la création du verrou ; la base est ouverte en
lecture seule. Le rapport donne l’état, le motif de suspension, l’échéance
et les drapeaux initial et visé. Il indique si le compte, la source et le
droit local sont encore présents, sans révéler leurs identifiants. Le code
4 signifie que la règle exacte n’a pas été trouvée. Aucun état de Sonarr
ou Radarr n’est lu et le rapport n’autorise ni ne déclenche la reprise.

### Simuler l’éligibilité d’une règle datée

Sur le même type de volume de recette arrêté, remplace l’argument
`review-monitoring-rule …` par :

```sh
rehearse-monitoring-rule fixture-dated-rule 2026-12-16T00:00:00Z unmonitored
```

Le dernier argument est une **hypothèse**, au choix `monitored`,
`unmonitored` ou `unknown`. La commande ne contacte aucun service et
ne change pas la règle. Elle distingue une échéance future, un statut
suspendu ou non planifié, l’absence du compte, du droit d’écriture
enregistré ou d’une source active, puis un écart avec le drapeau
initial. `matches-at-review` veut seulement dire que l’hypothèse
correspond à l’état initial mémorisé et que le drapeau voulu diffère.
Un résultat ne prouve ni l’état réel du média ni les droits d’exécution ;
la commande ne reprend pas une règle suspendue, même à date échue.

Pour une règle de recette conditionnelle Sonarr, ajoute les hypothèses
par position exacte, sans inclure les épisodes intermédiaires :

```sh
rehearse-monitoring-rule fixture-dated-rule 2026-12-16T00:00:00Z unmonitored 1:2=at-cutoff 1:4=below-cutoff
```

Jusqu’à 20 hypothèses uniques sont acceptées : `missing`, `present`,
`below-cutoff` et `at-cutoff`. Le jeu doit couvrir exactement les
positions enregistrées. Une sélection incomplète ou différente répond
`condition-unverified`. Pour une règle de qualité, `present` ne prouve
pas que le seuil est atteint. `waiting-for-files` et
`waiting-for-quality` correspondent à un manque explicitement simulé ;
`condition-matches-at-review` confirme seulement la cohérence du
scénario. Aucun profil ni fichier réel n’est consulté. Après restauration,
le statut suspendu est prioritaire et la condition reste enregistrée.

### Retrouver un résultat de simulation après redémarrage

Utilise un volume **de journal de recette dédié**, différent du volume
de données. La commande ne s’utilise pas sur un service en cours. Après
avoir créé le volume vide et sélectionné l’image d’initialisation locale :

```sh
docker volume create arrpilot-monitoring-receipt-fixture
docker run --rm --pull never --network none --user 10001:10001 --read-only \
  --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=volume,source=$FIXTURE_DATA_VOLUME,target=/var/lib/arrpilot,volume-nocopy" \
  --mount "type=volume,source=arrpilot-monitoring-receipt-fixture,target=/var/lib/arrpilot-monitoring-receipts" \
  --entrypoint node "$LOCAL_INIT_IMAGE" \
  /workspace/packages/database/tools/local-recovery-image.mjs \
  rehearse-monitoring-receipt incident-01 fixture-dated-rule 2026-12-16T00:00:00Z unmonitored
```

Relancer la même commande sur les mêmes volumes vérifie à nouveau le
scénario. `recovered` signifie qu’il retrouve la même classification
sans écrire un second reçu. Un identifiant réutilisé avec des hypothèses
différentes, une classification qui a changé ou un autre fichier de
données ne renvoie pas le résultat précédent. Le journal conserve au
plus 128 reçus, sans purge automatique ; il ne contient ni contenu
multimédia ni preuve d’exécution. Il ne fait pas partie des sauvegardes
d’ArrPilot. Une règle suspendue le reste.

## Arrêter ou supprimer l’essai

`stop` garde le volume. Pour terminer, la commande suivante supprime les
conteneurs **et le volume du projet choisi**. Ne l’exécute que pour ton
projet de test jetable :

```sh
docker compose --env-file images.env -p arrpilot-essai-01 --profile maintenance --profile operator down --volumes
```

## Ce que la recette du dépôt vérifie

La CI éprouve les mêmes fichiers et les mêmes images locales sur un volume
jetable. Elle initialise la base, crée un premier administrateur fictif et
confirme le second facteur avec les commandes du kit dans un vrai terminal
de test. Le test vérifie les identités des images et le volume exact. Après
recréation du conteneur, elle se reconnecte avec ce compte et compare une
lecture Web et MCP de deux catalogues fictifs réellement servis en HTTP
sur la boucle locale du conteneur. Le Web vérifie aussi le profil et le
dossier propres à chaque destination. Le test distingue panne, catalogue
vide et retour à la normale ; il vérifie qu’après retrait d’un droit,
aucune lecture n’est envoyée à la source révoquée.

Le client de cette recette est injecté par la CI, pas livré comme service
du kit. Le serveur normal ne propose pas ces routes et le kit ne publie
toujours aucun port. N’y saisis pas de compte, de clé ni de service réel.

## English

Use a local Docker Engine and Compose v2 with two preloaded images from the
same build and CPU architecture. Set the exact repositories and tags in
`images.env`, choose a fresh disposable project name, verify the images,
run the one-off initializer, then start the server without a build or pull.
No ports are published. To exercise terminal setup, stop the server first,
use the opt-in `operator` service and supply a private, read-only fixture key
file only for TOTP enrollment. Stopping keeps data. Only remove the volume for a disposable test project.

## Transférer les deux images de test (facultatif)

L’outil séparé `offline-images.mjs` fonctionne avec Node.js 24 et un Docker
local prenant en charge `docker image save --platform`
([Docker : API 1.48+](https://docs.docker.com/reference/cli/docker/image/save/#platform)).
Il n’est pas requis pour démarrer le kit si les images sont déjà présentes.

Sur le poste qui possède les deux images ArrPilot de test, indique
`linux/amd64` ou `linux/arm64` suivant l’architecture native de la cible :

Pour un nouvel export, les deux images doivent déclarer la même révision Git
complète (`org.opencontainers.image.revision`) et leurs rôles distincts
(`org.arrpilot.kit.role=server` ou `initializer`). La CI de recette les
construit ainsi. Pour reproduire le test depuis un checkout de confiance,
propre et sans fichier supplémentaire injecté dans le contexte de build :

```sh
revision=$(git rev-parse HEAD)
platform=linux/amd64
docker build --platform "$platform" --target runtime \
  --label "org.opencontainers.image.revision=$revision" --label org.arrpilot.kit.role=server \
  --tag arrpilot-local:smoke .
docker build --platform "$platform" --target local-init \
  --label "org.opencontainers.image.revision=$revision" --label org.arrpilot.kit.role=initializer \
  --tag arrpilot-local:init .
```

Le manifeste v2 enregistre la révision déclarée et les identifiants des
images. Les images locales doivent encore présenter les rôles et la
révision attendus lors du contrôle. C’est une vérification de cohérence
d’un lot dont tu connais l’empreinte, pas une signature ni une preuve
indépendante de ce qui a servi au build. Un ancien manifeste v1 reste
lisible, mais le rapport ne lui attribue aucune révision (`null`).

```sh
node offline-images.mjs export nouveau-dossier linux/amd64 arrpilot-local:smoke arrpilot-local:init
```

Transfère `images.tar` et `images.manifest.json`. Communique séparément
l’empreinte `manifestSha256` affichée à la fin, par un canal de confiance.
Cette empreinte détecte une modification du manifeste ou de l’archive ; elle
ne signe pas les images et ne prouve pas l’identité de l’émetteur. Elle
ne vérifie pas les fichiers Compose : récupère séparément le kit depuis
la même source de confiance et le même build.

Sur un moteur Docker **dédié aux essais**, sans téléchargement ni changement
de tags en parallèle, vérifie le transfert ainsi :

```sh
node offline-images.mjs preflight nouveau-dossier <empreinte-du-manifeste>
```

`verify` vérifie les fichiers sans Docker ; `preflight` ajoute l’architecture
du moteur et la vérification des deux tags. Une collision avec une autre image
bloque l’essai. N’importe pas une archive reçue d’une source inconnue. Après
un précontrôle réussi, sans modifier fichiers ou tags entre les étapes,
le chargement reste une action manuelle :

```sh
docker image load --input nouveau-dossier/images.tar
node offline-images.mjs ready-kit nouveau-dossier <empreinte-du-manifeste> images.env
```

La dernière commande vérifie que les deux identifiants chargés correspondent
au manifeste, puis écrit le fichier `images.env` utilisé par le kit. Elle refuse
de remplacer un fichier existant : choisis un nouveau dossier de test ou
un nouveau nom de fichier et passe-le à `--env-file`. Les valeurs par défaut
sont celles du kit CI.
L’outil ne charge, ne retague et ne supprime aucune image. Il n’est pas un
installateur de production.

### Vérifier le projet avant une première installation jetable

Depuis le kit extrait, avant `first-run`, utilise le même fichier généré
par `ready-kit` et le nom de projet que tu passeras à Compose :

```sh
project=arrpilot-essai-01
node offline-images.mjs review-first-start "$image_bundle" "$manifest_sha256" images.env "$project"
```

Le bilan revérifie les deux images locales et l’architecture, le contenu
exact de `images.env` et les éventuelles surcharges d’alias du terminal.
Il vérifie qu’aucun conteneur, même arrêté, n’est associé à ce projet et
qu’aucun volume n’utilise le nom attendu ou l’étiquette de ce projet.
Si l’un existe, le bilan renvoie le code 4 : choisis un autre nom pour un
premier essai, sans supprimer ni réutiliser les ressources existantes.

Un résultat `no-project-resources-observed` n’est pas une réservation du nom
et ne vérifie pas le démarrage. Garde le même moteur et les mêmes choix,
utilise le `compose.yaml` livré (passé explicitement avec `-f compose.yaml`),
et refais le contrôle si le contexte change. La commande ne crée rien, ne
monte aucun volume et ne démarre aucun conteneur.

### Vérifier le kit après son démarrage

Une fois le parcours de premier démarrage effectué et le service démarré
par l’opérateur, réutilise le même manifeste, fichier et nom de projet :

```sh
node offline-images.mjs review-running-kit "$image_bundle" "$manifest_sha256" images.env "$project"
```

Le bilan vérifie qu’un seul serveur Compose du projet utilise l’image
exacte du manifeste et le volume local attendu. Il refuse un conteneur
arrêté, privilégié, root, un réseau actif ou un port publié, un autre
montage persistant et un changement observé pendant le contrôle.
`docker-healthy` atteste seulement l’état de santé observé par Docker,
pas l’authentification, la disponibilité fonctionnelle ni l’accès à une
bibliothèque. Cette commande n’exécute rien dans le conteneur et ne
réserve ni ne modifie les ressources inspectées.

Pour interroger explicitement la disponibilité **de l’application** dans
ce même conteneur, sans publier de port :

```sh
node offline-images.mjs review-kit-readiness "$image_bundle" "$manifest_sha256" images.env "$project"
```

Cette variante vérifie le même périmètre, lance uniquement la sonde fixe
embarquée en tant qu’utilisateur non root, puis revérifie le conteneur.
La sonde fait une lecture bornée sur `127.0.0.1`, sans suivre de
redirection. Ce kit volontairement fermé peut être `docker-healthy`
et répondre `not-ready`. Une réponse inconnue ou une sonde absente
donne `unverified`, jamais « prêt ». Le code de sortie 4 indique que
la disponibilité applicative n’est pas confirmée ; il n’appelle aucun
réglage, redémarrage, configuration Arr ou autre service.
