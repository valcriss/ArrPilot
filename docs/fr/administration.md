# Administration et droits sur les sources

Utilisez un terminal privé, sans enregistrement ni redirection. Dans le parcours dépôt cloné avec base neuve migrée et clé d'installation :

```sh
node apps/server/dist/local-admin.js bootstrap-token
node apps/server/dist/local-admin.js bootstrap-terminal
node apps/server/dist/local-admin.js totp-terminal
unset ARRPILOT_PRIVATE_ARR_APPROVAL_FILE
node apps/server/dist/local-admin.js source-setup-serve
```

Le jeton est à usage unique et expire. Saisissez jeton, courriel et mot de passe aux invites uniquement. Inscrivez l'authentificateur, puis utilisez un nouveau code TOTP sur l'écran local dont la commande affiche l'adresse. Ne publiez ni ne proxifiez ce listener.

## Sources de test

Créez des brouillons Sonarr et Radarr indépendants. Enregistrez l'adresse HTTPS privée et la clé dans chaque brouillon, jamais dans la conversation ou les journaux. Arrêtez l'écran et créez le fichier d'approbation exact décrit dans le [parcours privé](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). Il ne comprend pas la clé elle-même ; son empreinte, son IP et son URL doivent correspondre. Avec une CA de test, configurez son certificat public sans désactiver TLS.

Relancez la commande de configuration avec le fichier approuvé et lisez uniquement la source explicitement autorisée. Un catalogue vide est un résultat valide, distinct d'un refus ou d'une indisponibilité. Consultez la [matrice de compatibilité](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).

## Rôles et maintenance

Accordez seulement les droits nécessaires par instance ; Web et MCP contrôlent les autorisations courantes. Révoquez les accès inutiles. Gardez recherches planifiées, collecte et notifications externes désactivées jusqu'à configuration en recette. Un droit de lecture n'autorise pas une écriture.

Sauvegardez et restaurez selon le [guide opérateur Docker](https://github.com/valcriss/ArrPilot/blob/main/docs/local-docker.md). Conservez les clés à part. Une restauration invalide les accès concernés et nécessite de requalifier les sources, elle n'autorise pas la reprise automatique des anciennes règles.

Suite : [utiliser ArrPilot](/fr/user-guide).
