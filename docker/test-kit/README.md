# ArrPilot · Kit Compose de test hors ligne

Ce kit sert à vérifier l’installation sur un volume jetable. Il ne contient pas
les images et n’est pas destiné à la production. Garde ensemble les trois
fichiers du kit. Sur le poste de test, il faut seulement un moteur Docker
local, Docker Compose v2 et **deux images déjà chargées**, du même build et
de l’architecture du poste : serveur et initialisation. Pas de dépôt, de
compilation, de registre, de clé ni de service Arr.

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
docker compose --env-file images.env -p arrpilot-essai-01 --profile maintenance config --images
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

`stop` garde le volume. Pour terminer, la commande suivante supprime les
conteneurs **et le volume du projet choisi**. Ne l’exécute que pour ton
projet de test jetable :

```sh
docker compose --env-file images.env -p arrpilot-essai-01 --profile maintenance down --volumes
```

## Ce que la recette du dépôt vérifie

La CI éprouve les mêmes fichiers et les mêmes images locales sur un volume
jetable. Elle initialise la base, crée un premier administrateur fictif et
confirme le second facteur dans des processus de test temporaires. Après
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
No ports are published and no host paths or existing volumes are mounted.
Stopping keeps data. Only remove the volume for a disposable test project.

## Transférer les deux images de test (facultatif)

L’outil séparé `offline-images.mjs` fonctionne avec Node.js 24 et un Docker
local prenant en charge `docker image save --platform`
([Docker : API 1.48+](https://docs.docker.com/reference/cli/docker/image/save/#platform)).
Il n’est pas requis pour démarrer le kit si les images sont déjà présentes.

Sur le poste qui possède les deux images ArrPilot de test, indique
`linux/amd64` ou `linux/arm64` suivant l’architecture native de la cible :

```sh
node offline-images.mjs export nouveau-dossier linux/amd64 arrpilot-local:smoke arrpilot-local:init
```

Transfère `images.tar` et `images.manifest.json`. Communique séparément
l’empreinte `manifestSha256` affichée à la fin, par un canal de confiance.
Cette empreinte détecte une modification du manifeste ou de l’archive ; elle
ne signe pas les images et ne prouve pas l’identité de l’émetteur.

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
