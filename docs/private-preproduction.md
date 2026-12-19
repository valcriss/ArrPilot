# Recette de préproduction privée / Private preproduction rehearsal

Ce contrôle prépare [#18](https://github.com/valcriss/ArrPilot/issues/18) et
[PLN-004](specifications/22-documentation-and-roadmap.md#pln-004). Il compare
les identités réellement chargées dans la recette du kit, sans publier
d’image, créer de tag ou démarrer une installation utilisateur.

## Vérifier les deux plateformes

1. Sur GitHub Actions, relève la révision complète réellement checkoutée
   et l’identifiant du run de CI. Dans un run de PR, c’est le commit
   d’intégration de GitHub (base + PR), pas le SHA de la branche PR indiqué
   par les métadonnées des artefacts. Vérifie ce SHA dans le log du checkout
   et, au besoin, les deux parents et l’arbre. Vérifie que le run et les deux
   jobs **Local Docker smoke** sont réussis. Les deux jobs testent la même
   révision, chacun avec sa paire d’images natives et son volume vierge.
2. Télécharge les deux petits artefacts `arrpilot-private-candidate-amd64-N`
   et `arrpilot-private-candidate-arm64-N` depuis **ce run exact**. Utilise
   le dernier essai réussi de chaque job. Une relance ciblée peut donner des
   numéros d’essai différents. N’utilise pas d’artefact d’un autre run.
3. Extrais chaque reçu dans un dossier distinct et compare-les depuis le
   dépôt de confiance à la même révision :

```sh
python3 tests/docker/private-candidate-evidence.py compare \
  '<révision Git complète>' '<identifiant numérique du run>' \
  amd64/arrpilot-private-candidate.json arm64/arrpilot-private-candidate.json
```

Le reçu identifie les deux ID locaux d’image, les empreintes des archives et
le run. Il ne contient ni image, ni volume, ni configuration, ni secret.
Conserve les liens du run et des jobs avec le résultat : le JSON seul n’est
pas signé. Le vérificateur n’appelle aucun service et ne vérifie pas les
conclusions GitHub à ta place. Un ID d’image Docker local n’est pas le digest
d’un manifeste OCI publié. Le résultat garde toujours `releaseReady: false`.

## Contrôler l’export natif sans le reconstruire

Après l’essai sur volume vierge, le job reprend le `images.tar` **déjà
vérifié, transféré et chargé**. Il ne relance pas de build ni d’export.
Le vérificateur relit l’archive Docker (la [structure hybride de Docker
save](https://github.com/moby/moby/blob/v28.3.3/image/tarexport/save.go)
inclut des métadonnées OCI) et retrouve le runtime exact dans l’index.
Il vérifie les tailles et empreintes des couches puis les compare, dans
l’ordre, aux `diff_ids` de la configuration testée. Les couches brutes
ou gzip sont lues en flux et ne sont ni extraites ni exécutées. Les
autres encodages ne sont pas acceptés par cette recette.

Le job conserve le seul JSON `arrpilot-saved-oci.json` dans l’artefact
`arrpilot-saved-oci-<architecture>-N`, pas l’archive. Ce reçu permet de
rapprocher, pour chaque plateforme, révision, run, ID du runtime,
empreinte de l’archive et digest du manifeste réellement observé dans
l’export. Ces deux manifestes natifs ne constituent pas encore un index
multi-architecture assemblé ou publié.

## Vérifier les références OCI d’un candidat hors ligne

Une fois les mêmes images candidates assemblées par un producteur de
confiance, compare la disposition OCI locale exacte aux reçus ci-dessus.
Prends le digest attendu de l’index auprès du producteur, séparément des
fichiers à vérifier. Le répertoire est une disposition OCI existante,
pas un registre ni un fichier `docker save`.

```sh
python3 tests/docker/private-candidate-evidence.py verify-oci   '<révision réellement checkoutée>' '<identifiant numérique du run>'   amd64/arrpilot-private-candidate.json arm64/arrpilot-private-candidate.json   candidat-oci 'sha256:<empreinte attendue de index.json>'
```

Le contrôle lit l’index, les deux manifestes et leurs configurations par
digest et taille. Il refuse un index incomplet, une source externe ou une
configuration différente de celle du serveur effectivement testé. Le
candidat attendu contient deux manifestes runtime, Linux AMD64 et ARM64
(ARM64 peut déclarer `v8`). L’initialiseur du kit et les attestations sont
en dehors de cet index de recette. Le contrôle lie les descripteurs des
couches à des manifestes vérifiés, mais ne lit ni ne décompresse le contenu
des couches : il ne prouve pas qu’elles sont présentes ou saines, ni que
l’image est disponible dans un registre. Le résultat ne permet pas de publier.

## Ce qu’il reste à valider

- Compose de production et digests OCI du candidat exact, avec preuve que les
  mêmes images ont été testées, scannées et relues depuis le registre.
- Retour arrière depuis la précédente version effectivement distribuée, avec
  version de schéma compatible et sauvegarde propre à la préproduction. Un
  essai réussi avec une révision historique ne remplace pas ce contrôle.
- Docker Desktop, connexion de Claude et ChatGPT, et essai utilisateur dans
  un environnement prévu à cet effet. Rien n’est lancé sur les instances
  personnelles par cette recette.

## English summary

Check the green CI run and both successful **Local Docker smoke** jobs.
Download the two small receipts from that run, using the last successful
attempt for each platform. Run the above command with the exact revision and
run ID. Receipts record local image IDs, transfer hashes and run metadata,
not images, secrets, OCI manifest digests or an approval to release.
The comparator runs offline and does not independently verify the GitHub
job conclusions. For a PR run, compare the CI integration commit recorded
in checkout logs, not the branch head shown on artifact metadata.
The native job also checks the exact Docker save archive used by the
rehearsal, including its runtime layer bytes and ordered diff IDs, and
retains a small JSON proof, not the image archive.
`verify-oci` checks the supplied local index digest, both manifests and
their runtime configs against the tested image IDs. It validates metadata,
not layer content or availability. Production Compose, registry and rollback,
Docker Desktop, and real client acceptance are separate checks. No image
or tag is published.

## Assembler l’index des deux archives vérifiées

La CI rapproche les reçus de démarrage et les preuves OCI dans le même run.
Pour chaque architecture, elle utilise la tentative la plus récente qui a laissé
des artefacts ; elle refuse de revenir silencieusement à une ancienne tentative
si le dernier couple est incomplet. Les tentatives AMD64 et ARM64 peuvent avoir
des numéros différents après une relance ciblée.

L’artefact `arrpilot-native-index-N` contient uniquement l’index OCI ordonné et
reproductible. Son empreinte est affichée dans le journal du job. Il ne contient
ni images ni couches et ne constitue pas un layout importable, une preuve de
publication ou une validation de release.

## Reconstituer la disposition OCI sans réseau

Si tu disposes localement des **deux archives originales** conservées après
les essais natifs, garde-les séparées et récupère l’empreinte de l’index dans
le journal du job d’assemblage du même run. La commande refuse un répertoire
de destination existant et retire sa sortie si une vérification échoue.

```bash
python3 tests/docker/private-candidate-evidence.py build-saved-layout \
  '<révision réellement checkoutée>' '<identifiant numérique du run>' \
  amd64/arrpilot-private-candidate.json arm64/arrpilot-private-candidate.json \
  amd64/images.tar arm64/images.tar candidat-oci 'sha256:<empreinte attendue>'
```

La commande copie uniquement les configurations, manifestes et couches des
deux images runtime. Une couche identique n’est stockée qu’une fois. Elle ne
recopie pas les initialiseurs, ne charge pas les images et ne communique avec
aucun registre. Le résultat ne valide pas à lui seul un démarrage depuis le
layout ni une release.

## Contrôler le futur Compose de production sans le démarrer

Cette revue couvre uniquement le cas d’un proxy sur l’hôte. Elle ne modifie pas
le Compose d’essai privé à la racine. Le moteur actuel écoute sur la boucle
locale du conteneur ; ce contrôle n’autorise donc pas de mise en service.

Pour reproduire la recette CI, exécute
`bash tests/docker/production-compose-review-smoke.sh`. Le script utilise
`docker compose config` dans un répertoire temporaire, avec une image et un
nom de domaine fictifs et un socket Docker volontairement inexistant.
Il n’appelle ni `pull`, ni `up`. La recette comprend un cas de refus d’un port
publié sur toutes les interfaces.
Le rendu JSON doit conserver explicitement `bind.create_host_path: false`.
Si une version de Compose omet cette valeur, la revue refuse le rendu.

Le vérificateur indépendant accepte le JSON rendu placé dans le dossier du
projet candidat et le digest d’index attendu provenant d’une source séparée.
Il vérifie la forme du service, les chemins `data`, `backups` et les déclarations
des secrets. Il ne faut pas afficher ni publier le JSON rendu d’une configuration
réelle : celui-ci peut contenir des valeurs sensibles. Le vérificateur n’ouvre
aucun fichier de secret et ne vérifie ni les droits, ni TLS, ni le proxy, ni la
capacité de l’image à démarrer. Les réseaux proxy partagés, dont Traefik, ne sont
pas couverts par cette recette.

## Admission de transport derrière un proxy de test

La fabrique HTTP peut être configurée explicitement dans le code avec un hôte
HTTPS attendu et des adresses de proxy spécifiques. Elle contrôle le pair TCP
immédiat et les deux en-têtes écrasés par le proxy avant de distribuer les routes.
Un refus ne révèle ni l'adresse retenue ni le détail de la configuration.

Cette option n’est pas branchée au point d’entrée habituel et ne modifie pas
l’écoute locale. La recette ouvre uniquement des sockets de boucle locale pour
vérifier les cas acceptés et refusés. Elle ne configure pas un proxy réel, ne
constitue pas une authentification, et n’exécute pas de Web/MCP en production.

La recette CI lance le point d’entrée séparé `proxy-rehearsal.js`. Il exige
l’argument `--loopback-rehearsal` et une origine HTTPS fictive sous `.test` ou
`.invalid`. Il refuse toute configuration de base, choisit un port local
éphémère et n’annonce jamais une release prête. Un proxy TLS de test, lié lui
aussi à la boucle locale, atteint la sonde de vie, mais la sonde de disponibilité
reste à 503 et MCP n’est pas publié. Le test arrête ensuite le processus.

## Session Web de recette à travers le proxy TLS

Le test de session active explicitement les routes de mot de passe, second
facteur et vérification de session sur une fabrique HTTP de test. Il utilise
le service de connexion existant avec un stockage de facteurs simulé et des
cookies `__Host-` sécurisés. Il vérifie qu’un défi seul ne donne pas accès à
la session, qu’une origine différente est refusée avant la vérification et
qu’un défi consommé ne peut pas donner une seconde session.

Le processus habituel et le point d’entrée de recette précédent ne branchent
pas ces routes. Le test ne valide ni une base de production, ni un navigateur
externe, ni MCP.

Le scénario Docker de recette utilise aussi une vraie base SQLite migrée,
un compte fictif déjà enrôlé et un certificat HTTPS éphémère. Le conteneur
reste sans réseau ni port publié. La session créée est relue depuis SQLite.
L’option de lecture du catalogue n’est montée que si un lecteur explicite
est fourni à la fabrique de recette. Avant authentification, elle ne consulte
aucune source. Après authentification, elle passe l’identité vérifiée au
lecteur et applique les droits courants : le scénario retire l’autorisation
Sonarr et vérifie que seule la réponse Radarr reste visible et interrogée.
Ces deux sources de recette sont fictives. Aucun parcours n’est activé dans
le point d’entrée habituel et aucun client MCP externe n’est testé ici.

La fabrique accepte également, sur option explicite, le bundle Web empaqueté
avec le lecteur de recette. Une navigation anonyme va à la connexion, et le
défi seul n’ouvre ni la page privée ni les catalogues. Les fichiers statiques
sont des ressources de build prédéfinies ; les pages utilisent une politique
de contenu restrictive et ne sont pas mises en cache. En cas de perte de
session, le rafraîchissement du catalogue ramène à la connexion sans laisser
à l’écran les titres chargés auparavant. Aucune action d’écriture n’est
présente dans cette interface de recette.

Le scénario natif de recette démarre désormais ce parcours avec un runner
commun. Avant d’ouvrir un port, il exige une origine HTTPS fictive, un
administrateur local avec second facteur confirmé et exactement deux
autorisations persistées correspondant aux sources Sonarr et Radarr
sélectionnées. Seul le proxy de boucle locale peut transmettre les requêtes.
L’arrêt ferme le port ; une nouvelle instance n’accepte pas les sessions
émises par une précédente. Retirer un droit ne coupe pas les autres lectures
en cours d’essai, mais bloque un nouveau démarrage jusqu’au rétablissement
des deux autorisations. La sonde de disponibilité ne devient pas positive
et MCP reste absent. Le runner n’est pas branché au processus normal.

## Lecture MCP sur un proxy HTTPS de recette

Une option de fabrique distincte monte uniquement le catalogue MCP en
lecture et ses métadonnées OAuth sur une origine HTTPS de boucle locale.
L’admission réseau du proxy ne remplace pas l’autorisation MCP : la ressource
vérifie indépendamment le jeton, son destinataire et la portée `library:read`.
Un cookie Web ne donne aucun droit MCP. Le premier scénario utilise le SDK
MCP et un certificat HTTPS éphémère, avec un vérificateur de jeton et des
sources fictifs. Il lit les deux sources, retire un droit et vérifie que
l’autre lecture reste disponible. La limitation de taille et les chemins
littéraux du listener local restent en vigueur. Rien n’est monté par défaut ;
ce scénario n’éprouve ni le parcours d’émission OAuth à travers ce proxy
ni une connexion Claude ou ChatGPT réelle.
Un second scénario utilise le fournisseur local réel pour émettre un jeton
de lecture après consentement et échange du code avec PKCE. L’émetteur
reste en HTTP sur une autre adresse de boucle locale ; seul le catalogue
MCP est joint en HTTPS, et son URL exacte est le destinataire du jeton.
Le test refuse un autre destinataire, un mauvais vérificateur et la
réutilisation du code. À travers le même proxy, le SDK perd l’accès à une
source dont la configuration change, puis à l’autre quand la session de
consentement simulée prend fin. Le scénario ne configure aucun client
Claude ou ChatGPT ni aucun point d’accès distant. Le lancement normal
et le client du kit continuent d’utiliser leur parcours local existant.

La recette de consentement vérifie aussi la combinaison avec le vrai écran
Web et sa session SQLite : connexion à deux facteurs, autorisations séparées
pour Sonarr et Radarr, lecture et prévisualisation via le SDK sur le proxy
HTTPS, puis perte d’accès quand la session Web d’origine est retirée. Le
cookie Web seul ne donne pas accès à MCP et la décision Web requiert son
jeton de formulaire. Le navigateur de cette recette utilise l’écran local
existant ; la ressource MCP passe par le proxy HTTPS. Cette preuve ne
remplace ni la recette dans un client externe ni un déploiement.

La commande `bash tests/docker/oauth-https-smoke.sh IMAGE_RUNTIME IMAGE_INIT`
rejoue ce scénario avec les images locales, sans les publier. Elle fait
migrer un volume jetable avec l’image d’initialisation, monte la base
initiale en lecture seule et ne modifie qu’une copie temporaire. L’image
d’exécution fournit les modules et SQLite natif ; seuls les fichiers de
test, le SDK client verrouillé à part et les certificats jetables sont
fournis de l’extérieur. Utiliser la version de pnpm indiquée par le dépôt
pour préparer le client de test sur l’hôte. Le conteneur
n’a pas de réseau ni de port publié. La CI appelle cette recette dans les
smokes Docker AMD64 et ARM64. Elle ne constitue pas un essai Docker Desktop.
