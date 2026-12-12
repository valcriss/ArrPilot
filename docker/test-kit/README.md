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

## English

Use a local Docker Engine and Compose v2 with two preloaded images from the
same build and CPU architecture. Set the exact repositories and tags in
`images.env`, choose a fresh disposable project name, verify the images,
run the one-off initializer, then start the server without a build or pull.
No ports are published and no host paths or existing volumes are mounted.
Stopping keeps data. Only remove the volume for a disposable test project.
